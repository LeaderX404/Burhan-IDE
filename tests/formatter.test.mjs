import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runEditorCore } from "../wasm/sovereign/browser.mjs";

const core = await WebAssembly.compile(await readFile(new URL("../wasm/ide-nasaq.wasm", import.meta.url)));
const format = source => runEditorCore(core, "f\n" + source);
const lint = source => runEditorCore(core, "l\n" + source);

test("bundled Nasaq preserves CRLF, string content, and the final newline", async () => {
  const source = 'إن 2 > 1\r\nاطبع_سطر "نص = عربي 😀"  \r\nنهاية\r\n';
  const expected = 'إن 2 > 1\r\n    اطبع_سطر "نص = عربي 😀"\r\nنهاية\r\n';
  assert.equal(await format(source), expected);
  assert.equal(await format(expected), expected);
  assert.equal(await format('اجعل س= 2'), 'اجعل س = 2');
});

test("bundled Nasaq reports lexical lint without changing or executing the source", async () => {
  const source = 'إن 2 > 1\nاجعل س= 2  \nاطبع_سطر "هذا ليس ناتج التدقيق"\nنهاية\n';
  const report = await lint(source);
  for (const rule of ["NSQ001", "NSQ002", "NSQ004"]) assert.ok(report.includes(rule), report);
  assert.doesNotMatch(report, /هذا ليس ناتج التدقيق/);
  assert.equal(await lint(await format(source)), "");
});

test("standalone worker runs only Nasaq's lexical path and includes its exact license", async () => {
  const { runInNewContext } = await import("node:vm");
  const page = await readFile(new URL("../web/Burhan-Editor.html", import.meta.url), "utf8");
  const license = await readFile(new URL("../licenses/Nasaq-MIT.txt", import.meta.url), "utf8");
  assert.ok(page.includes("<!-- نَسَق (Nasaq)\n" + license + "-->"));
  const code = JSON.parse(page.match(/^const workerCode = (".*");$/mu)[1]);
  const messages = [];
  const binaries = [];
  const self = { postMessage: message => messages.push(message) };
  runInNewContext(code, { self, TextEncoder, TextDecoder, Uint8Array, WebAssembly, Blob, Response, DecompressionStream, atob(value) {
    binaries.push(value);
    return atob(value);
  } });
  const source = "اجعل س= 2  ";
  await self.onmessage({ data: { type: "nasaq", action: "l", source } });
  assert.equal(messages.at(-1).kind, "nasaq");
  assert.match(messages.at(-1).text, /NSQ001/u);
  await self.onmessage({ data: { type: "nasaq", action: "f", source } });
  assert.equal(messages.at(-1).text, "اجعل س = 2");
  assert.equal(binaries.length, 1);
  const bundled = await readFile(new URL("../wasm/ide-nasaq.wasm", import.meta.url));
  assert.deepEqual(gunzipSync(Buffer.from(binaries[0], "base64")), bundled);
  for (const [action, payload] of [["s", source], ["l", "س".repeat(16385)]]) {
    await self.onmessage({ data: { type: "nasaq", action, source: payload } });
    assert.equal(messages.at(-1).kind, "error");
  }
  assert.equal(binaries.length, 1);
});
