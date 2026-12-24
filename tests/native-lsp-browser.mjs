// Actual Studio standalone page served by the explicit local Linux LSP host.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const base=process.env.BURHAN_STUDIO_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+\/$/u);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:["--no-sandbox"]});
const page=await browser.newPage();
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const pageOutput=()=>page.locator("#output").textContent();
const check=async text=>{
 await page.locator("#check").click();
 await page.waitForFunction(text=>document.querySelector("#output").textContent.includes(text)
   && !document.querySelector("#check").disabled,text,{timeout:65000});
};
const selectFile=async name=>{
 const button=page.locator("#files button").filter({has:page.locator("bdi",{hasText:name})});
 await button.click();
};
const importProject=async files=>{
 const data={format:"burhan-ide-project",version:1,current:"رئيسي.برهان",files};
 page.once("dialog",d=>d.accept());
 await page.locator("#project-input").setInputFiles({name:"workspace.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
 await page.waitForFunction(()=>document.querySelector("#file-name").value==="رئيسي.برهان");
};
try{
 await page.goto(base);
 await page.locator("#program").waitFor();
 assert.equal(await page.evaluate(()=>typeof globalThis.burhanNativeDiagnostics),"function");
 const entry={name:"رئيسي.برهان",source:'استورد "مجلد/وحدة.burhan"\nاطبع 1',mode:"app"};
 const bad='اطبع "ع🙂"، )\n';
 await importProject([entry,
   {name:"مجلد/وحدة.burhan",source:bad,mode:"app"},
   {name:"مجلد/وَحدة.burhan",source:'اطبع 2',mode:"app"}]);
 await check("توقعت تعبيرا");
 assert.match(await pageOutput(),/مجلد\/وحدة\.burhan، السطر 1/u);
 await page.locator("#show-problems").click();
 await page.locator("#problems-list .problem-row button").click();
 assert.equal(await page.locator("#file-name").inputValue(),"مجلد/وحدة.burhan");
 const selection=await page.locator("#program").evaluate(n=>({start:n.selectionStart,end:n.selectionEnd,text:n.value.slice(n.selectionStart,n.selectionEnd)}));
 assert.deepEqual(selection,{start:12,end:13,text:")"});
 // Unsaved edit (stored only in Studio's draft) clears the imported diagnostic.
 await page.locator("#program").fill('اطبع "ع🙂"\n');
 await selectFile("رئيسي.برهان");
 await check("فحص LSP الأصلي المشروع المربوط");
 assert.equal(await page.locator("#problems-list .problem-row").count(),0);
 // An earlier version must not overwrite a newer edit.
 await selectFile("مجلد/وحدة.burhan");
 await page.locator("#program").fill(bad);
 await selectFile("رئيسي.برهان");
 await page.route("**/__burhan/diagnostic",async route=>{await new Promise(r=>setTimeout(r,900));await route.continue()});
 await page.locator("#check").click();
 await page.waitForFunction(()=>document.querySelector("#engine-status").textContent.includes("LSP الأصلي"));
 await selectFile("مجلد/وحدة.burhan");
 await page.locator("#program").fill('اطبع "ع🙂"\n');
 await selectFile("رئيسي.برهان");
 await page.waitForFunction(()=>document.querySelector("#output").textContent.includes("تغيّر المشروع")&&!document.querySelector("#check").disabled);
 await page.unroute("**/__burhan/diagnostic");
 assert.equal(await page.locator("#problems-list .problem-row").count(),0);
 // Two individually legal files can exceed the 32 KiB v1 LSP buffer.
 const pad="# "+ "a".repeat(17900)+"\n";
 let nativeRequests=0;
 page.on("request",r=>{if(r.url().endsWith("/__burhan/diagnostic"))nativeRequests++});
 await importProject([{...entry,source:entry.source+"\n"+pad},{name:"مجلد/وحدة.burhan",source:pad+"اطبع 2",mode:"app"}]);
 await check("تجاوز المصدر المربوط حد LSP الأصلي");
 assert.match(await pageOutput(),/دون اقتطاع/u);
 assert.match(await pageOutput(),/صحيحة/u);
 assert.equal(nativeRequests,0,"oversized source must never reach the native endpoint");
 await importProject([{...entry,source:'استورد "مجلد/مفقود.برهان"\nاطبع 1'},{name:"مجلد/مَفقود.برهان",source:"اطبع 2",mode:"app"}]);
 await page.locator("#check").click();
 await page.waitForFunction(()=>!document.querySelector("#check").disabled&&document.querySelector("#output").hasAttribute("data-error"),null,{timeout:65000});
 assert.match(await pageOutput(),/مفقود/u);
 assert.equal(nativeRequests,0,"missing exact import must not reach LSP");
 await importProject([{...entry},{name:"مجلد/وحدة.burhan",source:'استورد "../رئيسي.برهان"\nاطبع 2',mode:"app"}]);
 await page.locator("#check").click();
 await page.waitForFunction(()=>!document.querySelector("#check").disabled&&document.querySelector("#output").hasAttribute("data-error"),null,{timeout:65000});
 assert.equal(nativeRequests,0,"cycle or forbidden path must not reach LSP");
 assert.deepEqual(errors,[]);
 console.log("PASS Studio browser → native LSP → imported UTF-16 problem, draft clearing, stale reply, oversized Wasm fallback");
}finally{await browser.close()}
