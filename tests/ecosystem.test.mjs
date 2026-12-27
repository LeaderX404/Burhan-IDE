import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { readFile } from "node:fs/promises";
import { readProject, readFolder, validWorkspacePath } from "../web/core.mjs";
import { linkProgram as link, sourceError } from "../wasm/linker.mjs";
import { packTransport } from "./reference/transport.mjs";
import { runModule } from "./reference/runtime.mjs";
import { runEditorCore } from "../wasm/sovereign/browser.mjs";
import { spliceBundle } from "../wasm/bundle-core.mjs";

import { outlineDocument, localDefinition, localImport, projectDefinition } from "../web/highlight.mjs";
import { resolveLineInput, rankQuickFiles } from "../web/core.mjs";
import { searchDocuments } from "../web/search.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const load = name => read("web/" + name);
const canonical = JSON.parse(await read("مصادر/خريطة-الأصول.json"));
const compiler = await WebAssembly.compile(await readFile(new URL("./reference/compiler.wasm", import.meta.url)));
const compile = async linked => packTransport(await runModule(compiler, linked.source));
const core = await WebAssembly.compile(await readFile(new URL("../wasm/ide-core.wasm", import.meta.url)));
const planWorkspace = input => runEditorCore(core, input);
const linkProgram = (source, loader, files, entry) => link(source, loader, files, entry, input => runEditorCore(core, input));

test("local call navigation selects a unique native definition and ignores strings and comments", async () => {
  const name = "دالّة٢";
  const def = "دالة " + name + "()\n أرجع ٤٢\nنهاية\n";
  const prefix = '# قمر 🌙\r\n' + def;
  const check = async (suffix, state, duplicate = "") => {
    const source = prefix + duplicate + suffix;
    const start = source.lastIndexOf(name);
    const result = await localDefinition(source,start,start+name.length,planWorkspace);
    assert.equal(result.state,state,suffix);
    if (state === "found") {
      assert.equal(result.target.start,prefix.indexOf(name));
      assert.equal(source.slice(result.target.start,result.target.end),name);
    }
  };
  await check("اطبع_سطر " + name + " ()","found");
  await check("اطبع_سطر \"" + name + "()\"","not-call");
  await check("# " + name + "()","not-call");
  await check("مثال." + name + "()","not-call");
  await check("اطبع_سطر 5" + name + "()","not-call");
  await check("دالة " + name + "()","not-call");
  await check(name + "()","ambiguous",def);
  const missing = "مستوردة()";
  assert.deepEqual(await localDefinition(missing,0,0,planWorkspace),{state:"missing"});
  assert.deepEqual(await localDefinition(" ".repeat(32769),0,0,planWorkspace),{state:"unavailable"});
});

test("project call navigation follows native transitive imports, excludes unrelated files and selects Unicode ranges", async () => {
  const entry = "src/main.burhan";
  const source = 'استورد "../outer.burhan"\nاطبع_سطر قيمة()';
  const def = "# 🌙\r\nدالة قيمة()\r\n أرجع 42\r\nنهاية";
  const files = new Map([["outer.burhan",'استورد "inner.burhan"'],["inner.burhan",def],["unrelated.burhan",def]]);
  const start = source.lastIndexOf("قيمة");
  const jump = (docs,body=source) => projectDefinition(body,entry,body.lastIndexOf("قيمة"),body.lastIndexOf("قيمة")+4,docs,planWorkspace,
    (text,workspace,name) => linkProgram(text,load,workspace,name));
  const answer = await jump(files);
  assert.deepEqual(answer,{state:"found",target:{file:"inner.burhan",name:"قيمة",line:2,start:def.indexOf("قيمة"),end:def.indexOf("قيمة")+4}});
  assert.equal(def.slice(answer.target.start,answer.target.end),"قيمة");
  assert.deepEqual(await jump(new Map([...files,["outer.burhan",files.get("outer.burhan")+"\n"+def]])),{state:"ambiguous"});
  assert.deepEqual(await jump(new Map([["outer.burhan",'استورد "missing.burhan"']])),{state:"link-invalid"});
  assert.deepEqual(await jump(new Map([["outer.burhan",'استورد "inner.burhan"'],["inner.burhan",'استورد "outer.burhan"']])),{state:"link-invalid"});
  assert.deepEqual(await jump(files,source.replace('اطبع_سطر قيمة()','اطبع_سطر "قيمة()"')),{state:"not-call"});
  assert.deepEqual(await jump(new Map([["outer.burhan","# لا تعريف"]]),source),{state:"missing"});
});
test("each editor exposes accessible previous and next problem controls with shortcuts", async () => {
  for (const path of ["web/index.html", "web/Burhan-Editor.html", "Burhan-Editor.html", "index.html"]) {
    const page = await read(path);
    assert.match(page, /<button id="problem-previous" type="button" aria-keyshortcuts="Shift\+F8" disabled>/u, path);
    assert.match(page, /<button id="problem-next" type="button" aria-keyshortcuts="F8" disabled>/u, path);
  }
});

test("import navigation uses native header and relative-path rules without loading dependencies", async () => {
  const entry = "مصدر/رئيسي.burhan";
  async function jump(prefix,literal,suffix = "") {
    const source = prefix + '"' + literal + '"' + suffix;
    const start = prefix.length+1;
    return localImport(source,entry,start,start+literal.length,planWorkspace);
  }
  assert.deepEqual(await jump('# 🌙\r\n\tاستورد ', "../وحدات/نص.burhan"," # تعليق"),
    {state:"import",path:"وحدات/نص.burhan"});
  assert.deepEqual(await jump('استورد "./أول.burhan"\nاستورد ', "./ثان.burhan"),
    {state:"import",path:"مصدر/ثان.burhan"});
  assert.deepEqual(await jump("استورد ", "برهان/نصوص"),{state:"import-builtin"});
  for (const path of ["/root.burhan","../../خارج.burhan","https://example.invalid/a.burhan","./bad.txt"])
    assert.deepEqual(await jump("استورد ",path),{state:"import-invalid"},path);
  assert.deepEqual(await jump("اطبع_سطر ١\nاستورد ","./أول.burhan"),{state:"import-invalid"});
  assert.deepEqual(await jump("استورد ","./أول.burhan"," زائد"),{state:"import-invalid"});
  assert.equal(await jump("# استورد ","./أول.burhan"),null);
  assert.equal(await jump("اطبع_سطر ","./أول.burhan"),null);
});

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
  const failure = await compile(linked).then(() => undefined, error => error);
  assert.ok(failure);
  assert.match(await sourceError(failure, linked.sourceSpans, planWorkspace), /خلل\.burhan، السطر 1/u);
});

test("native diagnostics map compact spans without rewriting unrelated errors", async () => {
  const spans = [{ file:"برهان/مال", count:8 },{ file:"جزء/خلل.burhan", count:4 },{ file:"", count:5 }];
  assert.equal(await sourceError("السطر 10، العمود 7 — تعذرت القراءة", spans, planWorkspace),
    "جزء/خلل.burhan، السطر 2، العمود 7 — تعذرت القراءة");
  assert.equal(await sourceError("السطر 13", spans, planWorkspace), "السطر 1");
  assert.equal(await sourceError("السطر 1", spans, planWorkspace), "برهان/مال، السطر 1");
  assert.equal(await sourceError("السطر 90", spans, planWorkspace), "السطر 90");
  assert.equal(await sourceError("مخرجات\nالسطر 10", spans, planWorkspace), "مخرجات\nالسطر 10");
  assert.equal(await sourceError("السطر 10", spans, () => { throw new Error("not available"); }), "السطر 10");
});
test("native diagnostics return an exact jump target separately from preserved display text", async () => {
  const delim = "@diagnostic-test@";
  const request = text => planWorkspace("diagnostic-location-v1\n" + delim + "\n" +
    [text,"برهان/مال","8","جزء/خلل.burhan","4","main.burhan","5"].join("\n"+delim+"\n"));
  assert.equal(await request("السطر 10، العمود 7، خطأ\nتفصيل"),
    "2\nجزء/خلل.burhan\nجزء/خلل.burhan، السطر 2، العمود 7، خطأ\nتفصيل");
  assert.equal(await request("السطر 13"), "1\nmain.burhan\nmain.burhan، السطر 1");
  assert.equal(await request("السطر 90"), "0\n\nالسطر 90");
  assert.equal(await request("مخرجات\nالسطر 10"), "0\n\nمخرجات\nالسطر 10");
});
test("builds and runs unmodified Marsum in WASM", async () => {
  const linked = await linkProgram(await read("أمثلة/مثال-مرسوم.برهان"), load);
  assert.match(await runModule(await compile(linked), ""), /ليلى/);
});

test("precompiled sovereign notebook preserves the established dialogue protocol", async () => {
  const linked = await linkProgram(await read("أمثلة/نحو.برهان"), load);
  const stable = await compile(linked);
  const sovereign = await WebAssembly.compile(await readFile(new URL("../wasm/ide-notebook.wasm", import.meta.url)));
  assert.deepEqual(WebAssembly.Module.imports(sovereign), [
    { module: "burhan", name: "syscall", kind: "function" },
  ]);
  let state = "";
  const actions = [["command", "احسب 3 + 5", "confirm"], ["reply", "نعم", "done"],
    ["command", "احسب ٢ + ٣", "confirm"], ["reply", "لا", "idle"],
    ["reset", "", "idle"], ["command", "اختبار غير معروف", "repair"]];
  for (const [action,text,kind] of actions) {
    const input = ["@burhan-dialog-v1", action, state, text].join("\n");
    const actual = JSON.parse(await runEditorCore(sovereign, input));
    assert.deepEqual(actual, JSON.parse(await runModule(stable, input)));
    assert.equal(actual.kind, kind);
    if (kind === "done") {
      assert.match(actual.output, /8/);
      assert.ok(actual.explicit);
    }
    state = actual.state;
  }
});

test("project data is versioned, bounded, and excludes inputs", async () => {
  const f = { name: "main.burhan", source: "اطبع_سطر 1", mode: "app", input: "لا يُنقل" };
  const p = { format: "burhan-ide-project", version: 1, current: f.name, files: [f] };
  const { input, ...expected } = f;
  assert.deepEqual(await readProject(JSON.stringify(p), planWorkspace), { current: f.name, files: [expected] });
  for (const invalid of [
    { ...p, version: 2 }, { ...p, current: "absent.burhan" }, { ...p, files: [f, f] },
    { ...p, files: [{ ...f, name: "../main.burhan" }] },
    { ...p, files: [{ ...f, source: "س".repeat(32769) }] },
  ]) await assert.rejects(readProject(JSON.stringify(invalid), planWorkspace));
});

test("four shipped programs keep exact output across the two Burhan engines", { timeout: 60000 }, async () => {
  const { runBrowser } = await import("../wasm/sovereign/browser.mjs");
  const sovereign = await readFile(new URL("../wasm/sovereign/seed1.wasm", import.meta.url));
  const cases = [
    ["qiyas", "كل إنسان فان\nسقراط إنسان"],
    ["arud", "أَلَا أَيُّهَا اللَّيْلُ الطَّوِيلُ أَلَا انْجَلِي | بِصُبْحٍ وَمَا الْإِصْبَاحُ مِنْكَ بِأَمْثَلِ"],
    ["muadalat", "2س + 3 = 7"],
    ["marsum-demo", ""],
  ];
  for (const [id, input] of cases) {
    const linked = await linkProgram(await read(canonical["أمثلة"][id + ".burhan"]), load, new Map(), id + ".burhan");
    const baseline = await runModule(await compile(linked), input);
    const built = await runBrowser(sovereign, {
      args: ["entry.burhan", "-o", "program.wasm"],
      files: new Map([["entry.burhan", linked.source]]),
    });
    assert.equal(built.status, 0, id + ": " + built.stderr);
    const program = built.files.get("program.wasm");
    assert.ok(program?.length, id + ": no program returned");
    const candidate = await runBrowser(program, { input });
    assert.equal(candidate.status, 0, id + ": " + candidate.stderr);
    assert.equal(candidate.stdout, baseline, id);
  }
});

test("pinned sovereign compiler and matching adapter compile and run a project", { timeout: 60000 }, async () => {
  const { runBrowser } = await import("../wasm/sovereign/browser.mjs");
  const seed = await readFile(new URL("../wasm/sovereign/seed1.wasm", import.meta.url));
  const linked = await linkProgram(await read("أمثلة/مثال-مرسوم.برهان"), load);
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

test("generated standalone worker contains only the sovereign engine and no legacy runtime", async () => {
  const html = await read("web/Burhan-Editor.html");
  const workerLiteral = html.match(/^const workerCode = (".*");$/mu)?.[1];
  assert.ok(workerLiteral);
  assert.equal((html.match(/^const embeddedCoreWasm = ".+";$/gmu) ?? []).length,1);
  const worker = JSON.parse(workerLiteral);
  assert.doesNotMatch(worker, /\b(?:import\.meta|fetch\s*\()/u);
  assert.match(worker, /function loadSovereign/);
  assert.match(worker, /function runBrowser/);
  assert.doesNotMatch(worker, /function loadStable|function runModule|embeddedWasm|packTransport/u);
});

test("offline worker checks, runs, and exports WASM from its bundled payload", {timeout: 60000}, async () => {
  const html = await read("web/Burhan-Editor.html");
  const code = JSON.parse(html.match(/^const workerCode = (".*");$/mu)[1]);
  const embeddedCoreWasm = JSON.parse(html.match(/^const embeddedCoreWasm = (".*");$/mu)[1]);
  const messages = [];
  let transfer;
  const self = { postMessage: (message, buffers) => { messages.push(message); transfer = buffers; } };
  runInNewContext(code, { embeddedCoreWasm, self, TextEncoder, TextDecoder, Uint8Array, WebAssembly, atob, Blob, Response, DecompressionStream });
  await self.onmessage({data: { type: "dialog", action: "command", state: "", text: "احسب 3 + 5" }});
  const standaloneDialog = messages.pop();
  assert.equal(standaloneDialog.kind, "dialog", standaloneDialog.text);
  assert.equal(standaloneDialog.result.kind, "confirm");
  await self.onmessage({data: { type: "init" }});
  assert.equal(messages.pop().kind, "ready");
  const data = { type: "run", name: "main.burhan", files: [], input: "", source: 'اطبع_سطر 42' };
  await self.onmessage({ data: { ...data, mode: "check" } });
  assert.match(messages.pop().text, /دون تشغيلها/);
  await self.onmessage({ data: { ...data, mode: "app", backend: "legacy" } });
  const retired = messages.pop();
  assert.equal(retired.kind, "error");
  assert.match(retired.text, /المترجم القديم غير مضمّن/u);
  await self.onmessage({ data: { ...data, mode: "app", backend: "sovereign" } });
  const result = messages.pop();
  assert.equal(result.kind, "output", result.text);
  assert.equal(result.text.trim(), "42");
  for (const [backend, abi] of [["sovereign", "syscall"]]) {
    await self.onmessage({ data: { ...data, mode: "asm", backend } });
    const exported = messages.pop();
    assert.equal(exported.kind, "output", exported.text);
    assert.equal(transfer.length, 1);
    assert.equal(transfer[0], exported.wasm.buffer);
    const compiled = await WebAssembly.compile(exported.wasm);
    assert.ok(WebAssembly.Module.imports(compiled).some(x => x.module === "burhan" && x.name === abi));
    const hex = Array.from(exported.wasm.subarray(0, 256), (b, i) =>
      (i > 0 && i % 16 === 0 ? "\n" : "") + b.toString(16).padStart(2, "0")).join(" ");
    assert.equal(exported.text, `WebAssembly · ${exported.wasm.length} بايت · burhan.${abi}\n${hex}`);
  }
});

test("standalone execution worker can reuse a compiled native editor core", async () => {
  const html = await read("web/Burhan-Editor.html");
  const code = JSON.parse(html.match(/^const workerCode = (".*");$/mu)[1]);
  const core = await WebAssembly.compile(await readFile(new URL("../wasm/ide-core.wasm", import.meta.url)));
  const messages = [];
  const self = { postMessage: message => messages.push(message) };
  // Invalid embedded bytes make an accidental fallback fail the test.
  runInNewContext(code, { embeddedCoreWasm: "", self, TextEncoder, TextDecoder, Uint8Array, WebAssembly, atob, Blob, Response, DecompressionStream });
  await self.onmessage({ data: { type: "init", core } });
  assert.equal(messages.pop().kind, "ready");
  await self.onmessage({ data: { type: "plan-tests", names: ["main.burhan", "test.burhan"] } });
  const plan = messages.pop();
  assert.equal(plan.kind, "test-plan");
  assert.deepEqual([...plan.names], ["test.burhan"]);
});

test("standalone workers attach source locations only to compilation errors", {timeout: 30000}, async () => {
  const html = await read("web/Burhan-Editor.html");
  const code = JSON.parse(html.match(/^const workerCode = (".*");$/mu)[1]);
  const embeddedCoreWasm = JSON.parse(html.match(/^const embeddedCoreWasm = (".*");$/mu)[1]);
  const messages = [];
  const self = { postMessage: message => messages.push(message) };
  runInNewContext(code, { embeddedCoreWasm, self, TextEncoder, TextDecoder, Uint8Array, WebAssembly, atob, Blob, Response, DecompressionStream });
  await self.onmessage({data: {type: "init"}});
  assert.equal(messages.pop().kind, "ready");
  const name = "مسار/وحدة.burhan";
  for (const backend of ["sovereign"]) {
    const data = { type: "run", backend, name: "main.burhan", input: "", mode: "check",
      source: 'استورد "' + name + '"', files: [[name, "# أول\nاجعل ="]] };
    await self.onmessage({data});
    const issue = messages.pop();
    assert.equal(issue.kind, "error");
    assert.match(issue.text, /مسار\/وحدة\.burhan، السطر 2/u);
    assert.equal(issue.location.file, name);
    assert.equal(issue.location.line, 2);
    await self.onmessage({data:{ ...data, test: true, mode: "app" }});
    const testIssue = messages.pop();
    assert.equal(testIssue.kind, "test-result");
    assert.equal(testIssue.status, "failed");
    assert.match(testIssue.text, /مسار\/وحدة\.burhan، السطر 2/u);
    assert.equal(testIssue.location.file, name);
    assert.equal(testIssue.location.line, 2);
    await self.onmessage({data:{ ...data, mode: "app", source: 'اطبع_سطر "السطر 1"', files: [] }});
    const ordinary = messages.pop();
    assert.equal(ordinary.kind, "output");
    assert.equal(ordinary.text.trim(), "السطر 1");
    assert.equal(ordinary.location, undefined);
    await self.onmessage({data:{ ...data, mode: "app", source: 'ارفض("السطر 1")', files: [] }});
    const runtime = messages.pop();
    assert.equal(runtime.kind, "error");
    assert.equal(runtime.location, undefined);
  }
});

test("links same-named modules relative to their importing documents", async () => {
  const workspace = new Map([
    ["تطبيق/ملف.burhan", 'استورد "./اعتماديات/وحدة.burhan"\nاستورد "../مشترك/وحدة.burhan"\nاطبع_سطر أ() + ب()'],
    ["تطبيق/اعتماديات/وحدة.burhan", "دالة أ()\n    أرجع 19\nنهاية"],
    ["مشترك/وحدة.burhan", "دالة ب()\n    أرجع 23\nنهاية"],
  ]);
  const main = "تطبيق/ملف.burhan";
  const linked = await linkProgram(workspace.get(main), load, workspace, main);
  assert.equal((await runModule(await compile(linked), "")).trim(), "42");
});

test("rejects imports escaping the workspace and catches nested cycles", async () => {
  const deny = () => assert.fail("unexpected fetch");
  const workspace = new Map([["وحدة.burhan", "اطبع_سطر 7"],
    ["تطبيق/ملف.burhan", 'استورد "../main.burhan"']]);
  for (const target of ["../../وحدة.burhan", "/وحدة.burhan", "https://example.invalid/وحدة.burhan", "أ//وحدة.burhan"]) {
    await assert.rejects(linkProgram(`استورد "${target}"`, deny, workspace, "تطبيق/main.burhan"), /لا توجد وحدة محلية/);
  }
  await assert.rejects(linkProgram('استورد "تطبيق/ملف.burhan"', deny, workspace, "main.burhan"), /دورة استيراد/);
});

test("folder importer and project backup preserve nested source paths", async () => {
  const make = (path, source, size = Buffer.byteLength(source)) => ({
    name: path.split("/").at(-1), webkitRelativePath: path, size,
    arrayBuffer: async () => Uint8Array.from(Buffer.from(source)),
  });
  const main = make("تجربة/main.burhan", 'استورد "اعتماديات/وحدة.burhan"\nاطبع_سطر رقم()');
  const module = make("تجربة/اعتماديات/وحدة.burhan", "دالة رقم()\n    أرجع 7\nنهاية");
  const project = await readFolder([main, module, make("تجربة/README.md", "notes")], planWorkspace);
  assert.equal(project.files.length, 2);
  assert.equal(project.current, "main.burhan");
  const restored = await readProject(JSON.stringify({ format: "burhan-ide-project", version: 1, ...project }), planWorkspace);
  assert.deepEqual(restored, project);
  const sources = new Map(restored.files.map(f => [f.name, f.source]));
  const linked = await linkProgram(sources.get(restored.current), load, sources, restored.current);
  assert.equal((await runModule(await compile(linked), "")).trim(), "7");
  for (const entries of [[module,module], [main,make("other/وحدة.burhan","")],
    [make("تجربة/../وحدة.burhan","")], [make("تجربة/كبير.burhan","",65537)]]) {
    await assert.rejects(readFolder(entries, planWorkspace));
  }
});

test("native workspace policy validates UTF-16 path limits and chooses a folder entry", async () => {
  const allowed = "😀".repeat(56) + "a.burhan";
  const oversized = "😀".repeat(57) + "a.burhan";
  assert.equal(await validWorkspacePath(allowed, planWorkspace), true);
  for (const name of [oversized, "ت/../x.burhan", "ت/.burhan", "ت/ x.burhan", "ت/\u202eس.burhan", "x\ny.burhan"]) {
    assert.equal(await validWorkspacePath(name, planWorkspace), false, name);
  }
  const make = path => ({ name:path.split("/").at(-1), webkitRelativePath:"جذر/" + path, size:0,
    arrayBuffer:async () => new ArrayBuffer(0) });
  const nested = make("a/اختبار.burhan"), root = make("z.burhan");
  assert.equal((await readFolder([nested, root], planWorkspace)).current, "z.burhan");
  assert.equal((await readFolder([nested], planWorkspace)).current, "a/اختبار.burhan");
  assert.equal((await readFolder([nested, root, make("main.burhan")], planWorkspace)).current, "main.burhan");
});
test("native linker checks headers, built-in versions and deduplicates dependencies", async () => {
  const loaded = [];
  const capture = async name => { loaded.push(name); return load(name); };
  const linked = await linkProgram('# رأس\r\nاستورد "برهان@0.1.0/مال" # تعليق "مقتبس"\r\nاستورد "برهان/نصوص"\r\nاطبع_سطر 42', capture, new Map(), "main.burhan");
  assert.equal((await runModule(await compile(linked), "")).trim(), "42");
  assert.deepEqual(loaded, ["text.burhan", "money.burhan"]);
  assert.equal(linked.sourceMap.at(-1).row, 4);
  const deny = () => assert.fail("unexpected fetch");
  await assert.rejects(linkProgram('اطبع_سطر 1\nاستورد "برهان/نصوص"', deny), /السطر 2.*بداية الملف/);
  await assert.rejects(linkProgram('استورد "برهان@9/نصوص"', deny), /لا تطابق/);
  await assert.rejects(linkProgram('استورد "برهان/غير_معروف"', deny), /وحدة مكتبة غير معروفة/);
});

test("built-in linking and packaged library files share one Burhan catalog", async () => {
  const actual = await planWorkspace("library-catalog-v1");
  assert.equal(actual, await spliceBundle("ui", "@libs", "builtin-libraries", "@libs"));
  let registryReads = 0;
  const hostPlan = request => {
    if (request === "library-catalog-v1") registryReads++;
    return planWorkspace(request);
  };
  for (const row of actual.split("\n")) {
    const [alias, filename] = row.split(" ");
    const fetched = [];
    await link('استورد "برهان/' + alias + '"', async name => {
      fetched.push(name);
      return load(name);
    }, new Map(), "main.burhan", hostPlan);
    assert.ok(fetched.includes(filename), alias);
    assert.equal(await read(canonical["مكتبة"][filename]), await load(filename));
  }
  assert.equal(registryReads, 1);
});

test("native WASM preview preserves header, hex columns, and the 256-byte cap", async () => {
  const bytes = Array.from({length:256}, (_, i) => i);
  const render = (backend, size, preview) => planWorkspace(["wasm-preview-v1", backend, size, preview.join(" ")].join("\n"));
  const text = await render("sovereign", 900, bytes);
  const [heading, ...rows] = text.split("\n");
  assert.equal(heading,"WebAssembly · 900 بايت · burhan.syscall");
  assert.equal(rows.length,16);
  assert.equal(rows[0], "00 01 02 03 04 05 06 07 08 09 0a 0b 0c 0d 0e 0f ");
  assert.equal(rows.at(-1), "f0 f1 f2 f3 f4 f5 f6 f7 f8 f9 fa fb fc fd fe ff");
  assert.equal(await render("legacy", 4, [0, 97, 115, 109]), "WebAssembly · 4 بايت · burhan.svc\n00 61 73 6d");
  assert.equal(await render("legacy", 2, [0]), "");
});

test("native outline returns ordered definitions and ignores comments and string literals", async () => {
  const document = ['# دالة تعليق()', 'اطبع "دالة نص() 😀"', '\tدالة ضاعف٢(س: صحيح): صحيح',
    'دالة ٢غير_صالح()', 'دالة بلا_قوس', 'دالة 𐐀_عدد ()', 'دالة ضاعف٢()'].join("\n");
  assert.deepEqual(await outlineDocument(document, planWorkspace), {
    limited: false, truncated: false,
    definitions: [{ line: 3, name: "ضاعف٢" }, { line: 6, name: "𐐀_عدد" }, { line: 7, name: "ضاعف٢" }],
  });
  const many = await outlineDocument(Array.from({length: 110}, (_, i) => "دالة اسم" + i + "()").join("\n"), planWorkspace);
  assert.equal(many.definitions.length,100);
  assert.equal(many.truncated,true);
  assert.deepEqual(many.definitions.at(-1), {line:100,name:"اسم99"});
  assert.deepEqual(await outlineDocument("😀".repeat(8193), () => assert.fail("compiled oversize input")),
    {limited: true, definitions: []});
  await assert.rejects(outlineDocument("دالة اسم()", async () => "0 0 99\n"));
});

test("native project matching preserves literal Unicode, CRLF, and UTF-16 offsets", async () => {
  const docs = ["😀 برهان.+ برهان.+\r\nنهاية","برهان.+","برهانZZ"];
  const result = await searchDocuments("برهان.+",docs,planWorkspace);
  assert.equal(result.truncated,false);
  assert.deepEqual(result.matches.map(hit=>[hit.file,hit.line,hit.column,hit.start,hit.end]),
    [[0,1,3,3,10],[0,1,11,11,18],[1,1,1,0,7]]);
  result.matches.forEach(hit=>assert.equal(docs[hit.file].slice(hit.start,hit.end),"برهان.+"));
  const exact = await searchDocuments("س",["س".repeat(100)],planWorkspace);
  assert.equal(exact.matches.length,100);
  assert.equal(exact.truncated,false);
  const limited = await searchDocuments("س",["س".repeat(100),"سس"],planWorkspace);
  assert.equal(limited.matches.length,100);
  assert.equal(limited.truncated,true);
  assert.deepEqual(await searchDocuments("مفقود",["سطر"],planWorkspace),{matches:[],truncated:false});
  await assert.rejects(searchDocuments("أ",["أ".repeat(32769)],async()=>assert.fail("must not inspect oversized source")));
  await assert.rejects(searchDocuments("أ",["أ"],async()=> "1 0 99\n"));
});

test("native quick line navigation accepts Arabic digits, counts scalars, and rejects out-of-range input",async()=>{
 const source="أ\r\n😀ب\nآخر";
 assert.deepEqual(await resolveLineInput(source,":٢:۲",planWorkspace),{line:2,column:2,offset:5});
 assert.deepEqual(await resolveLineInput(source,"3",planWorkspace),{line:3,column:1,offset:7});
 for (const bad of ["0","4","2:4","abc","2:-1","2:1:1","00000000"]) assert.equal(await resolveLineInput(source,bad,planWorkspace),null,bad);
});
test("native line navigation preserves empty lines, CRLF, trailing newline and delimiter-like text",async()=>{
  const source="😀\r\n\n@burhan-line-field@\n";
  assert.deepEqual(await resolveLineInput(source,"  :١:٢  ",planWorkspace),{line:1,column:2,offset:2});
  assert.deepEqual(await resolveLineInput(source,"2:1",planWorkspace),{line:2,column:1,offset:4});
  assert.deepEqual(await resolveLineInput(source,"4:1",planWorkspace),{line:4,column:1,offset:source.length});
  assert.equal(await resolveLineInput(source,"1:3",planWorkspace),null);
  assert.equal(await resolveLineInput("س".repeat(32769),"1",()=>assert.fail("oversized input reached native core")),null);
  await assert.rejects(resolveLineInput("أ","1",()=> "1 1 99\n"));
});
test("native symbol outline exposes precise DOM spans only on request",async()=>{
 const source="# ن😀x\r\n  دالة 𐐀_برهان٢(س: صحيح)\r\nنهاية";
 const answer=await outlineDocument(source,planWorkspace,true);
 assert.equal(answer.limited,false);
 assert.deepEqual(answer.definitions,[{line:2,name:"𐐀_برهان٢",start:15,end:24}]);
 assert.equal(source.slice(answer.definitions[0].start,answer.definitions[0].end),"𐐀_برهان٢");
});

test("Quick Open ranks exact names before paths and fuzzy matches, preserving file identity", () => {
 const files = ["old/main.burhan/log.burhan", "lib/main.burhan", "main-extra.burhan",
   "main.burhan", "نسخة/مُراجعة.burhan", "tests/مراجعة.burhan", "لـغة/𐐀_مثال.burhan"]
   .map(name => Object.freeze({name}));
 const names = query => rankQuickFiles(files,query).map(x => x.name);
 assert.deepEqual(names("main.burhan").slice(0,3), ["main.burhan","lib/main.burhan","old/main.burhan/log.burhan"]);
 assert.equal(rankQuickFiles(files," LIB\\Main.burhan ")[0],files[1]);
 assert.deepEqual(names("mbr"),["lib/main.burhan","main.burhan","main-extra.burhan"]);
 assert.deepEqual(names("المستحيل"),[]);
 assert.deepEqual(names("مراجعة tests"),["tests/مراجعة.burhan"]);
 assert.deepEqual(rankQuickFiles(files,"مُراجعة.burhan"),[files[4],files[5]]);
 assert.equal(rankQuickFiles(files,"𐐨مث")[0],files[6]);
 assert.deepEqual(rankQuickFiles(files," "),files);
 assert.deepEqual(rankQuickFiles(files,"x".repeat(241)),[]);
});

test("Quick Open prefers a literal path when normalization folds two files together", () => {
 const plain = {name:"بحث.burhan"}, marked = {name:"بَحث.burhan"};
 const upper = {name:"LIB/main.burhan"}, lower = {name:"lib/main.burhan"};
 const files = [plain, marked, upper, lower];
 assert.deepEqual(rankQuickFiles(files,"بَحث.burhan"),[marked,plain]);
 assert.deepEqual(rankQuickFiles(files,"بُحث.BURHAN"),[plain,marked]);
 assert.deepEqual(rankQuickFiles(files,"lib\\main.burhan"),[lower,upper]);
 assert.deepEqual(rankQuickFiles(files,"LiB/main.BURHAN"),[upper,lower]);
});

test("built-in project ships a runnable program and a passing relative-import test", async () => {
 const html = await load("index.html");
 const template = /<template id="starter-files">([\s\S]*?)<\/template>/u.exec(html)?.[1];
 assert.ok(template);
 const staged = [...template.matchAll(/<code data-path="([^"]+)">([\s\S]*?)<\/code>/gu)]
   .map(([,name,source]) => ({name:"بداية-2/" + name, mode:"app",
     source:source.replaceAll("&quot;", '"').replaceAll("&#34;", '"').replaceAll("&lt;","<")
       .replaceAll("&gt;",">").replaceAll("&amp;","&")}));
 const current = "بداية-2/رئيسي.برهان";
 assert.deepEqual(staged.map(f=>f.name),[current,"بداية-2/حساب.برهان","بداية-2/اختبارات/حساب.test.برهان"]);
 const project = await readProject(JSON.stringify({format:"burhan-ide-project",version:1,current,files:staged}),planWorkspace);
 const entries = new Map(project.files.map(file=>[file.name,file.source]));
 for (const [name, expected] of [[current,"10"],[staged[2].name,"نجح: المضاعفة"]]) {
   const linked = await linkProgram(entries.get(name), load, entries, name);
   assert.equal((await runModule(await compile(linked))).trim(),expected);
 }
});

test("mixed Arabic and legacy source projects keep exact path identities in import, backup, navigation and execution", async () => {
  const make = (name, source) => ({name:name.split("/").at(-1),webkitRelativePath:"مشروع/"+name,
    size:Buffer.byteLength(source),arrayBuffer:async()=>Uint8Array.from(Buffer.from(source))});
  const source = 'استورد "وحدات/دَرس.برهان"\nاستورد "وحدات/درس.burhan"\nاطبع_سطر قيمة()+ثانية()';
  const items = [make("رئيسي.برهان",source),make("main.burhan","اطبع_سطر 99"),
    make("وحدات/دَرس.برهان","دالة قيمة()\n أرجع 40\nنهاية"),
    make("وحدات/درس.burhan","دالة ثانية()\n أرجع 2\nنهاية"),
    make("وحدات/درس.برهان","دالة قيمة()\n أرجع 0\nنهاية"),
    make("بيان.نص","not a source")];
  const project = await readFolder(items,planWorkspace);
  assert.equal(project.current,"رئيسي.برهان");
  assert.equal(project.files.length,5);
  const restored = await readProject(JSON.stringify({format:"burhan-ide-project",version:1,...project}),planWorkspace);
  assert.deepEqual(restored,project);
  const files = new Map(restored.files.map(f=>[f.name,f.source]));
  const result = await linkProgram(source,load,files,restored.current);
  assert.equal((await runModule(await compile(result))).trim(),"42");
  let pos = source.indexOf("وحدات/دَرس.برهان");
  assert.deepEqual(await localImport(source,restored.current,pos,pos+1,planWorkspace),{state:"import",path:"وحدات/دَرس.برهان"});
  const legacy = 'استورد "دَرس.برهان"\nاطبع_سطر قيمة()';
  assert.equal((await runModule(await compile(await linkProgram(legacy,load,files,"وحدات/رئيسي.burhan")))).trim(),"40");
  const denied = 'استورد "وحدات/دَرس.burhan"';
  await assert.rejects(linkProgram(denied,load,files,restored.current),/لا توجد وحدة محلية/);
  await assert.rejects(linkProgram('استورد "وحدات/.برهان"',load,files,restored.current),/لا توجد وحدة محلية/);
  const {runBrowser} = await import("../wasm/sovereign/browser.mjs");
  const seed = await readFile(new URL("../wasm/sovereign/seed1.wasm",import.meta.url));
  const build = await runBrowser(seed,{args:["entry.burhan","-o","out.wasm"],files:new Map([["entry.burhan",result.source]])});
  assert.equal(build.status,0,build.stderr);
  const execution = await runBrowser(build.files.get("out.wasm"),{args:[],files:new Map()});
  assert.equal(execution.stdout.trim(),"42");
});
