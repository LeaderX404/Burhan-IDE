// Node supplies files and the pinned bootstrap; Burhan performs the splice.
import { readFile } from "node:fs/promises";
import { runModule } from "./runtime.mjs";
import { packTransport } from "./transport.mjs";

let modulePromise;
async function buildCore() {
  const [design, renderer, seed] = await Promise.all([
    readFile(new URL("../src/ui-design.burhan", import.meta.url), "utf8"),
    readFile(new URL("../src/bundle.burhan", import.meta.url), "utf8"),
    readFile(new URL("../compiler.wasm", import.meta.url)),
  ]);
  return WebAssembly.compile(packTransport(await runModule(seed, design + "\n" + renderer)));
}

export async function spliceBundle(operation, source, start, end = "", replacement = "") {
  const fields = [operation, source, start, end, replacement];
  // Files may contain delimiter-like text. Use a separator absent from all fields.
  // Newlines on both ends prevent accidental adjacent field-prefix matches.
  let symbol = "@burhan-bundle-field@";
  while (fields.some(field => field.includes(symbol))) symbol += "@";
  const separator = "\n" + symbol + "\n";
  modulePromise ??= buildCore();
  const reply = await runModule(await modulePromise, symbol + "\n" + fields.join(separator));
  const stop = reply.indexOf("\n");
  const status = reply.slice(0, stop);
  if (status === "ok") return reply.slice(stop + 1);
  if (status === "order") throw new Error("Reversed source anchors.");
  if (status === "start" || status === "end") {
    throw new Error("Expected exactly one source anchor: " + (status === "start" && operation !== "ui" ? start : end));
  }
  throw new Error("Invalid response from the Burhan bundle core.");
}
