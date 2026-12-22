import { gunzipSync } from "node:zlib";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const asset = name => readFile(new URL("../" + name, import.meta.url), "utf8");
const cases = [
  ["Burhan-Editor.html", "https://local.test/ide/Burhan-Editor.html"],
  ["web/Burhan-Editor.html", "https://local.test/ide/web/Burhan-Editor.html"],
];

function openPWA(script, href, isSecureContext = true) {
  const eventHandlers = new Map(), buttonHandlers = new Map();
  const links = [], registrations = [];
  const button = { hidden: true, addEventListener: (type, fn) => buttonHandlers.set(type, fn) };
  const status = { textContent: "" };
  const controls = new Map();
  runInNewContext(script, {
    URL,
    location: new URL(href),
    window: { isSecureContext, matchMedia: () => ({ matches: false }),
      addEventListener: (type, fn) => eventHandlers.set(type, fn) },
    navigator: { serviceWorker: {
      async register(url, options) { registrations.push([url.href, options.scope]); return {}; },
      addEventListener() {}, ready: new Promise(() => {}),
    } },
    document: {
      head: { append: item => links.push(item) },
      getElementById(id) {
        if (id === "pwa-install") return button;
        if (id === "pwa-status") return status;
        if (!controls.has(id)) controls.set(id, {hidden:true, addEventListener() {}});
        return controls.get(id);
      },
      createElement: () => ({}),
    },
  });
  return { eventHandlers, buttonHandlers, button, status, links, registrations };
}

test("named standalone bundles embed the same compiler and gate PWA on secure HTTP(S)", async () => {
  const seed = await readFile(new URL("../wasm/sovereign/seed1.wasm", import.meta.url));
  for (const [name, href] of cases) {
    const html = await asset(name);
    const embedded = /const embeddedSovereignWasm = \\?"([A-Za-z0-9+/=]+)\\?"/u.exec(html);
    assert(embedded, name);
    assert.deepEqual(gunzipSync(Buffer.from(embedded[1], "base64")), seed);
    assert.match(html, /await inflateWasm\(embeddedSovereignWasm\)/u);
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|import\.meta|fetch\s*\(/u);
    assert.match(html, /id="pwa-install"[^>]+hidden/u);
    const setup = /<script id="pwa-setup">([\s\S]+?)<\/script>/u.exec(html);
    assert(setup, name);
    const pwa = openPWA(setup[1], href);
    assert.equal(pwa.links.length, 1);
    assert.equal(pwa.links[0].rel, "manifest");
    assert.equal(pwa.links[0].href, "https://local.test/ide/manifest.json");
    assert.deepEqual(pwa.registrations, [["https://local.test/ide/sw.js", "https://local.test/ide/"]]);
    assert.equal(pwa.button.hidden, true);

    let prompted = false, prevented = false;
    pwa.eventHandlers.get("beforeinstallprompt")({
      preventDefault() { prevented = true; },
      async prompt() { prompted = true; },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    assert.equal(prevented, true);
    assert.equal(pwa.button.hidden, false);
    await pwa.buttonHandlers.get("click")();
    assert.equal(prompted, true);
    assert.equal(pwa.button.hidden, true);
    assert.match(pwa.status.textContent, /ثُبّت/u);

    for (const gated of [openPWA(setup[1], "file:///tmp/" + name),
      openPWA(setup[1], "http://remote.test/" + name, false)]) {
      assert.deepEqual(gated.links, []);
      assert.deepEqual(gated.registrations, []);
      assert.equal(gated.button.hidden, true);
    }
  }
});
