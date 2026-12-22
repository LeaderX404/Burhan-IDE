import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const swCode = await readFile(new URL("../sw.js", import.meta.url), "utf8");
const base = "https://leaderx404.github.io/Burhan-IDE/";
const asUrl = path => new URL(path, base).href;
const root = asUrl("Burhan-Editor.html");
const web = asUrl("web/Burhan-Editor.html");
const marker = "burhan-editor-shell:" + base + ":";
const assets = [
  root, web, asUrl("manifest.json"), ...[32, 192, 512].map(size => asUrl(`icons/icon-${size}.png`)),
];

test("manifest starts the root editor in a standalone Arabic window with valid PNG icons", async () => {
  const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.name, "برهان");
  assert.equal(manifest.short_name, "برهان");
  assert.equal(manifest.lang, "ar");
  assert.equal(manifest.dir, "rtl");
  assert.equal(manifest.start_url, "Burhan-Editor.html");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.deepEqual(manifest.icons.map(icon => icon.sizes), ["32x32", "192x192", "512x512"]);
  for (const { src, sizes, type } of manifest.icons) {
    const size = Number(sizes.split("x")[0]);
    const icon = await readFile(new URL("../" + src, import.meta.url));
    assert.equal(type, "image/png");
    assert.deepEqual([...icon.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(icon.toString("ascii", 12, 16), "IHDR");
    assert.equal(icon.readUInt32BE(16), size);
    assert.equal(icon.readUInt32BE(20), size);
  }
});

const bodies = new Map(await Promise.all(assets.map(async url => [url, await readFile(new URL("../" + url.slice(base.length), import.meta.url))])));

function harness({ optionalMissing = false, invalidAsset = false } = {}) {
  const caches = new Map([[marker + "old", new Map()], ["unrelated-cache", new Map()]]);
  const listeners = new Map(), downloads = [];
  let online = true, claimed = false, skipped = false, liveStatus = 200;
  const context = {
    self: {
      registration: { scope: base },
      addEventListener: (type, fn) => listeners.set(type, fn),
      skipWaiting: () => { skipped = true; },
      clients: { claim: () => { claimed = true; }, matchAll: async () => [] },
    },
    URL, Response, Headers, crypto: webcrypto, Uint8Array,
    async fetch(request, options) {
      if (!online) throw Error("offline");
      if (typeof request !== "string") return new Response("live", { status: liveStatus });
      downloads.push({ path: request, options });
      if (request === web && optionalMissing) return new Response("missing", { status: 404 });
      let type = request.endsWith(".png") ? "image/png"
        : request.endsWith(".json") ? "application/manifest+json" : "text/html";
      if (invalidAsset && request.endsWith("icon-192.png")) type = "text/html";
      return new Response(bodies.get(request), { headers: { "content-type": type } });
    },
    caches: {
      async open(name) {
        if (!caches.has(name)) caches.set(name, new Map());
        return { put: async (key, response) => { caches.get(name).set(key, response); } };
      },
      async keys() { return [...caches.keys()]; },
      async delete(name) { return caches.delete(name); },
      async match(key, { cacheName }) { return caches.get(cacheName)?.get(key)?.clone(); },
    },
  };
  vm.runInNewContext(swCode, context);
  return {
    downloads, caches, get claimed() { return claimed; }, get skipped() { return skipped; },
    set online(value) { online = value; }, set liveStatus(value) { liveStatus = value; },
    lifecycle(type) {
      let pending;
      listeners.get(type)({ waitUntil(value) { pending = value; } });
      return pending;
    },
    request(url, init) {
      const request = new Request(url, init);
      let result;
      listeners.get("fetch")({ request, respondWith(value) { result = value; } });
      return result;
    },
  };
}

test("PWA precaches only static same-origin names and launches offline from a nested project scope", async () => {
  const h = harness();
  await h.lifecycle("install");
  assert(h.skipped);
  assert.deepEqual(h.downloads.map(entry => entry.path), assets);
  for (const { options } of h.downloads) {
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.mode, "same-origin");
  }
  await h.lifecycle("activate");
  assert(h.claimed);
  assert(!h.caches.has(marker + "old"));
  assert(h.caches.has("unrelated-cache"));
  h.liveStatus = 403;
  assert.equal((await h.request(root)).status, 200); // selected release stays pinned online
  h.online = false;
  for (const path of assets) assert.deepEqual(Buffer.from(await (await h.request(path)).arrayBuffer()), bodies.get(path));
  assert.deepEqual(Buffer.from(await (await h.request(root + "?source=private")).arrayBuffer()), bodies.get(root));
  assert.deepEqual(Buffer.from(await (await h.request(root + "#code=private")).arrayBuffer()), bodies.get(root));
  assert.equal(h.request(root, { method: "POST", body: "private" }), undefined);
  assert.equal(h.request(root, { headers: { Range: "bytes=0-50" } }), undefined);
  assert.equal(h.request("https://example.org/Burhan-Editor.html"), undefined);
});

test("root-only releases install; MIME mistakes reject an incomplete required snapshot", async () => {
  const rootOnly = harness({ optionalMissing: true });
  await rootOnly.lifecycle("install");
  await rootOnly.lifecycle("activate");
  rootOnly.online = false;
  assert.deepEqual(Buffer.from(await (await rootOnly.request(root)).arrayBuffer()), bodies.get(root));
  assert.equal((await rootOnly.request(web)).status, 404);

  const mislabeled = harness({ invalidAsset: true });
  await assert.rejects(mislabeled.lifecycle("install"), /تعذّر تنزيل ملفات الإصدار/);
  assert(!mislabeled.skipped);
  assert.deepEqual([...mislabeled.caches.keys()], [marker + "old", "unrelated-cache"]);
});
