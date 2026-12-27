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

test("actual CLI locks v1 and transitive v2 restore byte-exact upstream output", async () => {
  for (const [name, packages] of [
    ["v1", ["أساس@1.0.0", "تحية@1.0.0"]],
    ["v2", ["أساس@1.0.0", "تحية@1.1.0", "مساعد@1.0.0"]],
  ]) {
    const fixture = new URL("./fixtures/hazm-0.2.1/", import.meta.url);
    const lock = await readFile(new URL(name + ".قفل", fixture), "utf8");
    const expected = await readFile(new URL(name + ".برهان", fixture));
    const lines = (await runEditorCore(core, lock)).split("\n");
    assert.equal(lines[0], String(packages.length));
    assert.deepEqual(lines.slice(1, packages.length+1), packages);
    assert.deepEqual(Buffer.from(lines[packages.length+1], "hex"), expected);
  }
});

test("CLI lock above the historical 32 KiB limit retains all restored bytes", async () => {
  const {createHash} = await import("node:crypto");
  const lock = await readFile(new URL("./fixtures/hazm-0.2.1/كبير.قفل", import.meta.url), "utf8");
  const lines = (await runEditorCore(core, lock)).split("\n");
  assert.equal(lines[0], "3");
  const bytes = Buffer.from(lines[4], "hex");
  assert.equal(bytes.length, 36188);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "220dedf0c3add3f51996dc367ee01f8096117aa56c118904c828ae5fb20bd3dc");
});
