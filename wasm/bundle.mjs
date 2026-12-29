// Build the single-file Burhan editor from the HTTP sources and the pinned
// native compiler, without Node dependencies or any compiler rebuild.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { spliceBundle } from "./bundle-core.mjs";
const url = name => new URL("../web/" + name, import.meta.url);
const text = name => readFile(url(name), "utf8");
const catalogAnchor = "@@EXAMPLE_FILES@@";
const examples = (await spliceBundle("ui", catalogAnchor, "example-files", catalogAnchor)).split("\n");
// The catalog is build-time data, but it must not resolve outside the Arabic canonical source directory.
if (!examples.length || new Set(examples).size !== examples.length ||
    examples.some(name => !/^[a-z][a-z0-9-]*$/u.test(name))) throw new Error("Invalid Burhan example IDs.");
const libraryAnchor = "@@BUILTIN_LIBRARIES@@";
const catalog = (await spliceBundle("ui", libraryAnchor, "builtin-libraries", libraryAnchor)).split("\n");
const libraries = catalog.map(row => {
  const match = /^[\p{L}\p{M}]+ ([a-z][a-z0-9-]*)\.burhan$/u.exec(row);
  if (!match) throw new Error("Invalid built-in library record: " + row);
  return match[1];
});
if (new Set(libraries).size !== libraries.length) throw new Error("Duplicate built-in library files.");
const fromRoot = name => new URL("../" + name, import.meta.url);
const checking = process.argv.includes("--check");
const canonical = JSON.parse(await readFile(fromRoot("مصادر/خريطة-الأصول.json"),"utf8"));
function sourcePath(group, name) {
  const map = canonical[group];
  const path = map?.[name];
  if (!map || !Object.hasOwn(map,name) || typeof path !== "string" ||
      !path.startsWith(group + "/") ||
      !/^[\p{Script=Arabic}\p{M}0-9-]+\.برهان$/u.test(path.slice(group.length + 1)))
    throw new Error("Invalid canonical source path: " + group + "/" + name);
  return path;
}
for (const group of ["أمثلة","مكتبة"]) {
  const entries = Object.entries(canonical[group]);
  if (new Set(entries.map(([,path])=>path)).size !== entries.length) throw new Error("Duplicate canonical source path");
  for (const [name] of entries) sourcePath(group,name);
}
// Keep the HTTP root flat for static hosting and caching, while the root
// compiler, examples, standard libraries and wasm/ modules are canonical.
const mirrors = [
  ["ide-core.wasm", "wasm/ide-core.wasm"],
  ["ide-notebook.wasm", "wasm/ide-notebook.wasm"],
  ["ide-nasaq.wasm", "wasm/ide-nasaq.wasm"],
  ["ide-hazm.wasm", "wasm/ide-hazm.wasm"],
  ["sovereign-seed.wasm", "wasm/sovereign/seed1.wasm"],
  ["sovereign-browser.mjs", "wasm/sovereign/browser.mjs"],
  ...["linker.mjs"].map(name => [name, "wasm/" + name]),
  ...examples.map(name => [name + ".burhan", sourcePath("أمثلة",name + ".burhan")]),
  ...libraries.map(name => [name + ".burhan", sourcePath("مكتبة",name + ".burhan")]),
];
for (const [name, path] of mirrors) {
  const canonical = await readFile(fromRoot(path));
  if (checking) {
    if (!canonical.equals(await readFile(url(name)))) throw new Error("Stale HTTP mirror: " + name);
  } else {
    await writeFile(url(name), canonical);
  }
}
// Public modular HTML and CSS are rendered directly from Burhan models.
for (const [target, section] of [["index.html", "editor-document"], ["ide.css", "editor-stylesheet"]]) {
  const anchor = "@@GENERATED_UI@@";
  const contents = await spliceBundle("ui", anchor, section, anchor);
  if (checking) {
    if (contents !== await text(target)) throw new Error("Stale generated UI asset: " + target);
  } else await writeFile(url(target), contents);
}
// The same Burhan description feeds the install manifest and its shell cache.
const installAnchor = "@@INSTALL@@";
const manifest = await spliceBundle("ui", installAnchor, "install-manifest", installAnchor);
const installAssets = (await spliceBundle("ui", installAnchor, "install-assets", installAnchor)).split("\n");
const manifestPath = fromRoot("manifest.json");
if (checking && manifest !== await readFile(manifestPath, "utf8")) throw new Error("Stale generated install manifest.");
if (!checking) await writeFile(manifestPath, manifest);

const load = names => Promise.all(names.map(async name => [name, await text(name + ".burhan")]));
const data = Object.fromEntries((await load(libraries)).map(([name, value]) => [name + ".burhan", value]));
const embeddedExamples = Object.fromEntries(await load(examples));
// Native browser decompression keeps the single offline file small without
// modifying any pinned WASM bytes or adding a JS decompressor.
const packed = async name => gzipSync(await readFile(url(name)), {level:9}).toString("base64");
const inflate = 'async function inflateWasm(value) {\n' +
  '  const bytes = Uint8Array.from(atob(value), x => x.charCodeAt(0));\n' +
  '  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());\n}\n';
const hazmWasm = await packed("ide-hazm.wasm");
const nasaqWasm = await packed("ide-nasaq.wasm");
const notebookWasm = await packed("ide-notebook.wasm");
const ideCoreWasm = await packed("ide-core.wasm");
const sovereignWasm = await packed("sovereign-seed.wasm");
const json = value => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
const slashClose = (s, tag) => s.replace(new RegExp("</" + tag, "gi"), m => "<\\/" + m.slice(2));

const replace = (source, anchor, output) => spliceBundle("replace", source, anchor, "", output);
const replaceBlock = (source, start, end, output) => spliceBundle("block", source, start, end, output);
const truncate = (source, anchor, output) => spliceBundle("truncate", source, anchor, "", output);
async function inlineModule(path, exports) {
  let body = await text(path);
  const declarations = [...body.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m => m[1]);
  if (declarations.slice().sort().join(",") !== exports.slice().sort().join(",")) {
    throw new Error("Unexpected module export list: " + path);
  }
  body = body.replace(/^export /gm, "");
  if (/^\s*(?:import|export)\s/m.test(body)) throw new Error("Unexpected module dependency: " + path);
  return "(() => {\n" + body + "\nreturn { " + exports.join(", ") + " };\n})()";
}

let runner = await text("runner.mjs");
for (const [name, exports] of [["linker", ["linkProgram", "sourceError", "sourceDiagnostic"]], ["sovereign-browser", ["runBrowser", "runEditorCore"]], ["highlight", ["highlightDocument", "outlineDocument", "localDefinition", "localImport", "projectDefinition"]], ["search", ["searchDocuments"]]]) {
  runner = await replace(runner, 'import { ' + exports.join(", ") + ' } from "./' + name + '.mjs";',
    "const { " + exports.join(", ") + " } = " + await inlineModule(name + ".mjs", exports) + ";");
}
runner = await replace(runner, "let ideCore;",
  inflate + "const libraryData = " + json(data) + ";\nconst embeddedSovereignWasm = " + json(sovereignWasm) + ";\nlet ideCore;");
runner = await replaceBlock(runner, "    const response = await fetch(new URL(name, import.meta.url));",
  "    modules.set(name, await response.text());",
  '    if (!Object.hasOwn(libraryData, name)) throw new Error("وحدة مكتبة غير مضمّنة.");\n' +
  '    modules.set(name, libraryData[name]);');
runner = await replaceBlock(runner, '    const response = await fetch(new URL("./sovereign-seed.wasm", import.meta.url));',
  "    sovereign = new Uint8Array(await response.arrayBuffer());",
  "    sovereign = await inflateWasm(embeddedSovereignWasm);");
runner = await replaceBlock(runner, '    const coreResponse = await fetch(new URL("./ide-core.wasm", import.meta.url));',
  "    ideCore = await WebAssembly.compile(await coreResponse.arrayBuffer());",
  "    ideCore = await WebAssembly.compile(await inflateWasm(embeddedCoreWasm));");
runner = await replaceBlock(runner, '    const dialogResponse = await fetch(new URL("./ide-notebook.wasm", import.meta.url));',
  "    dialogModule = await WebAssembly.compile(await dialogResponse.arrayBuffer());",
  "    dialogModule = await WebAssembly.compile(await inflateWasm(" + json(notebookWasm) + "));");
runner = await replaceBlock(runner, '    const hazmResponse = await fetch(new URL("./ide-hazm.wasm", import.meta.url));',
  "    hazmModule = await WebAssembly.compile(await hazmResponse.arrayBuffer());",
  "    hazmModule = await WebAssembly.compile(await inflateWasm(" + json(hazmWasm) + "));");
runner = await replaceBlock(runner, '    const nasaqResponse = await fetch(new URL("./ide-nasaq.wasm", import.meta.url));',
  "    nasaqModule = await WebAssembly.compile(await nasaqResponse.arrayBuffer());",
  "    nasaqModule = await WebAssembly.compile(await inflateWasm(" + json(nasaqWasm) + "));");
if (/\b(?:import\.meta|(?:import|fetch)\s*\()/u.test(runner)) throw new Error("Offline worker pulled in an external loader.");

let ide = await text("ide.mjs");
ide = await replace(ide, 'import { runEditorCore } from "./sovereign-browser.mjs";',
  inflate + "const { runEditorCore } = " + await inlineModule("sovereign-browser.mjs", ["runBrowser", "runEditorCore"]) + ";");
ide = await replaceBlock(ide, "async function loadWorkspaceCore() {",
  "  return WebAssembly.compile(await response.arrayBuffer());\n}",
  "async function loadWorkspaceCore() {\n  return WebAssembly.compile(await inflateWasm(embeddedCoreWasm));\n}");
ide = await replace(ide, 'import { indexPreviewFiles, buildStaticPreview } from "./preview.mjs";',
  "const { indexPreviewFiles, buildStaticPreview } = " + await inlineModule("preview.mjs", ["indexPreviewFiles", "buildStaticPreview"]) + ";");
ide = await replace(ide, 'import { readDiskFile, saveDiskFile, diskPickerOptions } from "./disk.mjs";',
  "const { readDiskFile, saveDiskFile, diskPickerOptions } = " + await inlineModule("disk.mjs", ["readDiskFile", "saveDiskFile", "diskPickerOptions"]) + ";");
ide = await replace(ide, 'import { formatSuite } from "./suite.mjs";',
  "const { formatSuite } = " + await inlineModule("suite.mjs", ["formatSuite"]) + ";");
ide = await replace(ide, 'import { maxSourceBytes, shareDecode, shareEncode, projectShareEncode, projectShareDecode, shareCompiler, readProject, readFolder, validWorkspacePath, nextFilename, planTabClose, planStoredNavigation, maxFiles, resolveLineInput, rankQuickFiles } from "./core.mjs";',
  "const { maxSourceBytes, shareDecode, shareEncode, projectShareEncode, projectShareDecode, shareCompiler, readProject, readFolder, validWorkspacePath, nextFilename, planTabClose, planStoredNavigation, maxFiles, resolveLineInput, rankQuickFiles } = " +
  await inlineModule("core.mjs", ["maxSourceBytes", "shareDecode", "shareEncode", "projectShareEncode", "projectShareDecode", "shareCompiler", "readProject", "readFolder", "validWorkspacePath", "nextFilename", "planTabClose", "planStoredNavigation", "maxFiles", "resolveLineInput", "rankQuickFiles"]) + ";\n" +
  "const embeddedExamples = " + json(embeddedExamples) + ";\n" +
  "const embeddedCoreWasm = " + json(ideCoreWasm) + ";\n" +
  "const workerCode = " + json(runner) + ";\n" +
  'const workerURL = URL.createObjectURL(new Blob(["const embeddedCoreWasm = ", JSON.stringify(embeddedCoreWasm), ";\\n", workerCode], { type: "text/javascript" }));');
ide = await replaceBlock(ide, "    const response = await fetch(new URL(", "    const text = await response.text();",
  "    const text = embeddedExamples[sample];");
ide = await replace(ide, 'const makeWorker = () => new Worker(new URL("./runner.mjs", import.meta.url), { type: "module" });',
  "const makeWorker = () => new Worker(workerURL);");
if (!ide.trimEnd().endsWith("installOffline();")) throw new Error("Unexpected offline adapter.");
ide = await truncate(ide, "\nasync function installOffline()",
  '\noffline.textContent = "نسخة محلية مستقلة: لا تحتاج إلى الإنترنت.";\n');
if (/\b(?:import\.meta|fetch\s*\(|serviceWorker)/u.test(ide) || /^\s*import /m.test(ide)) {
  throw new Error("Standalone page pulled in an external loader.");
}

let html = await text("index.html");
// The root NOTICE also covers native Windows Mazal executables, which are
// not distributed inside browser HTML. Keep all other notices in sync.
const repositoryNotice = await readFile(fromRoot("NOTICE"), "utf8");
const webNotice = await readFile(fromRoot("web/NOTICE"), "utf8");
const nativeWindowsNotice = "\nIncludes the pinned native Windows Mazal executables. Retain their\n" +
  "upstream license and notice in licenses/Mazal-LICENSE.txt and\n" +
  "licenses/Mazal-NOTICE.txt. See UPSTREAM for provenance.\n";
if (repositoryNotice !== webNotice + nativeWindowsNotice)
  throw new Error("Repository and web notices disagree; review applicable distribution notices.");
const notices = [["Burhan IDE / Apache-2.0", "LICENSE"], ["Burhan IDE / NOTICE", "web/NOTICE"], ["مَرسوم (Marsum)", "licenses/Marsum-MIT.txt"], ["نَسَق (Nasaq)", "licenses/Nasaq-MIT.txt"], ["حَزْم (Hazm)", "licenses/Hazm-MIT.txt"]];
const licenseComments = await Promise.all(notices.map(async ([name, path]) => {
  const notice = await readFile(fromRoot(path), "utf8");
  if (notice.includes("--")) throw new Error("Invalid HTML license comment: " + path);
  return "<!-- " + name + "\n" + notice + "-->";
}));
html = await replace(html, "<!doctype html>", "<!doctype html>\n" + licenseComments.join("\n"));
html = await replace(html, '  <link rel="stylesheet" href="./ide.css">', "  <style>\n" + slashClose(await text("ide.css"), "style") + "  </style>");
html = await replace(html, '  <script type="module" src="./ide.mjs"></script>',
  '  <script>\n(() => {\n"use strict";\n' + slashClose(ide, "script") + "\n})();\n  </script>");
async function withInstallation(html, prefix) {
  const markup = [
    '      <details id="pwa-tools" dir="rtl" hidden><summary>التطبيق والتحديثات</summary>',
    '        <section class="pwa-tools-content">',
    '          <button id="pwa-install" type="button" hidden>ثبّت محرر برهان</button>',
    '          <button id="pwa-check-release" type="button" hidden>افحص التحديثات</button>',
    '          <button id="pwa-notify-release" type="button" hidden>فعّل إشعارات النظام</button>',
    '          <p id="pwa-status" role="status"></p>',
    '        </section>',
    '      </details>',
    '      <section id="pwa-release-banner" class="pwa-tools-content" dir="rtl" aria-label="تحديث اختياري" hidden>',
    '        <p role="status">تحديث اختياري جاهز. إصدارك الحالي ما زال فعالًا.</p>',
    '        <button id="pwa-apply-release" type="button">اختر التحديث</button>',
    '        <button id="pwa-later-release" type="button">لاحقًا</button>',
    '      </section>',
  ].join("\n");
  const script = [
    '  <script id="pwa-setup">',
    '  (() => {',
    '    // Local files are fully embedded and never register or load PWA assets.',
    '    if (location.protocol !== "https:" && location.protocol !== "http:") return;',
    '    if (!window.isSecureContext || !("serviceWorker" in navigator)) return;',
    '    const button = document.getElementById("pwa-install");',
    '    const status = document.getElementById("pwa-status");',
    '    let prompt;',
    '    function installed() {',
    '      prompt = undefined;',
    '      button.hidden = true;',
    '      status.textContent = "ثُبّت محرر برهان.";',
    '    }',
    '    window.addEventListener("appinstalled", installed);',
    '    window.addEventListener("beforeinstallprompt", event => {',
    '      if (window.matchMedia("(display-mode: standalone)").matches) return;',
    '      event.preventDefault();',
    '      prompt = event;',
    '      button.hidden = false;',
    '    });',
    '    button.addEventListener("click", async () => {',
    '      if (!prompt) return;',
    '      const selected = prompt;',
    '      prompt = undefined;',
    '      button.hidden = true;',
    '      try {',
    '        await selected.prompt();',
    '        const choice = await selected.userChoice;',
    '        if (choice.outcome === "accepted") installed();',
    '      } catch {',
    '        if (!status.textContent) status.textContent = "تعذّر فتح نافذة التثبيت.";',
    '      }',
    '    });',
    '    const manifest = document.createElement("link");',
    '    manifest.rel = "manifest";',
    '    manifest.href = new URL(' + JSON.stringify(prefix + "manifest.json") + ', location.href).href;',
    '    document.head.append(manifest);',
    '    const worker = new URL(' + JSON.stringify(prefix + "sw.js") + ', location.href);',
    (await readFile(fromRoot("wasm/install-updates.js"), "utf8")).trimEnd(),
    '  })();',
    '  </script>',
  ].join("\n");
  return replace(await replace(html, "    </footer>", markup + "\n    </footer>"),
    "</body>", script + "\n</body>");
}

const outputs = [
  ["index.html", html],
  ["docs/playground/index.html", html],
  ["Burhan-Editor.html", await withInstallation(html, "./")],
  ["web/Burhan-Editor.html", await withInstallation(html, "../")],
];
for (const [path, contents] of outputs) {
  const output = fromRoot(path);
  if (checking) {
    if (contents !== await readFile(output, "utf8")) throw new Error(path + " needs regenerating.");
  } else {
    await writeFile(output, contents);
  }
}

// Force a new cache when either installable bundle or the worker changes. The
// marker limits rewriting to the generated version literal, not worker logic.
const workerPath = fromRoot("sw.js");
const workerSource = await readFile(workerPath, "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null; // The standalone-only build requires no service worker.
});
if (workerSource !== null) {
  const patterns = { html: /^text\/html$/i, manifest: /^application\/(?:manifest\+)?json$/i, png: /^image\/png$/i };
  const rows = installAssets.map(line => {
    const [path, type, extra] = line.split(" ");
    if (extra !== undefined || !/^(?:Burhan-Editor\.html|web\/Burhan-Editor\.html|manifest\.json|icons\/icon-\d+\.png)$/u.test(path) ||
        !Object.hasOwn(patterns, type)) throw new Error("Invalid install asset: " + line);
    return { path, type };
  });
  if (new Set(rows.map(row => row.path)).size !== rows.length) throw new Error("Duplicate install assets.");
  const assetStart = "const assets = new Map([\n";
  const assetEnd = "].map(([path, type]) => [new URL(path, scope).href, type]));";
  const entries = rows.map(({path,type}) => "  [" + JSON.stringify(path) + ", " + patterns[type] + "],").join("\n");
  let canonicalWorker = await replaceBlock(workerSource, assetStart, assetEnd, assetStart + entries + "\n" + assetEnd);
  const expected = {};
  for (const {path} of rows) {
    const bytes = outputs.find(([outputPath]) => outputPath === path)?.[1] ??
      (path === "manifest.json" ? manifest : await readFile(fromRoot(path)));
    expected[path] = createHash("sha256").update(bytes).digest("hex");
  }
  const integrityMarker = /^const integrity = .*; \/\/ generated-install-integrity\r?$/gm;
  if ([...canonicalWorker.matchAll(integrityMarker)].length !== 1) throw new Error("Missing install integrity marker.");
  canonicalWorker = canonicalWorker.replace(integrityMarker,
    "const integrity = " + JSON.stringify(expected) + "; // generated-install-integrity");
  const marker = /^const cacheName = prefix \+ "v[12](?:-[0-9a-f]{16})?"; \/\/ generated-bundle-revision\r?$/gm;
  if ([...workerSource.matchAll(marker)].length !== 1) {
    throw new Error("sw.js must have one generated-bundle-revision marker.");
  }
  const hash = createHash("sha256");
  for (const [path, contents] of outputs.slice(1)) hash.update(path).update("\0").update(contents).update("\0");
  hash.update("manifest.json\0").update(manifest).update("\0");
  for (const {path,type} of rows) {
    if (type === "png") hash.update(path).update("\0").update(await readFile(fromRoot(path))).update("\0");
  }
  hash.update("sw.js\0").update(canonicalWorker.replace(marker, "const cacheName = prefix; // generated-bundle-revision")).update("\0");
  const version = "v2-" + hash.digest("hex").slice(0, 16);
  const updated = canonicalWorker.replace(marker, line => line.replace(/"v[12](?:-[0-9a-f]{16})?"/u, JSON.stringify(version)));
  if (workerSource !== updated) {
    if (checking) throw new Error("sw.js has a stale generated-bundle-revision.");
    await writeFile(workerPath, updated);
  }
}

// Same native catalog, but a separate immutable modular scope. Hash the actual
// mirrored/generated files; never include project data or the worker itself.
const modularAnchor = "@@MODULAR_ASSETS@@";
const modularRows = (await spliceBundle("ui", modularAnchor, "modular-assets", modularAnchor)).split("\n");
const modularPatterns = {html:/\.html$/u, css:/\.css$/u, js:/\.mjs$/u, wasm:/\.wasm$/u, text:/\.burhan$/u};
const modularAssets = {};
for (const row of modularRows) {
  const [name, kind, extra] = row.split(" ");
  if (extra !== undefined || !/^[a-z][a-z0-9.-]*$/u.test(name) || Object.hasOwn(modularAssets, name) ||
      !Object.hasOwn(modularPatterns, kind) || !modularPatterns[kind].test(name)) throw new Error("Invalid modular asset: " + row);
  const bytes = await readFile(url(name));
  if (!bytes.length || bytes.length > 1024 * 1024) throw new Error("Modular asset size: " + name);
  modularAssets[name] = {kind, size:bytes.length, sha256:createHash("sha256").update(bytes).digest("hex")};
}
const modularPath = url("sw.js");
const modularWorker = await readFile(modularPath, "utf8");
const modularMarker = /^const assets = .*; \/\/ generated-modular-assets$/gm;
const revisionMarker = /^const cacheName = prefix \+ "v1(?:-[a-f0-9]{16})?"; \/\/ generated-modular-revision$/gm;
if ([...modularWorker.matchAll(modularMarker)].length !== 1 || [...modularWorker.matchAll(revisionMarker)].length !== 1)
  throw new Error("Missing modular service worker markers.");
const modularCanonical = modularWorker.replace(modularMarker, "const assets = " + JSON.stringify(modularAssets) + "; // generated-modular-assets")
  .replace(revisionMarker, 'const cacheName = prefix + "v1"; // generated-modular-revision');
const modularVersion = "v1-" + createHash("sha256").update(modularCanonical).digest("hex").slice(0,16);
const modularUpdated = modularCanonical.replace(revisionMarker, 'const cacheName = prefix + ' + JSON.stringify(modularVersion) + '; // generated-modular-revision');
if (modularUpdated !== modularWorker) {
  if (checking) throw new Error("web/sw.js has stale modular integrity data.");
  await writeFile(modularPath, modularUpdated);
}
