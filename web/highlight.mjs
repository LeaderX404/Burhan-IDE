// Host adapter: supply browser Unicode properties and apply scalar offsets.
const decimal = /^[0-9٠-٩۰-۹]$/u;
const first = /^[\p{L}\p{M}_]$/u;
const numeric = /^\p{N}$/u;
const valid = /^(comment|string|number|keyword|operator) (\d+) (\d+)$/u;
export async function highlightDocument(source, plan, cache = new Map()) {
  if (typeof source !== "string" || source.length > 256 * 1024) return [];
  const all = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (i) all.push(["", "\n"]);
    const line = lines[i];
    if (!line) continue;
    let parts = cache.get(line);
    if (!parts) {
      parts = [];
      const chars = Array.from(line);
      if (chars.length > 131072) {
        all.push(["", line]);
        continue;
      }
      const mask = chars.map(ch => decimal.test(ch) ? "D" : first.test(ch) ? "L" : numeric.test(ch) ? "N" : ".").join("");
      const ranges = await plan(["highlight-v1", mask, line].join("\n"));
      let cursor = 0;
      for (const range of ranges.split("\n").filter(Boolean)) {
        const match = valid.exec(range);
        if (!match) throw new Error("رد غير صالح من ملوّن برهان.");
        const lo = Number(match[2]), hi = Number(match[3]);
        if (lo < cursor || hi <= lo || hi > chars.length) throw new Error("نطاق تلوين غير صالح.");
        if (lo > cursor) parts.push(["", chars.slice(cursor, lo).join("")]);
        parts.push([match[1], chars.slice(lo, hi).join("")]);
        cursor = hi;
      }
      if (cursor < chars.length) parts.push(["", chars.slice(cursor).join("")]);
      // Cache common unchanged lines; do not pin multi-megabyte token arrays.
      if (line.length <= 2048) {
        if (cache.size >= 512) cache.delete(cache.keys().next().value);
        cache.set(line, parts);
      }
    }
    for (const part of parts) all.push(part);
  }
  return all;
}
