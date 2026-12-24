import { readFile } from "node:fs/promises";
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

test("one Burhan palette drives both the browser theme and the CSS variables", async () => {
  const css = await spliceBundle("ui", ":root {\n@palette\n}", "palette", "@palette");
  const theme = await spliceBundle("ui", 'content="@theme"', "theme-color", "@theme");
  const title = /--title: (#[a-f0-9]{6});/u.exec(css)?.[1];
  assert.ok(title);
  assert.equal(theme, `content="${title}"`);
  const syntax = await spliceBundle("ui", "@tokens", "syntax-colors", "@tokens");
  assert.deepEqual([...syntax.matchAll(/^\.token-(\w+)/gmu)].map(m => m[1]),
    ["keyword", "string", "number", "comment", "operator"]);
});
test("Burhan renders the same machine values for the editor engine and output selectors", async () => {
  const render = section => spliceBundle("ui", "@control", section, "@control");
  const extract = html => [...html.matchAll(/<option value="([^"]*)">/gu)].map(m => m[1]);
  assert.deepEqual(extract(await render("run-mode")), ["app", "asm"]);
  assert.deepEqual(extract(await render("backend")), ["sovereign"]);
  await assert.rejects(render("unregistered"));
});

test("Burhan generates the toolbar and accessible panel navigation without changing hooks", async () => {
  const render = section => spliceBundle("ui", "@control", section, "@control");
  const ids = html => [...html.matchAll(/<button id="([^"]*)"/gu)].map(m => m[1]);
  const toolbar = await render("toolbar");
  assert.deepEqual(ids(toolbar), ["run", "run-isolated", "isolated-app-open", "check", "cancel", "test-project"]);
  assert.match(toolbar,/aria-keyshortcuts="Control\+Enter Meta\+Enter"/u);
  assert.match(toolbar,/<button id="cancel" type="button" hidden>/u);
  const panels = await render("activity-bar");
  assert.deepEqual(ids(panels), ["explorer-toggle", "search-toggle", "notebook-toggle", "preview-open", "guide-open", "output-toggle"]);
  assert.match(panels,/aria-controls="notebook-panel" aria-expanded="false"/u);
  assert.equal([...panels.matchAll(/<svg><use href="#i-[^"]*"/gu)].length,6);
});

test("one Burhan example catalog defines packaging, browser visibility and sample inputs", async () => {
  const render = section => spliceBundle("ui", "@catalog", section, "@catalog");
  const packed = (await render("example-files")).split("\n");
  const controls = await render("example-options");
  const visible = [...controls.matchAll(/<option value="([a-z0-9-]+)" data-input=/gu)].map(m => m[1]);
  assert.deepEqual(visible, packed.filter(key=>key!=="daftar"));
  assert.ok(packed.includes("daftar"));
  assert.match(controls,/value="qiyas" data-input="كل إنسان فان&#10;سقراط إنسان"/u);
  assert.match(controls,/value="na7w" data-input="اضرب 6 في 7"/u);
});

test("sovereign template transforms keep large UTF-8 bundles unchanged outside their anchor", async () => {
  const prefix = "أ🌙".repeat(100000);
  const suffix = "ز".repeat(110000);
  assert.equal(await spliceBundle("replace", prefix + "</body>" + suffix, "</body>", "", "<!-- الإصدار -->"),
    prefix + "<!-- الإصدار -->" + suffix);
});

test("generated notebook samples preserve direction", async () => {
  const samples = await spliceBundle("ui", "@section", "dialog-examples", "@section");
  assert.equal([...samples.matchAll(/data-example=/gu)].length, 5);
  assert.match(samples,/data-example="احسب 3 \+ 5"/u);
  assert.match(samples,/<bdi>احسب <bdi dir="ltr">3 \+ 5<\/bdi><\/bdi>/u);
});

test("ecosystem covers twelve sibling projects with actions only for embedded features", async () => {
  const render = section => spliceBundle("ui", "@section", section, "@section");
  const groups = await Promise.all(["ecosystem-embedded", "local-tools", "ecosystem-upcoming"].map(render));
  const [inside, local, upcoming] = groups;
  const extract = html => [...html.matchAll(/data-component="([^"]+)"/gu)].map(row=>row[1]);
  assert.deepEqual(extract(inside), ["burhan","nasaq","marsum","hazm"]);
  assert.deepEqual(extract(local), ["lsp","mirsad","diagnostics","db","rukn"]);
  assert.deepEqual(extract(upcoming), ["gui","web","tayf"]);
  const full = groups.join("\n");
  assert.equal(new Set(extract(full)).size, 12);
  assert.equal([...full.matchAll(/target="_blank" rel="noopener noreferrer"/gu)].length, 12);
  assert.equal([...inside.matchAll(/class="ecosystem-action"/gu)].length, 4);
  assert.doesNotMatch(local + upcoming, /<button/u);
  assert.match(upcoming,/data-component="gui" data-availability="snapshot"/u);
  assert.match(upcoming,/data-component="web" data-availability="planned"/u);
  assert.match(upcoming,/data-component="tayf" data-availability="planned"/u);
  assert.match(inside,/href="https:\/\/github\.com\/LeaderX404\/nasaq"/u);
});

test("structured control styles keep disabled and keyboard focus cues", async () => {
  const controls = await spliceBundle("ui", "@controls", "control-rules", "@controls");
  assert.match(controls,/button:disabled \{ opacity: \.52; cursor: default; \}/u);
  assert.match(controls,/:focus-visible \{ outline: 1px solid var\(--blue\); outline-offset: -1px; \}/u);
  assert.match(controls,/textarea, input \{ width: 100%; border-radius: 3px; padding: 7px; \}/u);
});

test("the generated editor and stylesheet share the same responsive query", async () => {
  const query = await spliceBundle("ui", "@query", "mobile-query", "@query");
  const html = await readFile(new URL("../web/index.html", import.meta.url),"utf8");
  const css = await readFile(new URL("../web/ide.css", import.meta.url),"utf8");
  assert.equal(html.match(/data-mobile-query="([^"]+)"/u)?.[1], query);
  assert.equal(css.split("@media " + query).length - 1, 4);
});

test("generated narrow layout retains side-panel positions and readable editor text", async () => {
  const layout = await spliceBundle("ui", "@layout", "mobile-layout", "@layout");
  assert.match(layout,/^@media \(max-width: 720px\) \{/u);
  assert.match(layout,/\.explorer \{ left: 41px; \}/u);
  assert.match(layout,/\.notebook-panel \{ right: 0; \}/u);
  assert.match(layout,/\.code \{ font-size: 16px; padding-inline: 9px; \}/u);
});

test("the remaining responsive rules preserve mobile tabs, gutter, and compact toolbar", async () => {
  const render = section => spliceBundle("ui", "@responsive", section, "@responsive");
  assert.match(await render("mobile-panels"), /\.file-tab \{ min-width: 107px; max-width: 170px; \}/u);
  assert.match(await render("mobile-surface"), /minmax\(0, 1fr\) 35px/u);
  assert.match(await render("tiny-layout"), /^@media \(max-width: 440px\)[\s\S]+\.toolbar button \{ padding-inline: 5px; \}/u);
});

test("Burhan generates the entire stylesheet, including desktop cascade and RTL support", async () => {
  const stylesheet = await spliceBundle("ui", "@css", "editor-stylesheet", "@css");
  assert.equal(stylesheet, await readFile(new URL("../web/ide.css", import.meta.url),"utf8"));
  assert.match(stylesheet,/\.titlebar \{ display: grid;/u);
  assert.match(stylesheet,/\.activity button\[aria-expanded=true\]/u);
  assert.match(stylesheet,/direction: rtl; unicode-bidi: plaintext;/u);
  assert.ok(stylesheet.indexOf("width: 223px;") < stylesheet.indexOf("@media (max-width: 720px)"));
});

test("native head and SVG sprite retain metadata, theme and accessible icon references", async () => {
  const render = section => spliceBundle("ui", "@part", section, "@part");
  const head=await render("document-head"), icons=await render("icon-defs");
  const theme=await render("theme-color");
  assert.match(head,/<meta charset="utf-8">/u);
  assert.ok(head.includes('<meta name="theme-color" content="' + theme + '">'));
  assert.match(head,/<link rel="stylesheet" href="\.\/ide\.css">/u);
  assert.match(icons,/<svg class="symbols"[^>]+aria-hidden="true">/u);
  const ids=[...icons.matchAll(/<symbol id="([^"]+)"/gu)].map(m=>m[1]);
  const toolbar=(await render("toolbar"))+(await render("activity-bar"));
  for(const m of toolbar.matchAll(/href="#([^"]+)"/gu)) assert.ok(ids.includes(m[1]),m[1]);
});

test("native document model generates the full HTML without a handwritten HTML template", async () => {
  const html = await spliceBundle("ui", "@doc", "editor-document", "@doc");
  assert.equal(html, await readFile(new URL("../web/index.html", import.meta.url), "utf8"));
  assert.match(html,/^<!doctype html>\n<html lang="ar" dir="rtl">/u);
  assert.match(html,/placeholder="مثال: احسب &#x2066;3 \+ 5&#x2069;"/u);
  assert.match(html,/<input id="folder-input" type="file" webkitdirectory multiple hidden>/u);
  assert.match(html, /<dialog id="workspace-guide" dir="rtl" aria-labelledby="guide-title" aria-describedby="guide-lead">/u);
  assert.deepEqual([...html.matchAll(/data-guide-stage="([^"]+)"/gu)].map(x=>x[1]),["files","editor","results"]);
  assert.match(html, /<iframe id="preview-frame"[^>]+sandbox=""[^>]+referrerpolicy="no-referrer"/u);
  assert.match(html, /<dialog id="quick-palette" dir="rtl"/u);
  assert.match(html, /role="combobox"[^>]+aria-controls="palette-results"/u);
  assert.match(html, /data-connector="lsp-session"/u);
  assert.match(html, /data-connector="dap-local"/u);
  assert.match(html,/<dialog id="ecosystem" dir="rtl" aria-labelledby="ecosystem-title">/u);
  assert.doesNotMatch(html,/@@[A-Z_]+@@/u);
});

test("install metadata and offline assets share the same Burhan icon catalog", async () => {
  const render = section => spliceBundle("ui", "@install", section, "@install");
  const manifestText = await render("install-manifest");
  const manifest = JSON.parse(manifestText);
  assert.equal(manifestText, await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  const offline = (await render("install-assets")).split("\n");
  assert.deepEqual(offline.slice(0,3), [manifest.start_url + " html", "web/" + manifest.start_url + " html", "manifest.json manifest"]);
  assert.deepEqual(offline.slice(3), manifest.icons.map(icon => icon.src + " png"));
  assert.equal(manifest.theme_color, await render("theme-color"));
});
