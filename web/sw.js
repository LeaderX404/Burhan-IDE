// The modular editor has its own immutable offline snapshot. The generated
// manifest comes from Burhan's UI/install catalog and the actual build bytes.
const scope = new URL(self.registration.scope);
const prefix = "burhan-modular:" + scope.href + ":";
const cacheName = prefix + "v1-482a7822ae534aae"; // generated-modular-revision
const assets = {"index.html":{"kind":"html","size":30936,"sha256":"9bfe9f72db48ba15a7d9c0d88ebbbffe2efe0715de445713153707213b11f32f"},"ide.css":{"kind":"css","size":18772,"sha256":"6e026a294d151bced79e108a73ed2277d609e5cb3e501b5f651e82f98fc8ddfd"},"ide.mjs":{"kind":"js","size":87027,"sha256":"ef01525dd8a1d883b9a69b89b9ad02cb1ace41b11ad0947763f445232fe17da2"},"core.mjs":{"kind":"js","size":7307,"sha256":"9d2a99bce0a5f76831c39b2b1b6c350ea97a66b20fe114cdf7edb00aff0c4212"},"runner.mjs":{"kind":"js","size":11532,"sha256":"68c7f640e82bf5ed9fce003da532d6351b0f710e74ebc8d7d0dfc67726913f94"},"runtime.mjs":{"kind":"js","size":20069,"sha256":"9b270db76d086f035698eb225896c1795612036feb3ad5648073144b54fe8d63"},"transport.mjs":{"kind":"js","size":1374,"sha256":"909e5b6f431554dcf1d542f4a405333f5314f63707c13bbef48f93492f5928ca"},"linker.mjs":{"kind":"js","size":5016,"sha256":"e2596997747b7c67b5012ff608de8c899cba057e34f7cb854855d99a00708660"},"highlight.mjs":{"kind":"js","size":8750,"sha256":"068e544661c81c5903049322fec0bed3ac471eba609102dbb096952d4b72158f"},"search.mjs":{"kind":"js","size":2242,"sha256":"42f399e680678416a1bda26f2efddf886dd4378d0af6d29216405ef747f500a7"},"preview.mjs":{"kind":"js","size":8533,"sha256":"cc5793010e2df70dd2bec2c93911593fb431ebb8bd27361ed72c37ad06fae17a"},"navigation.mjs":{"kind":"js","size":2647,"sha256":"f0928e8c133cf8b035e7294e45e8742eb3ec57e8c245668edf40250d21088bf1"},"suite.mjs":{"kind":"js","size":678,"sha256":"22b46133f433a1f0a6b26d0ce583e8f363181cb3be33123b48255caf9b913fba"},"sovereign-browser.mjs":{"kind":"js","size":3838,"sha256":"d41f33ea5e7107459581e0fad18e398674552cdeb9a0289fa5bee3a81a76df50"},"compiler.wasm":{"kind":"wasm","size":34575,"sha256":"6f3b25cde6a8326ad85b511573024b62a7523b402ec8078c9711313868458209"},"ide-core.wasm":{"kind":"wasm","size":104252,"sha256":"627c4ca20622bf41c1c5a44cc69042d38f8fc08753232bcb03ef5a940c5bf8cb"},"ide-notebook.wasm":{"kind":"wasm","size":172658,"sha256":"cf1c33d8e1bbe79ae30ee686ebe5ac0140859f50de8eccba302b58eae5b4d6a4"},"ide-nasaq.wasm":{"kind":"wasm","size":74276,"sha256":"5d76e26ceb63eefa7a27caf90a910a7fe6ae8bd0d1f7211d5f48fad09cf8cc5c"},"ide-hazm.wasm":{"kind":"wasm","size":73006,"sha256":"d28d4f43e0459c6092fd2970361389ede5b5c010c6fb986d4dc92156b58a1ce3"},"sovereign-seed.wasm":{"kind":"wasm","size":238963,"sha256":"ed2a992c707d286463da31ef8a6bcbc11b49e2a33a5d9e530c0e8cb8d99a4103"},"qiyas.burhan":{"kind":"text","size":2414,"sha256":"cdbd809d1876b30ef138079d33c780afee8d7ea3ec551b781a3626d72e6c6955"},"arud.burhan":{"kind":"text","size":13893,"sha256":"4f3537f4f8db15b4c3771512ab3b11f149c15ac3f288dcc0804974fce22635ca"},"muadalat.burhan":{"kind":"text","size":9641,"sha256":"378af5a9ec92502d301f61ac0164e3f3dec86273dd5b52e4fbf06ca3c1660e97"},"daftar.burhan":{"kind":"text","size":7489,"sha256":"1012059362e79431b4744ffff1a32a238a2a6a854c8a69c49ed718e7f42da5f2"},"na7w.burhan":{"kind":"text","size":94285,"sha256":"30479bdd0a88151a22badf00a3469ab79dcca856b0f44eb32e27ac855002caf5"},"marsum-demo.burhan":{"kind":"text","size":242,"sha256":"42038348c5369cb86a3c28e4e648bdb0877ab5f95ef0ab06dc9644c9687c943b"},"masfufa-demo.burhan":{"kind":"text","size":306,"sha256":"a2f928b68674d92587c0d33dacffd0ea75d9c086ee1786344d70360f11fff512"},"text.burhan":{"kind":"text","size":1071,"sha256":"fafb87bb5c5a1f071cc3ba318c79e6c5799897d3a5d9f735066b2950266e5075"},"istidlal.burhan":{"kind":"text","size":11430,"sha256":"586c5f28191da180c22c94d9ceb682c8eabe855da1dd41cf53cb397b24be4229"},"csv.burhan":{"kind":"text","size":1474,"sha256":"79221877c6a3188a62e7098f98fe4077edaa7cba42ba797a7d33e6d47e44c2a3"},"money.burhan":{"kind":"text","size":1662,"sha256":"7a9e76847fdcf4a59bdbfcaa07b1a8e54a5ed9d715fa020b3d4a59f7fff95cd2"},"marsum.burhan":{"kind":"text","size":16342,"sha256":"d009a211ca7640e6f142668bba923d5a488739590a2bf8a25f7318a0395a5676"}}; // generated-modular-assets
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
