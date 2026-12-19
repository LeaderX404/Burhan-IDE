import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { verifyPackageBytes, limits } from "../web/brp-format.mjs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const encoder = new TextEncoder();
const source = 'اطبع_سطر "سيادة"\n';
const raw = Buffer.from("0061736d01000000", "hex");
const descriptor = {
  format:"burhan-brp-v1",name:"تجربة",version:"1.0.0",
  source:{size:encoder.encode(source).length,sha256:hash(source),text:source},
  targets:[{target:"wasm",size:raw.length,sha256:hash(raw),base64:raw.toString("base64")}],
};
const encode = value => encoder.encode(JSON.stringify(value) + "\n");

test("shared verifier reads canonical UTF-8 with browser Web Crypto", async () => {
  const report = await verifyPackageBytes(encode(descriptor));
  assert.equal(report.name, "تجربة");
  assert.equal(report.source.text, source);
  assert.deepEqual(report.bytes.get("wasm"), new Uint8Array(raw));
});

test("shared verifier rejects incorrect hashes, noncanonical JSON and excessive size", async () => {
  let wrong = structuredClone(descriptor);
  wrong.targets[0].sha256 = "0".repeat(64);
  await assert.rejects(verifyPackageBytes(encode(wrong)), /SHA-256/);
  await assert.rejects(verifyPackageBytes(encoder.encode(JSON.stringify(descriptor))), /JSON/);
  await assert.rejects(verifyPackageBytes(encoder.encode(JSON.stringify(descriptor).replace('"name":','"name":"ignored","name":') + "\n")), /JSON/);
  await assert.rejects(verifyPackageBytes(new Uint8Array(limits.package + 1)), /الحد/);
});
