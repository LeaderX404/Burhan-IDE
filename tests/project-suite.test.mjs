import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { formatSuite } from "../web/suite.mjs";
import { runEditorCore } from "../wasm/sovereign/browser.mjs";
const nativeCore = await WebAssembly.compile(await readFile(new URL("../wasm/ide-core.wasm", import.meta.url)));
const planWorkspace = input => runEditorCore(nativeCore, input);
const call = async (...lines) => (await runEditorCore(nativeCore, lines.join("\n"))).trimEnd().split("\n");

test("Burhan core discovers named tests recursively without treating helpers as tests", async () => {
  const names = ["main.burhan", "اختبار.burhan", "tests/math.test.burhan", "أ/اختبار_جمع.burhan",
    "tests/helper.burhan", "اختبار-حساب.burhan", "test_graph.burhan", "x.test.js"];
  assert.deepEqual(await call("tests-v1", ...names),
    ["test_graph.burhan", "tests/math.test.burhan", "أ/اختبار_جمع.burhan", "اختبار-حساب.burhan", "اختبار.burhan"]);
});

test("Burhan core separates success, failure and unreported output", async () => {
  assert.deepEqual(await call("classify-v1","output","مرحبًا"), ["unreported","0","0"]);
  assert.deepEqual(await call("classify-v1","output","نجح: واحد\r\nنجح: اثنان"), ["passed","2","0"]);
  const text = "نجح: جمع\n" + "س".repeat(4000) + "\nفشل: ناتج غير متوقع";
  assert.deepEqual(await call("classify-v1","output",text), ["failed","1","1"]);
  const [status, , , ...display] = await call("test-report-v1", "output", text);
  const {text:report} = await formatSuite([{status,name:"مثال.burhan",text:display.join("\n")}],1,"",planWorkspace);
  assert.match(report, /اقتُطعت بقية المخرجات/);
  assert.match(report, /فشل: ناتج غير متوقع$/u);
  assert.deepEqual(await call("classify-v1","error","نجح: قبل التوقف"), ["failed","1","0"]);
});
test("Burhan reports bound retained failure details and preserve code point boundaries", async () => {
  const short = await call("test-report-v1", "output", "  نجح: موجز  \r\n");
  assert.deepEqual(short, ["passed", "1", "0", "نجح: موجز"]);
  const long = await call("test-report-v1", "error", "س".repeat(2999) + "😀".repeat(8) +
    "\nFAIL: " + "ب".repeat(1100) + "\nFAIL: ثان");
  assert.deepEqual(long.slice(0, 3), ["failed","0","2"]);
  assert.equal(long[3], "س".repeat(2999) + "😀");
  assert.equal(long[4], "[اقتُطعت بقية المخرجات]");
  assert.equal(long[5].length, 1000);
  assert.equal(long.length, 6);
});
test("native suite report separates failures, timeouts and unknown results with exact notes", async () => {
  const results = [
    { status:"passed", name:"اختبار.burhan", text:"نجح: واحد" },
    { status:"failed", name:"أ/اختبار.burhan", text:"توقف\n@burhan-suite-field@\nنص تشخيص" },
    { status:"unreported", name:"ب/اختبار.burhan", text:"" },
  ];
  const report = await formatSuite(results, 4, "أُوقف تشغيل الاختبارات.", planWorkspace);
  assert.equal(report.failed,true);
  assert.equal(report.text, "الاختبارات: 3/4 · نجح 1 · فشل 1 · بلا نتيجة 1\n\nأُوقف تشغيل الاختبارات.\n\n" +
    "نجح — اختبار.burhan\nنجح: واحد\n\nفشل — أ/اختبار.burhan\nتوقف\n@burhan-suite-field@\nنص تشخيص\n\n" +
    "لم يعلن نتيجة — ب/اختبار.burhan");
  assert.equal((await formatSuite([], 1, "", planWorkspace)).failed,false);
});
test("Burhan core resolves nested imports and rejects escapes and absolute names", async () => {
  assert.deepEqual(await call("resolve-v1","تطبيق/ملف.burhan","../مشترك/وحدة.burhan"), ["مشترك/وحدة.burhan"]);
  for (const target of ["../../خارج.burhan","/ملف.burhan","file:///tmp/ملف.burhan","مجلد//ملف.burhan","مجلد/ ملف.burhan"]) {
    assert.deepEqual(await call("resolve-v1","تطبيق/ملف.burhan",target), [""]);
  }
});

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

async function harness(cases, intercept, policy = planWorkspace) {
  const html = await read("web/Burhan-Editor.html");
  const literal = html.match(/^const workerCode = (".*");$/mu)?.[1];
  assert.ok(literal);
  assert.match(html, /id="test-project"/u);
  const workerCode = JSON.parse(literal);
  const embeddedCoreWasm = JSON.parse(html.match(/^const embeddedCoreWasm = (".*");$/mu)[1]);
  const sharedHelper = html.slice(html.indexOf("let compiledWorkspaceCore;"), html.indexOf("async function loadWorkspaceCore()"));
  assert.match(sharedHelper, /function postWithWorkspaceCore/u);
  const editor = sharedHelper + "compiledWorkspaceCore = nativeCore;\n" +
    html.slice(html.indexOf("const makeWorker = "), html.indexOf("// The notebook relays"));
  const nodes = new Map();
  function get(id) {
    if (!nodes.has(id)) nodes.set(id, {
      disabled: false, hidden: false, value: "", textContent: "", events: new Map(),
      addEventListener(name, fn) { this.events.set(name, fn); },
      children: [], append(child) { child.parent = this; this.children.push(child); },
      replaceChildren() { this.children = []; }, toggleAttribute() {}, removeAttribute() {},
    });
    return nodes.get(id);
  }
  get("backend").value = "sovereign";
  const history = [], timers = new Map(), jobs = [];
  let nextId = 0, numWorkers = 0;
  const track = value => { if (value?.then) jobs.push(value); };
  class Worker {
    constructor() {
      numWorkers++;
      const self = { postMessage: data => { if (!this.closed) track(this.onmessage({ data })); } };
      runInNewContext(workerCode, { embeddedCoreWasm, self, TextEncoder, TextDecoder, WebAssembly, Uint8Array, atob, Blob, Response, DecompressionStream });
      this.handler = self.onmessage;
    }
    postMessage(data) {
      history.push(data);
      if (intercept?.(data)) return;
      jobs.push(Promise.resolve().then(() => {
        if (!this.closed) return this.handler({data});
      }));
    }
    terminate() { this.closed = true; }
  }
  const global = { get, Worker, workerURL: "inline", showConsole() {},
    nativeDiagnostics: null, nativeIsolated: null, nativeApp: null, revisions: new WeakMap(), nextDiagnosticVersion: 0,
    current: "main.burhan", files: cases, searchField: get("project-search-query"), explicitOutput: null, previewOutput: get("preview-output"),
    program: get("program"), input: get("input"), mode: get("mode"), output: get("output"),
    run: get("run"), isolatedButton: get("run-isolated"), cancel: get("cancel"), engine: get("engine"),
    document: { createElement() { return { children: [], addEventListener() {},
      append(...children) { children.forEach(child => { child.parent = this; }); this.children.push(...children); },
      remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
    }; } },
    maxSourceBytes: 32768, formatSuite, planWorkspace: policy, nativeCore, TextEncoder,
    setTimeout(fn) { const id = ++nextId; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  runInNewContext(editor,global);
  return {
    get, history, workers: () => numWorkers, click: id => track(get(id).events.get("click")()),
    async flush() { while (jobs.length) await jobs.shift(); },
    expire() { assert.equal(timers.size, 1); track([...timers.values()][0]()); },
  };
}
const file = (name,source,input="") => ({name,source,input,mode:"app"});

test("standalone project button runs mixed tests, maps imported diagnostics, and continues", async () => {
  const f = await harness([
    file("main.burhan",'اطبع_سطر "لا يُشغّل"'),
    file("ت/اختبار_أ.burhan",'استورد "تابع.burhan"\nاطبع_سطر اقرأ()', "نجح: قرأ مدخلاته"),
    file("ت/اختبار_ب.burhan",'استورد "خلل.burhan"'),
    file("ت/اختبار_ج.burhan",'اطبع_سطر "فشل: مثال"'),
    file("ت/اختبار_د.burhan",'اطبع_سطر "بلا إشارة"'),
    file("ت/تابع.burhan","# وحدة سليمة"),
    file("ت/خلل.burhan","# عنوان\nاجعل ="),
  ]);
  f.click("test-project");
  assert.equal(f.get("run").disabled,true);
  await f.flush();
  const log = f.get("output").textContent;
  assert.match(log,/4\/4 · نجح 1 · فشل 2 · بلا نتيجة 1/);
  assert.match(log,/ت\/خلل\.burhan، السطر 2/);
  const links = f.get("suite-diagnostic-jumps");
  assert.equal(links.hidden, false);
  assert.equal(f.get("problems-count").textContent,"1");
  const problem=f.get("problems-list").children[0].children[0];
  assert.match(problem.children[0].textContent,/ت\/خلل\.burhan، السطر 2/u);
  assert.deepEqual(links.children.map(button => button.textContent), ["انتقل إلى ت/خلل.burhan، السطر 2"]);
  assert.match(log,/نجح: قرأ مدخلاته/);
  assert.match(log,/فشل: مثال/);
  assert.doesNotMatch(log,/لا يُشغّل/);
  assert.equal(f.get("run").disabled,false);
  assert.equal(f.workers(),1);
});

test("timed-out test restarts the worker; cancel leaves partial results", async () => {
  const f = await harness([
    file("a.test.burhan",'اطبع_سطر "نجح: لا يُشغّل"'),
    file("b.test.burhan",'اطبع_سطر "نجح: تم"'),
    file("c.test.burhan",'اطبع_سطر "نجح: لا يُشغّل"'),
  ], data => ["a.test.burhan","c.test.burhan"].includes(data.name));
  f.click("test-project");
  await f.flush();
  f.expire();
  await f.flush();
  assert.equal(f.workers(),2);
  f.click("cancel");
  await f.flush();
  assert.match(f.get("output").textContent,/2\/3 · نجح 1 · فشل 1/);
  assert.match(f.get("output").textContent,/أُوقف تشغيل الاختبارات/);
  assert.equal(f.get("test-project").disabled,false);
});

test("no test files never runs a user program", async () => {
  const f = await harness([file("main.burhan","")]);
  f.click("test-project");
  await f.flush();
  assert.match(f.get("output").textContent,/لا توجد اختبارات/);
  assert.equal(f.workers(),1);
  assert.ok(!f.history.some(msg=>msg.type==="run"));
});

test("project tests respect the sovereign backend without losing source diagnostics", { timeout: 60000 }, async () => {
  const f = await harness([
    file("a.test.burhan",'استورد "وحدة.burhan"'),
    file("b.test.burhan",'اطبع_سطر "نجح: سيادي"'),
    file("وحدة.burhan","# تعليق\nاجعل ="),
  ]);
  f.get("backend").value = "sovereign";
  f.click("test-project");
  await f.flush();
  assert.match(f.get("output").textContent,/2\/2 · نجح 1 · فشل 1/);
  assert.match(f.get("output").textContent,/وحدة\.burhan، السطر 2/);
  assert.ok(f.history.filter(msg=>msg.type==="run").every(msg=>msg.backend==="sovereign"));
});

test("cancelled validation cannot dispatch a late run", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = await harness([file("main.burhan", "")], undefined,
    request => request.startsWith("run-policy-v1\n") ? gate : planWorkspace(request));
  f.get("mode").value = "app";
  f.click("run");
  assert.equal(f.get("run").disabled, true);
  f.click("cancel");
  release("ok\n");
  await f.flush();
  assert.equal(f.workers(), 0);
  assert.equal(f.get("run").disabled, false);
  assert.match(f.get("output").textContent, /أُوقف التشغيل/u);
});

test("Arabic project tests are discovered without treating data files as source", async () => {
  const names = ["رئيسي.برهان","اختبار.برهان","اختبارات/جمع.test.برهان","test_legacy.burhan",
    "اختبارات/مساعد.برهان","اختبار_جمع.برهان","اختبار.نص","اختبار.فقرة"];
  assert.deepEqual(await call("tests-v1", ...names), ["test_legacy.burhan","اختبار.برهان","اختبار_جمع.برهان","اختبارات/جمع.test.برهان"].sort());
});

test("isolated button without a native provider never dispatches ordinary Run", async () => {
  const f = await harness([file("main.burhan",'اطبع_سطر "لا يُشغّل"')]);
  f.click("run-isolated");
  await f.flush();
  assert.match(f.get("output").textContent,/مَعْزَل غير متاح/u);
  assert.equal(f.workers(),0);
  assert.equal(f.history.length,0);
});
