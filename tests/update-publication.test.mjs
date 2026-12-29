// Offline publication receipt verification. Deployment itself is a separate gate.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root));
const text = async path => (await read(path)).toString("utf8");
const source = "https://leaderx404.github.io/Burhan-IDE/windows-x64.json";
const release = "release-preview/windows-x64-0.2.0-preview-setup-r4";
const installer = "BurhanIDE-Setup-Windows-x64-0.2.0-preview.exe";
const pin = "a81f910c86a60dd74d63f23a94f74b6f56237d0f";

test("preview feed matches the native version and a same-origin landing page", async () => {
  assert.deepEqual((await readdir(new URL("docs/", root))).sort(), [".nojekyll", "community", "demo", "index.html", "index.md", "media", "playground", "reference", "windows-x64.json"]);
  assert.deepEqual((await readdir(new URL("docs/community/",root))).sort(), ["README.md"]);
  assert.deepEqual((await readdir(new URL("docs/media/",root))).sort(), ["built-with-burhan.svg","developed-with-studio.svg","social-preview.png"]);
  assert.deepEqual((await readdir(new URL("docs/playground/",root))).sort(), ["index.html"]);
  const card = await read("docs/media/social-preview.png");
  assert.equal(card.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  assert.equal(card.readUInt32BE(16),1280);
  assert.equal(card.readUInt32BE(20),640);
  assert.deepEqual(await read("docs/playground/index.html"),await read("index.html"));
  const f = JSON.parse(await text("docs/windows-x64.json"));
  const v = /^const version = "([0-9]+\.[0-9]+\.[0-9]+)"$/mu.exec(await text("desktop/windows/policy.go"))?.[1];
  assert.equal(v, "0.2.0");
  assert.deepEqual(Object.keys(f).sort(), ["download", "schema", "version"]);
  assert.equal(f.schema, "burhan.desktop.release.v1");
  assert.equal(f.version, v);
  const endpoint = new URL(source);
  const landing = new URL(f.download);
  assert.equal(landing.protocol, "https:");
  assert.equal(landing.origin, endpoint.origin);
  assert.equal(landing.href, new URL("./", endpoint).href);
  assert.equal(landing.username + landing.password + landing.search + landing.hash, "");
  const page = await text("docs/index.md");
  const html = await text("docs/index.html");
  assert(page.includes(source));
  assert(page.includes(v + " Preview"));
  assert(page.includes("لا يثبت التحديث تلقائيًا"));
  assert(html.includes(source));
  assert(html.includes(v + " Preview"));
  assert(html.includes("لا يثبت التحديث تلقائيًا"));
  assert(html.includes('href="demo/Burhan-Editor.html"'));
  assert(html.includes('href="playground/"'));
  for (const markup of [html,await text("docs/playground/index.html")]) {
    assert(markup.includes('property="og:image" content="https://leaderx404.github.io/Burhan-IDE/media/social-preview.png"'));
    assert(markup.includes('name="twitter:card" content="summary_large_image"'));
  }
});

test("landing page pins the exact preview installer and its real checksum", async () => {
  const bytes = await read(release + "/" + installer);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const checksum = (await text(release + "/SHA256SUMS")).trimEnd();
  assert.equal(checksum, hash + "  " + installer);
  assert.equal(hash, "c92276ad8f8773db415120a18e4a43f779863039cbed7daa188f0f1a96595361");
  assert.equal(bytes.length, 2533908);
  const page = await text("docs/index.md");
  const html = await text("docs/index.html");
  assert(page.includes("https://github.com/LeaderX404/Burhan-IDE/raw/" + pin + "/" + release + "/" + installer));
  assert(page.includes(hash));
  assert(page.includes("2,533,908"));
  assert(page.includes("ليست إصدارًا مستقرًا"));
  assert(html.includes("https://github.com/LeaderX404/Burhan-IDE/raw/" + pin + "/" + release + "/" + installer));
  assert(html.includes(hash));
  assert(html.includes("2,533,908"));
  assert(html.includes("ليست إصدارًا مستقرًا"));
});
