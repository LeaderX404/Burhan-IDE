// Application releases are staged separately from the version the user selected.
const scope = new URL(self.registration.scope);
const prefix = "burhan-editor-shell:" + scope.href + ":";
const cacheName = prefix + "v2-3fcdadbdcf45071e"; // generated-bundle-revision
const stateCache = "burhan-editor-choice:" + scope.href;
const choiceKey = new URL(".burhan-selected-release",scope).href;
const root = new URL("Burhan-Editor.html", scope).href;
const optionalShell = new URL("web/Burhan-Editor.html", scope).href;
const assets = new Map([
  ["Burhan-Editor.html", /^text\/html$/i],
  ["web/Burhan-Editor.html", /^text\/html$/i],
  ["manifest.json", /^application\/(?:manifest\+)?json$/i],
  ["icons/icon-32.png", /^image\/png$/i],
  ["icons/icon-192.png", /^image\/png$/i],
  ["icons/icon-512.png", /^image\/png$/i],
].map(([path, type]) => [new URL(path, scope).href, type]));
const integrity = {"Burhan-Editor.html":"7ba61ebad992b3221338afc6092412170bfecdd4cccb6e2bdd1a910d20082610","web/Burhan-Editor.html":"b9993fc399b4aeed0c168f2130b72ee42b7d4f370e2d90e61fd48a14a4fdd2ed","manifest.json":"729cc1e2e51709569970f5c1bc5a048ec3c5610ef01f82ef8c22ba5c6693372c","icons/icon-32.png":"5d5830271a33bf1b08a736c504a4bc46038d21292782bebc4259ce3406c0f59c","icons/icon-192.png":"c82f027086acd8de520c9635919c60a20505f23ea6e55aca5e8dcf8373c9b9af","icons/icon-512.png":"1826e735d04ef76b5f402b92430700b19e03c7a3a71d0cd3f18d42b047472492"}; // generated-install-integrity

async function selectedRelease() {
  const saved = await caches.match(choiceKey, {cacheName:stateCache});
  if (!saved) return null;
  const name = await saved.text();
  if (!name.startsWith(prefix) || !/^v2-[0-9a-f]{16}$/u.test(name.slice(prefix.length)))
    throw new Error("سجل الإصدار المحلي غير صالح.");
  return name;
}
async function selectRelease(name) {
  if (!await caches.match(root,{cacheName:name})) throw new Error("الإصدار غير مكتمل.");
  const cache = await caches.open(stateCache);
  await cache.put(choiceKey,new Response(name));
}
async function verifiedBody(response, path) {
  // A valid release is an exact set of published bytes. Partial server deploys must not mix releases.
  const limit = 8 * 1024 * 1024;
  if (Number(response.headers.get("Content-Length")) > limit) throw new Error("أصل التطبيق أكبر من الحد.");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new Error("أصل التطبيق أكبر من الحد.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(()=>{});
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let at=0;
  for(const chunk of chunks) { bytes.set(chunk,at); at+=chunk.byteLength; }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
    byte=>byte.toString(16).padStart(2,"0")).join("");
  if (hash !== integrity[path]) throw new Error("الملف لا يطابق الإصدار المنشور.");
  const headers = new Headers(response.headers);
  headers.delete("content-encoding"); headers.delete("content-length");
  return new Response(bytes,{headers,status:response.status});
}
async function prime() {
  const files = [];
  for (const [url,type] of assets) {
    const response = await fetch(url,{cache:"reload",credentials:"omit",redirect:"error",mode:"same-origin"});
    if (url === optionalShell && response.status === 404) continue;
    const mime=(response.headers.get("Content-Type")||"").split(";")[0].trim();
    if (!response.ok || !type.test(mime)) throw new Error("تعذّر تنزيل ملفات الإصدار.");
    files.push([url,await verifiedBody(response,new URL(url).pathname.slice(scope.pathname.length))]);
  }
  const cache = await caches.open(cacheName);
  for(const [url,response] of files) await cache.put(url,response);
}
async function broadcast() {
  for(const client of await self.clients.matchAll({type:"window",includeUncontrolled:true})) {
    if(client.url.startsWith(scope.href)) client.postMessage({type:"BURHAN_RELEASE_CHANGED"});
  }
}
self.addEventListener("install",event=>{
  event.waitUntil(prime().then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    // First installation or one-time migration from the legacy, automatic shell.
    // Subsequent worker lifecycles never promote the staged application assets.
    let selected=await selectedRelease();
    if(!selected){await selectRelease(cacheName); selected=cacheName;}
    for(const name of await caches.keys()) {
      if(name.startsWith(prefix) && name!==selected && name!==cacheName) await caches.delete(name);
    }
    await self.clients.claim();
    await broadcast();
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET"||request.headers.has("Range")) return;
  const url=new URL(request.url);
  url.hash=""; url.search="";
  if(!assets.has(url.href)) return;
  event.respondWith((async()=>{
    const selected=await selectedRelease();
    const saved=selected && await caches.match(url.href,{cacheName:selected});
    // Never fetch a newer shell to paper over a missing file of the selected release.
    return saved || new Response("ملف التطبيق غير متاح في الإصدار المختار.",{status:404});
  })());
});
let messageQueue=Promise.resolve();
self.addEventListener("message",event=>{
  const port=event.ports?.[0];
  const source=event.source?.url;
  const data=event.data;
  if(!port||!source||!data) return;
  const page=new URL(source);
  page.hash="";page.search="";
  if(page.href!==root && page.href!==optionalShell) return;
  if(data.type!=="BURHAN_RELEASE_STATUS" && data.type!=="BURHAN_APPLY_RELEASE") return;
  const task=messageQueue.then(async()=>{
    let selected=await selectedRelease();
    if(!selected) throw new Error("لم يكتمل التثبيت.");
    if(data.type==="BURHAN_APPLY_RELEASE"){
      if(data.revision!==cacheName.slice(prefix.length)) throw new Error("تغيّر الإصدار المعروض. افحص مجددًا.");
      if(selected!==cacheName){
        await selectRelease(cacheName);
        selected=cacheName;
        await broadcast();
      }
    }
    port.postMessage({ok:true,active:selected.slice(prefix.length),
      available:selected===cacheName?null:cacheName.slice(prefix.length)});
  }).catch(()=>port.postMessage({ok:false}));
  messageQueue=task;
  event.waitUntil(task);
});
self.addEventListener("notificationclick",event=>{
  if(event.notification.tag!=="burhan-release") return;
  event.notification.close();
  event.waitUntil((async()=>{
    const all=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const existing=all.find(client=>client.url.startsWith(root)||client.url.startsWith(optionalShell));
    if(existing) return existing.focus();
    return self.clients.openWindow(root);
  })());
});
