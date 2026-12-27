// Node supplies files and the pinned bootstrap; Burhan performs the splice.
import { readFile } from "node:fs/promises";
import { runBrowser, runEditorCore } from "./sovereign/browser.mjs";

let modulePromise;
async function buildCore() {
  const [design, styles, document, install, libraries, renderer, seed] = await Promise.all([
    readFile(new URL("../مصادر/تصميم-الواجهة.برهان", import.meta.url), "utf8"),
    readFile(new URL("../مصادر/أنماط-الواجهة.برهان", import.meta.url), "utf8"),
    readFile(new URL("../مصادر/وثيقة-الواجهة.برهان", import.meta.url), "utf8"),
    readFile(new URL("../مصادر/تثبيت-الواجهة.برهان", import.meta.url), "utf8"),
    readFile(new URL("../مصادر/فهرس-المكتبات.برهان", import.meta.url), "utf8"),
    readFile(new URL("../مصادر/حزمة.برهان", import.meta.url), "utf8"),
    readFile(new URL("./sovereign/seed1.wasm", import.meta.url)),
  ]);
  const compiled = await runBrowser(seed, {
    args: ["entry.burhan", "-o", "bundle-core.wasm"],
    files: new Map([["entry.burhan", [design, styles, document, install, libraries, renderer].join("\n")]]),
  });
  const bytes = compiled.files.get("bundle-core.wasm");
  if (compiled.status !== 0 || !bytes?.length) throw new Error(compiled.stderr || "Bundle core build failed");
  const module = await WebAssembly.compile(bytes);
  const host = WebAssembly.Module.imports(module);
  if (host.length !== 1 || host[0].module !== "burhan" || host[0].name !== "syscall") {
    throw new Error("Unexpected bundle core ABI");
  }
  return module;
}

export async function spliceBundle(operation, source, start, end = "", replacement = "") {
  const fields = [operation, source, start, end, replacement];
  // Files may contain delimiter-like text. Use a separator absent from all fields.
  // Newlines on both ends prevent accidental adjacent field-prefix matches.
  let symbol = "@burhan-bundle-field@";
  while (fields.some(field => field.includes(symbol))) symbol += "@";
  const separator = "\n" + symbol + "\n";
  modulePromise ??= buildCore();
  const reply = await runEditorCore(await modulePromise, symbol + "\n" + fields.join(separator));
  const stop = reply.indexOf("\n");
  const status = reply.slice(0, stop);
  if (status === "ok") return reply.slice(stop + 1);
  if (status === "order") throw new Error("Reversed source anchors.");
  if (status === "start" || status === "end") {
    throw new Error("Expected exactly one source anchor: " + (status === "start" && operation !== "ui" ? start : end));
  }
  throw new Error("Invalid response from the Burhan bundle core.");
}
