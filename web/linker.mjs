// Only built-in and explicitly supplied workspace source is linked here.
// No source-provided name is ever used as a filesystem path or fetch URL.
import { isWorkspacePath, resolveWorkspacePath } from "./paths.mjs";
const catalog = new Map([
  ["نصوص", ["text.burhan"]],
  ["جداول", ["csv.burhan"]],
  ["مال", ["money.burhan", "نصوص"]],
  ["منطق", ["istidlal.burhan"]],
  ["مرسوم", ["marsum.burhan"]],
]);
const version = "0.1.0";
const bytes = new TextEncoder();

export async function linkProgram(source, load, workspace = new Map(), entry = "") {
  const active = new Set();
  const seen = new Set();
  const output = [];
  const sourceMap = [];
  let size = 0;
  function emit(file, lines) {
    for (const [i, line] of lines.entries()) {
      size += bytes.encode(line).length + (output.length ? 1 : 0);
      if (size > 196607) throw new Error("المصدر بعد الربط أطول من الحد.");
      output.push(line);
      sourceMap.push({ file, row: i + 1 });
    }
  }
  async function visit(key, from, row, body) {
    if (active.has(key)) throw new Error(`${from ? from + "، " : ""}السطر ${row} — دورة استيراد.`);
    if (seen.has(key)) return;
    active.add(key);
    await body();
    active.delete(key);
    seen.add(key);
  }
  async function builtin(name, versionWanted, from, row) {
    const location = `${from ? from + "، " : ""}السطر ${row}`;
    const item = catalog.get(name);
    if (!item) throw new Error(`${location} — وحدة مكتبة غير معروفة «${name}».`);
    if (versionWanted !== undefined && versionWanted !== version) {
      throw new Error(`${location} — نسخة المكتبة «${versionWanted}» لا تطابق «${version}».`);
    }
    await visit("builtin:" + name, from, row, async () => {
      for (const dependency of item.slice(1)) await builtin(dependency, undefined, from, row);
      emit("برهان/" + name, (await load(item[0])).trimEnd().split(/\r?\n/u));
    });
  }
  async function file(text, name) {
    const lines = [];
    let header = true;
    for (const [i, line] of text.split(/\r?\n/u).entries()) {
      const stripped = line.trim();
      if (/^استورد(?:\s|$)/u.test(stripped)) {
        const where = `${name ? name + "، " : ""}السطر ${i + 1}`;
        const match = /^استورد\s+"([^"]+)"\s*(?:#.*)?$/u.exec(stripped);
        if (!header || !match) throw new Error(`${where} — ضع الاستيراد في بداية الملف.`);
        const target = match[1];
        const lib = /^برهان(?:@([^"/]+))?\/([^"/]+)$/u.exec(target);
        if (lib) {
          await builtin(lib[2], lib[1], name, i + 1);
        } else {
          const resolved = resolveWorkspacePath(name, target);
          if (!resolved || !isWorkspacePath(resolved) || (resolved !== entry && !workspace.has(resolved))) {
            throw new Error(`${where} — لا توجد وحدة محلية باسم «${target}».`);
          }
          await visit("local:" + resolved, name, i + 1,
            () => file(resolved === entry ? source : workspace.get(resolved), resolved));
        }
        lines.push("");
      } else {
        if (stripped && !stripped.startsWith("#")) header = false;
        lines.push(line);
      }
    }
    emit(name, lines);
  }
  await visit("local:" + entry, entry, 1, () => file(source, entry));
  return { source: output.join("\n"), sourceMap, addedLines: output.length - source.split(/\r?\n/u).length };
}

export function sourceError(error, sourceMap = []) {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^السطر (\d+)/u, (prefix, row) => {
    if (typeof sourceMap === "number") return Number(row) > sourceMap ? `السطر ${Number(row) - sourceMap}` : `المكتبة، السطر ${row}`;
    const item = sourceMap[Number(row) - 1];
    return item ? `${item.file ? item.file + "، " : ""}السطر ${item.row}` : prefix;
  });
}
