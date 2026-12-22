// Compile the editor's Burhan core with the pinned sovereign bootstrap.
import {readFile, writeFile} from "node:fs/promises";
import {runBrowser} from "./sovereign/browser.mjs";
const pieces = await Promise.all(["highlight", "suite-report", "file-names", "diagnostics", "tabs", "ide-core"].map(name =>
  readFile(new URL("../src/" + name + ".burhan", import.meta.url), "utf8")));
const source = pieces.join("\n");
const seed = await readFile(new URL("./sovereign/seed1.wasm", import.meta.url));
const compiled = await runBrowser(seed, {
  args: ["entry.burhan", "-o", "ide-core.wasm"],
  files: new Map([["entry.burhan", source]]),
});
const output = compiled.files.get("ide-core.wasm");
if (compiled.status !== 0 || !output?.length) throw new Error(compiled.stderr || "Core build failed");
const payload = Buffer.from(output);
const module = await WebAssembly.compile(payload);
if (!WebAssembly.Module.imports(module).some(item => item.module === "burhan" && item.name === "syscall") ||
    WebAssembly.Module.imports(module).some(item => item.module !== "burhan" || item.name !== "syscall")) {
  throw new Error("Unexpected IDE core ABI");
}
const target = new URL("./ide-core.wasm", import.meta.url);
if (process.argv.includes("--check")) {
  if (!(await readFile(target)).equals(payload)) throw new Error("Stale ide-core.wasm");
} else await writeFile(target, payload);
