import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { linkProgram } from "../web/linker.mjs";
import { packTransport } from "../web/transport.mjs";
import { runModule } from "../web/runtime.mjs";
import { runEditorCore } from "../wasm/sovereign/browser.mjs";

const asset = name => new URL("../web/" + name, import.meta.url);
const seed = await readFile(asset("compiler.wasm"));
const compiler = await WebAssembly.compile(seed);
const source = name => readFile(asset(name), "utf8");
const core = await WebAssembly.compile(await readFile(asset("ide-core.wasm")));
async function run(code, input = "") {
  const linked = await linkProgram(code, source, new Map(), "", request => runEditorCore(core, request));
  return runModule(packTransport(await runModule(compiler, linked.source)), input);
}

test("standalone file is deterministic and contains exactly the pinned native compiler", async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/build-file.mjs", import.meta.url)), "--check"]);
  const manifest = await readFile(new URL("../SHA256SUMS", import.meta.url), "utf8");
  const pinned = createHash("sha256").update(seed).digest("hex");
  const rows = manifest.trimEnd().split("\n").map(row => row.split("  "));
  assert.deepEqual(rows.map(row => row[1]), ["compiler.wasm", "web/compiler.wasm",
    "wasm/sovereign/seed1.wasm", "web/sovereign-seed.wasm", "wasm/ide-core.wasm",
    "web/ide-core.wasm", "wasm/ide-notebook.wasm", "web/ide-notebook.wasm", "wasm/ide-nasaq.wasm", "web/ide-nasaq.wasm"]);
  assert.equal(rows[0][0], pinned);
  assert.equal(rows[1][0], pinned);
  for (const [hash, path] of rows) {
    assert.equal(createHash("sha256").update(await readFile(new URL("../" + path, import.meta.url))).digest("hex"), hash, path);
  }
  assert.deepEqual(await readFile(new URL("../compiler.wasm", import.meta.url)), seed);
  assert(WebAssembly.validate(seed));
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const embedded = /const embeddedWasm = \\?"([A-Za-z0-9+/=]+)\\?"/u.exec(html);
  assert(embedded, "portable compiler should be embedded");
  assert.deepEqual(Buffer.from(embedded[1], "base64"), seed);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|import\.meta|serviceWorker/u);
  assert.deepEqual(WebAssembly.Module.imports(compiler), [{module: "burhan", name: "svc", kind: "function"}]);
});

test("IDE examples run through the vendored native compiler, including imports", async () => {
  for (const [filename, input, expected] of [
    ["qiyas.burhan", "كل إنسان فان\nسقراط إنسان", /النتيجة: سقراط فان/u],
    ["arud.burhan", "أَلَا أَيُّهَا اللَّيْلُ الطَّوِيلُ أَلَا انْجَلِي | بِصُبْحٍ وَمَا الْإِصْبَاحُ مِنْكَ بِأَمْثَلِ", /البحر: الطويل/u],
    ["muadalat.burhan", "2س + 3 = 7", /الحل: س = 2/u],
  ]) assert.match(await run(await source(filename), input), expected, filename);
  const generated = await run(await source("na7w.burhan"), "اضرب 6 في 7");
  assert.equal(generated, "اجعل النتيجة = 6 * 7\nاطبع النتيجة\n");
  assert.equal(await run(generated), "42");
  await assert.rejects(run(await source("daftar.burhan"), 'أضف "تجربة"\nاحفظ\n'), /BFS/u);
  await assert.rejects(run('استورد "برهان/../نص"\n'), error => error.message === "السطر 1 — لا توجد وحدة محلية باسم «برهان/../نص».");
});
