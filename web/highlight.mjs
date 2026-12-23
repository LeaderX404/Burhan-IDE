// Host adapter: supply browser Unicode properties and apply scalar offsets.
const decimal = /^[0-9٠-٩۰-۹]$/u;
const first = /^[\p{L}\p{M}_]$/u;
const numeric = /^\p{N}$/u;
const valid = /^(comment|string|number|keyword|operator) (\d+) (\d+)$/u;
const section = /^L (\d+)$/u;

const category = ch => decimal.test(ch) ? "D" : first.test(ch) ? "L" : numeric.test(ch) ? "N" : ".";
function framedFields(fields, label) {
  let marker = "@burhan-highlight-field@";
  while (fields.some(field => field.includes(marker))) marker += "@";
  return label + "\n" + marker + "\n" + fields.join("\n" + marker + "\n");
}
export async function outlineDocument(source, plan, withRanges = false) {
  if (typeof source !== "string" || new TextEncoder().encode(source).length > 32 * 1024)
    return { limited: true, definitions: [] };
  const lines = source.split("\n");
  const definitions = [];
  const offsets = [0];
  if (withRanges) for (const line of lines) offsets.push(offsets.at(-1) + line.length + 1);
  let batch = [];
  async function flush() {
    if (!batch.length) return;
    const fields = batch.flatMap(({ line, chars }) => [chars.map(category).join(""), line]);
    const reply = await plan(framedFields(fields, "outline-v1"));
    let last = -1;
    for (const row of reply.trim().split("\n").filter(Boolean)) {
      const match = /^(\d+) (\d+) (\d+)$/u.exec(row);
      if (!match) throw new Error("رد غير صالح لفهرس الدوال.");
      const [index, start, end] = match.slice(1).map(Number);
      const item = batch[index];
      if (!item || index <= last || start >= end || end > item.chars.length)
        throw new Error("نطاق غير صالح لفهرس الدوال.");
      const name = item.chars.slice(start, end).join("");
      const definition = {line:item.number,name};
      if (withRanges) {
        const begin=offsets[item.number-1]+item.chars.slice(0,start).join("").length;
        definition.start=begin;
        definition.end=begin+name.length;
      }
      definitions.push(definition);
      last = index;
    }
    batch = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 2048 || !/^[ \t]*دالة[ \t]/u.test(line)) continue;
    batch.push({ line, chars: Array.from(line), number: i + 1 });
    if (batch.length === 16) await flush();
  }
  await flush();
  return { limited: false, definitions: definitions.slice(0, 100), truncated: definitions.length > 100 };
}

async function colorBatch(lines, plan) {
  const fields = lines.flatMap(({ line, chars }) => [
    chars.map(category).join(""),
    line,
  ]);
  const reply = await plan(framedFields(fields, "highlight-batch-v1"));
  if (!reply.endsWith("\n")) throw new Error("رد غير صالح من ملوّن برهان.");
  const tokens = lines.map(() => []);
  let index = -1, cursor = 0;
  function finishLine() {
    if (index < 0) return;
    const chars = lines[index].chars;
    if (cursor < chars.length) tokens[index].push(["", chars.slice(cursor).join("")]);
  }
  for (const range of reply.slice(0, -1).split("\n")) {
    const header = section.exec(range);
    if (header) {
      if (Number(header[1]) !== index + 1 || index + 1 >= lines.length) throw new Error("سطر تلوين غير صالح.");
      finishLine();
      index++;
      cursor = 0;
      continue;
    }
    const match = valid.exec(range);
    if (!match || index < 0) throw new Error("رد غير صالح من ملوّن برهان.");
    const chars = lines[index].chars;
    const lo = Number(match[2]), hi = Number(match[3]);
    if (lo < cursor || hi <= lo || hi > chars.length) throw new Error("نطاق تلوين غير صالح.");
    if (lo > cursor) tokens[index].push(["", chars.slice(cursor, lo).join("")]);
    tokens[index].push([match[1], chars.slice(lo, hi).join("")]);
    cursor = hi;
  }
  if (index + 1 !== lines.length) throw new Error("رد تلوين ناقص.");
  finishLine();
  return tokens;
}

// A lexical, same-file fallback, not project-wide name resolution.
export async function localDefinition(source, start, end, plan, identifyOnly = false) {
  if (typeof source !== "string" || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end < start || end > source.length || new TextEncoder().encode(source).length > 32768)
    return { state: "unavailable" };
  const begin = start ? source.lastIndexOf("\n", start - 1) + 1 : 0;
  const split = source.indexOf("\n", start);
  const line = source.slice(begin, split < 0 ? source.length : split);
  if (line.length > 2048 || end > begin + line.length) return { state: "unavailable" };
  if (/^[ \t]*دالة[ \t]/u.test(line)) return { state: "not-call" };
  const [tokens] = await colorBatch([{line, chars: Array.from(line)}], plan);
  let offset = 0, name;
  for (const [kind, text] of tokens) {
    if (!kind && start >= begin + offset && end <= begin + offset + text.length) {
      for (const match of text.matchAll(/[\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*/gu)) {
        const lo = offset + match.index;
        const hi = lo + match[0].length;
        if (start < begin + lo || end > begin + hi) continue;
        const before = line.slice(0,lo);
        if (/[\p{L}\p{M}\p{N}_]$/u.test(before) || /[.]\s*$/u.test(before) ||
            !/^[ \t]*\(/u.test(line.slice(hi))) continue;
        name = match[0];
        break;
      }
    }
    if (name) break;
    offset += text.length;
  }
  if (!name) return { state: "not-call" };
  if (identifyOnly) return { state: "call", name };
  if (source.split("\n").some(row => row.length > 2048 && /^[ \t]*دالة[ \t]/u.test(row)))
    return { state: "unavailable" };
  const index = await outlineDocument(source, plan, true);
  if (index.limited || index.truncated) return { state: "unavailable" };
  const matches = index.definitions.filter(item => item.name === name);
  return matches.length === 1 ? { state: "found", target: matches[0] } :
    { state: matches.length ? "ambiguous" : "missing" };
}

// Use the native link plan to limit lexical resolution to reachable source files.
export async function projectDefinition(source, entry, start, end, workspace, plan, link) {
  const call = await localDefinition(source,start,end,plan,true);
  if (call.state !== "call") return call;
  const documents = new Map(workspace);
  documents.set(entry,source);
  let linked;
  try { linked = await link(source,documents,entry); }
  catch { return {state:"link-invalid"}; }
  const rows = linked.source.split("\n");
  const matches = [];
  let offset = 0;
  for (const {file,count} of linked.sourceSpans) {
    const original = documents.get(file) ?? rows.slice(offset,offset+count).join("\n");
    offset += count;
    if (original.split("\n").some(row => row.length > 2048 && /^[ \t]*دالة[ \t]/u.test(row)))
      return {state:"unavailable"};
    const index = await outlineDocument(original,plan,true);
    if (index.limited || index.truncated) return {state:"unavailable"};
    for (const item of index.definitions)
      if (item.name === call.name) matches.push({...item,file});
    if (matches.length > 1) return {state:"ambiguous"};
  }
  if (!matches.length) return {state:"missing"};
  const target = matches[0];
  return documents.has(target.file) ? {state:"found",target} : {state:"definition-builtin"};
}

// Report direct import navigation only when the caret is in the first quoted span.
// The native workspace core decides whether it is a valid import and resolves it.
export async function localImport(source, entry, start, end, plan) {
  if (typeof source !== "string" || typeof entry !== "string" || !entry || /[\r\n]/u.test(entry) ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start ||
      end > source.length || new TextEncoder().encode(source).length > 32768) return null;
  const begin = start ? source.lastIndexOf("\n",start-1)+1 : 0;
  const split = source.indexOf("\n",start);
  const line = source.slice(begin,split < 0 ? source.length : split);
  const left = line.indexOf('"');
  if (left < 0) return null;
  const right = line.indexOf('"',left+1);
  if (right <= left+1 || start < begin+left+1 || end > begin+right) return null;
  const row = source.slice(0,begin).split("\n").length;
  const result = (await plan(framedFields([entry,String(row),source],"import-location-v1"))).replace(/\n$/u,"");
  if (result === "not-import") return null;
  if (result === "invalid" || result === "builtin") return {state: "import-" + result};
  if (!result.startsWith("import ") || /[\r\n]/u.test(result) || result.length < 8)
    throw new Error("رد غير صالح لمسار الاستيراد.");
  return {state:"import", path:result.slice(7)};
}

export async function highlightDocument(source, plan, cache = new Map()) {
  if (typeof source !== "string" || source.length > 256 * 1024) return [];
  const lines = source.split("\n");
  const completed = new Map(), pendingLines = [];
  let units = 0;
  async function flush() {
    if (!pendingLines.length) return;
    const tokens = await colorBatch(pendingLines, plan);
    for (let i = 0; i < pendingLines.length; i++) {
      const { line } = pendingLines[i], parts = tokens[i];
      completed.set(line, parts);
      if (line.length <= 2048) {
        if (cache.size >= 512) cache.delete(cache.keys().next().value);
        cache.set(line, parts);
      }
    }
    pendingLines.length = 0;
    units = 0;
  }
  const queued = new Set();
  for (const line of lines) {
    if (!line || queued.has(line)) continue;
    const cached = cache.get(line);
    if (cached) { completed.set(line, cached); continue; }
    const chars = Array.from(line);
    if (chars.length > 131072) { completed.set(line, [["", line]]); continue; }
    if (pendingLines.length >= 64 || units + line.length > 32768) await flush();
    pendingLines.push({ line, chars });
    queued.add(line);
    units += line.length;
  }
  await flush();
  const all = [];
  for (let i = 0; i < lines.length; i++) {
    if (i) all.push(["", "\n"]);
    for (const part of completed.get(lines[i]) ?? []) all.push(part);
  }
  return all;
}
