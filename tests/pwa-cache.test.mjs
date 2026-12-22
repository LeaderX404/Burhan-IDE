import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");
const scope = "https://editor.example.invalid/";
const prefix = "burhan-editor-shell:" + scope + ":";
const meta = "burhan-editor-choice:" + scope;
const root = "Burhan-Editor.html";
const optional = "web/Burhan-Editor.html";
const paths = [root, optional, "manifest.json", "icons/icon-32.png", "icons/icon-192.png", "icons/icon-512.png"];
const original = new Map(await Promise.all(paths.map(async path=>[path,await readFile(new URL("../"+path,import.meta.url))])));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function worker({revision="a", missing, corrupt, redirected, shared = new Map()}={}) {
  const listeners=new Map(), reads=[];
  let skipped=false,claimed=false,pending;
  const content=Object.fromEntries(paths.map(path=>[path,path===root?Buffer.from("release "+revision):original.get(path)]));
  const version="v2-"+revision.repeat(16);
  const fixture=script.replace(/"v2-[0-9a-f]{16}"; \/\/ generated-bundle-revision/u,JSON.stringify(version)+"; // generated-bundle-revision")
    .replace(/^const integrity = .*; \/\/ generated-install-integrity$/mu,
      "const integrity = "+JSON.stringify(Object.fromEntries(paths.map(path=>[path,hash(content[path])])) )+";");
  runInNewContext(fixture,{
    URL, Response, Headers, crypto:webcrypto, Uint8Array,
    self:{
      registration:{scope},addEventListener(type,fn){listeners.set(type,fn);},
      async skipWaiting(){skipped=true;},clients:{async claim(){claimed=true;},async matchAll(){return [];}}
    },
    caches:{
      async open(name){
        assert.equal(pending,undefined);
        if(!shared.has(name)) shared.set(name,new Map());
        const bucket=shared.get(name);
        return {async put(url,response){bucket.set(url,response.clone());}};
      },
      async match(url,{cacheName}){return shared.get(cacheName)?.get(url)?.clone();},
      async keys(){return [...shared.keys()];},
      async delete(name){shared.delete(name);}
    },
    async fetch(url,options){
      assert.equal(typeof url,"string","a pinned release cannot fall through to network");
      assert.equal(pending,undefined);
      assert.equal(options.credentials,"omit");
      assert.equal(options.redirect,"error");
      const path=new URL(url).pathname.slice(1);
      reads.push(path);
      if(path===redirected)throw Error("redirected");
      if(path===missing)return new Response("",{status:404});
      pending=path;
      const mime=path.endsWith(".png")?"image/png":path.endsWith(".json")?"application/manifest+json":"text/html";
      const response=new Response(path===corrupt?"wrong":content[path],{headers:{"Content-Type":mime}});
      return {
        ok:true,status:200,headers:response.headers,body:{getReader(){
          const reader=response.body.getReader();
          return {async read(){const r=await reader.read();if(r.done)pending=undefined;return r;},
            releaseLock(){reader.releaseLock();},cancel(){pending=undefined;return reader.cancel();}};
        }}
      };
    }
  });
  function event(type){
    let task;
    listeners.get(type)({waitUntil(p){task=p;}});
    assert.ok(task);
    return task;
  }
  function navigate(path,headers=new Headers()){
    let response;
    listeners.get("fetch")({request:{method:"GET",url:scope+path,headers},respondWith(value){response=value;}});
    return response;
  }
  async function send(type,value,source=scope+root){
    let promise,result;
    listeners.get("message")({data:{type,revision:value},source:{url:source},
      ports:[{postMessage(data){result=data;}}],waitUntil(p){promise=p;}});
    if(promise)await promise;
    return result;
  }
  return {reads,shared,event,navigate,send,version,state:()=>[skipped,claimed]};
}
const status="BURHAN_RELEASE_STATUS",apply="BURHAN_APPLY_RELEASE";

test("first install downloads verified assets serially; offline shell ignores only navigation query/fragment",async()=>{
  const w=worker();
  await w.event("install");
  assert.deepEqual(w.reads,paths);
  assert.deepEqual(w.state(),[true,false]);
  await w.event("activate");
  assert.deepEqual(w.state(),[true,true]);
  assert.ok(w.shared.has(meta));
  assert.equal((await w.send(status)).available,null);
  assert.equal(await (await w.navigate(root+"?refresh=1#code=private")).text(),"release a");
  assert.equal(w.navigate("remote-app.mjs"),undefined);
  assert.equal(w.navigate(root,new Headers({range:"bytes=0-8"})),undefined);
});
test("a staged release never changes selected bytes until an explicit version-matched command",async()=>{
  const a=worker();await a.event("install");await a.event("activate");
  const b=worker({revision:"b",shared:a.shared});await b.event("install");await b.event("activate");
  assert.equal(await (await b.navigate(root)).text(),"release a");
  assert.equal((await b.send(status)).available,b.version);
  assert.equal((await b.send(apply,a.version)).ok,false);
  assert.equal(await b.send(apply,b.version,scope+"untrusted.html"),undefined);
  // A worker restart sees the same local selection even if all tabs have been closed.
  const restarted=worker({revision:"b",shared:a.shared});
  assert.equal(await (await restarted.navigate(root)).text(),"release a");
  assert.equal((await restarted.send(apply,b.version)).active,b.version);
  assert.equal(await (await restarted.navigate(root)).text(),"release b");
  assert.equal((await restarted.send(status)).available,null);
  const c=worker({revision:"c",shared:a.shared});await c.event("install");await c.event("activate");
  assert.equal(a.shared.has(prefix+a.version),false);
  assert.equal(await (await c.navigate(root)).text(),"release b");
});
test("required missing, redirected or digest-invalid files cannot stage or replace the old release",async()=>{
  const a=worker();await a.event("install");await a.event("activate");
  for(const fault of [{missing:paths.at(-1)},{redirected:paths.at(-1)},{corrupt:root}]){
    const b=worker({revision:"b",shared:a.shared,...fault});
    await assert.rejects(b.event("install"));
    assert.deepEqual(b.state(),[false,false]);
    assert.equal(a.shared.has(prefix+b.version),false);
    assert.equal(await (await b.navigate(root)).text(),"release a");
  }
});
test("root-only deployment may omit the optional second shell without unpinned fallback",async()=>{
  const w=worker({missing:optional});await w.event("install");await w.event("activate");
  assert.equal((await w.navigate(optional)).status,404);
  assert.equal(await (await w.navigate(root)).text(),"release a");
});
