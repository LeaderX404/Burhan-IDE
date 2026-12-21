import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { readFile } from "node:fs/promises";
import { readProject } from "../web/core.mjs";
import { linkProgram, sourceError } from "../wasm/linker.mjs";
import { packTransport } from "../wasm/transport.mjs";
import { runModule } from "../wasm/runtime.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const load = name => read("web/" + name);
const compiler = await WebAssembly.compile(await readFile(new URL("../compiler.wasm", import.meta.url)));
const compile = async linked => packTransport(await runModule(compiler, linked.source));

test("links workspace modules and culls duplicate dependencies before compiling", async () => {
  const files = new Map([
    ["أول.burhan", 'استورد "مشترك.burhan"\nدالة أول()\n    أرجع مشترك()\nنهاية'],
    ["ثان.burhan", 'استورد "مشترك.burhan"\nدالة ثان()\n    أرجع مشترك()\nنهاية'],
    ["مشترك.burhan", 'دالة مشترك()\n    أرجع 21\nنهاية'],
  ]);
  const linked = await linkProgram('استورد "أول.burhan"\nاستورد "ثان.burhan"\nاطبع_سطر أول() + ثان()', load, files, "main.burhan");
  assert.equal((await runModule(await compile(linked), "")).trim(), "42");
  assert.equal(linked.source.match(/دالة مشترك/gu).length, 1);
});

test("handles circular, missing and nonlocal imports without fetching", async () => {
  const denyLoad = () => assert.fail("unexpected fetch");
  const files = new Map([["آخر.burhan", 'استورد "main.burhan"']]);
  await assert.rejects(linkProgram('استورد "آخر.burhan"', denyLoad, files, "main.burhan"), /آخر\.burhan، السطر 1.*دورة/);
  for (const target of ["../other.burhan", "missing.burhan", "https://example.invalid/mod.burhan"]) {
    await assert.rejects(linkProgram(`استورد "${target}"`, denyLoad), /لا توجد وحدة محلية/);
  }
});

test("maps compiler errors to the originating workspace file", async () => {
  const linked = await linkProgram('استورد "خلل.burhan"\nاطبع_سطر 7', load, new Map([["خلل.burhan", "اجعل ="]]), "main.burhan");
  await assert.rejects(compile(linked), error => /خلل\.burhan، السطر 1/.test(sourceError(error, linked.sourceMap)));
});

test("builds and runs unmodified Marsum in WASM", async () => {
  const linked = await linkProgram(await read("examples/marsum-demo.burhan"), load);
  assert.match(await runModule(await compile(linked), ""), /ليلى/);
});

test("current na7w dialogue requests confirmation and returns result", async () => {
  const linked = await linkProgram(await read("examples/na7w.burhan"), load);
  const dialog = await compile(linked);
  const call = async (action, state, text) => JSON.parse(await runModule(dialog, ["@burhan-dialog-v1", action, state, text].join("\n")));
  const prompt = await call("command", "", "احسب 3 + 5");
  assert.equal(prompt.kind, "confirm");
  const result = await call("reply", prompt.state, "نعم");
  assert.match(result.output, /8/);
  assert.ok(result.explicit);
});

test("project data is versioned, bounded, and excludes inputs", () => {
  const f = { name: "main.burhan", source: "اطبع_سطر 1", mode: "app", input: "لا يُنقل" };
  const p = { format: "burhan-ide-project", version: 1, current: f.name, files: [f] };
  const { input, ...expected } = f;
  assert.deepEqual(readProject(JSON.stringify(p)), { current: f.name, files: [expected] });
  for (const invalid of [
    { ...p, version: 2 }, { ...p, current: "absent.burhan" }, { ...p, files: [f, f] },
    { ...p, files: [{ ...f, name: "../main.burhan" }] },
    { ...p, files: [{ ...f, source: "س".repeat(16385) }] },
  ]) assert.throws(() => readProject(JSON.stringify(invalid)));
});

test("pinned sovereign compiler and matching adapter compile and run a project", { timeout: 60000 }, async () => {
  const { runBrowser } = await import("../wasm/sovereign/browser.mjs");
  const seed = await readFile(new URL("../wasm/sovereign/seed1.wasm", import.meta.url));
  const linked = await linkProgram(await read("examples/marsum-demo.burhan"), load);
  const build = await runBrowser(seed, {
    args: ["entry.burhan", "-o", "program.wasm"],
    files: new Map([["entry.burhan", linked.source]]),
  });
  assert.equal(build.status, 0);
  const program = build.files.get("program.wasm");
  const compiled = await WebAssembly.compile(program);
  assert.deepEqual(WebAssembly.Module.imports(compiled), [
    { module: "burhan", name: "syscall", kind: "function" },
  ]);
  const result = await runBrowser(program);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /ليلى/);
});

test("generated standalone worker keeps both compiler engines local", async () => {
  const html = await read("web/Burhan-Editor.html");
  const workerLiteral = html.match(/^const workerCode = (".*");$/mu)?.[1];
  assert.ok(workerLiteral);
  const worker = JSON.parse(workerLiteral);
  assert.doesNotMatch(worker, /\b(?:import\.meta|fetch\s*\()/u);
  assert.match(worker, /function loadSovereign/);
  assert.match(worker, /function runBrowser/);
});

test("offline worker handles check-only and sovereign execution from its bundled payload", {timeout: 60000}, async () => {
  const html = await read("web/Burhan-Editor.html");
  const code = JSON.parse(html.match(/^const workerCode = (".*");$/mu)[1]);
  const messages = [];
  const self = { postMessage: m => messages.push(m) };
  runInNewContext(code, { self, TextEncoder, TextDecoder, Uint8Array, WebAssembly, atob });
  await self.onmessage({data: { type: "init" }});
  assert.equal(messages.pop().kind, "ready");
  const data = { type: "run", name: "main.burhan", files: [], input: "", source: 'اطبع_سطر 42' };
  await self.onmessage({ data: { ...data, mode: "check" } });
  assert.match(messages.pop().text, /دون تشغيلها/);
  await self.onmessage({ data: { ...data, mode: "app", backend: "sovereign" } });
  const result = messages.pop();
  assert.equal(result.kind, "output", result.text);
  assert.equal(result.text.trim(), "42");
});
