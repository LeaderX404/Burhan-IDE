import test from "node:test";
import assert from "node:assert/strict";
import { shareDecode, shareEncode, nextFilename, validWorkspacePath, planTabClose } from "./core.mjs";

import { readFile } from "node:fs/promises";
import { runEditorCore } from "./sovereign-browser.mjs";
import { highlightDocument } from "./highlight.mjs";
const core = await WebAssembly.compile(await readFile(new URL("./ide-core.wasm", import.meta.url)));
const plan = request => runEditorCore(core, request);

test("the editor core requires only the sovereign byte-I/O import", () => {
  assert.deepEqual(WebAssembly.Module.imports(core), [
    { module: "burhan", name: "syscall", kind: "function" },
  ]);
});

test("native highlighting preserves source and matches the editor lexer across Unicode and escapes", async () => {
  const keywords = new Set("دالة أرجع إن وإلا نهاية طالما لكل في توقف تابع اجعل اطبع اطبع_سطر اقرأ و أو ليس حق باطل لاشيء استورد احمل اجمع اطرح قارن اقفز إلى نادِ ارجع إذا تساوى اختلف مقاطعة".split(" "));
  const oldPattern = /#[^\n]*|"(?:\\[^\n]|[^"\\\n])*"?|[\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*|[0-9٠-٩۰-۹]+(?:[.٫][0-9٠-٩۰-۹]+)?|[=+*/%<>!−:-]/gu;
  const expected = source => [...source.matchAll(oldPattern)].map(([word]) => [
    word.startsWith("#") ? "comment" : word.startsWith('"') ? "string" :
      /^[0-9٠-٩۰-۹]/u.test(word) ? "number" : keywords.has(word) ? "keyword" :
      /^[=+*/%<>!−:-]$/u.test(word) ? "operator" : "", word,
  ]).filter(([kind]) => kind);
  const cases = ['اجعل عدد = ١٢\nاطبع "قمر 🌙 # لا تعليق" # تعليق', 'a𝟙 1.٢ ١٫۲ abc٢ 𐐀 َabc',
    'اول # تعليق\n"غير مغلق\\\nاطبع "اقتباس \\" داخل نص"\nاجعل', '😀اجعل نتيجة − ٣', ""];
  const atoms = ['اجعل','اطبع','عدد','1.٢','۰٫٩','"','\\','٣','−','#','\n',' ', '😀', '𝟙','é','؟'];
  let seed = 23;
  for (let i = 0; i < 18; i++) {
    let sample = "";
    for (let j = 0; j < 30; j++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      sample += atoms[(seed >>> 12) % atoms.length];
    }
    cases.push(sample);
  }
  for (const source of cases) {
    const parts = await highlightDocument(source, plan);
    assert.equal(parts.map(([, text]) => text).join(""), source);
    assert.deepEqual(parts.filter(([kind]) => kind), expected(source), source);
  }
});

test("highlight adapter rejects invalid offsets and caches unchanged lines", async () => {
  const cache = new Map();
  let calls = 0;
  const counted = async request => { calls++; return plan(request); };
  await highlightDocument("اطبع 1\nاطبع 1", counted, cache);
  await highlightDocument("اطبع 1\nاطبع 2", counted, cache);
  assert.equal(calls, 2);
  await assert.rejects(highlightDocument("اجعل", async () => "keyword 0 99\n"));
});

test("native policy preserves old Unicode URLs and rejects unsupported versions or modes", async () => {
  const source = 'اطبع_سطر "قَمَر 🌙"\n';
  const encoded = await shareEncode(source, "app", plan);
  const legacy = Buffer.from(JSON.stringify({ v:1, source, mode:"app" })).toString("base64url");
  assert.equal(encoded,legacy);
  assert.deepEqual(await shareDecode("#code=" + legacy, plan), { v: 1, source, mode: "app" });
  assert.equal(await shareDecode("#elsewhere", plan), null);
  await assert.rejects(shareDecode("#code=<script>", plan));
  await assert.rejects(shareEncode("ش".repeat(20000), "app", plan), /32/u);
  await assert.rejects(shareEncode("س", "bad", plan));
  for (const state of [{v:2, source, mode:"app"}, {v:1, source, mode:"bad"},
    {v:1, source, mode:"app\n0"}, {v:1, source: 11, mode:"app"}]) {
    await assert.rejects(shareDecode("#code=" + Buffer.from(JSON.stringify(state)).toString("base64url"), plan));
  }
});


test("Burhan chooses unique names for new, imported and shared files", async () => {
  assert.equal(await nextFilename("new", "", ["untitled-1.burhan","untitled-3.burhan"], plan), "untitled-2.burhan");
  assert.equal(await nextFilename("share", "", ["shared.burhan"], plan), "shared-2.burhan");
  assert.equal(await nextFilename("import", "  ملف.BuRhAn ", ["ملف.burhan","ملف-2.burhan"], plan), "ملف-3.burhan");
  assert.equal(await nextFilename("import", ".burhan", [], plan), "untitled.burhan");
  const safe = await nextFilename("import", "قسم/س:ص\nأ\u202e.burhan", [], plan);
  assert.equal(safe, "قسم_س_ص_أ_.burhan");
  assert.equal(await validWorkspacePath(safe, plan), true);
  const emoji = await nextFilename("import", "😀".repeat(130), [], plan);
  assert.equal(emoji, "😀".repeat(55) + ".burhan");
  assert.equal(await validWorkspacePath(emoji, plan), true);
});


test("Burhan selects the next open tab or preserves the sole workspace file", async () => {
  const names = ["أ.burhan", "ب.burhan", "ج.burhan"];
  const [a,b,c] = names;
  assert.deepEqual(await planTabClose(names, names, b, b, plan), {current:c,tabs:[a,c]});
  assert.deepEqual(await planTabClose(names, names, c, c, plan), {current:b,tabs:[a,b]});
  assert.deepEqual(await planTabClose(names, names, a, b, plan), {current:a,tabs:[a,c]});
  assert.deepEqual(await planTabClose(names, [c], c, c, plan), {current:a,tabs:[a]});
  assert.deepEqual(await planTabClose([a], [a], a, a, plan), {current:a,tabs:[a]});
  await assert.rejects(planTabClose(names, names, a, "مفقود.burhan", plan));
});

test("native restore model keeps legacy filenames while dropping stale or duplicate tabs", async () => {
  const check = fields => plan("restore-navigation-v1\n@restore@\n" + fields.join("\n@restore@\n"));
  assert.equal(await check(["غير موجود",2,"ا:اسم.burhan","ب.burhan","مفقود","ب.burhan","ب.burhan"]), "ok 0 1 0\n");
  assert.equal(await check(["ب.burhan",2,"ا.burhan","ب.burhan"]), "ok 1 1\n");
  assert.equal(await check(["ب.burhan",2,"ب.burhan","ب.burhan"]), "invalid\n");
});

test("batch highlighting preserves order and limits host calls on a many-line document", async () => {
  const source = Array.from({length:160}, (_, i) => "اجعل ثابت_" + i + " = " + (i+1)).join("\n");
  let calls = 0;
  const parts = await highlightDocument(source, request => { calls++; return plan(request); });
  assert.equal(calls, 3);
  assert.equal(parts.map(([,text])=>text).join(""), source);
  assert.equal(parts.filter(([kind])=>kind==="keyword").length, 160);
});

test("native run policy preserves limits for execution, check-only and test suites", async () => {
  const ask = (...fields) => plan(["run-policy-v1", ...fields].join("\n"));
  assert.equal(await ask("run", "app", 65536, 131072, 2097152), "ok\n");
  assert.equal(await ask("run", "asm", 65537, 0, 0), "source\n");
  assert.equal(await ask("test", "app", 3, 131073, 0), "input\n");
  assert.equal(await ask("check", "check", 32768, 131073, 0), "ok\n");
  assert.equal(await ask("run", "other", 0, 0, 0), "invalid\n");
  assert.equal(await ask("suite", "app", 0, 0, 2097153), "workspace\n");
});

test("Arabic source names are exact, safe and unique, while old naming still works", async () => {
  assert.equal(await nextFilename("new-arabic", "", ["بلا-اسم-1.برهان"], plan), "بلا-اسم-2.برهان");
  assert.equal(await nextFilename("import", "دَرس.برهان", ["درس.برهان"], plan),"دَرس.برهان");
  assert.equal(await nextFilename("import", "دَرس.برهان", ["دَرس.برهان"], plan),"دَرس-2.برهان");
  for (const name of [".برهان", "مسار/درس.برهان", "\u202eدرس.برهان", " درس.برهان"])
    await assert.rejects(nextFilename("import", name, [], plan), name);
  assert.equal(await validWorkspacePath("مجلد/دَرس.برهان", plan),true);
  for (const name of ["مجلد/.برهان","مجلد/../درس.برهان","مجلد/\u202eدرس.برهان"])
    assert.equal(await validWorkspacePath(name,plan),false,name);
});

test("expanded workspace validates 128 files, rejects overflow and restores exact Arabic filenames", async () => {
  const { readProject, planStoredNavigation, maxFiles, maxSourceBytes } = await import("./core.mjs");
  assert.equal(maxFiles, 128);
  assert.equal(maxSourceBytes, 65536);
  const names = Array.from({length:128}, (_, i) => i ? "وحدة"+i+".برهان" : "رئيسي.برهان");
  const files = names.map(name => ({name, source:"اطبع_سطر 1\n", mode:"app"}));
  const project = {format:"burhan-ide-project", version:1, files, current:names[0]};
  assert.equal((await readProject(JSON.stringify(project),plan)).files.length,128);
  assert.equal((await planStoredNavigation(names,[names[0],names.at(-1)],names.at(-1),plan)).current,names.at(-1));
  await assert.rejects(readProject(JSON.stringify({...project,files:[...files,{name:"زائد.برهان",source:"",mode:"app"}]}),plan));
  const tooLarge = files.slice(0,33).map(f=>({...f,source:"x".repeat(65536)}));
  await assert.rejects(readProject(JSON.stringify({...project,files:tooLarge}),plan));
  await assert.rejects(readProject(JSON.stringify({...project,files:[{...files[0],source:"x".repeat(65537)}]}),plan));
  await assert.rejects(shareEncode("x".repeat(32769),"app",plan));
});
