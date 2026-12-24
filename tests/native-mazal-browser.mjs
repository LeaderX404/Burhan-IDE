// End-to-end: real compiler artifact -> released Mazal -> verified passive result.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
const base=process.env.BURHAN_STUDIO_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+\/$/u);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
const page=await browser.newPage({acceptDownloads:true});
const errors=[]; let calls=0;
page.on("pageerror",e=>errors.push(e.message));
page.on("request",r=>{if(r.url().endsWith("/__burhan/isolated"))calls++});
const wait=async text=>page.waitForFunction(text=>!document.querySelector("#run-isolated").disabled &&
  document.querySelector("#output").textContent.includes(text),text,{timeout:90000});
const output=()=>page.locator("#output").textContent();
const hash=b=>createHash("sha256").update(b).digest("hex");
const click=()=>page.locator("#run-isolated").click();
const dl=async name=>{
 const [file]=await Promise.all([page.waitForEvent("download"),page.locator('a[download="'+name+'"]').click()]);
 return readFile(await file.path());
};
try {
 await page.goto(base); await page.locator("#program").waitFor();
 assert.equal(await page.evaluate(()=>typeof globalThis.burhanNativeIsolated),"function");
 const files=[{name:"رئيسي.برهان",source:'استورد "وحدة.burhan"\nاطبع_سطر الرسالة()',mode:"app"},
 {name:"وحدة.burhan",source:'دالة الرسالة()\n   أرجع "نتيجة مَعْزَل <img src=x onerror=alert(1)>"\nنهاية',mode:"app"}];
 page.once("dialog",d=>d.accept());
 await page.locator("#project-input").setInputFiles({name:"workspace.json",mimeType:"application/json",
 buffer:Buffer.from(JSON.stringify({format:"burhan-ide-project",version:1,current:"رئيسي.برهان",files}))});
 await page.waitForFunction(()=>document.querySelector("#file-name").value==="رئيسي.برهان");
 await click(); await wait("نجح التشغيل المعزول");
 assert.equal(calls,1);
 assert.match(await output(),/نتيجة مَعْزَل <img src=x onerror=alert\(1\)>/u);
 assert.equal(await page.locator("#output img").count(),0);
 assert.equal(await page.locator("#preview-output").isVisible(),false);
 const stdout=await dl("stdout.log"),stderr=await dl("stderr.log"),raw=await dl("result.json"),receipt=JSON.parse(raw);
 assert.equal(receipt.exit_status,0); assert.equal(receipt.stdout.sha256,hash(stdout));
 assert.equal(receipt.stderr.sha256,hash(stderr)); assert.equal(receipt.stdout.bytes,stdout.length);
 assert.equal(receipt.stderr.bytes,stderr.length); assert.ok(stdout.toString().includes("نتيجة مَعْزَل"));
 assert.equal(await page.locator("#program").inputValue(),files[0].source);
 // Explicit nonzero result, no guest execution in browser.
 await page.locator("#program").fill('ارفض("توقف اختباري")'); await click(); await wait("حالة غير صفرية");
 assert.equal(calls,2); assert.ok(JSON.parse(await dl("result.json")).exit_status>0);
 // Stdin unsupported, no silent fallback.
 await page.locator("#show-input").click();
 await page.locator("#input").fill("مدخل محفوظ"); await click(); await wait("لا يدعم stdin");
 assert.equal(calls,2); assert.equal(await page.locator("#input").inputValue(),"مدخل محفوظ");
 await page.locator("#show-input").click();
 await page.locator("#input").fill("");
 // Delayed response and edit: don't mark native cancelled; discard stale result.
 await page.locator("#program").fill('اطبع_سطر "قديم"');
 await page.route("**/__burhan/isolated",async route=>{await new Promise(r=>setTimeout(r,1000));await route.continue()});
 await click(); await page.waitForFunction(()=>document.querySelector("#engine-status").textContent.includes("انتظر انتهاء المهلة"));
 assert.equal(await page.locator("#cancel").isVisible(),false);
 await page.locator("#program").fill('اطبع_سطر "جديد"');
 await wait("أُهملت النتيجة القديمة");
 assert.equal(await page.locator('a[download="result.json"]').count(),0);
 await page.unroute("**/__burhan/isolated");
 await click();await wait("نجح التشغيل المعزول"); assert.match(await output(),/جديد/u);
 // A long raw stream is retained separately from the bounded visual preview.
 await page.locator("#program").fill('اجعل ن = 0\nطالما ن < 3500\n    اطبع_سطر "'+"x".repeat(80)+'"\n    اجعل ن = ن + 1\nنهاية');
 await click();await wait("نجح التشغيل المعزول");
 const long=await dl("stdout.log"), longReceipt=JSON.parse(await dl("result.json"));
 assert.ok(long.length>262144); assert.equal(longReceipt.stdout.sha256,hash(long));
 assert.match(await output(),/اختُصر العرض فقط/u);
 // Transport error is not a guest failure or a fallback to ordinary execution.
 await page.route("**/__burhan/isolated",r=>r.fulfill({status:502,body:"failed"}));
 await click();await wait("لم يُستعمل تشغيل بديل");
 assert.equal(await page.locator('a[download="result.json"]').count(),0);
 // An ordinary standalone file must never route the isolated action to Run.
 const offline=await browser.newPage();
 await offline.goto(new URL("../Burhan-Editor.html",import.meta.url).href);
 await offline.locator("#program").waitFor();
 await offline.locator("#program").fill('اطبع "لا تشغيل بديل"');
 await offline.locator("#run-isolated").click();
 assert.match(await offline.locator("#output").textContent(),/مَعْزَل غير متاح/u);
 await offline.close();
 assert.deepEqual(errors,[]);
 console.log("PASS native Mazal: mixed imports, literal stdout, raw receipt/logs, nonzero, stdin rejection, stale edit, host error");
} finally{await browser.close()}
