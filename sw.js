// Cache only versioned application assets, never editor state or network input.
const scope = new URL(self.registration.scope);
const prefix = "burhan-editor-shell:" + scope.href + ":";
const cacheName = prefix + "v1-3ac4789bb61e89de"; // generated-bundle-revision
const canonical = new URL("web/Burhan-Editor.html", scope).href;
const assets = new Map([
  ["Burhan-Editor.html", /^text\/html$/i],
  ["web/Burhan-Editor.html", /^text\/html$/i],
  ["manifest.json", /^application\/(?:manifest\+)?json$/i],
  ["icons/icon-32.png", /^image\/png$/i],
  ["icons/icon-192.png", /^image\/png$/i],
  ["icons/icon-512.png", /^image\/png$/i],
].map(([path, type]) => [new URL(path, scope).href, type]));

async function prime() {
  // Omit authentication and reject redirects, so a sign-in page is not an
  // offline snapshot. Check all responses before writing the fresh release.
  async function load(url, type) {
    const response = await fetch(url, {
      cache: "reload", credentials: "omit", redirect: "error", mode: "same-origin",
    });
    const mime = (response.headers.get("Content-Type") || "").split(";")[0].trim();
    if (!response.ok || !type.test(mime)) throw new Error("تعذّر حفظ ملف التثبيت: " + url);
    return [url, response];
  }
  const files = await Promise.all([...assets].map(([url, type]) => {
    const pending = load(url, type);
    return url === canonical ? pending.catch(() => null) : pending;
  }));
  const cache = await caches.open(cacheName);
  for (const file of files) if (file) await cache.put(...file);
}

self.addEventListener("install", event => {
  event.waitUntil(prime().then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Range") || !assets.has(request.url)) return;
  event.respondWith((async () => {
    // Private or failed HTTP responses are never cached or disguised as
    // offline. Fall back only if the network itself is unreachable.
    try {
      return await fetch(request);
    } catch (error) {
      const saved = await caches.match(request.url, { cacheName });
      if (saved) return saved;
      throw error;
    }
  })());
});
