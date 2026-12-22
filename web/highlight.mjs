// Host adapter: supply browser Unicode properties and apply scalar offsets.
const decimal = /^[0-9٠-٩۰-۹]$/u;
const first = /^[\p{L}\p{M}_]$/u;
const numeric = /^\p{N}$/u;
const valid = /^(comment|string|number|keyword|operator) (\d+) (\d+)$/u;
const section = /^L (\d+)$/u;

async function colorBatch(lines, plan) {
  const fields = lines.flatMap(({ line, chars }) => [
    chars.map(ch => decimal.test(ch) ? "D" : first.test(ch) ? "L" : numeric.test(ch) ? "N" : ".").join(""),
    line,
  ]);
  let marker = "@burhan-highlight-field@";
  while (fields.some(field => field.includes(marker))) marker += "@";
  const reply = await plan("highlight-batch-v1\n" + marker + "\n" + fields.join("\n" + marker + "\n"));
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
