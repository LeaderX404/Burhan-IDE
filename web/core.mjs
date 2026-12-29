export const maxSourceBytes = 64 * 1024;
export const maxFiles = 128;

// The browser owns File/JSON/UTF-8; Burhan decides which workspace is valid.
const wireLine = value => typeof value === "string" && !/[\r\n\uD800-\uDFFF]/u.test(value);
async function inspectWorkspace(plan, rows, purpose, current = "") {
  if (!wireLine(current) || rows.some(row => !wireLine(row.name) ||
      !wireLine(row.mode) || !Number.isSafeInteger(row.bytes))) return { code: "path" };
  const reply = await plan(["workspace-v1", rows.length, purpose, current,
    ...rows.flatMap(({ name, mode, bytes }) => [name, mode, bytes])].join("\n"));
  const ok = /^OK (\d+)\n$/u.exec(reply);
  if (ok && Number(ok[1]) < rows.length) return { index: Number(ok[1]) };
  const bad = /^E (count|path|mode|size|total|current)(?: (\d+))?\n$/u.exec(reply);
  if (bad) return { code: bad[1], index: bad[2] === undefined ? undefined : Number(bad[2]) };
  throw new Error("رد غير صالح من نواة برهان.");
}

export async function validWorkspacePath(name, plan) {
  const result = await inspectWorkspace(plan, [{ name, mode: "app", bytes: 0 }], "project", name);
  return !result.code;
}

export async function readFolder(entries, plan) {
  const selected = [...entries].filter(item => /\.(?:burhan|برهان)$/u.test(item.name));
  // Bound the File API work before reading anything.
  if (!selected.length || selected.length > maxFiles) throw new Error("اختر مجلدًا يحتوي على 1 إلى 128 ملف برهان.");
  let root;
  const records = [];
  for (const item of selected) {
    const relative = item.webkitRelativePath || "";
    const slash = relative.indexOf("/");
    const prefix = relative.slice(0, slash);
    const name = relative.slice(slash + 1);
    if (slash < 1 || (root !== undefined && prefix !== root) || name.split("/").at(-1) !== item.name) {
      throw new Error("يتضمّن المجلد مسارًا غير صالح أو مكررًا.");
    }
    root = prefix;
    records.push({ name, mode: "app", bytes: item.size, item });
  }
  records.sort((a,b) => a.name.localeCompare(b.name));
  const result = await inspectWorkspace(plan, records, "folder");
  if (result.code === "size") throw new Error(`تجاوز «${records[result.index].name}» حد 64 كيلوبايت.`);
  if (result.code === "total") throw new Error("مجموع ملفات المشروع يتجاوز 2 ميغابايت.");
  if (result.code) throw new Error("يتضمّن المجلد مسارًا غير صالح أو مكررًا.");
  const files = [];
  for (const { name, mode, item } of records) {
    const source = new TextDecoder("utf-8", { fatal: true }).decode(await item.arrayBuffer());
    files.push({ name, source, mode });
  }
  return { files, current: files[result.index].name };
}
async function navigationPlan(command, names, fields, plan) {
  let marker = "@burhan-tab-field@";
  while (fields.some(field => field.includes(marker))) marker += "@";
  const reply = await plan(command + "\n" + marker + "\n" + fields.join("\n" + marker + "\n"));
  if (reply === "invalid\n") return null;
  if (!/^ok \d+(?: \d+)+\n$/u.test(reply)) throw new Error("تعذّر اختيار التبويب.");
  const [active, ...indices] = reply.trimEnd().slice(3).split(" ").map(Number);
  if (active >= names.length || indices.some(i => i >= names.length) ||
      !indices.includes(active) || new Set(indices).size !== indices.length) {
    throw new Error("رد تبويب غير صالح من نواة برهان.");
  }
  return { current: names[active], tabs: indices.map(i => names[i]) };
}

export async function planTabClose(names, tabs, current, target, plan) {
  const fields = [current, target, String(names.length), ...names, ...tabs];
  const result = await navigationPlan("tab-close-v1", names, fields, plan);
  if (!result) throw new Error("تعذّر اختيار التبويب.");
  return result;
}

export async function planStoredNavigation(names, tabs, current, plan) {
  let active = current;
  if (typeof current !== "string") {
    active = "@not-a-stored-file@";
    while (names.includes(active)) active += "@";
  }
  const fields = [active, String(names.length), ...names, ...tabs];
  // UTF-8 cannot carry an unpaired UTF-16 surrogate from an old stored document.
  if (fields.some(field => /[\uD800-\uDFFF]/u.test(field))) throw new Error("unsupported legacy name");
  return navigationPlan("restore-navigation-v1", names, fields, plan);
}

export async function nextFilename(action, raw, names, plan) {
  const fields = [action, raw, ...names];
  let marker = "@burhan-name-field@";
  while (fields.some(field => field.includes(marker))) marker += "@";
  const reply = await plan("file-name-v1\n" + marker + "\n" + fields.join("\n" + marker + "\n"));
  const match = /^([^\r\n]+\.(?:burhan|برهان))\n$/u.exec(reply);
  if (!match) throw new Error("تعذّر اختيار اسم الملف.");
  return match[1];
}

async function sharePolicy(source, mode, version, plan) {
  if (typeof source !== "string" || !wireLine(mode) || !Number.isSafeInteger(version)) return "invalid";
  const bytes = new TextEncoder().encode(source).length;
  const result = await plan(["share-v1", version, mode, bytes].join("\n"));
  return result.trim();
}

export async function shareEncode(source, mode, plan) {
  const v = 1;
  const allowed = await sharePolicy(source, mode, v, plan);
  if (allowed === "size") throw new Error("الشيفرة أطول من حد المشاركة (32 كيلوبايت).");
  if (allowed !== "ok") throw new Error("تعذّر تجهيز رابط المشاركة.");
  const data = new TextEncoder().encode(JSON.stringify({ v, source, mode }));
  let bytes = "";
  for (const byte of data) bytes += String.fromCharCode(byte);
  return btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

export async function shareDecode(fragment, plan) {
  if (!fragment.startsWith("#code=")) return null;
  const code = fragment.slice(6);
  // Bound encoded input before Base64 decoding and JSON parsing.
  if (code.length > 32 * 1024 * 9 || !/^[A-Za-z0-9_-]+$/u.test(code)) {
    throw new Error("رابط المشاركة غير صالح أو طويل جدًا.");
  }
  const raw = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  const state = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (await sharePolicy(state?.source, state?.mode, state?.v, plan) !== "ok") {
    throw new Error("رابط المشاركة غير صالح أو طويل جدًا.");
  }
  return state;
}

// Transport only: the sovereign workspace planner remains the authority for
// paths, modes, duplicates, active file and source limits. The URL has its own
// stricter budget and a capped decompression stream.
export const shareCompiler = "be0c00ef6e7c18f79e7e521d7ae8986cbf7b2ae2cf8074a0878e05126310d877";
const maxShareJSON = 128 * 1024;
const maxShareToken = 24 * 1024;
const maxShareInput = 8 * 1024;
const maxShareExpected = 4096;
const utf8 = new TextEncoder();
const scalarText = value => typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value);
function shareError() { return new Error("رابط المشروع غير صالح أو يتجاوز حد المشاركة."); }
function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}
async function collectShare(stream, limit) {
  const reader = stream.getReader();
  const parts = []; let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) throw shareError();
      parts.push(value); size += value.byteLength;
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
async function validateShareProject(state, plan) {
  if (state?.format !== "burhan-playground" || state.version !== 2 ||
      !/^[a-f0-9]{64}$/u.test(state.compiler ?? "") ||
      !Array.isArray(state.files) || !state.files.length || state.files.length > maxFiles ||
      !scalarText(state.expected) || utf8.encode(state.expected).length > maxShareExpected ||
      !state.files.every(f => f && scalarText(f.source) && scalarText(f.input) &&
        utf8.encode(f.input).length <= maxShareInput)) throw shareError();
  const project = await readProject(JSON.stringify({format:"burhan-ide-project",version:1,
    current:state.current,files:state.files}), plan);
  return {format:"burhan-playground",version:2,compiler:state.compiler,current:project.current,
    files:project.files.map((file,i) => ({...file,input:state.files[i].input})),expected:state.expected};
}
export async function projectShareEncode(project, includeInputs, expected, plan) {
  const candidate = {format:"burhan-playground",version:2,compiler:shareCompiler,
    current:project.current,files:project.files.map(({name,source,mode,input}) =>
      ({name,source,mode,input:includeInputs ? input : ""})),expected};
  const state = await validateShareProject(candidate,plan);
  const bytes = utf8.encode(JSON.stringify(state));
  if (bytes.length > maxShareJSON) throw shareError();
  let tag = "2r.", payload = bytes;
  if (typeof CompressionStream === "function") {
    const packed = await collectShare(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip")), maxShareJSON + 1024);
    if (packed.length < bytes.length) { tag = "2g."; payload = packed; }
  }
  const token = tag + b64url(payload);
  if (token.length > maxShareToken) throw new Error("المشروع أكبر من حد الرابط (24 كيلوبايت). نزّل مساحة العمل بدلًا من ذلك.");
  return token;
}
export async function projectShareDecode(fragment, plan) {
  if (!fragment.startsWith("#project=")) return null;
  const token = fragment.slice(9);
  if (token.length > maxShareToken || !/^2[rg]\.[A-Za-z0-9_-]+$/u.test(token)) throw shareError();
  try {
    const encoded = token.slice(3);
    let bytes = Uint8Array.from(atob(encoded.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
    if (b64url(bytes) !== encoded) throw shareError();
    if (token.startsWith("2g.")) {
      if (typeof DecompressionStream !== "function") throw shareError();
      bytes = await collectShare(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")), maxShareJSON);
    }
    const state = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    return await validateShareProject(state,plan);
  } catch { throw shareError(); }
}

export async function readProject(raw, plan) {
  const parsed = JSON.parse(raw);
  const invalid = () => new Error("ملف مساحة العمل غير صالح.");
  if (parsed?.format !== "burhan-ide-project" || parsed.version !== 1 ||
      !Array.isArray(parsed.files) || parsed.files.length > maxFiles ||
      !parsed.files.every(file => file && typeof file.source === "string")) throw invalid();
  const encoder = new TextEncoder();
  const records = parsed.files.map(({ name, mode, source }) =>
    ({ name, mode, bytes: encoder.encode(source).length }));
  const result = await inspectWorkspace(plan, records, "project", parsed.current);
  if (result.code) throw invalid();
  return { files: parsed.files.map(({ name, source, mode }) => ({ name, source, mode })),
    current: records[result.index].name };
}


// The native core chooses the line, column and Unicode scalar offset.
// The DOM uses UTF-16 code units, so the browser translates that offset only.
export async function resolveLineInput(source, value, plan) {
  if (typeof value !== "string" || value.length > 1024 ||
      typeof source !== "string" || new TextEncoder().encode(source).length > 32 * 1024) return null;
  let marker = "@burhan-line-field@";
  while (source.includes(marker) || value.includes(marker)) marker += "@";
  const reply = await plan("line-navigation-v1\n" + marker + "\n" + value + "\n" + marker + "\n" + source);
  if (reply === "\n") return null;
  const match = /^(\d+) (\d+) (\d+)\n$/u.exec(reply);
  if (!match) throw new Error("رد انتقال غير صالح من نواة برهان.");
  const [line,column,scalar] = match.slice(1).map(Number);
  const chars = Array.from(source);
  if (!line || !column || scalar > chars.length) throw new Error("موضع انتقال غير صالح.");
  return {line,column,offset:chars.slice(0,scalar).join("").length};
}

// Rank workspace names for the file picker only. The original file objects and
// their paths stay untouched, including when distinct names normalize alike.
export function rankQuickFiles(files, value) {
  const normalize = text => text.normalize("NFKC").toLowerCase().replace(/[\p{Mn}ـ]/gu, "");
  const literal = value.trim().replaceAll("\\", "/");
  const query = normalize(literal).trim();
  if (!query) return files.slice();
  if (query.length > 240) return [];
  const terms = query.split(/\s+/u);
  const fuzzy = terms.length === 1 && !query.includes("/") ? Array.from(query) : [];
  const ranked = [];
  for (const file of files) {
    const path = normalize(file.name);
    const name = path.slice(path.lastIndexOf("/") + 1);
    let tier, gap = 0;
    if (file.name === literal) tier = -1;
    else if (path === query) tier = 0;
    else if (name === query) tier = 1;
    else if (name.startsWith(query)) tier = 2;
    else if (name.includes(query)) tier = 3;
    else if (terms.every(term => path.includes(term))) tier = 4;
    else if (fuzzy.length > 1) {
      let index = 0, start = -1, offset = 0;
      for (const char of name) {
        if (char === fuzzy[index]) {
          if (index++ === 0) start = offset;
          if (index === fuzzy.length) break;
        }
        offset++;
      }
      if (index !== fuzzy.length) continue;
      tier = 5;
      gap = offset - start + 1 - fuzzy.length;
    } else continue;
    ranked.push({file, tier, gap});
  }
  // Stable ties preserve the current workspace order rather than picking a
  // different same-name file on different platform locale settings.
  return ranked.sort((a,b) => a.tier - b.tier || a.gap - b.gap).map(item => item.file);
}
