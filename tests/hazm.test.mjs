import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runEditorCore } from "../wasm/sovereign/browser.mjs";

const wasm = await readFile(new URL("../wasm/ide-hazm.wasm", import.meta.url));
const core = await WebAssembly.compile(wasm);
const hex = text => Buffer.from(text).toString("hex");
const support = 'دالة تحية()\n    أرجع "أهلًا 😀"\nنهاية';
const app = 'اطبع_سطر تحية()';
const supportRow = "دعم@1.0.0  " + hex(support);
const appRow = "مرحبا@2.0.0 " + hex("دعم@1.0.0\n") + " " + hex(app);
const lock = version => ["BURHAN-PACKAGES-" + version, hex("مرحبا@2.0.0\n"), supportRow, appRow, ""].join("\n");

test("native Hazm review reports ordered dependencies and byte-exact source for both lock versions", async () => {
  for (const version of [1, 2]) {
    const [count, first, second, packed] = (await runEditorCore(core, lock(version))).split("\n");
    assert.deepEqual([count, first, second], ["2","دعم@1.0.0","مرحبا@2.0.0"]);
    assert.equal(Buffer.from(packed,"hex").toString("utf8"),
      "# دعم@1.0.0\n" + support + "\n# مرحبا@2.0.0\n" + app + "\n");
  }
  assert.deepEqual(WebAssembly.Module.imports(core), [{ module: "burhan", name: "syscall", kind: "function" }]);
});

test("native Hazm review rejects damaged sources, changed versions, bad order and imports in package source", async () => {
  const good = lock(2);
  const cases = [
    good.replace(hex(support), "c0af"),
    good.replace(supportRow, supportRow.replace("1.0.0", "2.0.0")),
    good.replace(supportRow+"\n"+appRow, appRow+"\n"+supportRow),
    good.replace(hex(app), hex('استورد "خارج.burhan"')),
    good.trimEnd(),
  ];
  for (const bad of cases) await assert.rejects(runEditorCore(core, bad));
});

test("bundled worker restores data only and embeds the exact Hazm MIT notice", async () => {
  const { runInNewContext } = await import("node:vm");
  const html = await readFile(new URL("../web/Burhan-Editor.html", import.meta.url), "utf8");
  const license = await readFile(new URL("../licenses/Hazm-MIT.txt", import.meta.url), "utf8");
  assert.ok(html.includes("<!-- حَزْم (Hazm)\n" + license + "-->"));
  const code = JSON.parse(html.match(/^const workerCode = (".*");$/mu)[1]);
  const messages = [];
  const binaries = [];
  const self = { postMessage: (message,buffers) => messages.push({message,buffers}) };
  runInNewContext(code, { self, TextEncoder, TextDecoder, Uint8Array, WebAssembly, Blob, Response, DecompressionStream, atob(value) {
    binaries.push(value);
    return atob(value);
  } });
  for (const version of [1,2]) {
    await self.onmessage({data:{type:"hazm-review",lock:lock(version)}});
    const {message,buffers}=messages.pop();
    assert.equal(message.kind, "hazm-review", message.text);
    assert.deepEqual([...message.packages],["دعم@1.0.0","مرحبا@2.0.0"]);
    assert.equal(message.source, "# دعم@1.0.0\n"+support+"\n# مرحبا@2.0.0\n"+app+"\n");
    assert.equal(buffers[0],message.bytes.buffer);
  }
  await self.onmessage({data:{type:"hazm-review",lock:"س".repeat(262145)}});
  assert.equal(messages.pop().message.kind,"error");
  assert.equal(binaries.length,1);
  assert.deepEqual(gunzipSync(Buffer.from(binaries[0],"base64")), wasm);
});
