import { test } from "node:test";
import assert from "node:assert/strict";
import { File } from "node:buffer";
import { readFile } from "node:fs/promises";
import { readDiskFile,saveDiskFile } from "../web/disk.mjs";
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
  for(const path of ["index.html","Burhan-Editor.html","web/Burhan-Editor.html","web/index.html"]){
    const html=await readFile(new URL("../"+path,import.meta.url),"utf8");
    for(const id of ["studio-open-linked","studio-save","studio-settings","studio-font","studio-theme","studio-direction","studio-lines","studio-update","studio-release","studio-check-updates"]) assert.match(html,new RegExp('id="'+id+'"'),path);
    assert.match(html,/015c2b0351352f73406d5db883692f7297cbf69a4d376a93fab1c072d3e435cd/);
    assert.match(html,/برهان \| Studio/);
  }
});
