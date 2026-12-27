// Compile the editor and its notebook with the pinned sovereign bootstrap.
import {readFile, writeFile} from "node:fs/promises";
import {runBrowser, runEditorCore} from "./sovereign/browser.mjs";
import {linkProgram} from "./linker.mjs";

const checking = process.argv.includes("--check");
const local = path => new URL(path, import.meta.url);
const pieces = await Promise.all(["تمييز", "تقرير-الاختبارات", "أسماء-الملفات", "تشخيص", "تبويبات", "فهرس-المكتبات", "معاينة-واسم", "بحث-المشروع", "تنقل-الأسطر", "نواة"].map(name =>
  readFile(local("../مصادر/" + name + ".برهان"), "utf8")));
const seed = await readFile(local("./sovereign/seed1.wasm"));
const canonical = JSON.parse(await readFile(local("../مصادر/خريطة-الأصول.json"),"utf8"));
function libraryPath(name) {
  const path = canonical["مكتبة"][name];
  if (!Object.hasOwn(canonical["مكتبة"],name) || !/^مكتبة\/[\p{Script=Arabic}\p{M}0-9-]+\.برهان$/u.test(path)) throw new Error("Invalid canonical library path");
  return "../" + path;
}

async function compileApplication(source, name, dependencies = []) {
  const compiled = await runBrowser(seed, {
    args: ["entry.burhan", "-o", name],
    files: new Map([["entry.burhan", source], ...dependencies]),
  });
  const output = compiled.files.get(name);
  if (compiled.status !== 0 || !output?.length) throw new Error(compiled.stderr || name + " build failed");
  const payload = Buffer.from(output);
  const module = await WebAssembly.compile(payload);
  const imports = WebAssembly.Module.imports(module);
  if (imports.length !== 1 || imports[0].module !== "burhan" || imports[0].name !== "syscall") {
    throw new Error("Unexpected ABI: " + name);
  }
  return { payload, module, name };
}
async function emit({payload,name}) {
  const target = local("./" + name);
  if (checking) {
    if (!(await readFile(target)).equals(payload)) throw new Error("Stale " + name);
  } else await writeFile(target, payload);
}

const core = await compileApplication(pieces.join("\n"), "ide-core.wasm");
const dialogue = await readFile(local("../أمثلة/نحو.برهان"), "utf8");
const linked = await linkProgram(dialogue, name => readFile(local(libraryPath(name)), "utf8"), new Map(), "",
  request => runEditorCore(core.module, request));
const notebook = await compileApplication(linked.source, "ide-notebook.wasm");
await emit(core);
await emit(notebook);

// Use the same pinned sovereign seed for the pure Nasaq core, not the Linux CLI.
const nasaqSource = await readFile(local("../مصادر/مورّدات/نسق/نسق.برهان"), "utf8");
const nasaqFlow = await readFile(local("../مصادر/مورّدات/نسق/تدفق.برهان"), "utf8");
await emit(await compileApplication(nasaqSource, "ide-nasaq.wasm", [["تدفق.برهان", nasaqFlow]]));

// Build the read-only lock reader separately from Hazm's Linux CLI.
const hazmCore = await readFile(local("../مصادر/مورّدات/حزم/مراجعة-القفل.برهان"), "utf8");
const hazmEntry = await readFile(local("../مصادر/مراجعة-حزم.برهان"), "utf8");
await emit(await compileApplication(hazmCore + "\n" + hazmEntry, "ide-hazm.wasm"));
