// Browser boundary: frame inputs for the Burhan planner and assemble its plan.
// Source-provided paths never become URLs; only these built-ins can be fetched.
const builtins = new Map([
  ["نصوص", "text.burhan"], ["جداول", "csv.burhan"], ["مال", "money.burhan"],
  ["منطق", "istidlal.burhan"], ["مرسوم", "marsum.burhan"],
]);
const bytes = new TextEncoder();

export async function linkProgram(source, load, workspace = new Map(), entry = "", plan) {
  const files = [[entry, source], ...[...workspace].filter(([name]) => name !== entry)].map(
    ([name, text]) => ({ name, lines: text.split(/\r?\n/u) }));
  if (files.length > 24 || files.some(f => typeof f.name !== "string" || /[\r\n]/u.test(f.name))) {
    throw new Error("أسماء ملفات المشروع غير صالحة.");
  }
  const packet = ["link-v1", files.length];
  for (const { name, lines } of files) {
    packet.push(name, lines.length);
    for (const line of lines) packet.push(line);
  }
  // Keep the final delimiter so a last empty source line is not mistaken for EOF.
  const reply = await plan(packet.join("\n") + "\n");
  const steps = reply.trimEnd().split("\n");
  if (steps[0].startsWith("E ")) throw new Error(steps[0].slice(2));
  const emitted = new Set();
  const output = [], sourceMap = [];
  let size = 0;
  function emit(file, lines, blanks = new Set()) {
    for (const [i, line] of lines.entries()) {
      const row = i + 1;
      const text = blanks.has(row) ? "" : line;
      size += bytes.encode(text).length + (output.length ? 1 : 0);
      if (size > 196607) throw new Error("المصدر بعد الربط أطول من الحد.");
      output.push(text);
      sourceMap.push({ file, row });
    }
  }
  for (const step of steps) {
    const [kind, key, ...args] = step.trimEnd().split(" ");
    if (emitted.has(kind + key)) throw new Error("خطة ربط غير صالحة من نواة برهان.");
    emitted.add(kind + key);
    if (kind === "B" && args.length === 1 && builtins.get(key) === args[0]) {
      emit("برهان/" + key, (await load(args[0])).trimEnd().split(/\r?\n/u));
    } else if (kind === "F" && /^\d+$/u.test(key) && files[Number(key)]) {
      const file = files[Number(key)];
      const rows = args.map(Number);
      if (rows.some(r => !Number.isInteger(r) || r < 1 || r > file.lines.length)) {
        throw new Error("رقم سطر غير صالح في خطة ربط برهان.");
      }
      emit(file.name, file.lines, new Set(rows));
    } else {
      throw new Error("خطة ربط غير صالحة من نواة برهان.");
    }
  }
  if (!emitted.has("F0")) throw new Error("خطة الربط لا تتضمن ملف الدخول.");
  return { source: output.join("\n"), sourceMap, addedLines: output.length - files[0].lines.length };
}

export function sourceError(error, sourceMap = []) {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^السطر (\d+)/u, (prefix, row) => {
    if (typeof sourceMap === "number") return Number(row) > sourceMap ? `السطر ${Number(row) - sourceMap}` : `المكتبة، السطر ${row}`;
    const item = sourceMap[Number(row) - 1];
    return item ? `${item.file ? item.file + "، " : ""}السطر ${item.row}` : prefix;
  });
}
