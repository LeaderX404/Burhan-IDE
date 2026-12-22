// The native core searches source. This adapter validates spans and translates into DOM offsets.
export async function searchDocuments(query, documents, plan) {
  const size = text => new TextEncoder().encode(text).length;
  if (typeof query !== "string" || !query || Array.from(query).length > 128 || /[\0\r\n]/u.test(query) ||
      !Array.isArray(documents) || documents.length > 24 || documents.some(text =>
        typeof text !== "string" || size(text) > 32768))
    throw new Error("البحث يدعم 24 ملفًا، حتى 32 كيلوبايت للملف، و128 محرفًا لعبارة من سطر واحد.");
  const matches = [];
  for (let file = 0; file < documents.length; file++) {
    const source = documents[file];
    const reply = await plan("search-v1\n" + query + "\n" + source);
    if (!reply) continue;
    const lines = source.split("\n");
    const offsets = [0];
    for (const line of lines) offsets.push(offsets.at(-1) + line.length + 1);
    let previousLine = 0;
    let previousEnd = 0;
    for (const row of reply.trimEnd().split("\n")) {
      const parsed = /^(\d+) (\d+) (\d+)$/u.exec(row);
      if (!parsed) throw new Error("نتيجة بحث غير صالحة.");
      const [line, start, end] = parsed.slice(1).map(Number);
      const text = lines[line - 1];
      if (text === undefined || line < previousLine || (line === previousLine && start < previousEnd) || start >= end)
        throw new Error("ترتيب نتيجة البحث غير صالح.");
      const chars = Array.from(text);
      if (end > chars.length || chars.slice(start, end).join("") !== query)
        throw new Error("موضع البحث لا يطابق النص.");
      if (matches.length === 100) return { matches, truncated: true };
      const prefix = chars.slice(0,start).join("");
      const lo = offsets[line-1] + prefix.length;
      matches.push({ file, line, column: start + 1, start: lo, end: lo + query.length,
        before: (start > 36 ? "…" : "") + chars.slice(Math.max(0,start-36), start).join(""),
        after: chars.slice(end,end+36).join("") + (end+36 < chars.length ? "…" : "") });
      previousLine = line;
      previousEnd = end;
    }
  }
  return { matches, truncated: false };
}
