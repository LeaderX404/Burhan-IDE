import test from "node:test";
import assert from "node:assert/strict";
import {readFile, writeFile, mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const script=fileURLToPath(new URL("../scripts/announcement.mjs",import.meta.url));
test("published preview produces deterministic draft files preserving the release notes as literal text",async()=>{
 const temp=await mkdtemp(join(tmpdir(),"burhan-announcement-"));
 try {
  const event=join(temp,"event.json"), out=join(temp,"out");
  const note="ملاحظة تقنية\n$() <script> harmless literal";
  const release={tag_name:"v0.2.0-preview",name:"معاينة",body:note,published_at:"2026-12-29T00:00:00Z",html_url:"https://github.com/LeaderX404/Burhan-IDE/releases/tag/v0.2.0-preview",prerelease:true,draft:false};
  await writeFile(event,JSON.stringify({release}));
  execFileSync(process.execPath,[script,event,out]);
  const ar=await readFile(join(out,"ar.txt"),"utf8"),en=await readFile(join(out,"en.txt"),"utf8");
  assert(ar.includes("[مسودة للمراجعة]"));assert(en.includes("[Draft for review]"));assert(ar.includes(note));assert(en.includes(note));
  execFileSync(process.execPath,[script,event,out]);
  assert.equal(await readFile(join(out,"ar.txt"),"utf8"),ar);
  assert.equal(await readFile(join(out,"en.txt"),"utf8"),en);
  await writeFile(event,JSON.stringify({release:{...release,draft:true}}));
  assert.throws(()=>execFileSync(process.execPath,[script,event,join(temp,"invalid")],{stdio:"pipe"}));
 }finally{await rm(temp,{recursive:true,force:true});}
});
