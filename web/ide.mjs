import { maxSourceBytes, shareDecode, shareEncode, projectShareEncode, projectShareDecode, shareCompiler, readProject, readFolder, validWorkspacePath, nextFilename, planTabClose, planStoredNavigation, maxFiles, resolveLineInput, rankQuickFiles } from "./core.mjs";

import { runEditorCore } from "./sovereign-browser.mjs";
import { readDiskFile, saveDiskFile, diskPickerOptions } from "./disk.mjs";
import { formatSuite } from "./suite.mjs";
import { indexPreviewFiles, buildStaticPreview } from "./preview.mjs";

const get = id => document.getElementById(id);
const program = get("program");
const input = get("input");
const mode = get("mode");
const examples = get("examples");
const output = get("output");
const run = get("run");
const cancel = get("cancel");
const isolatedButton = get("run-isolated");
const nativeIsolated = typeof globalThis.burhanNativeIsolated === "function" ? globalThis.burhanNativeIsolated : null;
const nativeApp = typeof globalThis.burhanNativeApplication === "function" ? globalThis.burhanNativeApplication : null;
const status = get("editor-status");
let localDefinitionJob;
const historyCommands = new Map([["navigation-back", -1], ["navigation-forward", 1]]);
const navigationBack = [];
const navigationForward = [];
const navigationLimit = 32;
const engine = get("engine-status");
const nativeDiagnostics = typeof globalThis.burhanNativeDiagnostics === "function"
  ? globalThis.burhanNativeDiagnostics : null;
const revisions = new WeakMap();
let nextDiagnosticVersion = 0;

const offline = get("offline");
const legacyKey = "burhan-ide:workspace:1";
const workspaceKey = "burhan-ide:workspace:2";
const samples = new Map([...examples.options].filter(option => option.value)
  .map(option => [option.value, option.dataset.input ?? ""]));
const initial = `# أول برنامج بلغة برهان
اجعل العدد = 5
اجعل الناتج = العدد * 2

اطبع_سطر "مرحبًا بك في برهان"
اطبع_سطر الناتج
`;
const mobile = matchMedia(program.closest(".workspace").dataset.mobileQuery);
const explorer = get("explorer");
const notebook = get("notebook-panel");
const searchPanel = get("project-search");
const searchField = get("project-search-query");
function visibility(button, pane, show) {
  pane.hidden = !show;
  button.setAttribute("aria-expanded", String(show));
}
const ecosystem = get("ecosystem");
if (nativeDiagnostics) {
  const card = ecosystem.querySelector('[data-connector="lsp-session"]');
  if (card) {
    card.append(document.createTextNode(" · موصل Linux المحلي مفعّل لفحص المشروع؛ التشغيل يبقى عبر Wasm."));
  }
}

get("ecosystem-open").addEventListener("click", () => ecosystem.showModal());
function showEcosystemOption(target) {
  ecosystem.close();
  showConsole("options");
  get(target).focus();
}
get("ecosystem-burhan").addEventListener("click", () => showEcosystemOption("backend"));
get("ecosystem-nasaq").addEventListener("click", () => showEcosystemOption("nasaq-preview"));
get("ecosystem-marsum").addEventListener("click", () => {
  ecosystem.close();
  examples.value = "marsum-demo";
  examples.dispatchEvent(new Event("change"));
});
const showExplorer = open => {
  if (open) visibility(get("search-toggle"), searchPanel, false);
  visibility(get("explorer-toggle"), explorer, open);
};
function showSearch(open, focus = true) {
  if (open) {
    showExplorer(false);
    if (mobile.matches) showNotebook(false);
  }
  visibility(get("search-toggle"), searchPanel, open);
  if (open && focus) searchField.focus();
}
get("search-toggle").addEventListener("click", () => showSearch(searchPanel.hidden));
get("search-toggle").setAttribute("aria-keyshortcuts", "Control+Shift+F Meta+Shift+F");
const showNotebook = open => visibility(get("notebook-toggle"), notebook, open);
showExplorer(!mobile.matches);
mobile.addEventListener("change", event => {
  if (searchPanel.hidden) showExplorer(!event.matches);
  else if (event.matches) showNotebook(false);
  requestAnimationFrame(() => get("tabs").querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
});
get("explorer-toggle").addEventListener("click", () => {
  showExplorer(explorer.hidden);
  if (mobile.matches && !explorer.hidden) showNotebook(false);
});
get("notebook-toggle").addEventListener("click", () => {
  showNotebook(notebook.hidden);
  if (mobile.matches && !notebook.hidden) { showExplorer(false); showSearch(false); }
});
const consoles = ["output", "input", "options", "problems"];
function showConsole(name) {
  visibility(get("output-toggle"), get("console"), name !== null);
  if (name === null) return;
  for (const section of consoles) {
    get("show-" + section).setAttribute("aria-pressed", String(name === section));
    get(section + "-pane").hidden = name !== section;
  }
}
for (const name of consoles) get("show-" + name).addEventListener("click", () => showConsole(name));
get("close-console").addEventListener("click", () => { showConsole(null); get("output-toggle").focus(); });
get("output-toggle").addEventListener("click", () => showConsole(get("console").hidden ? "output" : null));

const guide = get("workspace-guide");
get("guide-open").addEventListener("click", () => guide.showModal());
get("guide-files").addEventListener("click", () => {
  guide.close();
  if (mobile.matches) showNotebook(false);
  showExplorer(true);
  get("open-folder").focus();
});
get("guide-editor").addEventListener("click", () => {
  guide.close();
  if (mobile.matches) { showExplorer(false); showNotebook(false); }
  program.focus();
});
get("guide-results").addEventListener("click", () => {
  guide.close();
  if (mobile.matches) { showExplorer(false); showNotebook(false); }
  showConsole("output");
  output.focus();
});
get("guide-ecosystem").addEventListener("click", () => {
  guide.close();
  ecosystem.showModal();
});

const palette = get("quick-palette");
const paletteQuery = get("palette-query");
const paletteResults = get("palette-results");
const paletteCommands = Array.from(get("palette-registry").content.querySelectorAll("[data-command]"),
  node => ({ id: node.dataset.command, title: node.textContent, terms: node.dataset.terms }));
let paletteMode = "files";
let paletteItems = [];
let paletteIndex = 0;
let paletteTarget;
let paletteJob;
let paletteDefinitions;
let paletteNote = "";
function stopPaletteOutline() {
  if (!paletteJob) return;
  clearTimeout(paletteJob.timer);
  paletteJob.worker.terminate();
  paletteJob = undefined;
}
function activePaletteTarget() {
  return paletteTarget && current === paletteTarget.name && diagnosticFile(paletteTarget);
}
function requestPaletteOutline() {
  if (!activePaletteTarget()) return;
  const target = paletteTarget;
  try {
    const worker = makeWorker();
    const job = paletteJob = {worker};
    const finish = message => {
      if (paletteJob !== job) return;
      stopPaletteOutline();
      paletteNote = message;
      if (palette.open) updatePalette();
    };
    worker.onerror = event => {
      event.preventDefault();
      finish("تعذّر فهرسة الدوال.");
    };
    worker.onmessage = ({data}) => {
      if (paletteJob !== job || !palette.open || paletteMode !== "symbols") return;
      if (!activePaletteTarget() || target !== paletteTarget) return finish("تغيّر الملف؛ افتح فهرسه من جديد.");
      if (data.kind !== "outline" || !Array.isArray(data.definitions)) return finish("تعذّر فهرسة الدوال.");
      paletteDefinitions = data.definitions.filter(d =>
        typeof d.name === "string" && d.name.length > 0 && Number.isSafeInteger(d.line) && d.line > 0 &&
        Number.isSafeInteger(d.start) && Number.isSafeInteger(d.end) && d.start >= 0 && d.end > d.start &&
        target.source.slice(d.start,d.end) === d.name);
      finish(data.limited ? "الفهرس متاح لملف حتى 32 كيلوبايت." :
        data.truncated ? "أول 100 تعريف في الملف." : "");
    };
    job.timer = setTimeout(()=>finish("تأخّر فهرس الدوال."),5000);
    postWithWorkspaceCore(worker,{type:"outline",source:target.source,ranges:true});
  } catch { stopPaletteOutline(); paletteNote = "تعذّر فهرسة الدوال."; }
}
const normalizePalette = value => value.normalize("NFKC").toLocaleLowerCase().replace(/[\p{Mn}ـ]/gu, "");
function setPaletteSelection(index, scroll = false) {
  paletteIndex = index;
  for (const item of paletteResults.children)
    item.setAttribute("aria-selected", String(item.id === "palette-option-" + index));
  const selected = paletteResults.children[index];
  if (selected) {
    paletteQuery.setAttribute("aria-activedescendant", selected.id);
    if (scroll) selected.scrollIntoView({block:"nearest"});
  } else paletteQuery.removeAttribute("aria-activedescendant");
}
let paletteRevision = 0;
async function updatePalette() {
  const revision = ++paletteRevision;
  const query = paletteQuery.value;
  for(const mode of ["files","commands","lines","symbols"])
    get("palette-"+mode).setAttribute("aria-pressed",String(paletteMode===mode));
  let note = "";
  const terms = normalizePalette(query.replace(/^[>@:]\s*/u, "")).trim().split(/\s+/u);
  if (paletteMode === "lines") {
    const target = paletteTarget;
    paletteItems = [];
    paletteResults.replaceChildren();
    paletteQuery.removeAttribute("aria-activedescendant");
    get("palette-status").textContent = "جارٍ تحديد الموضع…";
    let here = null;
    try {
      if (activePaletteTarget()) here = await resolveLineInput(target.source,query,planWorkspace);
    } catch {
      if (revision === paletteRevision && palette.open) get("palette-status").textContent = "تعذّر تحديد الموضع.";
      return;
    }
    if (revision !== paletteRevision || !palette.open || paletteMode !== "lines" || target !== paletteTarget || query !== paletteQuery.value) return;
    if (!activePaletteTarget()) here = null;
    paletteItems = here ? [{jump:here,title:"السطر "+here.line+"، العمود "+here.column}] : [];
    if (!here) note = !activePaletteTarget() ? "تغيّر الملف؛ افتح الانتقال من جديد." :
      /^:?\s*$/u.test(query) ? "اكتب رقم السطر، أو السطر:العمود." : "رقم السطر أو العمود خارج ملف حتى 32 كيلوبايت، أو غير صالح.";
  } else if (paletteMode === "files") {
    paletteItems = rankQuickFiles(files, query).map(file=>({file,title:file.name}));
  } else {
    let options;
    if (paletteMode === "symbols") {
      const valid = activePaletteTarget();
      options = valid ? (paletteDefinitions || []).map(symbol=>({symbol,title:symbol.name+"، السطر "+symbol.line})) : [];
      note = valid ? (paletteJob ? "جارٍ فهرسة دوال الملف…" : paletteNote) : "تغيّر الملف؛ افتح فهرسه من جديد.";
    } else {
      options = paletteCommands.filter(command=>!get(command.id)?.disabled);
    }
    paletteItems = options.filter(item=>terms.every(term=>normalizePalette(item.title+" "+(item.terms||"")).includes(term)));
  }
  const nodes = paletteItems.map(({ title }, index) => {
    const option = document.createElement("div");
    option.id = "palette-option-" + index;
    option.setAttribute("role", "option");
    option.dir = "auto";
    option.textContent = title;
    option.addEventListener("click", () => choosePalette(index));
    return option;
  });
  paletteResults.replaceChildren(...nodes);
  get("palette-status").textContent = note || (nodes.length ? "" : "لا توجد نتائج.");
  setPaletteSelection(0);
}
function openPalette(mode, query) {
  stopPaletteOutline();
  paletteMode = mode;
  const prefixes = {files:"",commands:">",lines:":",symbols:"@"};
  const labels = {files:"اكتب اسم ملف",commands:"اكتب اسم أمر",lines:"رقم السطر:العمود",symbols:"اكتب اسم دالة"};
  const file = files.find(f=>f.name===current);
  paletteTarget = file ? { workspace:files,file,name:current,source:program.value,
    start:program.selectionStart,end:program.selectionEnd } : null;
  paletteDefinitions = undefined;
  paletteNote = "";
  paletteQuery.value = query ?? prefixes[mode];
  paletteQuery.placeholder = labels[mode];
  paletteQuery.setAttribute("aria-label",labels[mode]);
  if (!palette.open) palette.showModal();
  if (mode === "symbols") requestPaletteOutline();
  updatePalette();
  paletteQuery.focus();
  paletteQuery.setSelectionRange(paletteQuery.value.length,paletteQuery.value.length);
}
function choosePalette(index) {
  const item = paletteItems[index];
  if (!item || !palette.open) return;
  if (item.id === "palette-lines" || item.id === "palette-symbols") return openPalette(item.id.slice(8));
  if (item.jump || item.symbol) {
    if (!activePaletteTarget()) return updatePalette();
    const target = item.jump || item.symbol;
    stopPaletteOutline();
    palette.close();
    if (mobile.matches) { showExplorer(false); showNotebook(false); showSearch(false); }
    program.focus();
    selectSourceLine(target.line, target.character, target.endCharacter);
    program.setSelectionRange(target.offset ?? target.start,target.offset ?? target.end);
    syncScroll();
    updatePosition();
    return;
  }
  if (historyCommands.has(item.id)) {
    palette.close();
    moveNavigationHistory(historyCommands.get(item.id));
    return;
  }
  if (item.id === "local-definition") {
    const origin = activePaletteTarget() ? paletteTarget : null;
    palette.close();
    if (origin) jumpToLocalDefinition(origin.start,origin.end);
    return;
  }
  palette.close();
  if (item.file) {
    if (files.includes(item.file)) openFile(item.file.name,true);
    return;
  }
  if (item.id === "search-toggle") { showSearch(true); return; }
  if (item.id === "outline-open" || item.id === "open-folder") {
    if (mobile.matches) showNotebook(false);
    showExplorer(true);
  }
  if (item.id === "nasaq-preview" || item.id === "nasaq-lint") showConsole("options");
  const command = get(item.id);
  if (!command || command.disabled) return;
  command.click();
  if (item.id === "ecosystem-open") get("connector-contracts").open = true;
  if (item.id === "show-output") output.focus();
  if (item.id === "show-problems") get("problems-status").focus();
}
get("quick-open").addEventListener("click", () => openPalette("files"));
get("palette-files").addEventListener("click", () => openPalette("files"));
get("palette-commands").addEventListener("click", () => openPalette("commands"));
get("palette-lines").addEventListener("click",()=>openPalette("lines"));
get("palette-symbols").addEventListener("click",()=>openPalette("symbols"));
paletteQuery.addEventListener("input", () => {
  const mode = ({">":"commands",":":"lines","@":"symbols"})[paletteQuery.value[0]];
  if (mode && mode !== paletteMode) openPalette(mode,paletteQuery.value);
  else updatePalette();
});
paletteQuery.addEventListener("keydown", event => {
  if (event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    palette.close();
    return;
  }
  if (!paletteItems.length) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const length = paletteItems.length;
    setPaletteSelection((paletteIndex + (event.key === "ArrowDown" ? 1 : -1) + length) % length,true);
  } else if (event.key === "Enter") {
    event.preventDefault();
    choosePalette(paletteIndex);
  }
});
document.addEventListener("keydown", event => {
  if (event.isComposing || event.altKey || event.defaultPrevented || event.repeat) return;
  if (document.querySelector("dialog[open]:not(#quick-palette)")) return;
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "s") {
    event.preventDefault();
    get("studio-save").click();
    return;
  }
  if (event.key === "F8" && !event.ctrlKey && !event.metaKey && !palette.open) {
    event.preventDefault();
    stepProblem(event.shiftKey ? -1 : 1);
    return;
  }
  if ((event.ctrlKey || event.metaKey) &&
      ((!event.shiftKey && event.key.toLowerCase() === "g") || (event.shiftKey && event.key.toLowerCase() === "o"))) {
    event.preventDefault();
    openPalette(event.shiftKey ? "symbols" : "lines");
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f") {
    event.preventDefault();
    if (palette.open) palette.close();
    showSearch(true);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m") {
    event.preventDefault();
    if (palette.open) palette.close();
    showConsole("problems");
    get("problems-status").focus();
    return;
  }
  if (event.key === "F1" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p")) {
    event.preventDefault();
    openPalette(event.key === "F1" || event.shiftKey ? "commands" : "files");
  }
});
palette.addEventListener("close", () => {
  if (palette.open) return;
  stopPaletteOutline();
  paletteTarget = undefined;
  paletteDefinitions = undefined;
  paletteItems = [];
  paletteResults.replaceChildren();
  paletteQuery.value = "";
});

const previewDialog = get("artifact-preview");
const previewFrame = get("preview-frame");
const previewEntry = get("preview-entry");
const previewStatus = get("preview-status");
const previewRender = get("preview-render");
const previewOutput = get("preview-output");
let previewGeneration = 0;
let previewIndex = indexPreviewFiles([]);
let explicitOutput = null;
function clearFrame() {
  previewGeneration++;
  previewFrame.hidden = true;
  previewFrame.removeAttribute("srcdoc");
  previewRender.disabled = !previewIndex.entries.length;
}
function resetPreview() {
  previewIndex = indexPreviewFiles([]);
  clearFrame();
  previewEntry.hidden = true;
  previewEntry.replaceChildren();
  get("preview-files").value = get("preview-folder").value = "";
  previewStatus.textContent = "اختر صفحة HTML وأصولها، أو صورة أو ملفًا نصيًا.";
}
function openPreview() {
  resetPreview();
  if (!previewDialog.open) previewDialog.showModal();
}
async function renderPreview(entry, text = null) {
  clearFrame();
  const ticket = previewGeneration;
  previewStatus.textContent = "جارٍ تجهيز المعاينة محليًا…";
  previewRender.disabled = true;
  try {
    const result = await buildStaticPreview(document, previewIndex, entry, text);
    if (ticket !== previewGeneration || !previewDialog.open) return;
    previewFrame.srcdoc = result.srcdoc;
    previewFrame.hidden = false;
    previewStatus.textContent = result.removed ?
      "معاينة محلية مع تعطيل السكربتات والموارد غير المسموح بها." : "معاينة محلية للعرض فقط.";
  } catch (error) {
    if (ticket === previewGeneration && previewDialog.open)
      previewStatus.textContent = error instanceof TypeError ? "تعذّرت قراءة الملف بصيغة UTF-8." :
        (error.message || "تعذّرت المعاينة.");
  } finally {
    if (ticket === previewGeneration) previewRender.disabled = !previewIndex.entries.length;
  }
}
function selectPreviewFiles(input) {
  const selection = Array.from(input.files);
  if (!selection.length) return;
  resetPreview();
  try {
    previewIndex = indexPreviewFiles(selection);
    previewEntry.replaceChildren(...previewIndex.entries.map(name => new Option(name,name)));
    previewEntry.hidden = previewRender.disabled = !previewIndex.entries.length;
    previewStatus.textContent = previewIndex.entries.length ? "اختر ملف الدخول ثم اضغط «اعرض»." :
      "لم أجد صفحة HTML أو صورة أو ملفًا نصيًا مدعومًا.";
  } catch (error) { previewStatus.textContent = error.message; }
}
get("preview-open").addEventListener("click", openPreview);
get("preview-choose-files").addEventListener("click", () => get("preview-files").click());
get("preview-choose-folder").addEventListener("click", () => get("preview-folder").click());
for (const id of ["preview-files","preview-folder"])
  get(id).addEventListener("change", event => selectPreviewFiles(event.currentTarget));
previewEntry.addEventListener("change", () => {
  clearFrame();
  previewStatus.textContent = "اضغط «اعرض» لمعاينة الملف المحدد.";
});
previewRender.addEventListener("click", () => renderPreview(previewEntry.value));
previewDialog.addEventListener("close", () => { if (!previewDialog.open) resetPreview(); });
get("preview-mobile").addEventListener("click", event => {
  const mobileWidth = !previewFrame.hasAttribute("data-mobile");
  previewFrame.toggleAttribute("data-mobile",mobileWidth);
  event.currentTarget.setAttribute("aria-pressed",String(mobileWidth));
});
previewOutput.addEventListener("click", () => {
  if (explicitOutput === null) return;
  openPreview();
  renderPreview("output.html",explicitOutput);
});

const validMode = value => value === "asm" ? "asm" : "app";
const makeFile = (name, source = "", entered = "", kind = "app") => ({ name, source, input: entered, mode: validMode(kind) });
let files = [makeFile("main.burhan", initial)];
let tabs = ["main.burhan"];
let current = tabs[0];
let highlightWorker;
let highlightVersion = 0;
let highlightTimer;
let highlightBusy = false;
let highlightPending;
function showTokens(parts) {
  const fragment = document.createDocumentFragment();
  for (const [kind, text] of parts) {
    if (kind) {
      const span = document.createElement("span");
      span.className = `token-${kind}`;
      span.textContent = text;
      fragment.append(span);
    } else fragment.append(document.createTextNode(text));
  }
  fragment.append("\n");
  get("tokens").replaceChildren(fragment);
  get("highlight").hidden = false;
  get("surface").classList.add("highlighted");
  syncScroll();
}
function scheduleTokens() {
  if (highlightBusy || !highlightPending) return;
  try {
    if (!highlightWorker) {
      highlightWorker = makeWorker();
      highlightWorker.onmessage = ({ data }) => {
        highlightBusy = false;
        if (data.kind === "highlight" && data.version === highlightVersion) showTokens(data.parts);
        scheduleTokens();
      };
      highlightWorker.onerror = () => {
        highlightWorker?.terminate();
        highlightWorker = undefined;
        highlightBusy = false;
      };
    }
    const request = highlightPending;
    highlightPending = undefined;
    postWithWorkspaceCore(highlightWorker, request);
    highlightBusy = true;
  } catch {
    // Keep the textarea visible when the host cannot start a worker.
  }
}
function render() {
  refreshDiagnosticJump();
  refreshProjectSearch();
  invalidateNasaq();
  invalidateOutline();
  stopLocalDefinition();
  const source = program.value;
  const version = ++highlightVersion;
  get("highlight").hidden = true;
  get("surface").classList.remove("highlighted");
  clearTimeout(highlightTimer);
  highlightPending = undefined;
  highlightTimer = setTimeout(() => {
    if (source.length > 256 * 1024) return;
    highlightPending = { type: "highlight", version, source };
    scheduleTokens();
  }, 40);
  const lines = source.split("\n").length;
  get("line-numbers").textContent = Array.from({length: lines}, (_, i) => i + 1).join("\n");
  syncScroll();
  updatePosition();
}
function syncScroll() {
  get("highlight").scrollLeft = program.scrollLeft;
  get("highlight").scrollTop = program.scrollTop;
  get("gutter").scrollTop = program.scrollTop;
}
function updatePosition() {
  const prefix = program.value.slice(0, program.selectionStart);
  get("position").textContent = `Ln ${prefix.split("\n").length}, Col ${[...prefix.slice(prefix.lastIndexOf("\n") + 1)].length + 1}`;
}
function storeWorkspace() {
  try {
    localStorage.setItem(workspaceKey, JSON.stringify({ files, tabs, current }));
    status.textContent = "حُفظ محليًا";
  } catch {
    status.textContent = "تعذّر الحفظ المحلي؛ نزّل الملف لحفظه.";
  }
}
function save() {
  const file = files.find(x => x.name === current);
  if (file && file.source !== program.value) revisions.set(file, (revisions.get(file) || 0) + 1);
  if (file) Object.assign(file, { source: program.value, input: input.value, mode: mode.value });
  storeWorkspace();
}
function fileLabel(button, name) {
  const icon = document.createElement("span");
  icon.className = "file-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "ب";
  const label = document.createElement("bdi");
  label.textContent = name;
  button.append(icon, label);
}
function renderFiles() {
  refreshDiagnosticJump();
  refreshProjectSearch();
  const list = get("files");
  const strip = get("tabs");
  list.replaceChildren();
  strip.replaceChildren();
  for (const file of files) {
    const row = document.createElement("button");
    row.type = "button";
    row.setAttribute("aria-current", String(file.name === current));
    fileLabel(row, file.name);
    row.addEventListener("click", () => openFile(file.name, true));
    list.append(row);
  }
  for (const name of tabs) {
    const tab = document.createElement("div");
    tab.className = "file-tab";
    tab.toggleAttribute("data-active", name === current);
    const select = document.createElement("button");
    select.type = "button";
    select.setAttribute("aria-current", String(name === current));
    fileLabel(select, name);
    select.addEventListener("click", () => openFile(name, true));
    const close = document.createElement("button");
    close.type = "button";
    close.className = "icon-button";
    close.textContent = "×";
    close.setAttribute("aria-label", "إغلاق تبويب " + name);
    close.addEventListener("click", () => closeWorkspaceTab(name));
    tab.append(select, close);
    strip.append(tab);
  }
  strip.querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  get("title-file").textContent = current;
  get("breadcrumb-file").textContent = current;
  get("file-name").value = current;
}
let tabQueue = Promise.resolve();
const sameOrder = (before, after) => before.length === after.length && before.every((name, i) => name === after[i]);
function closeWorkspaceTab(name) {
  const workspace = files;
  tabQueue = tabQueue.then(async () => {
    while (files === workspace && tabs.includes(name)) {
      const beforeNames = files.map(file => file.name);
      const beforeTabs = [...tabs];
      const selected = current;
      const next = await planTabClose(beforeNames, beforeTabs, selected, name, planWorkspace);
      if (files !== workspace) return;
      if (selected !== current || !sameOrder(beforeTabs, tabs) ||
          !sameOrder(beforeNames, files.map(file => file.name))) continue;
      tabs = next.tabs;
      if (name === selected) openFile(next.current, true);
      else { renderFiles(); storeWorkspace(); }
      return;
    }
  }).catch(error => { status.textContent = error.message; });
}
function openFile(name, focus = false, persist = true) {
  const file = files.find(x => x.name === name);
  if (!file) return;
  if (!tabs.includes(name)) tabs.push(name);
  if (name !== current || !focus) {
    program.value = file.source;
    input.value = file.input;
    mode.value = file.mode;
    program.setSelectionRange(0, 0);
    program.scrollTop = 0;
    program.scrollLeft = 0;
    get("shared").hidden = true;
  }
  current = name;
  render();
  renderFiles();
  if (persist) storeWorkspace();
  if (focus) {
    if (mobile.matches) showExplorer(false);
    program.focus();
  }
}
function addFile(name, source, entered, kind) {
  if (files.length >= maxFiles) {
    status.textContent = "بلغت الحد الأقصى للملفات في مساحة العمل.";
    return false;
  }
  files.push(makeFile(name, source, entered, kind));
  return true;
}
function restoreLegacy() {
  const legacy = JSON.parse(localStorage.getItem(legacyKey));
  if (typeof legacy?.source === "string") {
    files = [makeFile(current, legacy.source, typeof legacy.input === "string" ? legacy.input : "", legacy.mode)];
  }
}

// A cached page may outlive the WASM that understands its navigation protocol.
// Use the old restoration rules only on transport failure, not on Burhan rejection.
function recoverStoredNavigation(names, savedTabs, active) {
  if (new Set(names).size !== names.length || names.some(name => name.length > 240)) return null;
  return { tabs: [...new Set(savedTabs.filter(name => names.includes(name)))],
    current: names.includes(active) ? active : names[0] };
}

async function startWorkspace() {
  const workspace = program.closest(".workspace");
  let timer;
  try {
    const saved = JSON.parse(localStorage.getItem(workspaceKey));
    if (Array.isArray(saved?.files) && saved.files.length && saved.files.length <= maxFiles &&
        saved.files.every(file => typeof file?.name === "string" &&
          typeof file.source === "string" && typeof file.input === "string")) {
      const names = saved.files.map(file => file.name);
      const savedTabs = Array.isArray(saved.tabs) ? saved.tabs.filter(name => typeof name === "string") : [];
      workspace.inert = true;
      workspace.setAttribute("aria-busy", "true");
      let navigation;
      try {
        if (savedTabs.length > 1024) throw new Error("legacy tab list");
        navigation = await Promise.race([
          planStoredNavigation(names, savedTabs, saved.current, planWorkspace),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("restore deadline")), 1200); }),
        ]);
      } catch {
        navigation = recoverStoredNavigation(names, savedTabs, saved.current);
      }
      if (navigation) {
        files = saved.files.map(file => makeFile(file.name, file.source, file.input, file.mode));
        tabs = navigation.tabs;
        current = navigation.current;
      } else restoreLegacy();
    } else restoreLegacy();
  } catch { /* storage can be disabled or contain malformed JSON */ }
  finally {
    clearTimeout(timer);
    workspace.inert = false;
    workspace.removeAttribute("aria-busy");
  }
  openFile(current, false, false);
  void openShareLink(location.hash);
  window.addEventListener("hashchange", () => void openShareLink(location.hash));
}

async function addNamedFile(action, raw, source, kind, stillWanted = () => true) {
  const activeFiles = files;
  while (activeFiles === files) {
    if (files.length >= maxFiles) {
      status.textContent = "بلغت الحد الأقصى للملفات في مساحة العمل.";
      return undefined;
    }
    const name = await nextFilename(action, raw, files.map(file => file.name), planWorkspace);
    if (activeFiles !== files || !stillWanted()) return undefined;
    if (files.some(file => file.name === name)) continue;
    if (addFile(name, source, "", kind)) return files.at(-1);
    return undefined;
  }
}
async function openShareLink(fragment) {
  if (fragment.startsWith("#project=")) {
    const original = {files, current, snapshot:JSON.stringify(files)};
    try {
      const incoming = await projectShareDecode(fragment, planWorkspace);
      if (!incoming || location.hash !== fragment || original.files !== files ||
          original.current !== current || original.snapshot !== JSON.stringify(files)) return;
      const mismatch = incoming.compiler !== shareCompiler;
      const summary = "رابط مشروع يحتوي " + incoming.files.length + " ملفات. " +
        (mismatch ? "تنبيه: بصمة المترجم تختلف عن هذه النسخة. " : "") +
        "فتح المشروع يستبدل مساحة العمل الحالية. لا يُشغّل أي ملف تلقائيًا. هل تريد المتابعة؟";
      if (!confirm(summary)) { status.textContent = "لم تتغيّر مساحة العمل."; return; }
      navigationBack.length = navigationForward.length = 0;
      resetPreview();
      files = incoming.files.map(f => makeFile(f.name,f.source,f.input,f.mode));
      tabs = [incoming.current];
      openFile(incoming.current);
      get("share-expected").value = incoming.expected;
      get("share-compiler").textContent = "بصمة المترجم المشارك: " + incoming.compiler +
        (mismatch ? " (مختلفة عن الحالية)" : " (مطابقة)");
      status.textContent = mismatch ? "فُتح المشروع دون تشغيل؛ بصمة المترجم مختلفة." : "فُتح المشروع دون تشغيل؛ بصمة المترجم مطابقة.";
    } catch {
      if (location.hash === fragment) status.textContent = "لم يُفتح رابط المشروع لأنه غير صالح.";
    }
    return;
  }
  if (!fragment.startsWith("#code=")) return;
  const original = { files, current, source: program.value, input: input.value, mode: mode.value };
  try {
    const incoming = await shareDecode(fragment, planWorkspace);
    if (!incoming || location.hash !== fragment || files !== original.files) return;
    let sharedFile = files.find(f => f.name.startsWith("shared") && f.source === incoming.source && f.mode === incoming.mode && !f.input);
    if (!sharedFile) sharedFile = await addNamedFile("share", "", incoming.source, incoming.mode, () => location.hash === fragment);
    if (location.hash !== fragment || files !== original.files) return;
    if (!sharedFile) {
      status.textContent = "لا توجد مساحة لفتح رابط الشيفرة.";
      return;
    }
    if (current === original.current && program.value === original.source &&
        input.value === original.input && mode.value === original.mode) {
      openFile(sharedFile.name);
      status.textContent = "فُتح رابط الشيفرة دون تشغيله تلقائيًا.";
    } else {
      // The browser may fetch the core while someone is already typing.
      renderFiles();
      storeWorkspace();
      status.textContent = "أُضيف ملف المشاركة دون استبدال الملف المفتوح.";
    }
  } catch {
    if (location.hash === fragment) status.textContent = "لم يُفتح رابط المشاركة لأنه غير صالح.";
  }
}
program.addEventListener("scroll", syncScroll);
for (const type of ["select", "keyup", "click"]) program.addEventListener(type, updatePosition);
program.addEventListener("input", () => { render(); save(); });
input.addEventListener("input", save);
mode.addEventListener("change", save);

get("new-file").addEventListener("click", async () => {
  try {
    const file = await addNamedFile("new-arabic", "", "", "app");
    if (file) openFile(file.name, true);
  } catch (error) {
    status.textContent = error.message;
  }
});
// User-owned file handles are deliberately session-only. File picker cancellation
// never changes the current workspace; the existing download remains available.
const diskLinks = new WeakMap();
let diskBusy = false;
get("studio-open-linked").addEventListener("click", async () => {
  if (diskBusy) return;
  if (typeof window.showOpenFilePicker !== "function") { get("open-file").click(); return; }
  diskBusy = true;
  try {
    const [handle] = await window.showOpenFilePicker(diskPickerOptions());
    if (!handle) return;
    const original = await readDiskFile(handle,maxSourceBytes);
    const file = await addNamedFile("import",original.name,original.source,"app");
    if (!file) return;
    diskLinks.set(file,{handle,baseline:original.bytes});
    openFile(file.name,true);
    status.textContent = "ارتبط الملف بالجهاز. الحفظ المباشر اختياري.";
  } catch (error) {
    if (error.name !== "AbortError") status.textContent = "تعذّر فتح الملف: " + error.message;
  } finally { diskBusy = false; }
});
get("studio-save").addEventListener("click", async () => {
  if (diskBusy) return;
  const file=files.find(f=>f.name===current);
  if (!file) return;
  // Capture the work at the explicit user action, not after the OS picker closes.
  const source=program.value;
  const linked=diskLinks.get(file);
  if (!linked && typeof window.showSaveFilePicker !== "function") {
    get("save-source").click(); return;
  }
  diskBusy=true;
  try {
    const handle=linked?.handle ?? await window.showSaveFilePicker(diskPickerOptions(file.name));
    if (!handle) return;
    const baseline=linked?.baseline ?? (await readDiskFile(handle,maxSourceBytes)).bytes;
    const written=await saveDiskFile(handle,baseline,source,maxSourceBytes);
    diskLinks.set(file,{handle,baseline:written});
    status.textContent= "حُفظت نسخة الملف على الجهاز.";
    if (file.source !== source) status.textContent += " توجد تعديلات أحدث في مساحة العمل.";
  } catch(error) {
    if (error.name !== "AbortError") status.textContent="لم يُحفظ الملف: "+error.message;
  } finally { diskBusy=false; }
});
const importFile = get("import-file");
get("open-file").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const selected = importFile.files[0];
  importFile.value = "";
  if (!selected) return;
  if (selected.size > maxSourceBytes) {
    status.textContent = "حجم الملف يتجاوز 64 كيلوبايت.";
    return;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await selected.arrayBuffer());
    const file = await addNamedFile("import", selected.name, text, "app");
    if (file) openFile(file.name, true);
  } catch {
    status.textContent = "تعذّر فتح الملف: الاسم غير صالح أو النص ليس UTF-8.";
  }
});
let workspaceCore;
let compiledWorkspaceCore;
const coreSent = new WeakSet();
function postWithWorkspaceCore(target, request) {
  if (compiledWorkspaceCore && !coreSent.has(target)) {
    try {
      target.postMessage({ ...request, core: compiledWorkspaceCore });
      coreSent.add(target);
      return;
    } catch (error) {
      if (error.name !== "DataCloneError") throw error;
      coreSent.add(target);
    }
  }
  target.postMessage(request);
}
async function loadWorkspaceCore() {
  const response = await fetch(new URL("./ide-core.wasm", import.meta.url), { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error("تعذّر تحميل نواة مساحة العمل.");
  return WebAssembly.compile(await response.arrayBuffer());
}
async function planWorkspace(request) {
  workspaceCore ??= loadWorkspaceCore().catch(error => { workspaceCore = undefined; throw error; });
  compiledWorkspaceCore = await workspaceCore;
  return runEditorCore(compiledWorkspaceCore, request);
}
let renameRequest = 0;
get("rename-file").addEventListener("submit", async event => {
  event.preventDefault();
  const field = get("file-name");
  const raw = field.value;
  const entered = raw.endsWith(".برهان") ? raw : raw.trim();
  const suffix = current.endsWith(".برهان") ? ".برهان" : ".burhan";
  const name = /\.(?:burhan|برهان)$/u.test(entered) ? entered : entered + suffix;
  const target = files.find(file => file.name === current);
  const original = current;
  const ticket = ++renameRequest;
  if (name === original) return;
  let valid;
  try {
    valid = await validWorkspacePath(name, planWorkspace);
  } catch (error) {
    if (ticket === renameRequest) status.textContent = error.message;
    return;
  }
  if (ticket !== renameRequest || current !== original || !files.includes(target)) return;
  if (!valid || files.some(file => file.name === name)) {
    status.textContent = "اختر مسارًا نسبيًا صالحًا وغير مستخدم.";
    return;
  }
  target.name = name;
  tabs = tabs.map(tab => tab === original ? name : tab);
  current = name;
  renderFiles();
  storeWorkspace();
});
function restoreProject(project) {
  if (!confirm("استبدال مساحة العمل الحالية بالملفات المستوردة؟ نزّل نسخة أولًا إن أردت الاحتفاظ بها.")) return;
  navigationBack.length = navigationForward.length = 0;
  files = project.files.map(f => makeFile(f.name, f.source, "", f.mode));
  tabs = [project.current];
  openFile(project.current);
  status.textContent = "استُعيدت مساحة العمل دون تشغيل الملفات.";
}
const folderInput = get("folder-input");
get("open-folder").addEventListener("click", () => folderInput.click());
folderInput.addEventListener("change", async () => {
  const selected = Array.from(folderInput.files);
  folderInput.value = "";
  if (!selected.length) return;
  try {
    restoreProject(await readFolder(selected, planWorkspace));
  } catch (error) {
    status.textContent = "تعذّر استيراد المجلد: " + error.message;
  }
});
const starterButton = get("starter-add");
starterButton.addEventListener("click", async () => {
  const workspace = files;
  const definitions = [...get("starter-files").content.querySelectorAll("[data-path]")];
  starterButton.disabled = true;
  try {
    while (files === workspace) {
      if (files.length + definitions.length > maxFiles) {
        status.textContent = "المشروع التجريبي يحتاج إلى ثلاثة أماكن فارغة في مساحة العمل.";
        return;
      }
      const names = files.map(file => file.name);
      let folder = "بداية";
      for (let suffix = 2; names.some(name => name === folder || name.startsWith(folder + "/")); suffix++)
        folder = "بداية-" + suffix;
      const project = await readProject(JSON.stringify({format:"burhan-ide-project",version:1,
        current:folder + "/رئيسي.برهان", files:definitions.map(node => ({
          name:folder + "/" + node.dataset.path, source:node.textContent, mode:"app"
        }))
      }), planWorkspace);
      if (files !== workspace) return;
      if (!sameOrder(names, files.map(file => file.name))) continue;
      files.push(...project.files.map(file => makeFile(file.name,file.source,"",file.mode)));
      renderFiles();
      storeWorkspace();
      status.textContent = "أُضيف " + project.current + " واختباره دون تغيير الملف المفتوح.";
      return;
    }
  } catch {
    if (files === workspace) status.textContent = "تعذّر إضافة المشروع التجريبي؛ لم يتغيّر أي ملف.";
  } finally {
    starterButton.disabled = false;
  }
});

const projectInput = get("project-input");
get("project-export").addEventListener("click", async () => {
  try {
    const payload = JSON.stringify({ format: "burhan-ide-project", version: 1, current,
      files: files.map(({name, source, mode}) => ({ name, source, mode })) });
    await readProject(payload, planWorkspace);
    const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "burhan-project.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = "نُزّلت مساحة العمل دون المدخلات.";
  } catch {
    status.textContent = "تعذّر التصدير: راجع أسماء الملفات وحدّ 64 كيلوبايت للملف و2 ميغابايت للمشروع.";
  }
});
get("project-import").addEventListener("click", () => projectInput.click());
projectInput.addEventListener("change", async () => {
  const selected = projectInput.files[0];
  projectInput.value = "";
  if (!selected) return;
  try {
    if (selected.size > 16 * 1024 * 1024) throw new Error("مساحة العمل أكبر من الحد.");
    const project = await readProject(new TextDecoder("utf-8", { fatal: true }).decode(await selected.arrayBuffer()), planWorkspace);
    restoreProject(project);
  } catch {
    status.textContent = "تعذّر قراءة ملف مساحة العمل؛ لم يُستبدل أي ملف.";
  }
});
get("save-source").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([program.value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = current.split("/").at(-1);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
for (const name of samples.keys()) {
  const item = document.createElement("button");
  item.type = "button";
  fileLabel(item, name + ".burhan");
  item.addEventListener("click", () => {
    examples.value = name;
    examples.dispatchEvent(new Event("change"));
  });
  get("example-files").append(item);
}
examples.addEventListener("change", async () => {
  const sample = examples.value;
  if (!samples.has(sample)) return;
  const name = sample + ".burhan";
  try {
    if (files.some(file => file.name === name)) {
      openFile(name, true);
      return;
    }
    const response = await fetch(new URL(`./${sample}.burhan`, import.meta.url));
    if (!response.ok) throw new Error("المثال غير متاح.");
    const text = await response.text();
    if (examples.value !== sample) return;
    if (!files.some(file => file.name === name) && !addFile(name, text, samples.get(sample), "app")) return;
    openFile(name, true);
  } catch {
    status.textContent = "تعذّر تحميل المثال.";
  }
});

function publicShareURL() {
  // Local files cannot be shared as file:// URLs. The Pages playground is the
  // canonical public entry; keep localhost/other HTTP hosts usable offline.
  const link = new URL(location.protocol === "file:" || location.hostname === "leaderx404.github.io"
    ? "https://leaderx404.github.io/Burhan-IDE/playground/" : location.href);
  link.search = ""; link.hash = "";
  return link;
}
async function exposeShareLink(link, label, message) {
  const field = get("share-link");
  field.value = link.href;
  get("share-label").textContent = label;
  get("shared").hidden = false;
  try { await navigator.clipboard.writeText(link.href); status.textContent = message; }
  catch { field.focus(); field.select(); status.textContent = message + " انسخ الرابط من الحقل."; }
}
get("share-project").addEventListener("click", async () => {
  const button = get("share-project");
  button.disabled = true;
  try {
    save();
    const project = {current,files:files.map(f => ({...f}))};
    const include = get("share-inputs").checked;
    const expected = get("share-expected").value;
    const link = publicShareURL();
    link.hash = "project=" + await projectShareEncode(project,include,expected,planWorkspace);
    await exposeShareLink(link,"رابط المشروع","جُهّز رابط المشروع؛ " + (include ? "يتضمّن المدخلات التي اخترتها." : "لا يتضمّن المدخلات."));
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});
get("share").addEventListener("click", async () => {
  try {
    const link = publicShareURL();
    link.hash = "code=" + await shareEncode(program.value, mode.value, planWorkspace);
    await exposeShareLink(link,"رابط الشيفرة فقط","جُهّز رابط الشيفرة دون المدخلات.");
  } catch (error) {
    status.textContent = error.message;
  }
});

// Nasaq runs in its own worker and never invokes the program's compiler.
let nasaqJob;
let nasaqPreview;
const nasaqStatus = get("nasaq-status");
const nasaqResult = get("nasaq-result");
const nasaqApply = get("nasaq-apply");
const nasaqCancel = get("nasaq-cancel");
function finishNasaq(job) {
  if (nasaqJob !== job) return false;
  clearTimeout(job.timer);
  job.worker.terminate();
  nasaqJob = undefined;
  nasaqCancel.hidden = true;
  return true;
}
function invalidateNasaq(message = "") {
  if (!nasaqJob && !nasaqPreview && !nasaqStatus.textContent) return;
  if (nasaqJob) finishNasaq(nasaqJob);
  nasaqPreview = undefined;
  nasaqApply.hidden = true;
  nasaqResult.hidden = true;
  nasaqResult.textContent = "";
  nasaqStatus.textContent = message;
}
function sameNasaqDraft(snapshot) {
  return snapshot.version === highlightVersion && snapshot.name === current &&
    snapshot.source === program.value;
}
function runNasaq(action) {
  invalidateNasaq();
  const snapshot = { source: program.value, name: current, version: highlightVersion };
  if (new TextEncoder().encode(snapshot.source).length > 32768) {
    nasaqStatus.textContent = "يدعم نَسَق ملف برهان حتى ٣٢ كيلوبايت.";
    return;
  }
  try {
    const job = nasaqJob = { worker: makeWorker() };
    const fail = text => {
      if (finishNasaq(job) && sameNasaqDraft(snapshot)) nasaqStatus.textContent = text;
    };
    job.worker.onerror = event => {
      event.preventDefault();
      fail("تعذّر تشغيل نَسَق.");
    };
    job.worker.onmessage = ({ data }) => {
      if (!finishNasaq(job) || !sameNasaqDraft(snapshot)) return;
      if (data.kind !== "nasaq" || typeof data.text !== "string") {
        nasaqStatus.textContent = data.text || "تعذّر تشغيل نَسَق.";
        return;
      }
      if (action === "l") {
        nasaqResult.textContent = data.text;
        nasaqResult.hidden = !data.text;
        nasaqStatus.textContent = data.text ? "ملاحظات التدقيق دون تعديل الملف." : "لا توجد ملاحظات تدقيق.";
      } else if (data.text === snapshot.source) {
        nasaqStatus.textContent = "لا يحتاج الملف إلى تنسيق.";
      } else {
        nasaqPreview = { ...snapshot, formatted: data.text };
        nasaqResult.textContent = data.text;
        nasaqResult.hidden = false;
        nasaqApply.hidden = false;
        nasaqStatus.textContent = "معاينة فقط. لم يتغيّر الملف.";
      }
    };
    // The pinned core can need tens of seconds near the 32 KiB limit.
    job.timer = setTimeout(() => fail("استغرق نَسَق وقتًا طويلًا."), 60000);
    nasaqCancel.hidden = false;
    nasaqStatus.textContent = "جارٍ تشغيل نَسَق…";
    job.worker.postMessage({ type: "nasaq", action, source: snapshot.source });
  } catch {
    invalidateNasaq("تعذّر تشغيل نَسَق.");
    nasaqStatus.textContent = "تعذّر تشغيل نَسَق.";
  }
}
get("nasaq-preview").addEventListener("click", () => runNasaq("f"));
get("nasaq-lint").addEventListener("click", () => runNasaq("l"));
nasaqCancel.addEventListener("click", () => invalidateNasaq("أُلغي طلب نَسَق."));
nasaqApply.addEventListener("click", () => {
  const snapshot = nasaqPreview;
  if (!snapshot || !sameNasaqDraft(snapshot)) {
    invalidateNasaq("تغيّرت المسودة. عاين التنسيق مجددًا.");
    return;
  }
  const { selectionStart, selectionEnd, selectionDirection } = program;
  program.value = snapshot.formatted;
  program.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  render();
  save();
  nasaqStatus.textContent = "طُبّق التنسيق على الملف المفتوح.";
  program.focus();
});

// Preview a selected lock as data. Host handles file I/O and never loads a program compiler here.
const hazmDialog = get("hazm-dialog");
const hazmFile = get("hazm-file");
const hazmStatus = get("hazm-status");
const hazmSource = get("hazm-source");
const hazmPackages = get("hazm-packages");
const hazmDownload = get("hazm-download");
const hazmCancel = get("hazm-cancel");
let hazmJob;
let hazmBytes;
function finishHazm(job) {
  if (job !== hazmJob) return false;
  clearTimeout(job.timeout);
  job.worker?.terminate();
  hazmJob = undefined;
  hazmCancel.hidden = true;
  return true;
}
function resetHazm(message = "") {
  if (hazmJob) finishHazm(hazmJob);
  hazmFile.value = "";
  hazmBytes = undefined;
  hazmPackages.replaceChildren();
  hazmSource.textContent = "";
  hazmSource.hidden = hazmDownload.hidden = true;
  hazmStatus.textContent = message;
}
get("ecosystem-hazm").addEventListener("click", () => {
  ecosystem.close();
  resetHazm();
  hazmDialog.showModal();
  hazmFile.focus();
});
hazmDialog.addEventListener("close", () => resetHazm());
hazmCancel.addEventListener("click", () => resetHazm("أُلغيت قراءة القفل."));
hazmFile.addEventListener("change", async () => {
  const file = hazmFile.files[0];
  resetHazm();
  if (!file) return;
  if (file.size > 524288) {
    hazmStatus.textContent = "الحد الأقصى لملف قفل حَزْم ٥١٢ كيلوبايت.";
    return;
  }
  const job = hazmJob = {};
  const fail = message => { if (finishHazm(job)) hazmStatus.textContent = message; };
  hazmCancel.hidden = false;
  hazmStatus.textContent = "جارٍ فحص القفل محليًا…";
  job.timeout = setTimeout(() => fail("استغرقت قراءة القفل وقتًا طويلًا."), 60000);
  try {
    const lock = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
    if (hazmJob !== job || !hazmDialog.open) return;
    job.worker = makeWorker();
    job.worker.onerror = event => { event.preventDefault(); fail("تعذّر تشغيل قارئ حَزْم."); };
    job.worker.onmessage = ({data}) => {
      if (!finishHazm(job) || !hazmDialog.open) return;
      if (data.kind !== "hazm-review" || !Array.isArray(data.packages) ||
          typeof data.source !== "string" || !(data.bytes instanceof Uint8Array)) {
        hazmStatus.textContent = data.text || "تعذّر فحص قفل حَزْم.";
        return;
      }
      hazmBytes = data.bytes;
      for (const name of data.packages) {
        const li = document.createElement("li");
        li.textContent = name;
        hazmPackages.append(li);
      }
      hazmSource.textContent = data.source;
      hazmSource.hidden = hazmDownload.hidden = false;
      hazmStatus.textContent = "معاينة فقط. لم تُثبّت أو تُشغّل أي حزمة. حجم المصدر المستعاد: " + hazmBytes.byteLength + " بايت.";
      if (hazmBytes.byteLength > maxSourceBytes) {
        hazmStatus.textContent += " يتجاوز حد فتح ملف واحد في مساحة العمل (" + maxSourceBytes + " بايت)؛ يمكنك تنزيل المصدر كاملًا دون تغيير.";
      }
    };
    job.worker.postMessage({type: "hazm-review", lock});
  } catch {
    fail("تعذّرت قراءة ملف القفل كنص UTF-8.");
  }
});
hazmDownload.addEventListener("click", () => {
  if (!hazmBytes) return;
  const url = URL.createObjectURL(new Blob([hazmBytes], {type:"text/plain;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "حزم-مستعادة.برهان";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

const makeWorker = () => new Worker(new URL("./runner.mjs", import.meta.url), { type: "module" });
let worker;
let ready = false;
let pending;
let suite;
let timer;
let downloadURL;
const isolatedDownloads = [];
let nativeRunActive = false;
const download = get("download-wasm");
const diagnosticJump = get("diagnostic-jump");
const suiteJumps = get("suite-diagnostic-jumps");
let suiteTargets = new Map();
let jumpTarget;
let runWorkspace;
const problems = new Map();
const renderedProblems = new Map();
let lastProblemJump;
function problemKey(problem) {
  return JSON.stringify([problem.target?.name || problem.entry, problem.target?.line || 0, problem.target?.character ?? -1,
    problem.backend, problem.text]);
}
function updateProblems(result, request, workspace) {
  if (!workspace || request?.type !== "run" ||
      (result.compilation !== "ok" && result.compilation !== "error")) return;
  const byName = new Map([[request.name, request.source], ...request.files]);
  const inputs = [request.name, ...(result.dependencies || [])].map(name => ({
    workspace: workspace.files, file: workspace.byName.get(name), name, source: byName.get(name),
    revision: workspace.revisions?.get(name)
  }));
  if (!inputs.every(diagnosticFile)) return;
  problems.delete(inputs[0].file);
  if (result.compilation === "error") {
    const message = result.compileMessage || result.text || "تعذّرت الترجمة.";
    problems.set(inputs[0].file, { inputs, target: diagnosticTarget(result.location, request, workspace),
      text: message.slice(0, 4096), entry: request.name, backend: request.backend });
    if (problems.size > 128) problems.delete(problems.keys().next().value);
  }
  refreshProblems();
}
function refreshProblems() {
  const all = new Map();
  for (const [producer, problem] of problems) {
    if (!problem.inputs.every(diagnosticFile)) problems.delete(producer);
    else {
      const key = problemKey(problem);
      if (!all.has(key)) all.set(key, problem);
    }
  }
  for (const [key, row] of renderedProblems) {
    if (!all.has(key)) { row.remove(); renderedProblems.delete(key); }
  }
  for (const [key, issue] of all) {
    if (renderedProblems.has(key)) continue;
    const row = document.createElement("li");
    row.className = "problem-row";
    const content = document.createElement(issue.target ? "button" : "div");
    if (issue.target) {
      content.type = "button";
      content.addEventListener("click", () => {
        const active = [...problems.values()].find(candidate => problemKey(candidate) === key);
        if (active?.inputs.every(diagnosticFile)) jumpToDiagnostic(active.target);
      });
    }
    const meta = document.createElement("span");
    meta.className = "problem-meta";
    const location = issue.target ? issue.target.name + "، السطر " + issue.target.line :
      issue.entry + "، موضع غير متاح في مساحة العمل";
    meta.textContent = location + " · " + (issue.backend === "lsp-native" ? "LSP أصلي · Linux" : "السيادي");
    const message = document.createElement("span");
    message.textContent = issue.text;
    content.append(meta, message);
    row.append(content);
    get("problems-list").append(row);
    renderedProblems.set(key, row);
  }
  const count = get("problems-count");
  const status = get("problems-status");
  const canJump = [...all.values()].some(issue => diagnosticFile(issue.target));
  get("problem-previous").disabled = get("problem-next").disabled = !canJump;
  count.hidden = !all.size;
  if (count.textContent !== String(all.size)) count.textContent = String(all.size);
  const report = all.size ? "أخطاء ترجمة معروفة: " + all.size :
    "لا توجد مشكلات ترجمة معروفة. اضغط «تحقّق» لفحص الملف.";
  if (status.textContent !== report) status.textContent = report;
  return all;
}

function stepProblem(direction) {
  const active = refreshProblems();
  // Match the order in the pane, and ignore messages without a valid location.
  const candidates = [...renderedProblems.keys()].filter(key => diagnosticFile(active.get(key)?.target));
  if (!candidates.length) {
    showConsole("problems");
    const status = get("problems-status");
    if (active.size) status.textContent = "لا توجد مشكلات لها موضع يمكن الانتقال إليه.";
    status.focus();
    return;
  }
  const previous = lastProblemJump && lastProblemJump.file === current &&
    lastProblemJump.start === program.selectionStart && lastProblemJump.end === program.selectionEnd
    ? candidates.indexOf(lastProblemJump.key) : -1;
  let next;
  if (previous >= 0) {
    next = candidates[(previous + direction + candidates.length) % candidates.length];
  } else {
    const caretLine = program.value.slice(0, program.selectionStart).split("\n").length;
    const ordered = direction > 0 ? candidates : candidates.slice().reverse();
    next = ordered.find(key => {
      const target = active.get(key).target;
      return target.name === current && direction * (target.line - caretLine) >= 0;
    }) || ordered[0];
  }
  const target = active.get(next).target;
  if (!diagnosticFile(target)) return;
  if (mobile.matches) { showExplorer(false); showNotebook(false); showSearch(false); }
  jumpToDiagnostic(target);
  lastProblemJump = { key: next, file: current, start: program.selectionStart, end: program.selectionEnd };
}
get("problem-previous").addEventListener("click", () => stepProblem(-1));
get("problem-next").addEventListener("click", () => stepProblem(1));

function diagnosticFile(target) {
  if (!target?.file || target.workspace !== files || !files.includes(target.file) ||
      target.name !== target.file.name ||
      (target.revision !== undefined && (revisions.get(target.file) || 0) !== target.revision)) return null;
  const source = target.name === current ? program.value : target.file.source;
  return source === target.source ? target.file : null;
}
function refreshDiagnosticJump() {
  if (jumpTarget && !diagnosticFile(jumpTarget)) jumpTarget = undefined;
  diagnosticJump.hidden = !jumpTarget;
  for (const [key, entry] of suiteTargets) {
    if (!diagnosticFile(entry.target)) {
      entry.button.remove();
      suiteTargets.delete(key);
    }
  }
  suiteJumps.hidden = suiteTargets.size === 0;
  refreshProblems();
}
function diagnosticTarget(location, request, workspace) {
  if (!workspace || request?.type !== "run" || !location ||
      typeof location.file !== "string" || !Number.isSafeInteger(location.line) || location.line < 1) return;
  const name = location.file || request.name;
  const file = workspace.byName.get(name);
  const source = name === request.name ? request.source : request.files.find(([path]) => path === name)?.[1];
  if (!file || typeof source !== "string" || location.line > source.split("\n").length) return;
  const target = { workspace: workspace.files, file, name, source, line: location.line,
    revision: workspace.revisions?.get(name) };
  const row = source.split("\n")[location.line - 1].replace(/\r$/u, "");
  if (Number.isSafeInteger(location.character) && Number.isSafeInteger(location.endCharacter) &&
      location.character >= 0 && location.endCharacter >= location.character && location.endCharacter <= row.length) {
    target.character = location.character;
    target.endCharacter = location.endCharacter;
  }
  return target;
}
function showSuiteDiagnostics(targets) {
  for (const target of targets) {
    if (!diagnosticFile(target)) continue;
    const key = JSON.stringify([target.name, target.line]);
    if (suiteTargets.has(key)) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "انتقل إلى " + target.name + "، السطر " + target.line;
    button.addEventListener("click", () => jumpToDiagnostic(target));
    suiteJumps.append(button);
    suiteTargets.set(key, { target, button });
  }
  refreshDiagnosticJump();
}
function jumpToDiagnostic(target) {
  refreshDiagnosticJump();
  if (!diagnosticFile(target)) return;
  const from = captureNavigationPoint();
  openFile(target.name, true);
  selectSourceLine(target.line, target.character, target.endCharacter);
  recordNavigationJump(from);
}
function selectSourceLine(line, character, endCharacter) {
  let start = 0;
  for (let i = 1; i < line; i++) start = program.value.indexOf("\n", start) + 1;
  const next = program.value.indexOf("\n", start);
  if (character !== undefined) program.setSelectionRange(start + character, start + endCharacter);
  else program.setSelectionRange(start, next < 0 ? program.value.length : next);
  const rowHeight = Number.parseFloat(getComputedStyle(program).lineHeight);
  if (Number.isFinite(rowHeight)) program.scrollTop = Math.max(0, (line - 2) * rowHeight);
  syncScroll();
  updatePosition();
}
diagnosticJump.addEventListener("click", () => jumpToDiagnostic(jumpTarget));

function clearDownload() {
  get("isolated-app-view").replaceChildren();
  get("isolated-app-view").hidden = true;
  for (const {link,url} of isolatedDownloads.splice(0)) { URL.revokeObjectURL(url); link.remove(); }
  if (downloadURL) URL.revokeObjectURL(downloadURL);
  downloadURL = null;
  download.hidden = true;
  download.removeAttribute("href");
}

function write(text, isError = false, keepSuiteDiagnostics = false) {
  explicitOutput = null;
  previewOutput.hidden = true;
  jumpTarget = undefined;
  if (!keepSuiteDiagnostics && suiteTargets.size) {
    suiteJumps.replaceChildren();
    suiteTargets = new Map();
  }
  refreshDiagnosticJump();
  output.textContent = text;
  output.toggleAttribute("data-error", isError);
}
function idle(message) {
  clearTimeout(timer);
  pending = null;
  runWorkspace = undefined;
  engine.textContent = message;
  run.disabled = false;
  isolatedButton.disabled = false;
  get("run-http-app").disabled = get("run-gui-app").disabled = false;
  get("check").disabled = false;
  get("test-project").disabled = false;
  cancel.hidden = true;
}
function dropWorker() {
  clearTimeout(timer);
  worker?.terminate();
  worker = null;
  ready = false;
}
async function stop(text, isError = true) {
  if (nativeRunActive) return; // No false claim of native cancellation.
  const previous = suite;
  suite = null;
  dropWorker();
  cancel.hidden = true;
  if (previous?.tests) {
    try {
      const report = await formatSuite(previous.results, previous.tests.length, text, planWorkspace);
      write(report.text, isError || report.failed, true);
      showSuiteDiagnostics(previous.locations);
    } catch {
      write(text, isError, true);
      showSuiteDiagnostics(previous.locations);
    }
  } else write(text, isError);
  idle("يمكنك إعادة التشغيل.");
}
async function recordTest(result) {
  const active = suite;
  const { tests, results } = active;
  updateProblems(result, pending, active.workspace);
  results.push({ name: pending.name, status: result.status ?? "failed", text: result.text || "" });
  const target = result.status === "failed" && diagnosticTarget(result.location, pending, active.workspace);
  if (target) active.locations.push(target);
  let report;
  try {
    report = await formatSuite(results, tests.length, "", planWorkspace);
  } catch {
    if (suite === active) return stop("تعذّر تجهيز تقرير الاختبارات.");
    return;
  }
  if (suite !== active) return; // cancellation may occur while Burhan prepares the report.
  write(report.text, report.failed, true);
  showSuiteDiagnostics(active.locations);
  if (results.length < tests.length) return startNextTest();
  suite = null;
  idle(report.failed ? "راجع نتائج الاختبارات." : "اكتمل تشغيل الاختبارات.");
}
async function runPolicy(action, request, dependencies = request.files) {
  const encoder = new TextEncoder();
  const size = text => encoder.encode(text).length;
  const total = dependencies.reduce((sum, [, text]) => sum + size(text), size(request.source ?? ""));
  const codes = { source: "حجم الشيفرة يتجاوز 64 كيلوبايت.",
    input: "حجم المدخلات يتجاوز 128 كيلوبايت.", workspace: "حجم ملفات مساحة العمل يتجاوز 2 ميغابايت." };
  const fallback = "تعذّر التحقّق من حدود التشغيل.";
  try {
    const result = await planWorkspace(["run-policy-v1", action, request.mode ?? "app",
      size(request.source ?? ""), size(request.input ?? ""), total].join("\n"));
    const code = result.trim();
    if (code === "ok") return "";
    if (action === "test" && (code === "source" || code === "input")) return "تجاوز الملف أو مدخلاته حد التشغيل.";
    return Object.hasOwn(codes, code) ? codes[code] : fallback;
  } catch { return fallback; }
}
function lockRun() {
  run.disabled = isolatedButton.disabled = get("check").disabled = get("test-project").disabled = true;
  get("run-http-app").disabled = get("run-gui-app").disabled = true;
  cancel.hidden = false;
}
async function startNextTest() {
  const { tests, results, sources, backend } = suite;
  const file = tests[results.length];
  const request = pending = { type: "run", name: file.name, source: file.source, input: file.input,
    files: sources.filter(([name]) => name !== file.name), mode: "app", backend, test: true };
  const reason = await runPolicy("test", request);
  if (pending !== request || !suite) return;
  if (reason) return recordTest({ kind: "error", text: reason });
  if (ready) startRun();
  else {
    engine.textContent = "جارٍ تحميل مترجم برهان…";
    startWorker();
  }
}
async function runProjectTests() {
  if (pending) return;
  showConsole("output");
  clearDownload();
  const snapshot = files.map(file => file.name === current ?
    { ...file, source: program.value, input: input.value } : { ...file });

  const sources = snapshot.map(({ name, source }) => [name, source]);
  const workspace = { files, byName: new Map(files.map(file => [file.name, file])) };
  const active = suite = { snapshot, tests: null, results: [], locations: [], sources, workspace,
    backend: "sovereign" };
  const request = pending = { type: "plan-tests", names: snapshot.map(({name}) => name) };
  lockRun();
  const reason = await runPolicy("suite", request, sources);
  if (pending !== request || suite !== active) return;
  if (reason) { suite = null; write(reason, true); idle("يمكنك إعادة التشغيل."); return; }
  write("جارٍ اكتشاف الاختبارات…");
  if (ready) startRun();
  else startWorker();
}
function startRun() {
  clearTimeout(timer);
  engine.textContent = pending.type === "plan-tests" ? "جارٍ اكتشاف الاختبارات…" :
    suite ? "جارٍ اختبار " + pending.name : "جارٍ تنفيذ البرنامج…";
  worker.postMessage(pending);
  timer = setTimeout(() => {
    const text = "توقّف البرنامج لأنه استغرق وقتًا طويلًا.";
    if (!suite?.tests) return stop(text);
    dropWorker();
    return recordTest({ kind: "error", text });
  }, 60000);
}
function snapshotFilesCurrent(request, workspace) {
  if (!workspace || files !== workspace.files ||
      files.length !== workspace.byName.size) return false;
  const byName = new Map([[request.name, request.source], ...request.files]);
  return [...workspace.byName].every(([name, file]) => diagnosticFile({
    workspace: workspace.files, file, name, source: byName.get(name), revision: workspace.revisions.get(name)
  }));
}
function nativeSnapshotCurrent(request, workspace) {
  return pending === request && snapshotFilesCurrent(request,workspace);
}
function applicationSnapshotCurrent(request,workspace) {
  return request.artifact ? get("application-wasm").files[0]===request.artifact :
    current===request.name && snapshotFilesCurrent(request,workspace) && !get("application-wasm").files?.[0];
}
function isolatedSnapshotCurrent(request,workspace) {
  return pending===request && (request.application ? applicationSnapshotCurrent(request,workspace) : snapshotFilesCurrent(request,workspace));
}
function nativeLocation(range, spans) {
  if (!range || !Number.isSafeInteger(range.start?.line) || range.start.line < 0 ||
      range.end?.line !== range.start.line || !Number.isSafeInteger(range.start.character) ||
      !Number.isSafeInteger(range.end.character) || range.start.character < 0 ||
      range.end.character < range.start.character) throw new Error("invalid native range");
  let line = range.start.line;
  for (const span of spans) {
    if (!Number.isSafeInteger(span.count) || span.count < 1 || typeof span.file !== "string")
      throw new Error("invalid source span");
    if (line < span.count) return { file: span.file, line: line + 1,
      character: range.start.character, endCharacter: range.end.character };
    line -= span.count;
  }
  throw new Error("native diagnostic outside linked source");
}
async function finishNativeProject(data, activeWorker) {
  const request = pending, workspace = runWorkspace;
  if (!request?.nativeLsp || request.version !== data.version ||
      !nativeSnapshotCurrent(request, workspace)) {
    if (pending === request) { write("تغيّر المشروع أثناء الفحص؛ أعد التحقق.", true); idle("تغيّر المشروع."); }
    return;
  }
  const fallback = reason => {
    if (!nativeSnapshotCurrent(request, workspace) || worker !== activeWorker) return;
    request.nativeLsp = false;
    request.nativeFallback = reason;
    request.backend = "sovereign";
    startRun();
  };
  if (new TextEncoder().encode(data.source).length > 32768) {
    fallback("تجاوز المصدر المربوط حد LSP الأصلي (٣٢ كيلوبايت). انتقل الفحص إلى Wasm، دون اقتطاع.");
    return;
  }
  engine.textContent = "جارٍ التحقق بواسطة LSP الأصلي…";
  timer = setTimeout(() => stop("تأخّر موصل LSP المحلي."), 20000);
  try {
    const result = await nativeDiagnostics(data.source, request.version);
    if (worker !== activeWorker || pending !== request) return;
    clearTimeout(timer);
    if (!nativeSnapshotCurrent(request, workspace)) {
      write("تغيّر المشروع أثناء الفحص؛ أعد التحقق.", true); idle("تغيّر المشروع."); return;
    }
    if (result?.version !== request.version) throw new Error("stale response");
    if (result.status === "unsupported") {
      fallback("تجاوز طلب LSP حد التأطير. انتقل الفحص إلى Wasm، دون اقتطاع."); return;
    }
    if (result.status !== "ok" || !Array.isArray(result.diagnostics) || result.diagnostics.length > 1)
      throw new Error("invalid native reply");
    const diagnostic = result.diagnostics[0];
    let location;
    if (diagnostic) {
      if (diagnostic.source !== "burhan" || typeof diagnostic.message !== "string") throw new Error("invalid diagnostic");
      location = nativeLocation(diagnostic.range, data.sourceSpans);
      const linkedLine = data.source.split("\n")[diagnostic.range.start.line];
      if (typeof linkedLine !== "string" || diagnostic.range.end.character > linkedLine.length) throw new Error("invalid range boundary");
    }
    request.backend = "lsp-native";
    const answer = { kind: diagnostic ? "error" : "output", compilation: diagnostic ? "error" : "ok",
      text: diagnostic ? location.file + "، السطر " + location.line + ": " + diagnostic.message :
        "صحيحة: فحص LSP الأصلي المشروع المربوط دون تشغيله.", location, dependencies: data.dependencies };
    updateProblems(answer, request, workspace);
    write(answer.text, !!diagnostic);
    if (diagnostic) { jumpTarget = diagnosticTarget(location, request, workspace); refreshDiagnosticJump(); }
    idle(diagnostic ? "راجع تشخيص LSP." : "اكتمل فحص LSP الأصلي.");
  } catch {
    if (worker === activeWorker && pending === request) {
      clearTimeout(timer);
      if (nativeSnapshotCurrent(request, workspace))
        fallback("تعذّر موصل LSP المحلي؛ انتقل الفحص إلى Wasm.");
      else { write("تغيّر المشروع أثناء الفحص؛ أعد التحقق.", true); idle("تغيّر المشروع."); }
    }
  }
}
// The native host verifies the exact receipt, module and streams. The UI
// independently binds them to this compilation and renders only literal text.
async function finishIsolated(data, activeWorker) {
  const request = pending, workspace = runWorkspace;
  if (!request?.isolated || !(data.wasm instanceof Uint8Array) || !isolatedSnapshotCurrent(request, workspace)) {
    write("تغيّر المشروع أو لم ينتج ملف Wasm صالحًا؛ أعد التشغيل المعزول.", true);
    idle("لم يُشغّل مَعْزَل."); return;
  }
  if (data.wasm.length < 8 || data.wasm.length >= 8*1024*1024) {
    write("تجاوز ملف Wasm حدود مَعْزَل.", true); idle("لم يُشغّل مَعْزَل."); return;
  }
  if (!request.artifact) updateProblems(data, request, workspace);
  const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join("");
  const decode64 = (value,limit) => {
    if (typeof value!=="string" || value.length>4*Math.ceil(limit/3)) throw Error("invalid stream");
    const b=Uint8Array.from(atob(value),x=>x.charCodeAt(0));
    if (b.length>limit) throw Error("oversized stream");
    return b;
  };
  const save = (name, bytes, title) => {
    const link=document.createElement("a");
    const url=URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}));
    link.href=url; link.download=name; link.textContent=title;
    download.after(link);
    isolatedDownloads.push({link,url});
  };
  try {
    const moduleSHA = await digest(data.wasm);
    if (worker!==activeWorker || pending!==request) return;
    if (!isolatedSnapshotCurrent(request,workspace) || input.value!=="") {
      write("تغيّر المشروع أو المدخلات قبل التشغيل؛ لم يُستدعَ مَعْزَل.",true); idle("أعد التشغيل."); return;
    }
    // Mazal 0.1.0 owns the bounded native execution. Do not imply that
    // terminating the browser worker or aborting fetch cancels that process.
    nativeRunActive = true;
    cancel.hidden = true;
    engine.textContent = "جارٍ التشغيل في مَعْزَل — انتظر انتهاء المهلة؛ الإيقاف اليدوي غير مدعوم بعد.";
    write("أُرسل Wasm إلى مَعْزَل المحلي. لا تشغيل بديل.");
    const metadata = request.application ? new TextEncoder().encode(JSON.stringify(request.application)) : null;
    const answer = metadata ? await nativeApp(data.wasm,metadata) : await nativeIsolated(data.wasm);
    if (metadata && answer.request_sha256!==await digest(metadata)) throw Error("stale request envelope");
    if (worker!==activeWorker || pending!==request) return;
    if (!isolatedSnapshotCurrent(request,workspace)) {
      write("انتهى طلب مَعْزَل لمشروع تغيّر؛ أُهملت النتيجة القديمة.",true); idle("أعد التشغيل."); return;
    }
    const raw=decode64(answer.receipt,2048), out=decode64(answer.stdout,1048576), err=decode64(answer.stderr,1048576);
    const receipt=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
    if (receipt.schema!=="mazal.result.v1" || receipt.backend!=="burhan-wasm-isolated-v1" ||
        receipt.module_sha256!==moduleSHA || !Number.isSafeInteger(receipt.exit_status) ||
        receipt.exit_status<0 || receipt.exit_status>255 || out.length+err.length>1048576) throw Error("invalid receipt");
    for(const [name,bytes] of [["stdout",out],["stderr",err]]) {
      if (receipt[name]?.file!==name || receipt[name].bytes!==bytes.length || receipt[name].sha256!==await digest(bytes))
        throw Error("invalid stream digest");
    }
    if (worker!==activeWorker || pending!==request) return;
    if (!isolatedSnapshotCurrent(request,workspace)) {
      write("تغيّر المشروع؛ أُهملت النتيجة القديمة.",true); idle("أعد التشغيل."); return;
    }
    const display=bytes=>new TextDecoder().decode(bytes.subarray(0,262144))+
      (bytes.length>262144?"\n[اختُصر العرض فقط؛ نزّل الملف الكامل.]":"");
    const ok=receipt.exit_status===0;
    write((ok?"نجح التشغيل المعزول":"انتهى التنفيذ المعزول بحالة غير صفرية")+
      " · مَعْزَل · رمز الخروج: "+receipt.exit_status+"\nSHA-256: "+moduleSHA+
      "\nstdout ("+out.length+" بايت):\n"+display(out)+"\nstderr ("+err.length+" بايت):\n"+display(err),!ok);
    save("stdout.log",out,"نزّل stdout الخام");
    save("stderr.log",err,"نزّل stderr الخام");
    save("result.json",raw,"نزّل إيصال مَعْزَل");
    if (request.application) {
      save("request.json",metadata,"نزّل بيانات الطلب");
      if (ok && answer.protocol==="ok") {
        try { displayApplication(request,workspace,out); }
        catch { output.textContent += "\nصيغة ناتج التطبيق غير صالحة للعرض؛ السجل الخام محفوظ."; output.toggleAttribute("data-error",true); }
      } else if (ok) {
        output.textContent += "\nالبرنامج انتهى بنجاح لكن عقد نتيجة التطبيق غير صالح."; output.toggleAttribute("data-error",true);
      }
    }

    idle(ok?"اكتمل التشغيل المعزول بإيصال متحقق.":"نتيجة معزولة غير صفرية بإيصال متحقق.");
  } catch {
    if (worker===activeWorker && pending===request) {
      write("تعذّر موصل مَعْزَل أو التحقق من الإيصال. لم يُستعمل تشغيل بديل؛ إذا انقطع الاتصال فانتظر مهلة المشرف.",true);
      idle("نتيجة غير متحققة.");
    }
  } finally {nativeRunActive=false;}
}

// Responses are data only. For HTTP, only explicitly requested HTML can use
// the existing passive sandboxed preview; GUI controls emit bounded typed events.
function displayApplication(request,workspace,bytes) {
  const pane=get("isolated-app-view");
  const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  const stringOK=(value,limit)=>typeof value==="string" && !/[\u0000\ufffd]/u.test(value) && new TextEncoder().encode(value).length<=limit;
  const add=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;pane.append(node);return node;};
  const idOK=value=>typeof value==="string" && /^[a-z0-9_-]{1,64}$/u.test(value);
  if (request.application.kind==="http") {
    const parts=text.match(/^mazal\.http\.v1\n([2-5][0-9]{2})\n([^\n]+)\n([\s\S]*)$/u);
    if (!parts || !stringOK(parts[3],262144) ||
        !/^(?:text\/(?:plain|html)|application\/json)(?:; charset=utf-8)?$/u.test(parts[2])) throw Error("invalid HTTP data");
    if (parts[2].startsWith("application/json")) JSON.parse(parts[3]);
    pane.replaceChildren();
    add("h3","استجابة HTTP من التطبيق · "+parts[1]);
    add("p",parts[2]);
    const pre=add("pre",parts[3]);pre.className="output";
    if (parts[2].startsWith("text/html")) {
      explicitOutput=parts[3];previewOutput.hidden=false;
    }
    pane.hidden=false;return;
  }
  if (bytes.length>65536) throw Error("GUI response too large");
  const view=JSON.parse(text);
  if (view?.schema!=="mazal.view.v1" || !stringOK(view.title,256)||!view.title||
      !stringOK(view.state,4096)||!Array.isArray(view.controls)||view.controls.length>32) throw Error("invalid GUI data");
  const seen=new Set();
  for(const c of view.controls) {
    if (!stringOK(c?.label,4096) || (c.kind==="text" ? c.id!==undefined && c.id!=="" :
        c.kind!=="button" || !c.label || !idOK(c.id) || c.id==="open" || seen.has(c.id))) throw Error("invalid control");
    if (c.kind==="button")seen.add(c.id);
  }
  pane.replaceChildren();
  add("h3",view.title);
  for(const c of view.controls) {
    if (c.kind==="text") add("p",c.label);
    else {
      const btn=add("button",c.label);btn.type="button";btn.dataset.event=c.id;
      btn.addEventListener("click",()=>{
        if (pending) return;
        if (!applicationSnapshotCurrent(request,workspace)) {
          pane.replaceChildren();pane.hidden=true;
          write("تغيّر المشروع أو ملف Wasm؛ افتح الواجهة من جديد.",true);return;
        }
        runApplication({kind:"gui",event:c.id,state:view.state});
      });
    }
  }
  pane.hidden=false;
}

async function runApplication(application) {
  if (pending) return;
  if (!nativeApp || input.value!=="") {
    showConsole("output");clearDownload();
    write(!nativeApp?"معاينة التطبيق تتطلب مضيف Studio Linux مع مَعْزَل؛ لم يُنفّذ التطبيق.":
      "مدخلات stdin غير مدعومة؛ استخدم متن الطلب المخصص، وأفرغ المدخلات العادية.",true);return;
  }
  const artifact=get("application-wasm").files?.[0];
  if (!artifact) return runProgram(false,true,application);
  showConsole("output");clearDownload();
  if (artifact.size<8 || artifact.size>=8*1024*1024) {
    write("ملف Wasm خارج حدود مَعْزَل.",true);return;
  }
  const request=pending={type:"artifact-app",isolated:true,application,artifact};
  lockRun();
  try {
    const wasm=new Uint8Array(await artifact.arrayBuffer());
    if (pending!==request)return;
    await finishIsolated({wasm,compilation:"ok"},worker);
  } catch {
    if(pending===request){write("تعذّر قراءة ملف Wasm.",true);idle("لم يُنفّذ التطبيق.");}
  }
}

function startWorker() {
  try {
    worker = makeWorker();
    const activeWorker = worker;
    worker.onerror = event => {
      event.preventDefault();
      if (worker === activeWorker) stop("تعذّر تشغيل مترجم برهان في هذا المتصفح.");
    };
    worker.onmessage = async ({ data }) => {
      if (worker !== activeWorker) return;
      clearTimeout(timer);
      if (data.kind === "ready") {
        ready = true;
        if (pending) startRun();
        return;
      }
      if (!ready) {
        stop(data.text);
        return;
      }
      if (pending?.type === "plan-tests") {
        if (data.kind !== "test-plan") { stop(data.text || "تعذّر اكتشاف اختبارات المشروع."); return; }
        const byName = new Map(suite.snapshot.map(file => [file.name, file]));
        suite.tests = data.names.map(name => byName.get(name));
        if (suite.tests.some(x => !x)) { stop("رد غير صالح من نواة برهان."); return; }
        if (!suite.tests.length) {
          suite = null;
          write("لا توجد اختبارات. استخدم اسمًا مثل اختبار.برهان أو اختبار_الجمع.برهان أو math.test.burhan.");
          idle("لا توجد اختبارات.");
          return;
        }
        const active = suite;
        try {
          const report = await formatSuite([], active.tests.length, "", planWorkspace);
          if (suite !== active) return;
          write(report.text);
        } catch {
          if (suite === active) return stop("تعذّر تجهيز تقرير الاختبارات.");
          return;
        }
        return startNextTest();
      }
      if (suite) return recordTest(data);
      if (data.kind === "native-project") return finishNativeProject(data, activeWorker);
      if (data.kind === "isolated-module") return finishIsolated(data, activeWorker);
      if (pending?.nativeFallback && !nativeSnapshotCurrent(pending, runWorkspace)) {
        write("تغيّر المشروع أثناء الفحص؛ أعد التحقق.", true); idle("تغيّر المشروع."); return;
      }

      const error = data.kind === "error";
      updateProblems(data, pending, runWorkspace);
      write((pending?.nativeFallback ? pending.nativeFallback + "\n" : "") + (data.text || "انتهى البرنامج بلا مخرجات."), error);
      if (error) {
        jumpTarget = diagnosticTarget(data.location, pending, runWorkspace);
        refreshDiagnosticJump();
      }
      if (!error && pending?.mode === "app" && typeof data.text === "string" && data.text.trim() &&
          data.text.length <= 256 * 1024 && /^\s*</u.test(data.text)) {
        explicitOutput = data.text;
        previewOutput.hidden = false;
      }
      if (!error && data.wasm instanceof Uint8Array) {
        downloadURL = URL.createObjectURL(new Blob([data.wasm], {type: "application/wasm"}));
        download.href = downloadURL;
        download.hidden = false;
      }
      idle(error ? "راجع رسالة الخطأ." : "اكتمل التشغيل.");
    };
    timer = setTimeout(() => stop("تأخّر تحميل مترجم برهان."), 20000);
    postWithWorkspaceCore(worker, { type: "init" });
  } catch {
    stop("تعذّر تشغيل مترجم برهان في هذا المتصفح.");
  }
}
async function runProgram(check = false, isolated = false, application = null) {
  if (pending) return;
  showConsole("output");
  clearDownload();
  if (isolated && (!nativeIsolated || input.value !== "")) {
    write(!nativeIsolated ? "مَعْزَل غير متاح في هذه النسخة؛ استخدم حزمة Studio Linux المخصصة. لم يُشغّل البرنامج." :
      "مَعْزَل 0.1.0 لا يدعم stdin؛ أفرغ المدخلات أو اختر التشغيل العادي صراحةً. لم يُشغّل البرنامج.",true);
    return;
  }
  const dependencies = files.filter(file => file.name !== current).map(file => [file.name, file.source]);
  runWorkspace = { files, byName: new Map(files.map(file => [file.name, file])),
    revisions: new Map(files.map(file => [file.name, revisions.get(file) || 0])) };
  const request = pending = { type: "run", source: program.value, name: current, files: dependencies,
    input: check ? "" : input.value, mode: check ? "check" : isolated ? "asm" : mode.value, backend: "sovereign", isolated, application,
    nativeLsp: check && !!nativeDiagnostics, version: ++nextDiagnosticVersion };
  lockRun();
  const reason = await runPolicy(check ? "check" : "run", request);
  if (pending !== request) return;
  if (reason) { write(reason, true); idle("يمكنك إعادة التشغيل."); return; }
  write("جارٍ التشغيل…");
  if (ready) startRun();
  else {
    engine.textContent = "جارٍ تحميل مترجم برهان…";
    startWorker();
  }
}
run.addEventListener("click", () => runProgram());
isolatedButton.addEventListener("click", () => runProgram(false,true));
get("isolated-app-open").addEventListener("click",()=>{showConsole("options");get("application-method").focus();});
get("application-clear").addEventListener("click",()=>{get("application-wasm").value="";});
get("run-http-app").addEventListener("click",()=>runApplication({kind:"http",method:get("application-method").value,target:get("application-target").value,body:get("application-body").value}));
get("run-gui-app").addEventListener("click",()=>runApplication({kind:"gui",event:"open",state:""}));

get("check").addEventListener("click", () => runProgram(true));
get("test-project").addEventListener("click", runProjectTests);
cancel.addEventListener("click", () => stop(suite ? "أُوقف تشغيل الاختبارات." : "أُوقف التشغيل.", false));
function captureNavigationPoint() {
  const file = files.find(candidate => candidate.name === current);
  return { file, name: current, source: program.value, start: program.selectionStart, end: program.selectionEnd,
    direction: program.selectionDirection, top: program.scrollTop, left: program.scrollLeft };
}
function recordNavigationJump(from) {
  const to = captureNavigationPoint();
  if (from.file === to.file && from.start === to.start && from.end === to.end) return;
  navigationForward.length = 0;
  navigationBack.push({from,to});
  if (navigationBack.length > navigationLimit) navigationBack.shift();
}
function moveNavigationHistory(direction) {
  stopLocalDefinition();
  const [history, other] = direction === -1 ? [navigationBack, navigationForward] : [navigationForward, navigationBack];
  while (history.length) {
    const jump = history.pop();
    const point = direction === -1 ? jump.from : jump.to;
    if (!files.includes(point.file) || point.file.name !== point.name ||
        (current === point.name ? program.value : point.file.source) !== point.source) continue;
    other.push(jump);
    if (mobile.matches) { showExplorer(false); showNotebook(false); showSearch(false); }
    if (current !== point.name) openFile(point.name);
    program.focus({preventScroll:true});
    program.setSelectionRange(point.start,point.end,point.direction);
    program.scrollTop = point.top;
    program.scrollLeft = point.left;
    syncScroll();
    updatePosition();
    status.textContent = (direction === -1 ? "رجعت إلى: " : "تقدّمت إلى: ") + point.name;
    return;
  }
  status.textContent = direction === -1 ? "لا يوجد موضع سابق صالح في سجل الانتقال." : "لا يوجد موضع تالٍ صالح في سجل الانتقال.";
}

const definitionPending = "جارٍ البحث في الملفات المستوردة…";
function stopLocalDefinition() {
  if (!localDefinitionJob) return;
  clearTimeout(localDefinitionJob.timer);
  localDefinitionJob.worker.terminate();
  localDefinitionJob = undefined;
  if (status.textContent === definitionPending) status.textContent = "";
}
function jumpToLocalDefinition(start = program.selectionStart, end = program.selectionEnd) {
  stopLocalDefinition();
  const file = files.find(candidate => candidate.name === current);
  if (!file) return;
  const workspace = files, source = program.value;
  const documents = files.map(item => [item.name,item === file ? source : item.source]);
  if (mobile.matches) { showExplorer(false); showNotebook(false); showSearch(false); }
  program.focus();
  if (program.selectionStart !== start || program.selectionEnd !== end) program.setSelectionRange(start,end);
  const from = captureNavigationPoint();
  status.textContent = definitionPending;
  try {
    const worker = makeWorker();
    const job = localDefinitionJob = {worker};
    const active = () => files === workspace && files.includes(file) && current === file.name &&
      source === program.value && documents.length === files.length && documents.every(([name,text],i) =>
      files[i].name === name && (files[i] === file ? program.value : files[i].source) === text) &&
      start === program.selectionStart && end === program.selectionEnd &&
      document.activeElement === program && !document.querySelector("dialog[open]");
    const finish = (message, target) => {
      if (localDefinitionJob !== job) return;
      stopLocalDefinition();
      if (!active()) return;
      if (target?.importFile) {
        if (!files.includes(target.importFile)) return;
        openFile(target.importFile.name,true);
        selectSourceLine(1);
        program.setSelectionRange(0,0);
        syncScroll();
        updatePosition();
      } else if (target) {
        if (target.file !== current) openFile(target.file,true);
        selectSourceLine(target.line, target.character, target.endCharacter);
        program.setSelectionRange(target.start,target.end);
        syncScroll();
        updatePosition();
      }
      if (target) recordNavigationJump(from);
      status.textContent = message;
    };
    worker.onerror = event => { event.preventDefault(); finish("تعذّر فهرسة تعريفات الملف."); };
    worker.onmessage = ({data}) => {
      if (data.kind === "local-definition" && data.state === "import" && typeof data.path === "string") {
        const importFile = files.find(candidate => candidate.name === data.path);
        return importFile ? finish("فتح ملف الاستيراد: " + importFile.name,{importFile}) :
          finish("ملف الاستيراد غير موجود في مساحة العمل.");
      }
      const target = data.target;
      const targetSource = documents.find(([name]) => name === target?.file)?.[1];
      if (data.kind === "local-definition" && data.state === "found" && target && typeof targetSource === "string" &&
          Number.isSafeInteger(target.line) && target.line >= 1 && target.line <= targetSource.split("\n").length &&
          Number.isSafeInteger(target.start) && Number.isSafeInteger(target.end) &&
          target.start >= 0 && target.end > target.start && target.end <= targetSource.length &&
          targetSource.slice(target.start,target.end) === target.name)
        return finish("التعريف: " + target.file + " · " + target.name, target);
      const messages = {
        "not-call": "ضع المؤشر على اسم دالة أو مسار استيراد.",
        "ambiguous": "أكثر من تعريف مطابق في الملفات المرتبطة؛ لم يتم الانتقال.",
        "missing": "لا يوجد تعريف مطابق في الملفات المرتبطة.",
        "link-invalid": "تعذّر حل الاستيرادات؛ راجع المشروع.",
        "definition-builtin": "التعريف في مكتبة مضمّنة؛ مصدرها غير قابل للفتح هنا.",
        "import-invalid": "مسار الاستيراد أو موضعه في الملف غير صالح.",
        "import-builtin": "هذه مكتبة مضمّنة، وليست ملفًا في مساحة العمل.",
        "unavailable": "لا يمكن فهرسة هذا الموضع أو الملف كاملًا."
      };
      finish((data.kind === "local-definition" && Object.hasOwn(messages,data.state) ? messages[data.state] : "") ||
        "تعذّر فهرسة تعريفات الملف.");
    };
    job.timer = setTimeout(() => finish("استغرق البحث عن التعريف وقتًا طويلًا."),5000);
    postWithWorkspaceCore(worker,{type:"local-definition",entry:file.name,source,start,end,documents});
  } catch {
    stopLocalDefinition();
    status.textContent = "تعذّر فهرسة تعريفات الملف.";
  }
}
get("local-definition").addEventListener("click", () => jumpToLocalDefinition());
program.addEventListener("keydown", event => {
  if (event.key === "F12" && !event.isComposing && !event.repeat && !event.shiftKey &&
      !event.altKey && !event.ctrlKey && !event.metaKey && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    jumpToLocalDefinition();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    if (!run.disabled) run.click();
  }
});

const outlineButton = get("outline-open");
const outlineStatus = get("outline-status");
const outlineList = get("outline-list");
let outlineJob;
function invalidateOutline() {
  if (outlineJob) {
    clearTimeout(outlineJob.timer);
    outlineJob.worker.terminate();
    outlineJob = undefined;
  }
  outlineList.replaceChildren();
  outlineStatus.textContent = "";
  outlineButton.disabled = false;
}
outlineButton.addEventListener("click", () => {
  invalidateOutline();
  const file = files.find(file => file.name === current);
  if (!file) return;
  const target = { workspace: files, file, name: current, source: program.value };
  if (new TextEncoder().encode(target.source).length > 32768) {
    outlineStatus.textContent = "الفهرس متاح لملف حتى 32 كيلوبايت.";
    return;
  }
  let job;
  function finish(message) {
    if (outlineJob !== job) return false;
    invalidateOutline();
    outlineStatus.textContent = message;
    return true;
  }
  try {
    const worker = makeWorker();
    job = outlineJob = { worker };
    outlineButton.disabled = true;
    outlineStatus.textContent = "جارٍ فهرسة الدوال…";
    worker.onerror = event => {
      event.preventDefault();
      finish("تعذّر فتح الفهرس.");
    };
    worker.onmessage = ({ data }) => {
      if (outlineJob !== job || !diagnosticFile(target) || current !== target.name) return;
      if (data.kind !== "outline" || !Array.isArray(data.definitions))
        return finish("تعذّر فتح الفهرس.");
      if (!finish(data.definitions.length ? (data.truncated ? "أول 100 تعريف." : "") :
          "لا توجد تعريفات دوال في الملف.")) return;
      for (const { name, line } of data.definitions) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = name + "، السطر " + line;
        button.addEventListener("click", () => {
          if (current !== target.name || !diagnosticFile(target)) return;
          if (mobile.matches) showExplorer(false);
          program.focus();
          selectSourceLine(line);
        });
        outlineList.append(button);
      }
    };
    job.timer = setTimeout(() => finish("تأخّر فتح الفهرس."), 5000);
    postWithWorkspaceCore(worker, { type: "outline", source: target.source });
  } catch {
    finish("تعذّر فتح الفهرس.");
  }
});

const searchResults = get("project-search-results");
const searchStatus = get("project-search-status");
const searchCancel = get("project-search-cancel");
let searchJob;
let searchSnapshot;
function clearProjectSearch(message) {
  if (searchJob) {
    searchJob.worker.terminate();
    clearTimeout(searchJob.timer);
    searchJob = undefined;
  }
  searchSnapshot = undefined;
  searchCancel.hidden = true;
  searchResults.replaceChildren();
  searchStatus.textContent = message;
}
function validSearch(snapshot) {
  return snapshot?.length === files.length && snapshot.every(diagnosticFile);
}
function refreshProjectSearch() {
  if (searchSnapshot && !validSearch(searchSnapshot))
    clearProjectSearch("تغيّرت ملفات المشروع. أعد البحث لتحديث النتائج.");
}
searchField.addEventListener("input", () => clearProjectSearch("اضغط Enter للبحث."));
searchCancel.addEventListener("click", () => clearProjectSearch("أُوقف البحث."));
get("project-search-form").addEventListener("submit", event => {
  event.preventDefault();
  const query = searchField.value;
  clearProjectSearch("اكتب نصًا للبحث.");
  if (!query) return;
  const snapshot = files.map(file => ({ workspace: files, file, name: file.name,
    source: file.name === current ? program.value : file.source }));
  searchSnapshot = snapshot;
  let active;
  try {
    const worker = makeWorker();
    active = searchJob = {worker};
    searchStatus.textContent = "جارٍ البحث في المشروع…";
    searchCancel.hidden = false;
    worker.onerror = event => {
      event.preventDefault();
      if (searchJob === active) clearProjectSearch("تعذّر بدء البحث.");
    };
    worker.onmessage = ({data}) => {
      if (searchJob !== active) return;
      if (!validSearch(snapshot)) return refreshProjectSearch();
      if (data.kind !== "project-search") return clearProjectSearch(data.text || "تعذّر البحث.");
      clearTimeout(active.timer);
      worker.terminate();
      searchJob = undefined;
      searchCancel.hidden = true;
      searchStatus.textContent = data.truncated ? "أول 100 مطابقة. ضيّق عبارة البحث." :
        data.matches.length ? "المطابقات: " + data.matches.length : "لا توجد مطابقات.";
      for (const match of data.matches) {
        const target = snapshot[match.file];
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        const name = document.createElement("span");
        name.className = "search-path";
        name.dir = "auto";
        name.textContent = target.name + "، السطر " + match.line + "، العمود " + match.column;
        const preview = document.createElement("span");
        preview.dir = "auto";
        const hit = document.createElement("mark");
        hit.textContent = query;
        preview.append(match.before, hit, match.after);
        button.append(name, preview);
        button.addEventListener("click", () => {
          if (!validSearch(snapshot) || target.source.slice(match.start, match.end) !== query)
            return refreshProjectSearch();
          const from = captureNavigationPoint();
          openFile(target.name, true);
          if (mobile.matches) showSearch(false);
          selectSourceLine(match.line);
          program.setSelectionRange(match.start, match.end);
          syncScroll();
          updatePosition();
          recordNavigationJump(from);
        });
        row.append(button);
        searchResults.append(row);
      }
    };
    active.timer = setTimeout(() => {
      if (searchJob === active) clearProjectSearch("تأخّر البحث. جرّب عبارة أضيق.");
    }, 12000);
    postWithWorkspaceCore(worker, {type:"project-search", query, documents:snapshot.map(item => item.source)});
  } catch {
    if (searchJob === active) clearProjectSearch("تعذّر بدء البحث.");
  }
});

// The notebook relays opaque state to the Burhan program. It never evaluates
// proposed code, alters the session state, or forwards it to the source editor.
(() => {
  const pane = get("notebook-dialog");
  const open = get("dialog-open");
  const close = get("dialog-close");
  const field = get("dialog-text");
  const label = get("dialog-label");
  const history = get("dialog-history");
  const choices = get("dialog-options");
  const notice = get("dialog-status");
  const send = get("dialog-send");
  const explicit = get("dialog-explicit");
  const tabs = [get("tab-notebook"), get("tab-explicit")];
  const panels = [get("dialog-notebook-panel"), get("dialog-explicit-panel")];
  const emptyPreview = "لا توجد صيغة صريحة بعد.";
  let session = "", waiting = false, worker, pending, timer;

  function selectTab(i, focus = false) {
    tabs.forEach((tab, n) => {
      tab.setAttribute("aria-selected", String(n === i));
      tab.tabIndex = n === i ? 0 : -1;
      panels[n].hidden = n !== i;
    });
    if (focus) tabs[i].focus();
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectTab(i));
    tab.addEventListener("keydown", event => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        selectTab(event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - i, true);
      }
    });
  });

  function refresh() {
    send.disabled = Boolean(pending);
    field.readOnly = Boolean(pending);
    for (const item of choices.children) item.disabled = Boolean(pending);
    label.textContent = waiting ? "اكتب ردّك" : "اكتب أمرًا بالعربية";
    field.placeholder = waiting ? "اكتب نعم أو اختر من الردود" : "مثال: احسب \u20663 + 5\u2069";
    send.textContent = waiting ? "أرسل الرد" : "شغّل";
  }
  function showPane(value) {
    pane.hidden = false;
    open.hidden = true;
    open.setAttribute("aria-expanded", "true");
    selectTab(0);
    if (value !== undefined && !pending) field.value = value;
    field.focus();
  }
  function endWorker() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    pending = null;
  }
  function reset() {
    endWorker();
    session = "";
    waiting = false;
    field.value = "";
    explicit.textContent = emptyPreview;
    notice.textContent = "";
    history.replaceChildren();
    choices.replaceChildren();
    refresh();
    pane.hidden = true;
    open.hidden = false;
    open.setAttribute("aria-expanded", "false");
    open.focus();
  }
  function add(speaker, text) {
    if (!text) return;
    const line = document.createElement("p");
    line.dataset.speaker = speaker;
    // Keep calculations left-to-right in the transcript, not in the source.
    // Use text nodes throughout so echoed user input never becomes markup.
    const math = /[0-9٠-٩۰-۹](?:[0-9٠-٩۰-۹.٫()]*[ \t]*[+×÷*/%−-][ \t]*[+−-]?\(*[0-9٠-٩۰-۹])+[0-9٠-٩۰-۹.٫)]*/gu;
    let offset = 0;
    for (const match of text.matchAll(math)) {
      line.append(document.createTextNode(text.slice(offset, match.index)));
      const formula = document.createElement("bdi");
      formula.dir = "ltr";
      formula.textContent = match[0];
      line.append(formula);
      offset = match.index + match[0].length;
    }
    if (offset < text.length) line.append(document.createTextNode(text.slice(offset)));
    history.append(line);
    // Keep the visible transcript bounded; this does not modify engine state.
    if (history.children.length > 100) history.firstElementChild.remove();
    history.scrollTop = history.scrollHeight;
  }
  function failed(message) {
    endWorker();
    notice.textContent = message;
    refresh();
  }
  function receive(result) {
    const { kind, state, question, output, explicit: preview, options } = result ?? {};
    if (!["confirm", "repair", "done", "error", "idle"].includes(kind) ||
        typeof state !== "string" || /[\r\n]/u.test(state) || state.length > 65536 ||
        [question, output, preview].some(text => typeof text !== "string") ||
        !Array.isArray(options) || options.length > 12 ||
        options.some(x => !x || typeof x.id !== "string" || !x.id || typeof x.label !== "string")) {
      failed("وصل رد غير صالح من برهان. أعد المحاولة أو أغلق الجلسة.");
      return;
    }
    clearTimeout(timer);
    pending = null;
    session = state;
    waiting = kind === "confirm" || kind === "repair";
    notice.textContent = "";
    explicit.textContent = kind === "done" && preview ? preview : emptyPreview;
    choices.replaceChildren();
    if (waiting) {
      add("engine", question);
      for (const { id, label: caption } of options) {
        const option = document.createElement("button");
        option.type = "button";
        option.textContent = caption;
        option.addEventListener("click", () => request(id, caption));
        choices.append(option);
      }
    } else if (kind === "done") {
      add("engine", output);
    } else if (kind === "error") {
      add("engine", question || "تعذّر إكمال الطلب.");
    } else if (question) add("engine", question);
    refresh();
  }
  function request(value, shown = value) {
    if (pending || !value.trim()) return;
    pending = { type: "dialog", action: waiting ? "reply" : "command", state: session, text: value };
    add("user", shown);
    field.value = "";
    notice.textContent = "جارٍ قراءة طلبك…";
    explicit.textContent = emptyPreview;
    refresh();
    try {
      if (!worker) {
        const started = worker = makeWorker();
        started.onerror = event => {
          event.preventDefault();
          if (worker === started) failed("تعذّر تشغيل جلسة برهان.");
        };
        started.onmessage = ({ data }) => {
          if (worker !== started || !pending) return;
          if (data.kind === "dialog") receive(data.result);
          else failed(typeof data.text === "string" ? data.text : "تعذّر تشغيل جلسة برهان.");
        };
      }
      worker.postMessage(pending);
      timer = setTimeout(() => failed("توقّفت الجلسة لأنها استغرقت وقتًا طويلًا."), 20000);
    } catch {
      failed("تعذّر تشغيل جلسة برهان.");
    }
  }

  open.addEventListener("click", () => showPane());
  close.addEventListener("click", reset);
  pane.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); reset(); }
  });
  for (const example of document.querySelectorAll("[data-example]")) {
    example.addEventListener("click", () => {
      if (!waiting && !pending) showPane(example.dataset.example);
      else showPane();
    });
  }
  get("dialog-form").addEventListener("submit", event => {
    event.preventDefault();
    request(field.value);
  });
})();

// Settings are separate from the project schema and never travel with a share link.
const studioRoot=program.closest(".workspace");
const studioKey="burhan-ide:preferences:1";
const studioDefaults={font:"15",theme:"ocean",direction:"rtl",lines:true};
const fields={font:get("studio-font"),theme:get("studio-theme"),direction:get("studio-direction"),lines:get("studio-lines")};
const applyStudio=()=>{
  studioRoot.style.setProperty("--studio-font",fields.font.value+"px");
  studioRoot.style.setProperty("--studio-row",(Number(fields.font.value)+11)+"px");
  studioRoot.dataset.theme=fields.theme.value;
  studioRoot.dataset.direction=fields.direction.value;
  studioRoot.dataset.lines=fields.lines.checked?"on":"off";
  // Both overlay and textarea use identical metrics/direction.
  syncScroll();
};
function loadStudio(value) {
  for(const name of ["font","theme","direction"]) {
    const options=Array.from(fields[name].options,v=>v.value);
    fields[name].value=options.includes(value?.[name])?value[name]:studioDefaults[name];
  }
  fields.lines.checked=typeof value?.lines==="boolean"?value.lines:studioDefaults.lines;
  applyStudio();
}
try { loadStudio(JSON.parse(localStorage.getItem(studioKey))); } catch { loadStudio(studioDefaults); }
function persistStudio() {
  applyStudio();
  const value={font:fields.font.value,theme:fields.theme.value,direction:fields.direction.value,lines:fields.lines.checked};
  try { localStorage.setItem(studioKey,JSON.stringify(value)); get("studio-settings-status").textContent="حُفظت إعدادات هذا الجهاز."; }
  catch { get("studio-settings-status").textContent="طُبّقت الإعدادات لهذه الجلسة فقط."; }
}
Object.values(fields).forEach(field=>field.addEventListener("change",persistStudio));
get("studio-settings-reset").addEventListener("click",()=>{loadStudio(studioDefaults);persistStudio();});
get("studio-settings-open").addEventListener("click",()=>get("studio-settings").showModal());
get("studio-update").addEventListener("click",()=>get("studio-release").showModal());
get("studio-check-updates").addEventListener("click",()=>{
  const checker=get("pwa-check-release"), tools=get("pwa-tools");
  if (checker && tools && !checker.hidden && !tools.hidden) {
    get("studio-release").close();
    tools.open=true;
    checker.click();
    checker.focus();
  } else {
    get("studio-update-info").textContent="لا تتوفر قناة تحديث PWA نشطة في هذه النسخة. استخدم قائمة التحديث في تطبيق ويندوز أو الإصدارات الرسمية.";
  }
});
void startWorkspace();

async function installOffline() {
  if (!("serviceWorker" in navigator)) {
    offline.textContent = "العمل بلا إنترنت يحتاج HTTPS أو localhost.";
    return;
  }
  let channel, timer;
  try {
    const registration = await navigator.serviceWorker.register(new URL("./sw.js", import.meta.url), {updateViaCache:"none"});
    // navigator.serviceWorker.ready could refer to the parent PWA scope.
    // Wait for this exact modular registration, not a different active worker.
    const active = registration.active?.state === "activated" ? registration.active : await new Promise((resolve, reject) => {
      const worker = registration.active ?? registration.installing ?? registration.waiting;
      if (!worker) { reject(new Error("offline worker missing")); return; }
      const finish = () => {
        if (worker.state === "activated" || worker.state === "redundant") {
          clearTimeout(timer);
          worker.removeEventListener("statechange", finish);
          worker.state === "activated" ? resolve(worker) : reject(new Error("offline install failed"));
        }
      };
      timer = setTimeout(() => {
        worker.removeEventListener("statechange", finish);
        reject(new Error("offline install timeout"));
      }, 30000);
      worker.addEventListener("statechange", finish);
      finish();
    });
    channel = new MessageChannel();
    const ready = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("offline cache timeout")), 15000);
      channel.port1.onmessage = ({ data }) => data.ok ? resolve() : reject(data.error);
    });
    active.postMessage({ type: "CACHE_IDE" }, [channel.port2]);
    await ready;
    offline.textContent = "جاهز للعمل بلا إنترنت.";
  } catch {
    offline.textContent = "لم يكتمل التخزين بلا إنترنت. أغلق تبويبات نسخة التطوير وأعد فتحها عند الاتصال.";
  } finally {
    clearTimeout(timer);
    channel?.port1.close();
  }
}
installOffline();
