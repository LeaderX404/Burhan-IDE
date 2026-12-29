// Offline publication gate: validate the exact approved Web r2 payload and maintain link integrity.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const read = p => readFile(new URL(p, root));
const text = async p => (await read(p)).toString("utf8");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const demo = "docs/demo/";
const expected = [
  "Burhan-Editor.html", "LICENSE", "LICENSING.md", "NOTICE", "README.md", "UPSTREAM",
  "icons/icon-192.png", "icons/icon-32.png", "icons/icon-512.png", "index.html",
  "licenses/Burhan-Apache-2.0.txt", "licenses/Burhan-LICENSING.md",
  "licenses/Burhan-NOTICE.txt", "licenses/Hazm-MIT.txt", "licenses/Marsum-MIT.txt",
  "licenses/Nasaq-MIT.txt", "manifest.json", "sw.js", "web/Burhan-Editor.html"
];
async function files(p, prefix = "") {
  const result = [];
  for (const entry of await readdir(new URL(p, root), {withFileTypes:true})) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await files(p + entry.name + "/", relative + "/"));
    else { assert(entry.isFile(), "unexpected non-regular asset: " + relative); result.push(relative); }
  }
  return result.sort();
}

test("Pages demo publishes only exact r2 archive contents, including PWA and licenses", async () => {
  const manifest = await read(demo + "SHA256SUMS");
  assert.equal(sha256(manifest), "bed62e417fe796d43352a239199b004437824bc9da027490e9d51b7490bede73");
  const rows = manifest.toString("utf8").trimEnd().split("\n").map(line => {
    const match = /^([0-9a-f]{64})  \.\/(.+)$/.exec(line);
    assert(match, "invalid hash row");
    return [match[2], match[1]];
  });
  assert.deepEqual(rows.map(([path]) => path).sort(), [...expected].sort());
  assert.deepEqual(await files(demo), [...expected,"SHA256SUMS"].sort());
  for (const [path, hash] of rows) assert.equal(sha256(await read(demo + path)), hash, path);
  // The live playground may evolve independently. Compare every historical
  // demo file directly to the original, pinned r2 archive, not mutable main.
  const archive = "release-preview/launch-20261228-r2/Burhan-Studio-Web-0.2.0-launch-preview-r2.zip";
  const archivePath = fileURLToPath(new URL(archive, root));
  const pinned = (await text("release-preview/launch-20261228-r2/SHA256SUMS")).split("\n")
    .find(row => row.endsWith("  Burhan-Studio-Web-0.2.0-launch-preview-r2.zip"));
  assert(pinned, "r2 archive hash not found");
  assert.equal(sha256(await read(archive)), pinned.slice(0,64));
  for (const path of [...expected,"SHA256SUMS"]) {
    const extracted = execFileSync("unzip", ["-p", archivePath, path], {maxBuffer: 4*1024*1024});
    assert.deepEqual(await read(demo + path), extracted, path);
  }
  const pwa = JSON.parse(await text(demo + "manifest.json"));
  assert.equal(pwa.scope,"./");
  assert.equal(pwa.start_url,"Burhan-Editor.html");
  assert.equal(await text("docs/.nojekyll"), "");
  assert((await text("docs/index.html")).includes('href="demo/Burhan-Editor.html"'));
});

test("moved documentation and archive READMEs retain all relative links", async () => {
  const docs = ["GUIDE.md","DEPENDENCIES.md","PUBLICATION.md","LAUNCH-READINESS.md","TECHNICAL-DEBT.md"];
  assert.deepEqual(await files("docs/reference/"), docs.sort());
  const documents = [
    "README.md", "docs/index.md",
    ...docs.map(name => "docs/reference/"+name),
    "release-preview/launch-20261228/README.md", "release-preview/launch-20261228-r2/README.md"
  ];
  for (const path of documents) {
    for (const [, target] of (await text(path)).matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const relative = target.split("#")[0];
      const destination = posix.normalize(posix.join(posix.dirname(path), relative));
      assert(!destination.startsWith("../"), path + ": link escapes repository: " + target);
      await assert.doesNotReject(stat(new URL(destination, root)), path + ": missing " + target);
    }
  }
});
