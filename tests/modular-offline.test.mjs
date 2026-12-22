import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, webcrypto } from "node:crypto";
import { runInNewContext } from "node:vm";
import { runBrowser, runEditorCore } from "../web/sovereign-browser.mjs";
import { linkProgram } from "../web/linker.mjs";

const script = await readFile(new URL("../web/sw.js", import.meta.url), "utf8");
const assets = JSON.parse(/^const assets = (.*); \/\/ generated-modular-assets$/mu.exec(script)[1]);
const version = /^const cacheName = prefix \+ "(v1-[a-f0-9]{16})";/mu.exec(script)[1];
const scope = "https://editor.example.invalid/project/web/";
const prefix = "burhan-modular:" + scope + ":";
const key = name => new URL(name, scope).href;
const bodies = new Map(await Promise.all(Object.keys(assets).map(async name =>
  [name, await readFile(new URL("../web/" + name, import.meta.url))])));
const types = {html:"text/html",css:"text/css",js:"text/javascript",wasm:"application/wasm",text:"application/octet-stream"};

function harness({fault, shared = new Map([[prefix+"old",new Map()],["unrelated",new Map()]])} = {}) {
  const listeners = new Map(), downloads = [];
  let online = true, skipped = false, claimed = false;
  runInNewContext(script, {
    URL, Response, Headers, Uint8Array, crypto: webcrypto,
    self:{registration:{scope},addEventListener(type,fn){listeners.set(type,fn);},
      skipWaiting(){skipped=true;},clients:{async claim(){claimed=true;}}},
    caches:{
      async open(name) {
        if (!shared.has(name)) shared.set(name,new Map());
        return {async put(url,response){shared.get(name).set(url,response.clone());}};
      },
      async match(url,{cacheName}){return shared.get(cacheName)?.get(url)?.clone();},
      async keys(){return [...shared.keys()];},
      async delete(name){return shared.delete(name);}
    },
    async fetch(url,options) {
      assert(online, "unexpected network access");
      assert.equal(typeof url,"string");
      const name=url.slice(scope.length);
      assert(Object.hasOwn(assets,name), "unexpected download "+url);
      assert.equal(options.credentials,"omit");
      assert.equal(options.redirect,"error");
      assert.equal(options.mode,"same-origin");
      downloads.push(name);
      const body=bodies.get(name), broken=fault?.name===name ? fault.type : "";
      if (broken==="missing") return new Response("",{status:404});
      if (broken==="redirect") throw Error("redirect");
      const bytes=broken==="overflow"?Buffer.concat([body,Buffer.from("x")]):
        broken==="short"?body.subarray(0,-1):broken==="digest"?Buffer.from(body.map((b,i)=>i===0?b^1:b)):body;
      return new Response(bytes,{headers:{"Content-Type":broken==="mime"?"image/png":types[assets[name].kind]}});
    }
  });
  function event(type) {
    let pending;
    listeners.get(type)({waitUntil(p){pending=p;}});
    assert.ok(pending);
    return pending;
  }
  function request(name, {method="GET",headers=new Headers(),mode="cors"}={}) {
    let pending;
    listeners.get("fetch")({request:{url:key(name),method,headers,mode},respondWith(p){pending=p;}});
    return pending;
  }
  async function ready(source=key("index.html"),type="window") {
    let pending, reply, closed=false;
    listeners.get("message")({data:{type:"CACHE_IDE",urls:["https://example.invalid/private"]},
      source:{type,url:source},ports:[{postMessage(r){reply=r;},close(){closed=true;}}],
      waitUntil(p){pending=p;}});
    assert.ok(pending);
    await pending;
    assert(closed);
    return reply;
  }
  return {shared,downloads,event,request,ready,state:()=>[skipped,claimed],offline(){online=false;}};
}

test("native modular catalog matches every published byte and local module dependency",async()=>{
  for (const [name,spec] of Object.entries(assets)) {
    const bytes=bodies.get(name);
    assert.equal(bytes.length,spec.size,name);
    assert.equal(createHash("sha256").update(bytes).digest("hex"),spec.sha256,name);
    if(spec.kind==="js"){
      for(const match of bytes.toString().matchAll(/(?:from\s+|import\s*\(\s*|new URL\(\s*)["']\.\/([\w.-]+)["']/gu)){
        if(match[1]!=="sw.js") assert(Object.hasOwn(assets,match[1]),name+" → "+match[1]);
      }
    }
  }
  for(const old of ["runtime.mjs","transport.mjs","compiler.wasm","navigation.mjs"]) assert(!Object.hasOwn(assets,old),old);
  for(const name of ["index.html","ide.css","runner.mjs","suite.mjs","preview.mjs","sovereign-seed.wasm","ide-core.wasm","ide-notebook.wasm","ide-nasaq.wasm","ide-hazm.wasm","marsum.burhan","daftar.burhan"])
    assert(Object.hasOwn(assets,name),name);
});

test("modular editor installs an exact snapshot, waits for activation, and runs cached Burhan with imports offline", async()=>{
  const h=harness();
  await h.event("install");
  assert.deepEqual(h.downloads,Object.keys(assets));
  assert.deepEqual(h.state(),[false,false]);
  assert(h.shared.has(prefix+"old"));
  await h.event("activate");
  assert.deepEqual(h.state(),[false,true]);
  assert(!h.shared.has(prefix+"old"));
  assert(h.shared.has("unrelated"));
  h.offline();
  assert.equal((await h.ready()).ok,true);
  for(const name of Object.keys(assets))
    assert.deepEqual(Buffer.from(await (await h.request(name)).arrayBuffer()),bodies.get(name),name);
  assert.deepEqual(Buffer.from(await (await h.request("?demo=1",{mode:"navigate"})).arrayBuffer()),bodies.get("index.html"));
  const cached=async name=>new Uint8Array(await (await h.request(name)).arrayBuffer());
  const compiler=await WebAssembly.compile(await cached("sovereign-seed.wasm"));
  const core=await WebAssembly.compile(await cached("ide-core.wasm"));
  const source='استورد "جزء.burhan"\nاطبع_سطر قيمة()';
  const files=new Map([["جزء.burhan","دالة قيمة()\n أرجع 42\nنهاية"]]);
  const linked=await linkProgram(source,async name=>new TextDecoder().decode(await cached(name)),files,"main.burhan",input=>runEditorCore(core,input));
  const build=await runBrowser(compiler,{args:["entry.burhan","-o","program.wasm"],files:new Map([["entry.burhan",linked.source]])});
  assert.equal(build.status,0,build.stderr);
  const result=await runBrowser(build.files.get("program.wasm"));
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),"42");
});

test("offline cache excludes private data, unknown requests and outside callers",async()=>{
  const h=harness();await h.event("install");await h.event("activate");
  const count=h.downloads.length;
  for(const [name,options] of [
    ["unknown.burhan",{}],["ide.mjs?private=1",{}],["../index.html",{}],
    ["https://else.invalid/ide.mjs",{}],["ide.mjs",{method:"POST"}],
    ["sovereign-seed.wasm",{headers:new Headers({range:"bytes=0-8"})}]
  ]) assert.equal(h.request(name,options),undefined,name);
  assert.equal((await h.ready("https://else.invalid/web/index.html")).ok,false);
  assert.equal((await h.ready(key("ide.mjs"))).ok,false);
  assert.equal((await h.ready(key("index.html"),"worker")).ok,false);
  assert.equal(h.downloads.length,count);
});

test("failed downloads or integrity mismatches never replace the previous modular release",async()=>{
  for(const type of ["missing","redirect","short","overflow","digest","mime"]){
    const h=harness({fault:{name:"ide-nasaq.wasm",type}});
    await assert.rejects(h.event("install"),undefined,type);
    assert.deepEqual([...h.shared.keys()],[prefix+"old","unrelated"],type);
    assert.deepEqual(h.state(),[false,false]);
  }
});

test("missing cached asset fails closed and cannot claim offline readiness",async()=>{
  const h=harness();await h.event("install");await h.event("activate");h.offline();
  h.shared.get(prefix+version).delete(key("ide-core.wasm"));
  assert.equal((await h.request("ide-core.wasm")).status,503);
  assert.equal((await h.ready()).ok,false);
});
