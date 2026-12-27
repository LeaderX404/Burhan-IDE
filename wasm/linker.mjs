// Browser boundary: frame inputs for the Burhan planner and assemble its plan.
// Source-provided paths never become URLs; only these built-ins can be fetched.
const catalogs = new WeakMap();
async function builtinCatalog(plan) {
  if (!catalogs.has(plan)) {
    const rows = (await plan("library-catalog-v1")).split("\n");
    if (!rows.length || rows.length > 32) throw new Error("سجل المكتبات غير صالح.");
    const catalog = new Map();
    const files = new Set();
    for (const row of rows) {
      const match = /^([\p{L}\p{M}]+) ([a-z][a-z0-9-]*\.burhan)$/u.exec(row);
      if (!match || catalog.has(match[1]) || files.has(match[2])) throw new Error("سجل المكتبات غير صالح.");
      catalog.set(match[1], match[2]);
      files.add(match[2]);
    }
    catalogs.set(plan, catalog);
  }
  return catalogs.get(plan);
}
const bytes = new TextEncoder();

export async function linkProgram(source, load, workspace = new Map(), entry = "", plan) {
  const files = [[entry, source], ...[...workspace].filter(([name]) => name !== entry)].map(
    ([name, text]) => ({ name, lines: text.split(/\r?\n/u) }));
  if (files.length > 128 || files.some(f => typeof f.name !== "string" || /[\r\n]/u.test(f.name))) {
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
  const output = [], sourceSpans = [];
  let size = 0;
  function emit(file, lines, blanks = new Set()) {
    sourceSpans.push({ file, count: lines.length });
    for (const [i, line] of lines.entries()) {
      const row = i + 1;
      const text = blanks.has(row) ? "" : line;
      size += bytes.encode(text).length + (output.length ? 1 : 0);
      if (size > 196607) throw new Error("المصدر بعد الربط أطول من الحد.");
      output.push(text);
    }
  }
  for (const step of steps) {
    const [kind, key, ...args] = step.trimEnd().split(" ");
    if (emitted.has(kind + key)) throw new Error("خطة ربط غير صالحة من نواة برهان.");
    emitted.add(kind + key);
    if (kind === "B" && args.length === 1 && (await builtinCatalog(plan)).get(key) === args[0]) {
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
  return {
    source: output.join("\n"),
    sourceSpans,
    addedLines: output.length - files[0].lines.length,
    // Keep the older map available to callers without allocating it in the IDE.
    get sourceMap() {
      return sourceSpans.flatMap(({ file, count }) =>
        Array.from({ length: count }, (_, i) => ({ file, row: i + 1 })));
    },
  };
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}
function diagnosticRequest(command, text, sourceSpans) {
  const fields = [text, ...sourceSpans.flatMap(({ file, count }) => [file, String(count)])];
  let marker = "@burhan-diagnostic-field@";
  while (fields.some(field => field.includes(marker))) marker += "@";
  return command + "\n" + marker + "\n" + fields.join("\n" + marker + "\n");
}
export async function sourceError(error, sourceSpans, plan) {
  const text = errorText(error);
  if (!sourceSpans.length || text.length > 64 * 1024) return text;
  try {
    return await plan(diagnosticRequest("diagnostic-v1", text, sourceSpans));
  } catch {
    // Never hide the compiler's original message if the diagnostic adapter fails.
    return text;
  }
}
export async function sourceDiagnostic(error, sourceSpans, plan) {
  const text = errorText(error);
  if (!sourceSpans.length || text.length > 64 * 1024) return { text };
  try {
    const output = await plan(diagnosticRequest("diagnostic-location-v1", text, sourceSpans));
    const response = /^(\d{1,12})\n([^\r\n]*)\n/u.exec(output);
    if (response) {
      const result = { text: output.slice(response[0].length) };
      if (Number(response[1]) > 0) result.location = { file: response[2], line: Number(response[1]) };
      return result;
    }
  } catch {}
  return { text };
}
