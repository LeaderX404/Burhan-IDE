// One-based displayed line/Unicode scalar column, converted to UTF-16 for the browser.
export function resolveLineInput(source, value) {
  const digits = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
  const query = value.trim().replace(/[٠-٩۰-۹]/gu, ch => String(digits.indexOf(ch) % 10));
  const matched = /^:?(\d{1,7})(?::(\d{1,7}))?$/u.exec(query);
  if (!matched) return null;
  const line = Number(matched[1]), column = Number(matched[2] ?? 1);
  if (line < 1 || column < 1) return null;
  let start = 0;
  for (let i = 1; i < line; i++) {
    const split = source.indexOf("\n", start);
    if (split < 0) return null;
    start = split + 1;
  }
  const split = source.indexOf("\n", start);
  const chars = Array.from(source.slice(start,split < 0 ? source.length : split).replace(/\r$/u,""));
  if (column > chars.length + 1) return null;
  return {line, column, offset:start + chars.slice(0,column-1).join("").length};
}
