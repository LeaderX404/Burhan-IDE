import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readTimeline, withInputPrefix } from "../web/core.mjs";
import { linkProgram } from "../web/linker.mjs";
import { packTransport } from "../web/transport.mjs";
import { runModule } from "../web/runtime.mjs";

const asset = name => new URL("../web/" + name, import.meta.url);
const seed = await readFile(asset("compiler.wasm"));
const compiler = await WebAssembly.compile(seed);
const source = name => readFile(asset(name), "utf8");
async function run(code, input = "") {
  const linked = await linkProgram(code, source);
  return runModule(packTransport(await runModule(compiler, linked.source)), input);
}

test("standalone file is deterministic and contains exactly the pinned native compiler", async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/build-file.mjs", import.meta.url)), "--check"]);
  const manifest = await readFile(new URL("../SHA256SUMS", import.meta.url), "utf8");
  const pinned = createHash("sha256").update(seed).digest("hex");
  assert.equal(pinned + "  compiler.wasm\n" + pinned + "  web/compiler.wasm\n", manifest);
  assert.deepEqual(await readFile(new URL("../compiler.wasm", import.meta.url)), seed);
  assert(WebAssembly.validate(seed));
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const embedded = /const embeddedWasm = \\?"([A-Za-z0-9+/=]+)\\?"/u.exec(html);
  assert(embedded, "portable compiler should be embedded");
  assert.deepEqual(Buffer.from(embedded[1], "base64"), seed);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|import\.meta|serviceWorker/u);
  assert.deepEqual(WebAssembly.Module.imports(compiler), [{module: "burhan", name: "svc", kind: "function"}]);
});

test("IDE examples run through the vendored native compiler, including imports", async () => {
  for (const [filename, input, expected] of [
    ["qiyas.burhan", "كل إنسان فان\nسقراط إنسان", /النتيجة: سقراط فان/u],
    ["arud.burhan", "أَلَا أَيُّهَا اللَّيْلُ الطَّوِيلُ أَلَا انْجَلِي | بِصُبْحٍ وَمَا الْإِصْبَاحُ مِنْكَ بِأَمْثَلِ", /البحر: الطويل/u],
    ["muadalat.burhan", "2س + 3 = 7", /الحل: س = 2/u],
    ["marsad.burhan", "الاسم,العدد\nقلم,4\nكتاب,9\n", /أدنى 4.*أقصى 9/u],
    ["kashaf.burhan", "مبسّط برهان\nنص\tبُرهان يعمل\n", /المطابقات: 1/u],
  ]) assert.match(await run(await source(filename), input), expected, filename);
  const generated = await run(await source("na7w.burhan"), "اضرب 6 في 7");
  assert.equal(generated, "اجعل النتيجة = 6 * 7\nاطبع النتيجة\n");
  assert.equal(await run(generated), "42");
  await assert.rejects(run(await source("daftar.burhan"), 'أضف "تجربة"\nاحفظ\n'), /BFS/u);
  await assert.rejects(run('استورد "برهان/../نص"\n'), /استورد وحدة/u);
});

test("Istalim consumes a separate query prefix and preserves quoted CRLF records", async () => {
  const input = 'القناة,الكمية,الحالة\r\n"فرع\r\nآخر",١٢,تم\r\nمباشر,3,تم\r\nمباشر,5,لا';
  const code = await source("istalim.burhan");
  assert.equal(await run(code, withInputPrefix("اجمع,الكمية,حسب,القناة,حيث,الحالة,تم", input)),
    'القناة,السجلات,المجموع\n"فرع\r\nآخر",1,12\nمباشر,1,3\n');
  assert.equal(await run(code, withInputPrefix("عد,حسب,الحالة", input)),
    'الحالة,السجلات\nتم,2\nلا,1\n');
});

test("Masar reports timing, a zero-duration milestone and changes to the critical route", async () => {
  const code = await source("masar.burhan");
  const csv = "المهمة,المدة,بعد\nأساس,5,\nعتاد,4,أساس\nدليل,2,أساس\nعرض,0,عتاد;دليل";
  const first = await run(code, csv);
  assert.deepEqual(readTimeline(first), {total: 9, jobs: [
    {name: "أساس", start: 0, end: 5, slack: 0},
    {name: "عتاد", start: 5, end: 9, slack: 0},
    {name: "دليل", start: 5, end: 7, slack: 2},
    {name: "عرض", start: 9, end: 9, slack: 0},
  ]});
  const second = await run(code, csv.replace("دليل,2,", "دليل,5,"));
  assert.match(second, /مسار حرج: أساس → دليل → عرض/u);
  assert.equal(readTimeline(second).total, 10);
  assert.equal(readTimeline(second).jobs[1].slack, 1);
  assert.equal(readTimeline(first.replace("عرض,9,9,0", "عرض,9,10,0")), null);
  assert.equal(readTimeline(first + "عرض,9,9,0\n"), null);
  assert.equal(readTimeline("المدة الدنيا: 0\nمسار حرج: عرض\nالمهمة,بدء,انتهاء,هامش\nعرض,0,0,0\n").total, 0);
});
