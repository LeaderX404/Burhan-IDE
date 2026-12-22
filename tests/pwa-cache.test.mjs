import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");
const scope = "https://editor.example.invalid/";
const prefix = "burhan-editor-shell:" + scope + ":";
const root = "Burhan-Editor.html";
const optional = "web/Burhan-Editor.html";
const paths = [root, optional, "manifest.json", "icons/icon-32.png", "icons/icon-192.png", "icons/icon-512.png"];

function worker({missing, brokenBody, redirected} = {}) {
  const listeners = new Map();
  const cacheData = new Map([[prefix + "old", new Map()], ["unrelated", new Map()]]);
  const reads = [];
  let pendingBody;
  let skipped = false;
  let claimed = false;
  runInNewContext(script, {
    URL,
    self: {
      registration: { scope }, addEventListener(type, fn) { listeners.set(type, fn); },
      async skipWaiting() { skipped = true; }, clients: { async claim() { claimed = true; } },
    },
    caches: {
      async open(name) {
        assert.equal(pendingBody, undefined);
        const bucket = new Map();
        cacheData.set(name, bucket);
        return { async put(url, response) { bucket.set(url, response); } };
      },
      async match(url, { cacheName }) { return cacheData.get(cacheName)?.get(url)?.clone(); },
      async keys() { return [...cacheData.keys()]; },
      async delete(name) { cacheData.delete(name); },
    },
    async fetch(url, options) {
      if (typeof url !== "string") throw new Error("test network offline");
      assert.equal(pendingBody, undefined, "do not begin another fetch before consuming the previous body");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      const p = new URL(url).pathname.slice(1);
      reads.push(p);
      if (p === redirected) throw new Error("unexpected redirect");
      if (p === missing) return { ok: false, headers: new Headers() };
      const mime = p.endsWith(".png") ? "image/png" : p.endsWith(".json") ? "application/manifest+json" : "text/html";
      const original = new Response(p, { headers: { "Content-Type": mime } });
      pendingBody = p;
      return {
        ok: true,
        headers: original.headers,
        clone: () => original.clone(),
        async arrayBuffer() {
          pendingBody = undefined;
          if (p === brokenBody) throw new Error("truncated body");
          return original.arrayBuffer();
        },
      };
    },
  });
  function event(type) {
    let task;
    listeners.get(type)({ waitUntil(promise) { task = promise; } });
    assert.ok(task);
    return task;
  }
  function navigate(url, headers = new Headers()) {
    let task;
    listeners.get("fetch")({request:{method:"GET",url,headers},respondWith(value){task=value;}});
    return task;
  }
  return { reads, cacheData, event, navigate, state: () => [skipped,claimed] };
}

test("hydrates assets one at a time before writing and replaces old cache only on activation", async () => {
  const w = worker();
  await w.event("install");
  assert.deepEqual(w.reads, paths);
  assert.deepEqual(w.state(), [true,false]);
  assert.ok(w.cacheData.has(prefix + "old"));
  const [name,bucket] = [...w.cacheData.entries()].at(-1);
  assert.match(name, /:v2-[0-9a-f]{16}$/u);
  for (const p of paths) assert.equal(await bucket.get(scope+p).text(), p);
  await w.event("activate");
  assert.deepEqual(w.state(), [true,true]);
  assert.deepEqual([...w.cacheData.keys()], ["unrelated",name]);
});

test("required missing, redirected, or incomplete assets leave the prior cache active", async () => {
  for (const fault of [{missing:paths.at(-1)}, {redirected:paths.at(-1)}, {brokenBody:paths.at(-1)}]) {
    const w = worker(fault);
    await assert.rejects(w.event("install"));
    assert.deepEqual(w.state(), [false,false]);
    assert.deepEqual([...w.cacheData.keys()], [prefix+"old","unrelated"]);
  }
});

test("root-only deployments may omit the secondary bundled page", async () => {
  const w = worker({missing:optional});
  await w.event("install");
  const bucket = [...w.cacheData.values()].at(-1);
  assert.ok(bucket.has(scope+root));
  assert.ok(!bucket.has(scope+optional));
});

test("offline share fragments use only the published shell cache key", async () => {
  const w = worker();
  await w.event("install");
  await w.event("activate");
  const priorReads = w.reads.length;
  assert.equal(await (await w.navigate(scope + root + "#code=private-client-fragment")).text(), root);
  assert.equal(w.navigate(scope + root + "?other=1#code=client-fragment"), undefined);
  assert.equal(w.navigate(scope + root + "#code=client-fragment", new Headers({range:"bytes=0-8"})), undefined);
  assert.equal(w.reads.length, priorReads);
});
