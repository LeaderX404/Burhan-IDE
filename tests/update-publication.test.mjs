// Offline publication receipt verification. Deployment itself is a separate gate.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root));
const text = async path => (await read(path)).toString("utf8");
const source = "https://leaderx404.github.io/Burhan-IDE/windows-x64.json";
const release = "release-preview/windows-x64-0.2.0-preview-setup-r3";
const installer = "BurhanIDE-Setup-Windows-x64-0.2.0-preview.exe";
const pin = "72f44d83746dc215510e2b2ae29923609e277a67";

test("preview feed matches the native version and a same-origin landing page", async () => {
  assert.deepEqual((await readdir(new URL("docs/", root))).sort(), ["index.md", "windows-x64.json"]);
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
  assert(page.includes(source));
  assert(page.includes(v + " Preview"));
  assert(page.includes("لا يثبت التحديث تلقائيًا"));
});

test("landing page pins the exact preview installer and its real checksum", async () => {
  const bytes = await read(release + "/" + installer);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const checksum = (await text(release + "/SHA256SUMS")).trimEnd();
  assert.equal(checksum, hash + "  " + installer);
  assert.equal(hash, "77b2368e99fb35e2eb59289379afddcaccbfaa683d7625d5fc13a7002a386d93");
  assert.equal(bytes.length, 2533111);
  const page = await text("docs/index.md");
  assert(page.includes("https://github.com/LeaderX404/Burhan-IDE/raw/" + pin + "/" + release + "/" + installer));
  assert(page.includes(hash));
  assert(page.includes("2,533,111"));
  assert(page.includes("ليست إصدارًا مستقرًا"));
});
