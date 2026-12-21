import { linkProgram, sourceError } from "./linker.mjs";
import { packTransport } from "./transport.mjs";
import { runModule } from "./runtime.mjs";
import { runBrowser } from "./sovereign-browser.mjs";

let compiler;
let ideCore;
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

// Move only framed, bounded data across the Wasm boundary.
async function resolveImport(importer, target) {
  if ([importer, target].some(s => typeof s !== "string" || /[\r\n]/u.test(s) || s.length > 240)) return null;
  return (await runModule(ideCore, ["resolve-v1", importer, target].join("\n"))).replace(/\n$/u, "") || null;
}
async function answerRun(data, response) {
  if (!data.test) { self.postMessage(response); return; }
  try {
    const kind = response.kind === "output" ? "output" : "error";
    const [status, passed, failed] = (await runModule(ideCore,
      ["classify-v1", kind, response.text].join("\n"))).trimEnd().split("\n");
    if (!["passed", "failed", "unreported"].includes(status) ||
        !/^\d+$/u.test(passed) || !/^\d+$/u.test(failed)) throw new Error("رد غير صالح");
    self.postMessage({ kind: "test-result", status, passed: Number(passed), failed: Number(failed), text: response.text });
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
  let sourceMap = [];
  try {
    if (data.type === "init") {
      const response = await fetch(new URL("./compiler.wasm", import.meta.url));
      if (!response.ok) throw new Error("تعذّر تحميل compiler.wasm.");
      compiler = await WebAssembly.compile(await response.arrayBuffer());
      const coreResponse = await fetch(new URL("./ide-core.wasm", import.meta.url));
      if (!coreResponse.ok) throw new Error("تعذّر تحميل نواة محرّر برهان.");
      ideCore = await WebAssembly.compile(await coreResponse.arrayBuffer());
      self.postMessage({ kind: "ready" });
    } else if (data.type === "plan-tests") {
      if (!Array.isArray(data.names) || data.names.length > 24 ||
          data.names.some(name => typeof name !== "string" || name.length > 240 || /[\r\n]/u.test(name))) {
        throw new Error("أسماء ملفات المشروع غير صالحة.");
      }
      const planned = await runModule(ideCore, ["tests-v1", ...data.names].join("\n"));
      self.postMessage({ kind: "test-plan", names: planned.replace(/\n$/u, "").split("\n").filter(Boolean) });
    } else if (data.type === "dialog") {
      if (!["command", "reply", "reset"].includes(data.action) ||
          typeof data.state !== "string" || /[\r\n]/u.test(data.state) || data.state.length > 65536 ||
          typeof data.text !== "string" || data.text.length > 4096) {
        throw new Error("طلب الحوار غير صالح.");
      }
      if (!dialogModule) {
        const source = await loadLibrary("na7w.burhan");
        const linked = await linkProgram(source, loadLibrary);
        dialogModule = await WebAssembly.compile(packTransport(await runModule(compiler, linked.source)));
      }
      const input = ["@burhan-dialog-v1", data.action, data.state, data.text].join("\n");
      const result = JSON.parse(await runModule(dialogModule, input));
      self.postMessage({ kind: "dialog", result });
    } else if (data.type === "run") {
      const linked = await linkProgram(data.source, loadLibrary, new Map(data.files), data.name, resolveImport);
      sourceMap = linked.sourceMap;
      const useSovereign = data.backend === "sovereign";
      let wasm;
      if (useSovereign) {
        const result = await runBrowser(await loadSovereign(), {
          args: ["entry.burhan", "-o", "program.wasm"],
          files: new Map([["entry.burhan", linked.source]]),
        });
        wasm = result.files.get("program.wasm");
        if (result.status !== 0 || !wasm?.length) {
          throw new Error((result.stderr || result.stdout).trim() || "تعذّرت الترجمة بالبذرة السيادية.");
        }
      } else {
        wasm = packTransport(await runModule(compiler, linked.source));
      }
      if (data.mode === "check") {
        await WebAssembly.compile(wasm);
        self.postMessage({ kind: "output", text: "صحيحة: فُحصت الشيفرة دون تشغيلها." });
      } else if (data.mode === "asm") {
        const preview = Array.from(wasm.subarray(0, 256), b => b.toString(16).padStart(2, "0"));
        const bytes = preview.map((b, i) => i > 0 && i % 16 === 0 ? "\n" + b : b).join(" ");
        self.postMessage({ kind: "output", text: `WebAssembly · ${wasm.length} بايت · ${useSovereign ? "burhan.syscall" : "burhan.svc"}\n${bytes}`, wasm }, [wasm.buffer]);
      } else {
        let text;
        if (useSovereign) {
          const result = await runBrowser(wasm, { input: data.input });
          if (result.status !== 0) throw new Error(result.stderr.trim() || `أنهى البرنامج التنفيذ برمز ${result.status}.`);
          text = result.stdout;
        } else {
          text = await runModule(wasm, data.input);
        }
        await answerRun(data, { kind: "output", text });
      }
    }
  } catch (error) {
    await answerRun(data, { kind: "error", text: sourceError(error, sourceMap) });
  }
};
