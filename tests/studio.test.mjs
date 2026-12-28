import { test } from "node:test";
import assert from "node:assert/strict";
import { File } from "node:buffer";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { readDiskFile,saveDiskFile,diskPickerOptions } from "../web/disk.mjs";
function memoryDisk(initial) {
  let bytes=new TextEncoder().encode(initial), writes=0;
  return { current:()=>new TextDecoder().decode(bytes), writes:()=>writes,
    external:(text)=>{bytes=new TextEncoder().encode(text);},
    handle:{async getFile(){return new File([bytes],"برنامج.burhan");},
      async createWritable(){ writes++; let pending;
        return {async write(value){pending=value.slice();},async close(){bytes=pending;},async abort(){pending=undefined;}};}}
  };
}
test("explicit local save preserves exact UTF-8 Arabic and does not write on external conflict",async()=>{
  const disk=memoryDisk("اطبع_سطر ١\n");
  const original=await readDiskFile(disk.handle,32768);
  assert.equal(original.name,"برنامج.burhan");
  assert.equal(original.source,"اطبع_سطر ١\n");
  const baseline=await saveDiskFile(disk.handle,original.bytes,"اطبع_سطر \"أهلًا 🌙\"\n",32768);
  assert.equal(disk.current(),"اطبع_سطر \"أهلًا 🌙\"\n");
  disk.external("# تعديل مستقل");
  await assert.rejects(saveDiskFile(disk.handle,baseline,"غير متوقع",32768),/تغيّر الملف/);
  assert.equal(disk.current(),"# تعديل مستقل");
  assert.equal(disk.writes(),1);
});
test("file adapter rejects oversized or non-UTF8 reads and writes before opening a writable handle",async()=>{
  const disk=memoryDisk("أ".repeat(4));
  await assert.rejects(readDiskFile(disk.handle,5),/الحجم|حجم/);
  const {bytes}=await readDiskFile(disk.handle,20);
  await assert.rejects(saveDiskFile(disk.handle,bytes,"أ".repeat(11),20),/حجم/);
  assert.equal(disk.writes(),0);
  await assert.rejects(readDiskFile({getFile:async()=>new File([new Uint8Array([255])],"bad.burhan")},20));
});
test("all generated editors expose the new Studio controls, native seed identity, and real settings",async()=>{
  const bytes=await readFile(new URL("../wasm/sovereign/seed1.wasm",import.meta.url));
  const digest=createHash("sha256").update(bytes).digest("hex");
  const upstream=await readFile(new URL("../UPSTREAM",import.meta.url),"utf8");
  const revision=/^# Sovereign compiler: exact seed bytes from Burhan ([0-9a-f]{40})\./m.exec(upstream)?.[1];
  const blob=/^wasm\/sovereign\/seed1\.wasm ([0-9a-f]{40})$/m.exec(upstream)?.[1];
  assert.ok(revision && blob);
  assert.equal(createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex"),blob);
  for(const path of ["index.html","Burhan-Editor.html","web/Burhan-Editor.html","web/index.html"]){
    const html=await readFile(new URL("../"+path,import.meta.url),"utf8");
    for(const id of ["studio-open-linked","studio-save","studio-settings","studio-font","studio-theme","studio-direction","studio-lines","studio-update","studio-release","studio-check-updates"]) assert.match(html,new RegExp('id="'+id+'"'),path);
    assert.ok(html.includes(digest),path+" seed SHA-256");
    assert.ok(html.includes(revision),path+" seed revision");
    assert.match(html,/برهان \| Studio/);
  }
});

test("native picker preserves Arabic extensions without invalid ASCII-only suffix filters",()=>{
  assert.deepEqual(diskPickerOptions(),{multiple:false});
  assert.deepEqual(diskPickerOptions("مصادر/دَرس.برهان"),{suggestedName:"دَرس.برهان"});
  assert.deepEqual(diskPickerOptions("old.burhan"),{suggestedName:"old.burhan"});
});

test("the standalone distribution contains Apache-2.0 and the applicable notices",async()=>{
  const license=await readFile(new URL("../LICENSE",import.meta.url),"utf8");
  const notice=await readFile(new URL("../web/NOTICE",import.meta.url),"utf8");
  const repositoryNotice=await readFile(new URL("../NOTICE",import.meta.url),"utf8");
  // Only the Windows-only appendix may be omitted from the browser HTML.
  // A change to any other root notice must be mirrored in web/NOTICE.
  assert.equal(repositoryNotice, notice + "\nIncludes the pinned native Windows Mazal executables. Retain their\n" +
      "upstream license and notice in licenses/Mazal-LICENSE.txt and\n" +
      "licenses/Mazal-NOTICE.txt. See UPSTREAM for provenance.\n");
  for (const name of ["Mazal-LICENSE.txt","Mazal-NOTICE.txt"])
    assert.ok((await readFile(new URL("../licenses/"+name,import.meta.url))).length>0, name);
  for(const path of ["index.html","Burhan-Editor.html","web/Burhan-Editor.html"]){
    const html=await readFile(new URL("../"+path,import.meta.url),"utf8");
    assert.ok(html.includes(license),path+" Apache license");
    assert.ok(html.includes(notice),path+" Notice");
    for (const name of ["Marsum-MIT.txt","Nasaq-MIT.txt","Hazm-MIT.txt"]) {
      const licenseText=await readFile(new URL("../licenses/"+name,import.meta.url),"utf8");
      assert.ok(html.includes(licenseText),path+" "+name);
    }
  }
});
