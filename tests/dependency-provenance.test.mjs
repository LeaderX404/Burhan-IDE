import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root));
const blob = bytes => createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
const sha256 = s => createHash("sha256").update(s, "utf8").digest("hex");

// Hashes extracted from Hazm 76ecfc556403e5b616c502f7568b0b5dc6407ab1;
// each body starts at its declaration and ends at the unindented نهاية.
const hazm = 
{
  "حزم_استرد": {
    "source": "مصادر/قفل.برهان",
    "sha256": "f6d0b9e0eb35515a55dd4ac70ffe4b9855b98a2bedf183e4d73f46e03491533f"
  },
  "حزم_أبجدية": {
    "source": "مصادر/قفل.برهان",
    "sha256": "1474eb3ca2f8bfd716d300758bce12bb43a6099250e22b87265ea14a1f8de423"
  },
  "حزم_سد_رموز": {
    "source": "مصادر/قفل.برهان",
    "sha256": "0a0c8c6172b0587bf01473147deb150975b1028b68a1538d00ec406b63c10cd5"
  },
  "حزم_بيان_من_سد": {
    "source": "مصادر/قفل.برهان",
    "sha256": "6984f6a5aa4461f7e3bfee90810935e688e523a885fb5fa455d754423e4db342"
  },
  "حزم_فراغ": {
    "source": "مصادر/قفل.برهان",
    "sha256": "49d9078a48ba1780e7df496d849515af2b68cbe67d097d3e8fd3ca77c38c0407"
  },
  "حزم_قيود_داخل": {
    "source": "مصادر/إصدارات.برهان",
    "sha256": "fef76d321520ccf4dc863b257ea41d9e53fc008171853df6a1541f65e94281c6"
  },
  "حزم_مرجع": {
    "source": "مصادر/مدير.برهان",
    "sha256": "ee9ae84d81c8ecb0506c01593df3b2257d8009971c196f4578e1bb627fb200c2"
  },
  "حزم_ثلاثية": {
    "source": "مصادر/إصدارات.برهان",
    "sha256": "a0050affbaab104265026dd765542de9931333f505dd450f4564581c8042cdf0"
  },
  "حزم_متطلبات": {
    "source": "مصادر/مدير.برهان",
    "sha256": "54cc38fbb761d40d99b0c49f4187408d3a6655a70442d155c90d54ced01e372f"
  },
  "حزم_مصدر_مقفل": {
    "source": "مصادر/قفل.برهان",
    "sha256": "a67c8e5cf6fcc3aa93a87565e3cd606dedfc6b1f5fc56a37364a5795fa60db13"
  },
  "حزم_رتب_مقفل": {
    "source": "مصادر/قفل.برهان",
    "sha256": "c3640520f2df7b14d4209d632c3375fe943ceac96032f8511f2a058cc58c8551"
  },
  "حزم_يوافق": {
    "source": "مصادر/إصدارات.برهان",
    "sha256": "6fe7e56163eef8ccf14041b2e9f646afab73122c3df2a2951e65e0a1fc634d2b"
  },
  "حزم_قارن_إصدار": {
    "source": "مصادر/إصدارات.برهان",
    "sha256": "d5cbda5f6a89e99bf758974dd67bc394c6221845634db88754ae191dd36a5793"
  }
}
;
function functions(source) {
  const out = new Map();
  let name, lines;
  for (const line of source.split("\n")) {
    if (line.startsWith("دالة ")) {
      assert.equal(name, undefined, "unterminated preceding function");
      name = line.slice(5).split("(")[0];
      lines = [line];
    } else if (name !== undefined) {
      lines.push(line);
      if (line === "نهاية") {
        assert(!out.has(name), "duplicate function");
        out.set(name, lines.join("\n"));
        name = undefined;
      }
    } else {
      assert(!line.trim() || line.trim().startsWith("#"), "unexpected top-level code");
    }
  }
  assert.equal(name, undefined);
  return out;
}
test("embedded Nasaq and Marsum are byte-exact upstream sources", async () => {
  for (const [path, want] of [
    ["مصادر/مورّدات/نسق/نسق.برهان", "004d7eaef64d372b03740c5a6fb8b55f7922bebf"],
    ["مصادر/مورّدات/نسق/تدفق.برهان", "5629e03accb368ca380ba619215394be57c9a245"],
    ["مكتبة/مرسوم.برهان", "da0608e676828a37204fcc6f43aea27a9e180e27"],
    ["web/marsum.burhan", "da0608e676828a37204fcc6f43aea27a9e180e27"],
    ...["Nasaq", "Hazm", "Marsum"].map(n => ["licenses/" + n + "-MIT.txt", "00ff38ecf59ce32256621c71506d4dd3a4f2977e"]),
  ]) assert.equal(blob(await read(path)), want, path);
  assert.match((await read("مصادر/مورّدات/نسق/نسق.برهان")).toString("utf8"), /^استورد "تدفق\.برهان"/u);
});
test("Hazm reader contains only the thirteen proven upstream function bodies", async () => {
  const actual = functions((await read("مصادر/مورّدات/حزم/مراجعة-القفل.برهان")).toString("utf8"));
  assert.deepEqual([...actual.keys()].sort(), Object.keys(hazm).sort());
  for (const [name, receipt] of Object.entries(hazm)) assert.equal(sha256(actual.get(name)), receipt.sha256, receipt.source + ":" + name);
});
test("Nasij dependency declarations match the verified upstream revisions", async () => {
  const pins = new Map([
    ["nasaq", "68e37bdc05e303c69316fa8b79d48c20db718f53"],
    ["hazm", "76ecfc556403e5b616c502f7568b0b5dc6407ab1"],
    ["marsum", "db5ea0d6bcca44b02c31d226399457a9349423ac"],
  ]);
  const declaration = JSON.parse((await read("nasij.component.json")).toString("utf8"));
  const upstream = (await read("UPSTREAM")).toString("utf8");
  for (const [provider, revision] of pins) {
    const requirements = declaration.requires.filter(r => r.provider === provider);
    assert(requirements.length > 0);
    assert(requirements.every(r => r.revision === revision && r.relation === "embed"));
    assert(upstream.includes(revision));
  }
});

test("Optional Linux LSP is verified, not embedded in standalone browser or Windows", async () => {
  const declaration = JSON.parse((await read("nasij.component.json")).toString("utf8"));
  assert.ok(declaration.provides.includes("lsp-project-diagnostics-linux-preview"));
  const edges = declaration.requires.filter(r => r.provider === "lsp");
  assert.deepEqual(edges.map(e => e.capability).sort(), ["lsp-native-stdio", "lsp-structured-diagnostics"]);
  assert.ok(edges.every(e => e.relation === "verify" && e.revision === "7e71a350e8910e881199d0c6dcbb0e0a37882f0b"));
});

test("Mazal is an external verified SHA-256 Git dependency, not an embedded or Windows provider", async () => {
  const declaration = JSON.parse((await read("nasij.component.json")).toString("utf8"));
  const edges = declaration.requires.filter(r=>r.provider==="mazal");
  assert.deepEqual(edges.map(e=>e.capability).sort(),["isolated-wasm-cancellation-linux-preview","isolated-wasm-run","passive-verified-result"]);
  const legacy = edges.filter(e=>e.capability!=="isolated-wasm-cancellation-linux-preview");
  assert(legacy.every(e=>e.relation==="verify" && e.revision==="8d5df2ee83fbd231955e1d94e7277366d0b0743d52283bc8175362b7b49edc54"));
  const cancel = edges.find(e=>e.capability==="isolated-wasm-cancellation-linux-preview");
  assert.equal(cancel.revision,"2bf38a8c731ba25e4cf1e1662f9429fa1ba7f21da229feaf16f2bf57ebd86cfe");
  assert.equal(cancel.relation,"verify");
  assert(declaration.provides.includes("native-isolated-source-run-linux-preview"));
  assert(declaration.provides.includes("native-isolated-cancellation-linux-preview"));
  assert((await read("UPSTREAM")).toString("utf8").includes(cancel.revision));
  assert.equal(createHash("sha256").update(await read("سطح_المكتب/أصلي/مورّدات/معزل/معزل-0.1.1")).digest("hex"),"f5b39f39f4563ee72231b07d3c131ac23554a314257d62b593143671736317e9");
  assert(declaration.provides.includes("isolated-wasm-run-linux-preview"));
  assert((await read("UPSTREAM")).toString("utf8").includes(edges[0].revision));
});
