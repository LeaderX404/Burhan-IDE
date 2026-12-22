export const maxSourceBytes = 32 * 1024;
export const maxFiles = 24;

// The browser owns File/JSON/UTF-8; Burhan decides which workspace is valid.
const wireLine = value => typeof value === "string" && !/[\r\n\uD800-\uDFFF]/u.test(value);
async function inspectWorkspace(plan, rows, purpose, current = "") {
  if (!wireLine(current) || rows.some(row => !wireLine(row.name) ||
      !wireLine(row.mode) || !Number.isSafeInteger(row.bytes))) return { code: "path" };
  const reply = await plan(["workspace-v1", rows.length, purpose, current,
    ...rows.flatMap(({ name, mode, bytes }) => [name, mode, bytes])].join("\n"));
  const ok = /^OK (\d+)\n$/u.exec(reply);
  if (ok && Number(ok[1]) < rows.length) return { index: Number(ok[1]) };
  const bad = /^E (count|path|mode|size|current)(?: (\d+))?\n$/u.exec(reply);
  if (bad) return { code: bad[1], index: bad[2] === undefined ? undefined : Number(bad[2]) };
  throw new Error("رد غير صالح من نواة برهان.");
}

export async function validWorkspacePath(name, plan) {
  const result = await inspectWorkspace(plan, [{ name, mode: "app", bytes: 0 }], "project", name);
  return !result.code;
}

export async function readFolder(entries, plan) {
  const selected = [...entries].filter(item => item.name.endsWith(".burhan"));
  // Bound the File API work before reading anything.
  if (!selected.length || selected.length > maxFiles) throw new Error("اختر مجلدًا يحتوي على 1 إلى 24 ملف برهان.");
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
  if (result.code === "size") throw new Error(`تجاوز «${records[result.index].name}» حد 32 كيلوبايت.`);
  if (result.code) throw new Error("يتضمّن المجلد مسارًا غير صالح أو مكررًا.");
  const files = [];
  for (const { name, mode, item } of records) {
    const source = new TextDecoder("utf-8", { fatal: true }).decode(await item.arrayBuffer());
    files.push({ name, source, mode });
  }
  return { files, current: files[result.index].name };
}
const keyword = new Set("دالة أرجع إن وإلا نهاية طالما لكل في توقف تابع اجعل اطبع اطبع_سطر اقرأ و أو ليس حق باطل لاشيء استورد احمل اجمع اطرح قارن اقفز إلى نادِ ارجع إذا تساوى اختلف مقاطعة".split(" "));
const pattern = /#[^\n]*|"(?:\\[^\n]|[^"\\\n])*"?|[\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*|[0-9٠-٩۰-۹]+(?:[.٫][0-9٠-٩۰-۹]+)?|[=+*/%<>!−:-]/gu;

export function lex(text) {
  const tokens = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const word = match[0];
    if (match.index > end) tokens.push(["", text.slice(end, match.index)]);
    let kind = "";
    if (word.startsWith("#")) kind = "comment";
    else if (word.startsWith('"')) kind = "string";
    else if (/^[0-9٠-٩۰-۹]/u.test(word)) kind = "number";
    else if (keyword.has(word)) kind = "keyword";
    else if (/^[=+*/%<>!−:-]$/u.test(word)) kind = "operator";
    tokens.push([kind, word]);
    end = match.index + word.length;
  }
  if (text.length > end) tokens.push(["", text.slice(end)]);
  return tokens;
}

export function shareEncode(source, mode) {
  if (new TextEncoder().encode(source).length > maxSourceBytes) {
    throw new Error("الشيفرة أطول من حد المشاركة (32 كيلوبايت).");
  }
  const data = new TextEncoder().encode(JSON.stringify({ v: 1, source, mode }));
  let bytes = "";
  for (const byte of data) bytes += String.fromCharCode(byte);
  return btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

export function shareDecode(fragment) {
  if (!fragment.startsWith("#code=")) return null;
  const code = fragment.slice(6);
  if (code.length > maxSourceBytes * 9 || !/^[A-Za-z0-9_-]+$/u.test(code)) {
    throw new Error("رابط المشاركة غير صالح أو طويل جدًا.");
  }
  const raw = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  const state = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (state?.v !== 1 || typeof state.source !== "string" ||
      !["app", "asm"].includes(state.mode) ||
      new TextEncoder().encode(state.source).length > maxSourceBytes) {
    throw new Error("رابط المشاركة غير صالح أو طويل جدًا.");
  }
  return state;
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
