// Reproduce the no-install HTML from the actual HTTP IDE assets. No dependencies.
import { readFile, writeFile } from "node:fs/promises";
const url = name => new URL("../web/" + name, import.meta.url);
const text = name => readFile(url(name), "utf8");
const examples = ["qiyas", "arud", "muadalat", "daftar", "na7w"];
const libraries = ["text", "istidlal", "csv", "money"];
const fromRoot = name => new URL("../" + name, import.meta.url);
const checking = process.argv.includes("--check");
// Keep the HTTP root flat for static hosting and caching, while the root
// compiler, examples, standard libraries and wasm/ modules are canonical.
const mirrors = [
  ["compiler.wasm", "compiler.wasm"],
  ...["runtime.mjs", "transport.mjs", "linker.mjs"].map(name => [name, "wasm/" + name]),
  ...examples.map(name => [name + ".burhan", "examples/" + name + ".burhan"]),
  ...libraries.map(name => [name + ".burhan", "stdlib/" + name + ".burhan"]),
];
for (const [name, path] of mirrors) {
  const canonical = await readFile(fromRoot(path));
  if (checking) {
    if (!canonical.equals(await readFile(url(name)))) throw new Error("Stale HTTP mirror: " + name);
  } else {
    await writeFile(url(name), canonical);
  }
}
const load = names => Promise.all(names.map(async name => [name, await text(name + ".burhan")]));
const data = Object.fromEntries((await load([...libraries, "na7w"])).map(([name, value]) => [name + ".burhan", value]));
const embeddedExamples = Object.fromEntries(await load(examples));
const wasm = (await readFile(url("compiler.wasm"))).toString("base64");
const json = value => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
const slashClose = (s, tag) => s.replace(new RegExp("</" + tag, "gi"), m => "<\\/" + m.slice(2));

function anchor(s, original) {
  const pos = s.indexOf(original);
  if (pos < 0 || pos !== s.lastIndexOf(original)) {
    throw new Error("Expected exactly one source anchor: " + original);
  }
  return pos;
}
function replace(s, original, replacement) {
  const i = anchor(s, original);
  return s.slice(0, i) + replacement + s.slice(i + original.length);
}
function replaceBlock(s, start, end, replacement) {
  const lo = anchor(s, start), hi = anchor(s, end) + end.length;
  if (hi <= lo) throw new Error("Reversed source anchors.");
  return s.slice(0, lo) + replacement + s.slice(hi);
}
async function inlineModule(path, exports) {
  let body = await text(path);
  const declarations = [...body.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m => m[1]);
  if (declarations.slice().sort().join(",") !== exports.slice().sort().join(",")) {
    throw new Error("Unexpected module export list: " + path);
  }
  body = body.replace(/^export /gm, "");
  if (/^\s*(?:import|export)\s/m.test(body)) throw new Error("Unexpected module dependency: " + path);
  return "(() => {\n" + body + "\nreturn { " + exports.join(", ") + " };\n})()";
}

let runner = await text("runner.mjs");
for (const [name, exports] of [["linker", ["linkProgram", "sourceError"]], ["transport", ["packTransport"]], ["runtime", ["runModule"]]]) {
  runner = replace(runner, 'import { ' + exports.join(", ") + ' } from "./' + name + '.mjs";',
    "const { " + exports.join(", ") + " } = " + await inlineModule(name + ".mjs", exports) + ";");
}
runner = replace(runner, "let compiler;",
  "const libraryData = " + json(data) + ";\nconst embeddedWasm = " + json(wasm) + ";\nlet compiler;");
runner = replaceBlock(runner, "    const response = await fetch(new URL(name, import.meta.url));",
  "    modules.set(name, await response.text());",
  '    if (!Object.hasOwn(libraryData, name)) throw new Error("وحدة مكتبة غير مضمّنة.");\n' +
  '    modules.set(name, libraryData[name]);');
runner = replaceBlock(runner, '      const response = await fetch(new URL("./compiler.wasm", import.meta.url));',
  "      compiler = await WebAssembly.compile(await response.arrayBuffer());",
  "      compiler = await WebAssembly.compile(Uint8Array.from(atob(embeddedWasm), x => x.charCodeAt(0)));");

let ide = await text("ide.mjs");
ide = replace(ide, 'import { lex, maxSourceBytes, shareDecode, shareEncode } from "./core.mjs";',
  "const { lex, maxSourceBytes, shareDecode, shareEncode } = " +
  await inlineModule("core.mjs", ["lex", "maxSourceBytes", "shareDecode", "shareEncode"]) + ";\n" +
  "const embeddedExamples = " + json(embeddedExamples) + ";\n" +
  "const workerCode = " + json(runner) + ";\n" +
  'const workerURL = URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" }));');
ide = replaceBlock(ide, "    const response = await fetch(new URL(", "    const text = await response.text();",
  "    const text = embeddedExamples[sample];");
ide = replace(ide, 'const compilerURL = new URL("./compiler.wasm", import.meta.url).href;\n', "");
ide = replace(ide, 'const makeWorker = () => new Worker(new URL("./runner.mjs", import.meta.url), { type: "module" });',
  "const makeWorker = () => new Worker(workerURL);");
const offline = anchor(ide, "\nasync function installOffline()");
if (!ide.trimEnd().endsWith("installOffline();")) throw new Error("Unexpected offline adapter.");
ide = ide.slice(0, offline) + '\noffline.textContent = "نسخة محلية مستقلة: لا تحتاج إلى الإنترنت.";\n';
if (/\b(?:import\.meta|fetch\s*\(|serviceWorker)/u.test(ide) || /^\s*import /m.test(ide)) {
  throw new Error("Standalone page pulled in an external loader.");
}

let html = await text("index.html");
html = replace(html, '  <link rel="preload" href="./compiler.wasm" as="fetch" type="application/wasm" crossorigin>\n', "");
html = replace(html, '  <link rel="stylesheet" href="./ide.css">', "  <style>\n" + slashClose(await text("ide.css"), "style") + "  </style>");
html = replace(html, '  <script type="module" src="./ide.mjs"></script>',
  '  <script>\n(() => {\n"use strict";\n' + slashClose(ide, "script") + "\n})();\n  </script>");
const output = new URL("../index.html", import.meta.url);
if (checking) {
  if (html !== await readFile(output, "utf8")) throw new Error("index.html needs regenerating.");
} else {
  await writeFile(output, html);
}
