// The modular editor has its own immutable offline snapshot. The generated
// manifest comes from Burhan's UI/install catalog and the actual build bytes.
const scope = new URL(self.registration.scope);
const prefix = "burhan-modular:" + scope.href + ":";
const cacheName = prefix + "v1-ca490a44ec95cecd"; // generated-modular-revision
const assets = {"index.html":{"kind":"html","size":37137,"sha256":"a4ac8ad69df4b47eb8da2b000a35e712b8b86a8cb5d335ceb4e14fdd62d4d204"},"ide.css":{"kind":"css","size":22695,"sha256":"fee9f52cdd977838e3e827abd53f87bf93b06283a20c7799a12376944c5aa0b7"},"ide.mjs":{"kind":"js","size":115961,"sha256":"0450662279967412144e1f7b411e500bf5fd1e35a1fae7f632c5685fbb427f8a"},"core.mjs":{"kind":"js","size":14426,"sha256":"4943af30f930e696b6d52ca6c28832e77f4cd9cde3fac6e3070acbeb8d71d9cd"},"runner.mjs":{"kind":"js","size":11458,"sha256":"ecc9c7c3b5cf17aff6f159e9841ccd582acfe7760995aea5b28237ca4a32b60f"},"linker.mjs":{"kind":"js","size":5017,"sha256":"a70c6e705b6b3362bc12887a78455454238a0aad23be42ac6b39cc7654f26f8f"},"highlight.mjs":{"kind":"js","size":10140,"sha256":"97076e2320d1b7ef7c24184406a0c1c8cf51ab01479dfa62e4383b365df9d9be"},"search.mjs":{"kind":"js","size":2242,"sha256":"42f399e680678416a1bda26f2efddf886dd4378d0af6d29216405ef747f500a7"},"preview.mjs":{"kind":"js","size":8533,"sha256":"cc5793010e2df70dd2bec2c93911593fb431ebb8bd27361ed72c37ad06fae17a"},"suite.mjs":{"kind":"js","size":678,"sha256":"22b46133f433a1f0a6b26d0ce583e8f363181cb3be33123b48255caf9b913fba"},"disk.mjs":{"kind":"js","size":1649,"sha256":"53a203e79750949946128cbba4771f818a239dd1db48100730172de64992e2cf"},"sovereign-browser.mjs":{"kind":"js","size":3838,"sha256":"d41f33ea5e7107459581e0fad18e398674552cdeb9a0289fa5bee3a81a76df50"},"ide-core.wasm":{"kind":"wasm","size":110872,"sha256":"bea81e9bb2a22618692a715b9776f2e6996954e239bbf8bcfa4309a164e2c4fd"},"ide-notebook.wasm":{"kind":"wasm","size":174455,"sha256":"4f48a2d07f8225c84e5798cd4243ec29ada66181d1915881ee926c33fd005ef2"},"ide-nasaq.wasm":{"kind":"wasm","size":76073,"sha256":"8c0436d85402e16809b3ceb6b328051d0918d64c61a3729e16765589a238137a"},"ide-hazm.wasm":{"kind":"wasm","size":74803,"sha256":"20c1d750ea9acad66429cde0b6b881f4a5b3d276ce0a7785c94b737053e965d2"},"sovereign-seed.wasm":{"kind":"wasm","size":262725,"sha256":"be0c00ef6e7c18f79e7e521d7ae8986cbf7b2ae2cf8074a0878e05126310d877"},"qiyas.burhan":{"kind":"text","size":2414,"sha256":"cdbd809d1876b30ef138079d33c780afee8d7ea3ec551b781a3626d72e6c6955"},"arud.burhan":{"kind":"text","size":13893,"sha256":"4f3537f4f8db15b4c3771512ab3b11f149c15ac3f288dcc0804974fce22635ca"},"muadalat.burhan":{"kind":"text","size":9641,"sha256":"378af5a9ec92502d301f61ac0164e3f3dec86273dd5b52e4fbf06ca3c1660e97"},"daftar.burhan":{"kind":"text","size":7489,"sha256":"1012059362e79431b4744ffff1a32a238a2a6a854c8a69c49ed718e7f42da5f2"},"na7w.burhan":{"kind":"text","size":94285,"sha256":"30479bdd0a88151a22badf00a3469ab79dcca856b0f44eb32e27ac855002caf5"},"marsum-demo.burhan":{"kind":"text","size":242,"sha256":"42038348c5369cb86a3c28e4e648bdb0877ab5f95ef0ab06dc9644c9687c943b"},"masfufa-demo.burhan":{"kind":"text","size":306,"sha256":"a2f928b68674d92587c0d33dacffd0ea75d9c086ee1786344d70360f11fff512"},"text.burhan":{"kind":"text","size":1071,"sha256":"fafb87bb5c5a1f071cc3ba318c79e6c5799897d3a5d9f735066b2950266e5075"},"istidlal.burhan":{"kind":"text","size":11430,"sha256":"586c5f28191da180c22c94d9ceb682c8eabe855da1dd41cf53cb397b24be4229"},"csv.burhan":{"kind":"text","size":1474,"sha256":"79221877c6a3188a62e7098f98fe4077edaa7cba42ba797a7d33e6d47e44c2a3"},"money.burhan":{"kind":"text","size":1662,"sha256":"7a9e76847fdcf4a59bdbfcaa07b1a8e54a5ed9d715fa020b3d4a59f7fff95cd2"},"marsum.burhan":{"kind":"text","size":16342,"sha256":"d009a211ca7640e6f142668bba923d5a488739590a2bf8a25f7318a0395a5676"}}; // generated-modular-assets
const mime = {
  html: /^text\/html$/i,
  css: /^text\/css$/i,
  js: /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/i,
  wasm: /^application\/wasm$/i,
  text: /^(?:text\/plain|application\/octet-stream)$/i,
};
const key = name => new URL(name, scope).href;
function pathFor(url, navigation = false) {
  if (url.origin !== scope.origin || url.username || url.password || url.hash ||
      !url.pathname.startsWith(scope.pathname) || (!navigation && url.search)) return null;
  const name = url.pathname.slice(scope.pathname.length);
  if (navigation) return name === "" || name === "index.html" ? "index.html" : null;
  return Object.hasOwn(assets, name) ? name : null;
}
const hex = bytes => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
async function verified(name, spec) {
  const response = await fetch(key(name), { cache: "reload", credentials: "omit", mode: "same-origin", redirect: "error" });
  const type = (response.headers.get("content-type") || "").split(";")[0].trim();
  if (!response.ok || response.redirected || !mime[spec.kind].test(type) || !response.body)
    throw new Error("تعذّر تنزيل أصل المحرّر: " + name);
  // Bound the decompressed byte stream before buffering it. Do not allow an
  // unexpected large or changed response to become a cached release.
  const bytes = new Uint8Array(spec.size);
  const reader = response.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) throw new Error("حجم أصل المحرّر غير مطابق: " + name);
      bytes.set(value, size); size += value.length;
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  if (size !== bytes.length || hex(await crypto.subtle.digest("SHA-256", bytes)) !== spec.sha256)
    throw new Error("بصمة أصل المحرّر غير مطابقة: " + name);
  const headers = new Headers(response.headers);
  for (const header of ["content-encoding", "content-length", "transfer-encoding", "set-cookie"]) headers.delete(header);
  return new Response(bytes, {headers});
}
self.addEventListener("install", event => event.waitUntil((async () => {
  // A new worker waits until old controlled tabs close; do not mix their
  // module graph with this new revision via skipWaiting().
  const cache = await caches.open(cacheName);
  try {
    for (const [name, spec] of Object.entries(assets)) await cache.put(key(name), await verified(name, spec));
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
})()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener("message", event => {
  const port = event.ports[0];
  if (event.data?.type !== "CACHE_IDE" || !port) return;
  event.waitUntil((async () => {
    try {
      if (event.source?.type !== "window" || pathFor(new URL(event.source.url), true) !== "index.html")
        throw new Error("طلب حفظ غير مصرح به ضمن نطاق برهان.");
      // No caller-provided URL list, network download, or user data caching.
      for (const name of Object.keys(assets)) {
        if (!await caches.match(key(name), {cacheName})) throw new Error("لقطة المحرّر غير مكتملة.");
      }
      port.postMessage({ok:true});
    } catch (error) { port.postMessage({ok:false, error:String(error.message || error)}); }
    finally { port.close(); }
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const name = pathFor(new URL(request.url), request.mode === "navigate");
  if (!name || !Object.hasOwn(assets, name)) return;
  // An active worker serves only its verified static snapshot, even online.
  // If storage was evicted, fail closed instead of mixing incompatible builds.
  event.respondWith((async () => await caches.match(key(name), {cacheName}) ||
    new Response("Burhan IDE offline snapshot unavailable", {status:503, headers:{"Content-Type":"text/plain; charset=utf-8"}}))());
});
