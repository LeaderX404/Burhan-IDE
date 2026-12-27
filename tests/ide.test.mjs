import { gunzipSync } from "node:zlib";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { linkProgram } from "../web/linker.mjs";
import { runBrowser, runEditorCore } from "../web/sovereign-browser.mjs";

const asset = name => new URL("../web/" + name, import.meta.url);
const seed = await readFile(asset("sovereign-seed.wasm"));
const compiler = await WebAssembly.compile(seed);
const core = await WebAssembly.compile(await readFile(asset("ide-core.wasm")));
const source = name => readFile(asset(name), "utf8");
async function run(code, input = "") {
  const linked = await linkProgram(code, source, new Map(), "", request => runEditorCore(core, request));
  const built = await runBrowser(compiler,{args:["entry.burhan","-o","program.wasm"],files:new Map([["entry.burhan",linked.source]])});
  assert.equal(built.status,0,built.stderr);
  const result = await runBrowser(built.files.get("program.wasm"),{input});
  if (result.status!==0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}

test("standalone file is deterministic and contains exactly the pinned native compiler", async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/build-file.mjs", import.meta.url)), "--check"]);
  const manifest = await readFile(new URL("../SHA256SUMS", import.meta.url), "utf8");
  const pinned = createHash("sha256").update(seed).digest("hex");
  const entries = new Map();
  for (const row of manifest.trimEnd().split("\n")) {
    const [digest, path] = row.split("  ");
    assert.match(digest, /^[a-f0-9]{64}$/u);
    assert(!entries.has(path));
    entries.set(path, digest);
    assert.equal(createHash("sha256").update(await readFile(new URL("../" + path, import.meta.url))).digest("hex"), digest, path);
  }
  assert.equal(entries.size, 11);
  assert.equal(entries.get("wasm/sovereign/seed1.wasm"), pinned);
  assert.equal(entries.get("web/sovereign-seed.wasm"), pinned);
  assert.deepEqual(await readFile(new URL("../wasm/sovereign/seed1.wasm", import.meta.url)), seed);
  assert(WebAssembly.validate(seed));
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const embedded = /const embeddedSovereignWasm = \\?"([A-Za-z0-9+/=]+)\\?"/u.exec(html);
  assert(embedded, "portable compiler should be embedded");
  assert.deepEqual(gunzipSync(Buffer.from(embedded[1], "base64")), seed);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|import\.meta|serviceWorker/u);
  assert.deepEqual(WebAssembly.Module.imports(compiler), [{module: "burhan", name: "syscall", kind: "function"}]);
});

test("IDE examples run through the pinned sovereign compiler, including imports", {timeout:180000}, async () => {
  for (const [filename, input, expected] of [
    ["qiyas.burhan", "كل إنسان فان\nسقراط إنسان", /النتيجة: سقراط فان/u],
    ["arud.burhan", "أَلَا أَيُّهَا اللَّيْلُ الطَّوِيلُ أَلَا انْجَلِي | بِصُبْحٍ وَمَا الْإِصْبَاحُ مِنْكَ بِأَمْثَلِ", /البحر: الطويل/u],
    ["muadalat.burhan", "2س + 3 = 7", /الحل: س = 2/u],
  ]) assert.match(await run(await source(filename), input), expected, filename);
  const generated = await run(await source("na7w.burhan"), "اضرب 6 في 7");
  assert.equal(generated, "اجعل النتيجة = 6 * 7\nاطبع النتيجة\n");
  assert.equal(await run(generated), "42");
  await assert.rejects(run(await source("daftar.burhan"), 'أضف "تجربة"\nاحفظ\n'), /BFS/u);
  await assert.rejects(run('استورد "برهان/../نص"\n'), /لا توجد وحدة محلية|استيراد غير صالح/u);
});

// Exercise the upstream compiler itself, not just the IDE's one-file linker.
test("native compiler accepts mixed Arabic and legacy extensions without aliasing exact names", async () => {
  for (const [entry, imported] of [["رئيسي.برهان", "وحدة.burhan"], ["main.burhan", "وحدة.برهان"]]) {
    const program = 'استورد "' + imported + '"\nاطبع_سطر تحية()\n';
    const module = 'دالة تحية()\n    أرجع "مرحبًا"\nنهاية\n';
    const result = await runBrowser(compiler, {
      args: [entry, "-o", "program.wasm"],
      files: new Map([[entry, program], [imported, module]]),
    });
    assert.equal(result.status, 0, result.stderr);
    const run = await runBrowser(result.files.get("program.wasm"));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, "مرحبًا\n");

    const alternative = imported.endsWith(".برهان") ? "وحدة.burhan" : "وحدة.برهان";
    const missing = await runBrowser(compiler, {
      args: [entry, "-o", "program.wasm"],
      files: new Map([[entry, program], [alternative, module]]),
    });
    assert.notEqual(missing.status, 0, "compiler must not substitute another extension");
    assert(!missing.files.has("program.wasm"));
  }
});

test("a 128-file workspace links exact imports and compiles a source above the historical 32 KiB limit", {timeout:180000}, async () => {
  const dependencies = new Map(Array.from({length:127},(_,i)=>["وحدة"+(i+1)+".برهان","دالة قيمة()\n    أرجع 7\nنهاية\n"]));
  const entry = 'استورد "وحدة127.برهان"\n' + Array.from({length:550},()=>"#"+"x".repeat(100)).join("\n") + "\nاطبع_سطر قيمة()\n";
  assert(Buffer.byteLength(entry)>32768 && Buffer.byteLength(entry)<65536);
  const linked = await linkProgram(entry,source,dependencies,"رئيسي.برهان",request=>runEditorCore(core,request));
  assert.deepEqual(linked.sourceSpans.map(s=>s.file),["وحدة127.برهان","رئيسي.برهان"]);
  const compiled = await runBrowser(compiler,{args:["رئيسي.برهان","-o","large.wasm"],files:new Map([["رئيسي.برهان",linked.source]])});
  assert.equal(compiled.status,0,compiled.stderr);
  const result=await runBrowser(compiled.files.get("large.wasm"));
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout,"7\n");
});
