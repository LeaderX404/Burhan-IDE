// Optional release gate: actual Chromium, not the Node VM regression fixtures.
// Run with a local Playwright installation: node tests/browser-smoke.mjs
// Or validate a deployed candidate: node tests/browser-smoke.mjs https://host/project/
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { readFile, stat, mkdtemp, writeFile, rm } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../",import.meta.url));
const mime = {".html":"text/html; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8",".wasm":"application/wasm",".burhan":"text/plain; charset=utf-8",
  ".json":"application/json",".png":"image/png"};
const server = createServer(async (req,res) => {
  try {
    const path = resolve(root, "." + decodeURIComponent(new URL(req.url,"http://localhost").pathname));
    if (!path.startsWith(root.endsWith(sep) ? root : root+sep)) throw Error("outside");
    const file=(await stat(path)).isDirectory() ? resolve(path,"index.html") : path;
    const type=mime[extname(file)];
    if(!type) throw Error("unsupported");
    const data=await readFile(file);
    res.writeHead(200,{"Content-Type":type,"Content-Length":data.length,"Cache-Control":"no-store"});
    res.end(data);
  } catch {res.writeHead(404);res.end();}
});
let browser;
const result=[];
const base = process.argv[2] ? new URL(process.argv[2]) : null;
if(base && !["https:","http:"].includes(base.protocol)) throw Error("Use an HTTP(S) preview URL.");
if(base && !base.pathname.endsWith("/")) base.pathname+="/";

async function scenario(title, body) {
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  try {
    await body(page,context);
    assert.deepEqual(errors,[],title+" browser errors");
    result.push(title);
    console.log("PASS",title);
  } finally {await context.close();}
}
async function ready(page){
  await page.locator("#program").waitFor();
  await page.waitForFunction(()=>document.querySelector("#program").value.length>0);
  assert.equal(await page.locator("#backend option").count(),1);
  assert.equal(await page.locator("#backend").inputValue(),"sovereign");
}
async function run(page,source,expected){
  await page.locator("#program").fill(source);
  await page.locator("#run").click();
  await page.waitForFunction(text=>document.querySelector("#output").textContent.trim()===text,expected,{timeout:65000});
}
async function project(page){
  const data={format:"burhan-ide-project",version:1,current:"رئيسي.برهان",files:[
    {name:"رئيسي.برهان",source:'استورد "جزء.burhan"\nاطبع_سطر قيمة()',mode:"app"},
    {name:"جزء.burhan",source:"دالة قيمة()\n أرجع 42\nنهاية",mode:"app"},
    {name:"اختبار.برهان",source:'اطبع_سطر "نجح: مستقل"',mode:"app"}
  ]};
  page.once("dialog",dialog=>dialog.accept());
  await page.locator("#project-input").setInputFiles({name:"burhan-test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
  await page.waitForFunction(()=>document.querySelector("#program").value.includes("قيمة()"));
  await page.locator("#run").click();
  await page.waitForFunction(()=>document.querySelector("#output").textContent.trim()==="42",null,{timeout:65000});
  const source = await page.locator("#program").inputValue();
  const position = source.lastIndexOf("قيمة");
  await page.locator("#program").evaluate((node,pos)=>{node.focus();node.setSelectionRange(pos,pos);},position);
  await page.locator("#program").press("F12");
  await page.waitForFunction(()=>document.querySelector("#program").value.startsWith("دالة قيمة"),null,{timeout:15000});
  assert.equal(await page.locator("#program").evaluate(node=>node.value.slice(node.selectionStart,node.selectionEnd)),"قيمة");
  await page.locator("#program").press("F1");
  await page.locator("#palette-query").fill("ارجع إلى الموضع السابق");
  await page.locator("#palette-results [role=option]").first().click();
  await page.waitForFunction(()=>document.querySelector("#program").value.includes('استورد "جزء.burhan"'));
  await page.locator("#program").press("Control+p");
  await page.locator("#palette-query").fill("رئيسي.برهان");
  await page.locator("#palette-results [role=option]").first().click();
  assert.equal(await page.locator("#file-name").inputValue(),"رئيسي.برهان");
  await page.locator("#test-project").click();
  await page.waitForFunction(()=>document.querySelector("#output").textContent.includes("نجح 1 · فشل 0"),null,{timeout:65000});
}
async function navigation(page) {
  await page.locator("#program").fill("أ\n😀ب\nآخر");
  await page.locator("#program").press("Control+g");
  await page.locator("#palette-query").fill(":٢:۲");
  await page.locator("#palette-results [role=option]").waitFor();
  await page.locator("#palette-query").press("Enter");
  await page.waitForFunction(()=>!document.querySelector("#quick-palette").open);
  assert.equal(await page.locator("#program").evaluate(input=>input.selectionStart),4);
}
async function studioSettings(page) {
  await page.locator("#studio-settings-open").click();
  await page.locator("#studio-font").selectOption("21");
  await page.locator("#studio-theme").selectOption("contrast");
  await page.locator("#studio-direction").selectOption("ltr");
  await page.locator("#studio-lines").uncheck();
  await page.locator("#studio-settings button[type=submit]").click();
  assert.equal(await page.locator(".workspace").getAttribute("data-theme"),"contrast");
  assert.equal(await page.locator("#program").evaluate(node=>getComputedStyle(node).fontSize),"21px");
  await page.reload();
  await ready(page);
  await page.locator("#studio-settings-open").click();
  assert.equal(await page.locator("#studio-font").inputValue(),"21");
  assert.equal(await page.locator("#studio-theme").inputValue(),"contrast");
  assert.equal(await page.locator("#studio-direction").inputValue(),"ltr");
  assert.equal(await page.locator("#studio-lines").isChecked(),false);
  await page.locator("#studio-settings-reset").click();
  await page.locator("#studio-settings button[type=submit]").click();
}
async function dialogue(page){
  await page.locator("#notebook-toggle").click();
  await page.locator("#dialog-text").fill("احسب 3 + 5");
  await page.locator("#dialog-send").click();
  const yes=page.locator("#dialog-options").getByRole("button",{name:"نعم",exact:true});
  await yes.waitFor({timeout:30000});
  await yes.click();
  await page.waitForFunction(()=>[...document.querySelectorAll("#dialog-history p")].some(p=>p.textContent.trim()==="8"));
}
try {
  if(!base) await new Promise(resolve=>server.listen(Number(process.env.BURHAN_TEST_PORT || 0),"127.0.0.1",resolve));
  const httpBase=base ?? new URL("http://127.0.0.1:"+server.address().port+"/");
  browser=await chromium.launch({headless:true, ...(process.env.BURHAN_CHROMIUM ? {executablePath:process.env.BURHAN_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]} : {})});
  if(!base) await scenario("standalone file: UTF-8 compile, import, native navigation, notebook",async page=>{
    await page.goto(pathToFileURL(resolve(root,"Burhan-Editor.html")).href);
    await ready(page);
    await run(page,'اطبع_سطر "برهان"',"برهان");
    await project(page);
    await navigation(page);
    await studioSettings(page);
    await dialogue(page);
  });
  if(!base) await scenario("Hazm CLI lock handoff: exact offline download, size warning, explicit project run",async(page,context)=>{
    const folder=await mkdtemp(resolve(tmpdir(),"burhan-hazm-handoff-"));
    try {
      await context.setOffline(true);
      await page.goto(pathToFileURL(resolve(root,"Burhan-Editor.html")).href);
      await ready(page);
      await run(page,'اطبع_سطر "قبل"',"قبل");
      const draft=await page.locator("#program").inputValue();
      const before=await page.locator("#output").textContent();
      const fixture=resolve(root,"tests/fixtures/hazm-0.2.1");
      for (const [name, packages, bytes, checksum] of [
        ["v1",["أساس@1.0.0","تحية@1.0.0"],null,null],
        ["v2",["أساس@1.0.0","تحية@1.1.0","مساعد@1.0.0"],null,null],
        ["كبير",null,36188,"220dedf0c3add3f51996dc367ee01f8096117aa56c118904c828ae5fb20bd3dc"],
      ]) {
        await page.locator("#ecosystem-open").click();
        await page.locator("#ecosystem-hazm").click();
        assert.equal(await page.locator("#hazm-file").getAttribute("accept"),null);
        await page.locator("#hazm-file").setInputFiles(resolve(fixture,name+".قفل"));
        await page.locator("#hazm-download").waitFor({timeout:65000});
        const message=await page.locator("#hazm-status").textContent();
        const displayed=await page.locator("#hazm-packages li").allTextContents();
        if (packages) assert.deepEqual(displayed,packages);
        else assert.equal(displayed.length,3);
        const downloadPromise=page.waitForEvent("download");
        await page.locator("#hazm-download").click();
        const download=await downloadPromise;
        assert.equal(download.suggestedFilename(),"حزم-مستعادة.برهان");
        const downloaded=await readFile(await download.path());
        assert(message.includes(String(downloaded.length)+" بايت"));
        if (packages) {
          assert.deepEqual(downloaded, await readFile(resolve(fixture,name+".برهان")));
          assert(!message.includes("يتجاوز حد"));
          if(name==="v1") await download.saveAs(resolve(folder,download.suggestedFilename()));
        } else {
          assert.equal(downloaded.length,bytes);
          assert.equal(createHash("sha256").update(downloaded).digest("hex"),checksum);
          assert(message.includes("يتجاوز حد فتح ملف واحد"));
        }
        await page.locator("#hazm-dialog form button").click();
        assert.equal(await page.locator("#program").inputValue(),draft);
        assert.equal(await page.locator("#output").textContent(),before);
      }
      await writeFile(resolve(folder,"رئيسي.برهان"),'استورد "حزم-مستعادة.برهان"\nاطبع_سطر ترحيب()\n');
      page.once("dialog",dialog=>dialog.accept());
      await page.locator("#folder-input").setInputFiles(folder);
      await page.waitForFunction(()=>document.querySelector("#file-name").value==="رئيسي.برهان",null,{timeout:15000});
      await page.locator("#run").click();
      await page.waitForFunction(()=>document.querySelector("#output").textContent.trim()==="مرحبًا من برهان",null,{timeout:65000});
    } finally {
      await rm(folder,{recursive:true,force:true});
    }
  });
  await scenario("modular HTTP: verified service worker, offline reload, real import",async(page,context)=>{
    await page.goto(new URL("web/index.html",httpBase).href);
    await ready(page);
    await page.waitForFunction(()=>document.querySelector("#offline").textContent==="جاهز للعمل بلا إنترنت.",null,{timeout:45000});
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
    await context.setOffline(true);
    await page.reload();
    await ready(page);
    await project(page);
    await navigation(page);
  });
  await scenario("Arabic linked file: explicit save and conflict detection (controlled handle)",async page=>{
    await page.addInitScript(()=>{
      let bytes=new TextEncoder().encode('اطبع_سطر 1'),writes=0;
      const handle={
        async getFile(){return new File([bytes],"دَرس.برهان");},
        async createWritable(){let pending;writes++;return {async write(v){pending=new Uint8Array(v)},async close(){bytes=pending},async abort(){}}}
      };
      window.showOpenFilePicker=async opts=>{if("types" in opts) throw Error("Arabic suffix filters are invalid");return [handle];};
      window.__testDisk={text:()=>new TextDecoder().decode(bytes),writes:()=>writes,external:()=>{bytes=new TextEncoder().encode("# تعديل خارجي")}};
    });
    await page.goto(new URL("web/index.html",httpBase).href);
    await ready(page);
    await page.locator("#studio-open-linked").click();
    await page.waitForFunction(()=>document.querySelector("#file-name").value==="دَرس.برهان");
    await page.locator("#program").fill("اطبع_سطر 42");
    await page.locator("#studio-save").click();
    await page.waitForFunction(()=>window.__testDisk.text()==="اطبع_سطر 42");
    await page.evaluate(()=>window.__testDisk.external());
    await page.locator("#program").fill("اطبع_سطر 99");
    await page.locator("#studio-save").click();
    await page.waitForFunction(()=>document.querySelector("#editor-status").textContent.includes("تغيّر الملف"));
    assert.equal(await page.evaluate(()=>window.__testDisk.text()),"# تعديل خارجي");
    assert.equal(await page.evaluate(()=>window.__testDisk.writes()),1);
  });
  await scenario("installable standalone HTTP: offline PWA and sovereign compiler",async(page,context)=>{
    await page.goto(new URL("Burhan-Editor.html",httpBase).href);
    await ready(page);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:45000});
    await context.setOffline(true);
    await page.reload();
    await ready(page);
    await run(page,'اطبع_سطر 42',"42");
  });
  await scenario("mobile responsive layout: editor remains usable",async page=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto(new URL("Burhan-Editor.html",httpBase).href);
    await ready(page);
    const size=await page.locator("#program").boundingBox();
    assert(size && size.width>150 && size.height>80);
    await run(page,'اطبع_سطر "مرحبا"',"مرحبا");
  });
  console.log(JSON.stringify({browser:browser.version(),passed:result.length,results:result}));
} finally {
  await browser?.close();
  if(server.listening) await new Promise(resolve=>server.close(resolve));
}
