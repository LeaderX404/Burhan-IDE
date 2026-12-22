import { searchDocuments } from "./search.mjs";
import { linkProgram, sourceError, sourceDiagnostic } from "./linker.mjs";
import { runBrowser, runEditorCore } from "./sovereign-browser.mjs";
import { highlightDocument, outlineDocument, localDefinition, localImport } from "./highlight.mjs";

let stablePromise;
async function loadStable() {
  const [{ runModule }, { packTransport }, response] = await Promise.all([
    import("./runtime.mjs"),
    import("./transport.mjs"),
    fetch(new URL("./compiler.wasm", import.meta.url)),
  ]);
  if (!response.ok) throw new Error("تعذّر تحميل compiler.wasm.");
  const compiler = await WebAssembly.compile(await response.arrayBuffer());
  return { compiler, runModule, packTransport };
}
function getStable() {
  stablePromise ??= loadStable().catch(error => { stablePromise = undefined; throw error; });
  return stablePromise;
}
let ideCore;
let pendingCore;
async function getIdeCore(shared) {
  if (ideCore) return ideCore;
  if (shared instanceof WebAssembly.Module) return ideCore = shared;
  pendingCore ??= loadIdeCore().catch(error => { pendingCore = undefined; throw error; });
  return pendingCore;
}
async function loadIdeCore() {
  if (!ideCore) {
    const coreResponse = await fetch(new URL("./ide-core.wasm", import.meta.url));
    if (!coreResponse.ok) throw new Error("تعذّر تحميل نواة محرّر برهان.");
    ideCore = await WebAssembly.compile(await coreResponse.arrayBuffer());
  }
  return ideCore;
}
const highlightCache = new Map();
let sovereign;
async function loadSovereign() {
  if (!sovereign) {
    const response = await fetch(new URL("./sovereign-seed.wasm", import.meta.url));
    if (!response.ok) throw new Error("تعذّر تحميل بذرة برهان السيادية.");
    sovereign = new Uint8Array(await response.arrayBuffer());
  }
  return sovereign;
}
let dialogModule;
async function getNotebook() {
  if (!dialogModule) {
    const dialogResponse = await fetch(new URL("./ide-notebook.wasm", import.meta.url));
    if (!dialogResponse.ok) throw new Error("تعذّر تحميل دفتر برهان.");
    dialogModule = await WebAssembly.compile(await dialogResponse.arrayBuffer());
  }
  return dialogModule;
}

let hazmModule;
async function getHazm() {
  if (!hazmModule) {
    const hazmResponse = await fetch(new URL("./ide-hazm.wasm", import.meta.url));
    if (!hazmResponse.ok) throw new Error("تعذّر تحميل قارئ حَزْم.");
    hazmModule = await WebAssembly.compile(await hazmResponse.arrayBuffer());
  }
  return hazmModule;
}
function readHazmPreview(output) {
  const lines = output.split("\n");
  const count = Number(lines.shift());
  const source = lines.pop();
  if (!Number.isSafeInteger(count) || count < 1 || count > 32 || count !== lines.length ||
      !lines.every(name => name.length <= 160 && /^[\p{L}\p{M}\d.-]+@\d+\.\d+\.\d+$/u.test(name)) ||
      typeof source !== "string" || source.length > 110592 || !/^(?:[a-f0-9]{2})+$/u.test(source)) {
    throw new Error("رد غير صالح من قارئ حَزْم.");
  }
  const bytes = new Uint8Array(source.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(source.slice(i * 2, i * 2 + 2), 16);
  return { packages: lines, bytes, source: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
}

let nasaqModule;
async function getNasaq() {
  if (!nasaqModule) {
    const nasaqResponse = await fetch(new URL("./ide-nasaq.wasm", import.meta.url));
    if (!nasaqResponse.ok) throw new Error("تعذّر تحميل نواة نَسَق.");
    nasaqModule = await WebAssembly.compile(await nasaqResponse.arrayBuffer());
  }
  return nasaqModule;
}

const planLink = input => runEditorCore(ideCore, input);
async function answerRun(data, response) {
  if (!data.test) { self.postMessage(response); return; }
  try {
    const kind = response.kind === "output" ? "output" : "error";
    const report = await runEditorCore(ideCore, ["test-report-v1", kind, response.text].join("\n"));
    const match = /^(passed|failed|unreported)\n(\d+)\n(\d+)\n/u.exec(report);
    if (!match) throw new Error("رد غير صالح");
    const [, status, passed, failed] = match;
    const result = { kind: "test-result", status, passed: Number(passed), failed: Number(failed),
      text: report.slice(match[0].length) };
    if (response.compilation) {
      result.compilation = response.compilation;
      result.dependencies = response.dependencies;
      if (response.compilation === "error") result.compileMessage = response.text;
    }
    if (status === "failed" && response.location) result.location = response.location;
    self.postMessage(result);
  } catch {
    self.postMessage({ kind: "test-result", status: "failed", text: "تعذّر تصنيف مخرجات الاختبار بنواة برهان." });
  }
}
const modules = new Map();
async function loadLibrary(name) {
  if (!modules.has(name)) {
    const response = await fetch(new URL(name, import.meta.url));
    if (!response.ok) throw new Error(`تعذّر تحميل وحدة المكتبة ${name}.`);
    modules.set(name, await response.text());
  }
  return modules.get(name);
}

self.onmessage = async ({ data }) => {
  let sourceSpans = [];
  let compiling = false;
  let compiled = false;
  let dependencies = [];
  try {
    if (data.type === "project-search") {
      const out = await searchDocuments(data.query, data.documents,
        async request => runEditorCore(await getIdeCore(data.core), request));
      self.postMessage({ kind: "project-search", ...out });
      return;
    }
    if (data.type === "outline") {
      const result = await outlineDocument(data.source,
        async request => runEditorCore(await getIdeCore(data.core), request),data.ranges === true);
      self.postMessage({ kind: "outline", ...result });
      return;
    }
    if (data.type === "local-definition") {
      const plan = async request => runEditorCore(await getIdeCore(data.core), request);
      const result = await localImport(data.source, data.entry, data.start, data.end, plan) ??
        await localDefinition(data.source, data.start, data.end, plan);
      self.postMessage({ kind: "local-definition", ...result });
      return;
    }
    if (data.type === "highlight") {
      const pieces = await highlightDocument(data.source,
        async request => runEditorCore(await getIdeCore(data.core), request), highlightCache);
      self.postMessage({ kind: "highlight", version: data.version, parts: pieces });
    } else if (data.type === "init") {
      await getIdeCore(data.core);
      self.postMessage({ kind: "ready" });
    } else if (data.type === "plan-tests") {
      if (!Array.isArray(data.names) || data.names.length > 24 ||
          data.names.some(name => typeof name !== "string" || name.length > 240 || /[\r\n]/u.test(name))) {
        throw new Error("أسماء ملفات المشروع غير صالحة.");
      }
      const planned = await runEditorCore(ideCore, ["tests-v1", ...data.names].join("\n"));
      self.postMessage({ kind: "test-plan", names: planned.replace(/\n$/u, "").split("\n").filter(Boolean) });
    } else if (data.type === "hazm-review") {
      if (typeof data.lock !== "string" || data.lock.length > 524288 ||
          new TextEncoder().encode(data.lock).length > 524288) {
        throw new Error("الحد الأقصى لملف قفل حَزْم ٥١٢ كيلوبايت.");
      }
      const { packages, bytes, source } = readHazmPreview(await runEditorCore(await getHazm(), data.lock));
      self.postMessage({ kind: "hazm-review", packages, bytes, source }, [bytes.buffer]);
    } else if (data.type === "nasaq") {
      if (!["f", "l"].includes(data.action) || typeof data.source !== "string" ||
          new TextEncoder().encode(data.source).length > 32768) {
        throw new Error("يدعم نَسَق ملف برهان حتى ٣٢ كيلوبايت.");
      }
      const text = await runEditorCore(await getNasaq(), data.action + "\n" + data.source);
      self.postMessage({ kind: "nasaq", text });
    } else if (data.type === "dialog-transaction") {
      if (!["command", "reply", "reset"].includes(data.action) ||
          typeof data.state !== "string" || /[\r\n]/u.test(data.state) || data.state.length > 65536 ||
          typeof data.text !== "string" || data.text.length > 4096 ||
          typeof data.approvalToken !== "string" || /[\r\n]/u.test(data.approvalToken) || data.approvalToken.length > 100000 ||
          typeof data.capability !== "string" || !["", "عرض", "قراءة_جلسة", "كتابة_جلسة", "استعادة_جلسة"].includes(data.capability)) {
        throw new Error("طلب المعاملة غير صالح.");
      }
      const notebook = await getNotebook();
      const input = ["@burhan-transaction-v2", data.action, data.state, data.capability, data.approvalToken, data.text].join("\n");
      const result = JSON.parse(await runEditorCore(notebook, input));
      if (result.kind === "confirm") {
        const intent = JSON.parse(await runEditorCore(notebook, ["@burhan-transaction-preview-v2", result.state].join("\n")));
        if (intent.kind !== "preview" || !intent.contract || typeof intent.approvalToken !== "string" || !Array.isArray(intent.changes)) {
          throw new Error("تعذّر التحقق من المعاملة.");
        }
        self.postMessage({ kind: "dialog", result, intent });
      } else {
        self.postMessage({ kind: "dialog", result });
      }
    } else if (data.type === "dialog" || data.type === "dialog-typed") {
      if (!["command", "reply", "reset"].includes(data.action) ||
          typeof data.state !== "string" || /[\r\n]/u.test(data.state) || data.state.length > 65536 ||
          typeof data.text !== "string" || data.text.length > 4096) {
        throw new Error("طلب الحوار غير صالح.");
      }
      const notebook = await getNotebook();
      const typed = data.type === "dialog-typed";
      // The worker transports the opaque Burhan state. It does not infer or
      // calculate types. Re-read the canonical pending plan before approval.
      const inspectPending = async state => JSON.parse(await runEditorCore(notebook,
        ["@burhan-pending-v1", state].join("\n")));
      if (typed && data.action === "reply" && data.text.trim() === "نعم") {
        const expected = await inspectPending(data.state);
        if (expected.kind === "invalid" || (expected.kind === "preview" &&
            (typeof data.approvedSource !== "string" || data.approvedSource !== expected.contract?.source)) ||
            (data.approvedSource && expected.kind !== "preview")) {
          throw new Error("تغيّر المقصد أو لم تُعرض صيغته. أعد المعاينة قبل التأكيد.");
        }
      }
      const input = [typed ? "@burhan-dialog-typed-v1" : "@burhan-dialog-v1", data.action, data.state, data.text].join("\n");
      const result = JSON.parse(await runEditorCore(notebook, input));
      if (typed && result.kind === "done" && (!data.approvedSource || result.explicit !== data.approvedSource)) {
        throw new Error("لم يُؤكَّد المقصد المطابق؛ لم تُعتمد حالة الحوار.");
      }
      if (typed && result.kind === "confirm") {
        const intent = await inspectPending(result.state);
        if (intent.kind !== "preview" || !intent.contract || intent.requiresConfirmation !== true) {
          throw new Error("تعذّر التحقق من عقد المقصد؛ لم يُنفَّذ الطلب.");
        }
        self.postMessage({ kind: "dialog", result, intent });
      } else {
        self.postMessage({ kind: "dialog", result });
      }
    } else if (data.type === "run") {
      const linked = await linkProgram(data.source, loadLibrary, new Map(data.files), data.name, planLink);
      sourceSpans = linked.sourceSpans;
      const workspacePaths = new Set(data.files.map(([path]) => path));
      dependencies = [...new Set(sourceSpans.map(span => span.file).filter(path => workspacePaths.has(path)))];
      const useSovereign = data.backend === "sovereign";
      const stable = useSovereign ? null : await getStable();
      const sovereign = useSovereign ? await loadSovereign() : null;
      let wasm;
      compiling = true;
      if (useSovereign) {
        const result = await runBrowser(sovereign, {
          args: ["entry.burhan", "-o", "program.wasm"],
          files: new Map([["entry.burhan", linked.source]]),
        });
        wasm = result.files.get("program.wasm");
        if (result.status !== 0 || !wasm?.length) {
          throw new Error((result.stderr || result.stdout).trim() || "تعذّرت الترجمة بالبذرة السيادية.");
        }
      } else {
        wasm = stable.packTransport(await stable.runModule(stable.compiler, linked.source));
      }
      if (wasm.byteLength === 0) throw new Error("لم ينتج المترجم ملفًا صالحًا.");
      if (data.mode === "check") await WebAssembly.compile(wasm);
      compiling = false;
      compiled = true;
      if (data.mode === "check") {
        self.postMessage({ kind: "output", text: "صحيحة: فُحصت الشيفرة دون تشغيلها.", compilation: "ok", dependencies });
      } else if (data.mode === "asm") {
        const request = ["wasm-preview-v1", useSovereign ? "sovereign" : "legacy",
          wasm.length, [...wasm.subarray(0, 256)].join(" ")].join("\n");
        const preview = await runEditorCore(ideCore, request);
        self.postMessage({ kind: "output", text: preview, wasm, compilation: "ok", dependencies }, [wasm.buffer]);
      } else {
        let text;
        if (useSovereign) {
          const result = await runBrowser(wasm, { input: data.input });
          if (result.status !== 0) throw new Error(result.stderr.trim() || `أنهى البرنامج التنفيذ برمز ${result.status}.`);
          text = result.stdout;
        } else {
          text = await stable.runModule(wasm, data.input);
        }
        await answerRun(data, { kind: "output", text, compilation: "ok", dependencies });
      }
    }
  } catch (error) {
    if (compiling) {
      const diagnostic = await sourceDiagnostic(error, sourceSpans, planLink);
      await answerRun(data, { kind: "error", ...diagnostic, compilation: "error", dependencies });
    } else {
      await answerRun(data, { kind: "error", text: await sourceError(error, sourceSpans, planLink),
        ...(compiled ? { compilation: "ok", dependencies } : {}) });
    }
  }
};
