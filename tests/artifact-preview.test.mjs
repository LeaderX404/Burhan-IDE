import assert from "node:assert/strict";
import { test } from "node:test";
import { indexPreviewFiles, buildStaticPreview } from "../web/preview.mjs";
const f = (name,size=4,webkitRelativePath="") => ({name,size,webkitRelativePath});
test("preview indexes only chosen display files and preserves folder structure", () => {
  const { assets, entries } = indexPreviewFiles([f("readme.txt"), f("index.html"), f("app.js"),
    f("styles.css",30,"site/assets/styles.css"),f("photo.PNG",5,"site/media/photo.PNG")]);
  assert.deepEqual(entries,["index.html","media/photo.PNG","readme.txt"]);
  assert.ok(assets.has("assets/styles.css"));
  assert.equal(assets.has("app.js"),false);
  assert.throws(()=>indexPreviewFiles([f("index.html"),f("index.html")]));
  assert.throws(()=>indexPreviewFiles([f("index.html",1,"site/../index.html")]));
  assert.throws(()=>indexPreviewFiles([f("index.html",3*1024*1024+1)]));
  assert.throws(()=>indexPreviewFiles(Array.from({length:201},()=>f("a.js"))));
});
test("plain text cannot become markup and the result denies network/scripts", async () => {
  const file = new File(['<script>لا تشغّل</script>\n&'], "source.txt");
  const index = indexPreviewFiles([file]);
  const {srcdoc} = await buildStaticPreview(null,index,"source.txt");
  assert.match(srcdoc,/default-src 'none'/u);
  assert.match(srcdoc,/form-action 'none'/u);
  assert.doesNotMatch(srcdoc,/<script>/u);
  assert.match(srcdoc,/&lt;script&gt;لا تشغّل&lt;\/script&gt;\n&amp;/u);
  await assert.rejects(buildStaticPreview(null,index,"nonexistent.txt"));
  const huge = new File(["x".repeat(256*1024+1)],"huge.txt");
  await assert.rejects(buildStaticPreview(null,indexPreviewFiles([huge]),"huge.txt"));
});
