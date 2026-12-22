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
