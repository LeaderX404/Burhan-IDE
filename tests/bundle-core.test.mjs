import { test } from "node:test";
import assert from "node:assert/strict";
import { spliceBundle } from "../wasm/bundle-core.mjs";

test("Burhan bundle splices preserve exact newlines, Unicode and template-like content", async () => {
  const prefix = "😀\r\n@burhan-bundle-field@\n";
  const suffix = "\nخاتمة\r\n";
  assert.equal(await spliceBundle("replace", prefix + "<old>" + suffix, "<old>", "", "α"),
    prefix + "α" + suffix);
  assert.equal(await spliceBundle("block", prefix + "<begin>غير مطلوب<end>" + suffix, "<begin>", "<end>", "α"),
    prefix + "α" + suffix);
  assert.equal(await spliceBundle("truncate", prefix + "<begin>" + suffix, "<begin>", "", "α"), prefix + "α");
  assert.equal(await spliceBundle("replace", "⚑", "⚑"), "");
});
test("Burhan bundle rejects missing, duplicate, overlapping and reversed anchors", async () => {
  for (const [source, anchor] of [["AB","C"], ["ABAB","AB"], ["aaa","aa"], ["",""]]) {
    await assert.rejects(spliceBundle("replace", source, anchor), /exactly one source anchor/u);
  }
  await assert.rejects(spliceBundle("block", "<end><begin>", "<begin>", "<end>"), /Reversed/u);
  await assert.rejects(spliceBundle("block", "<begin><end><end>", "<begin>", "<end>"), /exactly one source anchor/u);
});
