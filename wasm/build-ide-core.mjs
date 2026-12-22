// Compile the editor's Burhan core with the repository's pinned bootstrap.
import {readFile, writeFile} from "node:fs/promises";
import {runModule} from "./runtime.mjs";
import {packTransport} from "./transport.mjs";
const pieces = await Promise.all(["highlight", "suite-report", "file-names", "diagnostics", "tabs", "ide-core"].map(name =>
  readFile(new URL("../src/" + name + ".burhan", import.meta.url), "utf8")));
const source = pieces.join("\n");
const seed = await readFile(new URL("../compiler.wasm", import.meta.url));
const payload = Buffer.from(packTransport(await runModule(seed, source)));
await WebAssembly.compile(payload);
const target = new URL("./ide-core.wasm", import.meta.url);
if (process.argv.includes("--check")) {
  if (!(await readFile(target)).equals(payload)) throw new Error("Stale ide-core.wasm");
} else await writeFile(target, payload);
