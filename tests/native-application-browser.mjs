// End-to-end: actual Studio -> typed local broker -> Mazal -> real app/view.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
const base=process.env.BURHAN_STUDIO_URL, fixture=process.env.BURHAN_APP_FIXTURES;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+\/$/u);
assert(fixture);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
const page=await browser.newPage({acceptDownloads:true});
const errors=[], outside=[];let calls=0;
page.on("pageerror",e=>errors.push(e.message));
page.on("request",r=>{if(r.url().endsWith("/__burhan/application"))calls++;if(/^https?:/u.test(r.url())&&!r.url().startsWith(base))outside.push(r.url())});
const view=page.locator("#isolated-app-view");
const open=()=>page.locator("#isolated-app-open").click();
const wait=async text=>page.waitForFunction(text=>!document.querySelector("#run-http-app").disabled &&
 document.querySelector("#isolated-app-view").textContent.includes(text),text,{timeout:90000});
const waitOutput=async text=>page.waitForFunction(text=>!document.querySelector("#run-http-app").disabled &&
 document.querySelector("#output").textContent.includes(text),text,{timeout:90000});
const hash=b=>createHash("sha256").update(b).digest("hex");
const download=async name=>{const [f]=await Promise.all([page.waitForEvent("download"),page.locator('a[download="'+name+'"]').click()]);return readFile(await f.path())};
const submit=async (method,target,body="")=>{
 await open();
 await page.locator("#application-method").selectOption(method);
 await page.locator("#application-target").fill(target);
 await page.locator("#application-body").fill(body);
 await page.locator("#run-http-app").click();
};
try{
 await page.goto(base);await page.locator("#program").waitFor();
 assert.equal(await page.evaluate(()=>typeof globalThis.burhanNativeApplication),"function");
 // Source-based GUI, compiled by Studio, explicit events invoke fresh guest runs.
 const source=await readFile(fixture+"/واجهة.برهان","utf8");
 await page.locator("#program").fill(source);
 await open();await page.locator("#run-gui-app").click();
 await wait("النتيجة: 0");
 await view.locator('button[data-event="plus"]').click();await wait("النتيجة: 1");
 await view.locator('button[data-event="plus"]').click();await wait("النتيجة: 2");
 await view.locator('button[data-event="reset"]').click();await wait("النتيجة: 0");
 let meta=JSON.parse(await download("request.json"));
 assert.deepEqual(meta,{kind:"gui",event:"reset",state:"2"});
 let output=JSON.parse(await download("stdout.log")),receipt=JSON.parse(await download("result.json"));
 assert.equal(output.state,"0");assert.equal(receipt.exit_status,0);
 let before=calls;await page.locator("#program").fill(source+"\n# edit");
 await view.locator('button[data-event="plus"]').click(); await waitOutput("تغيّر المشروع");
 assert.equal(calls,before);
 // Use actual full independent Burhan-Web compiled artifact, not a mock router.
 await open();await page.locator("#application-wasm").setInputFiles(fixture+"/خدمة.wasm");
 await page.locator("#run-http-app").click();await wait("استجابة HTTP من التطبيق · 200");
 assert.match(await view.textContent(),/تطبيق برهان الحقيقي/u);
 assert.equal(await page.locator("#preview-output").isVisible(),true);
 await page.locator("#preview-output").click();
 await page.waitForFunction(()=>document.querySelector("#preview-frame")?.getAttribute("srcdoc")?.includes("تطبيق برهان الحقيقي"));
 const frame=page.locator("#preview-frame");
 assert.equal(await frame.getAttribute("sandbox"),"");
 await page.locator("#artifact-preview form[method=dialog] button").click();
 // The existing preview pane may hide output; restore options explicitly.
 await submit("POST","/api/v1/echo/7?name=%D8%B3","مرحبا");await wait("استجابة HTTP من التطبيق · 201");
 assert.match(await view.textContent(),/api\.v1\.echo\|7\|س\|\|مرحبا/u);
 const raw=await download("stdout.log");receipt=JSON.parse(await download("result.json"));
 assert.equal(receipt.stdout.sha256,hash(raw));assert.equal(receipt.module_sha256,hash(await readFile(fixture+"/خدمة.wasm")));
 meta=JSON.parse(await download("request.json"));assert.deepEqual(meta,{kind:"http",method:"POST",target:"/api/v1/echo/7?name=%D8%B3",body:"مرحبا"});
 await submit("POST","/api/v1/echo/no");await wait("استجابة HTTP من التطبيق · 422");
 await submit("GET","/missing");await wait("استجابة HTTP من التطبيق · 404");
 await submit("GET","https://example.invalid/");await waitOutput("تعذّر موصل مَعْزَل");
 assert.equal(await view.isVisible(),false);
 // Malformed protocol result: verified guest success does not imply valid GUI.
 await open();await page.locator("#application-clear").click();
 await page.locator("#program").fill('اطبع "plain output"');
 await page.locator("#run-gui-app").click();await waitOutput("عقد نتيجة التطبيق غير صالح");
 assert.equal(await view.isVisible(),false);
 assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
 console.log("PASS actual Studio application broker: source GUI events, stale edit, real Burhan-Web artifact HTTP 200/201/422/404, passive HTML, invalid request/result");
}finally{await browser.close()}
