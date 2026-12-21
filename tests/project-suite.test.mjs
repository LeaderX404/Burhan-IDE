import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { discoverTests, classifyTest, formatSuite } from "../web/suite.mjs";

test("discovers named tests recursively without treating every helper as a test", () => {
  const names = ["main.burhan", "اختبار.burhan", "tests/math.test.burhan", "أ/اختبار_جمع.burhan",
    "tests/helper.burhan", "اختبار-حساب.burhan", "test_graph.burhan", "x.test.js"];
  assert.deepEqual(discoverTests(names.map(name => ({ name }))).map(f => f.name),
    ["test_graph.burhan", "tests/math.test.burhan", "أ/اختبار_جمع.burhan", "اختبار-حساب.burhan", "اختبار.burhan"]);
});

test("does not report success for silent programs or tests with one failed assertion", () => {
  assert.equal(classifyTest({ kind: "output", text: "مرحبًا" }).status, "unreported");
  assert.equal(classifyTest({ kind: "output", text: "نجح: واحد\r\nنجح: اثنان" }).passed, 2);
  const x = classifyTest({ kind: "output", text: "نجح: جمع\n" + "س".repeat(4000) + "\nفشل: ناتج غير متوقع" });
  assert.equal(x.status, "failed");
  assert.match(x.text, /فشل: ناتج غير متوقع/);
  assert.equal(classifyTest({ kind: "error", text: "نجح: قبل التوقّف" }).status, "failed");
});

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

async function harness(cases, intercept) {
  const html = await read("web/Burhan-Editor.html");
  const literal = html.match(/^const workerCode = (".*");$/mu)?.[1];
  assert.ok(literal);
  assert.match(html, /id="test-project"/u);
  const workerCode = JSON.parse(literal);
  const editor = html.slice(html.indexOf("const makeWorker = "), html.indexOf("// The notebook relays"));
  const nodes = new Map();
  function get(id) {
    if (!nodes.has(id)) nodes.set(id, {
      disabled: false, hidden: false, value: "", textContent: "", events: new Map(),
      addEventListener(name, fn) { this.events.set(name, fn); },
      toggleAttribute() {}, removeAttribute() {},
    });
    return nodes.get(id);
  }
  get("backend").value = "legacy";
  const history = [], timers = new Map(), jobs = [];
  let nextId = 0, numWorkers = 0;
  class Worker {
    constructor() {
      numWorkers++;
      const self = { postMessage: data => { if (!this.closed) this.onmessage({ data }); } };
      runInNewContext(workerCode, { self, TextEncoder, TextDecoder, WebAssembly, Uint8Array, atob });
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
    current: "main.burhan", files: cases,
    program: get("program"), input: get("input"), mode: get("mode"), output: get("output"),
    run: get("run"), cancel: get("cancel"), engine: get("engine"),
    maxSourceBytes: 32768, discoverTests, classifyTest, formatSuite, TextEncoder,
    setTimeout(fn) { const id = ++nextId; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  runInNewContext(editor,global);
  return {
    get, history, workers: () => numWorkers, click: id => get(id).events.get("click")(),
    async flush() { while (jobs.length) await jobs.shift(); },
    expire() { assert.equal(timers.size, 1); [...timers.values()][0](); },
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

test("no test files leaves the compiler idle", async () => {
  const f = await harness([file("main.burhan","")]);
  f.click("test-project");
  assert.match(f.get("output").textContent,/لا توجد اختبارات/);
  assert.equal(f.workers(),0);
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
