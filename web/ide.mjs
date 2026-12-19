import { limits as brpLimits, verifyPackageBytes } from "./brp-format.mjs";
import { lex, maxSourceBytes, readTimeline, shareDecode, shareEncode, withInputPrefix } from "./core.mjs";

const get = id => document.getElementById(id);
const program = get("program");
const input = get("input");
const mode = get("mode");
const examples = get("examples");
const output = get("output");
const run = get("run");
const cancel = get("cancel");
const status = get("editor-status");
const engine = get("engine-status");
const offline = get("offline");
const legacyKey = "burhan-ide:workspace:1";
const workspaceKey = "burhan-ide:workspace:2";
const names = ["qiyas", "arud", "muadalat", "marsad", "kashaf", "istalim", "masar", "na7w"];
const initial = `# أول برنامج بلغة برهان
اجعل العدد = 5
اجعل الناتج = العدد * 2

اطبع_سطر "مرحبًا بك في برهان"
اطبع_سطر الناتج
`;
const mobile = matchMedia("(max-width: 720px)");
const explorer = get("explorer");
const notebook = get("notebook-panel");
function visibility(button, pane, show) {
  pane.hidden = !show;
  button.setAttribute("aria-expanded", String(show));
}
const showExplorer = open => visibility(get("explorer-toggle"), explorer, open);
const showNotebook = open => visibility(get("notebook-toggle"), notebook, open);
showExplorer(!mobile.matches);
mobile.addEventListener("change", event => {
  showExplorer(!event.matches);
  requestAnimationFrame(() => get("tabs").querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
});
get("explorer-toggle").addEventListener("click", () => {
  showExplorer(explorer.hidden);
  if (mobile.matches && !explorer.hidden) showNotebook(false);
});
get("notebook-toggle").addEventListener("click", () => {
  showNotebook(notebook.hidden);
  if (mobile.matches && !notebook.hidden) showExplorer(false);
});
const consoles = ["output", "input", "options"];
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

const maxFiles = 24;
const maxInputBytes = 128 * 1024;
const sessionInputs = new WeakMap(); // Not serialized; stores text/basename, never the File handle.
let selectionRevision = 0;
function showDataInput(file) {
  const data = sessionInputs.get(file);
  get("data-filename").textContent = data?.name ?? "";
  get("data-selected").hidden = !data;
  get("data-prefix-row").hidden = !data;
  get("data-prefix").value = data?.prefix ?? "";
  get("clear-data").hidden = !data;
  get("data-status").textContent = "";
}
const validMode = value => value === "asm" ? "asm" : "app";
const makeFile = (name, source = "", entered = "", kind = "app") => ({ name, source, input: entered, mode: validMode(kind) });
let files = [makeFile("main.burhan", initial)];
let tabs = ["main.burhan"];
let current = tabs[0];
const samples = {
  qiyas: "كل إنسان فان\nسقراط إنسان",
  arud: "أَلَا أَيُّهَا اللَّيْلُ الطَّوِيلُ أَلَا انْجَلِي | بِصُبْحٍ وَمَا الْإِصْبَاحُ مِنْكَ بِأَمْثَلِ",
  muadalat: "2س + 3 = 7",
  kashaf: "مبسّط برهان تطبيقات\nد١\tبرهان تُشغّل تطبيقات عربية.\nد٢\tبُرهان: تطبيقات في المتصفح، تطبيقات دون اتصال.\nد٣\tوثائق عن العتاد والمحاكي.\nد٤\tالتعرّف على برهان فقط.",
  marsad: "الطلب,القناة,الكمية,ملاحظة\nألف,مباشر,١٢,\"تسليم أولي، ثم مراجعة\"\nباء,متجر,-2,\nجيم,متجر,7,\"قال العميل \"\"أعد القياس\"\"\"\nدال,مباشر,١٢,\"سطر أول\nسطر ثان\"",
  istalim: `اجمع,الكمية,حسب,القناة,حيث,الحالة,تم
القناة,الكمية,الحالة
مباشر,١٢,تم
متجر,7,تم
مباشر,-2,تم
متجر,8,انتظار
"فرع, شرق",3,تم`,
  masar: `المهمة,المدة,بعد
مواصفة الآلة,2,
نموذج RISC-V,3,مواصفة الآلة
إثبات FPGA وUART,4,نموذج RISC-V
دليل إعادة التجربة,2,نموذج RISC-V
جاهزية العرض,0,إثبات FPGA وUART;دليل إعادة التجربة`,
  daftar: 'أضف "موعد القراءة"\nاحفظ\nافتح\nاعرض\nخروج',
  na7w: "اضرب 6 في 7",
};

function render() {
  const fragment = document.createDocumentFragment();
  for (const [kind, text] of lex(program.value)) {
    if (kind) {
      const span = document.createElement("span");
      span.className = `token-${kind}`;
      span.textContent = text;
      fragment.append(span);
    } else {
      fragment.append(document.createTextNode(text));
    }
  }
  fragment.append("\n");
  get("tokens").replaceChildren(fragment);
  get("highlight").hidden = false;
  get("surface").classList.add("highlighted");
  const lines = program.value.split("\n").length;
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
  if (file) {
    Object.assign(file, { source: program.value, mode: mode.value });
    if (!sessionInputs.has(file)) file.input = input.value;
  }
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
    close.addEventListener("click", () => {
      const index = tabs.indexOf(name);
      tabs = tabs.filter(x => x !== name);
      if (name === current) {
        if (!tabs.length) tabs.push(files.find(x => x.name !== name)?.name ?? name);
        openFile(tabs[Math.min(index, tabs.length - 1)], true);
      } else { renderFiles(); storeWorkspace(); }
    });
    tab.append(select, close);
    strip.append(tab);
  }
  strip.querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  get("title-file").textContent = current;
  get("breadcrumb-file").textContent = current;
  get("file-name").value = current;
}
function openFile(name, focus = false, persist = true) {
  const file = files.find(x => x.name === name);
  if (!file) return;
  if (!tabs.includes(name)) tabs.push(name);
  if (name !== current || !focus) {
    program.value = file.source;
    input.value = sessionInputs.get(file)?.text ?? file.input;
    mode.value = file.mode;
    program.setSelectionRange(0, 0);
    program.scrollTop = 0;
    program.scrollLeft = 0;
    get("shared").hidden = true;
  }
  current = name;
  showDataInput(file);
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
try {
  const saved = JSON.parse(localStorage.getItem(workspaceKey));
  if (Array.isArray(saved?.files) && saved.files.length && saved.files.length <= maxFiles &&
      saved.files.every(file => typeof file?.name === "string" && file.name.length <= 120 &&
        typeof file.source === "string" && typeof file.input === "string") &&
      new Set(saved.files.map(file => file.name)).size === saved.files.length) {
    files = saved.files.map(file => makeFile(file.name, file.source, file.input, file.mode));
    tabs = [...new Set(Array.isArray(saved.tabs) ? saved.tabs.filter(name => files.some(file => file.name === name)) : [])];
    current = files.some(file => file.name === saved.current) ? saved.current : files[0].name;
  } else {
    const legacy = JSON.parse(localStorage.getItem(legacyKey));
    if (typeof legacy?.source === "string") files = [makeFile(current, legacy.source, typeof legacy.input === "string" ? legacy.input : "", legacy.mode)];
  }
} catch { /* storage can be disabled */ }
let shareStatus = "";
try {
  const incoming = shareDecode(location.hash);
  if (incoming) {
    let sharedFile = files.find(f => f.name.startsWith("shared") && f.source === incoming.source && f.mode === incoming.mode && !f.input);
    if (!sharedFile) {
      let name = "shared.burhan";
      let i = 2;
      while (files.some(f => f.name === name)) name = `shared-${i++}.burhan`;
      if (addFile(name, incoming.source, "", incoming.mode)) sharedFile = files.at(-1);
    }
    if (sharedFile) current = sharedFile.name;
    shareStatus = sharedFile ? "فُتح رابط الشيفرة دون تشغيله تلقائيًا." : "لا توجد مساحة لفتح رابط الشيفرة.";
  }
} catch {
  shareStatus = "لم يُفتح رابط المشاركة لأنه غير صالح.";
}
openFile(current, false, Boolean(shareStatus));
if (shareStatus) status.textContent = shareStatus;
program.addEventListener("scroll", syncScroll);
for (const type of ["select", "keyup", "click"]) program.addEventListener(type, updatePosition);
program.addEventListener("input", () => { render(); save(); });
input.addEventListener("input", () => {
  const file = activeFile();
  const data = sessionInputs.get(file);
  if (data) sessionInputs.set(file, { ...data, text: input.value });
  else save();
});
mode.addEventListener("change", save);
// Select a local data file for stdin without changing the program or its saved input.
const dataFile = get("data-file");
const activeFile = () => files.find(file => file.name === current);
get("data-prefix").addEventListener("input", event => {
  const file = activeFile();
  const data = sessionInputs.get(file);
  if (data) sessionInputs.set(file, { ...data, prefix: event.target.value });
});
get("open-data").addEventListener("click", () => dataFile.click());
get("clear-data").addEventListener("click", () => {
  const file = activeFile();
  if (!file) return;
  ++selectionRevision;
  sessionInputs.delete(file);
  input.value = file.input;
  showDataInput(file);
  get("data-status").textContent = "أُزيل ملف البيانات وأُعيدت المدخلات السابقة.";
  get("open-data").focus();
});
dataFile.addEventListener("change", async () => {
  const selected = dataFile.files[0];
  dataFile.value = "";
  const file = activeFile();
  if (!selected || !file) return;
  const revision = ++selectionRevision;
  const previous = sessionInputs.get(file);
  const oldInput = file.input;
  const announce = message => {
    if (revision === selectionRevision && activeFile() === file) {
      get("data-status").textContent = message;
    }
  };
  if (!/\.(?:csv|tsv|txt)$/iu.test(selected.name)) {
    announce("اختر ملف بيانات بامتداد CSV أو TSV أو TXT.");
    return;
  }
  if (selected.size > maxInputBytes) {
    announce("حجم ملف البيانات يتجاوز 128 كيلوبايت.");
    return;
  }
  try {
    const contents = await selected.arrayBuffer();
    const entered = new TextDecoder("utf-8", { fatal: true }).decode(contents);
    if (revision !== selectionRevision) return;
    if (sessionInputs.get(file) !== previous || file.input !== oldInput) {
      announce("تغيّرت المدخلات أثناء القراءة. أعد اختيار الملف لتحميله.");
      return;
    }
    const basename = selected.name.replace(/[\x00-\x1f\x7f/\\\p{Bidi_Control}]/gu, "_");
    const name = Array.from(basename).slice(0, 120).join("");
    sessionInputs.set(file, { name, text: entered, prefix: previous?.prefix ?? "" });
    if (activeFile() === file) {
      input.value = entered;
      showDataInput(file);
      announce("حُمّل ملف البيانات لهذه الجلسة.");
    }
  } catch {
    announce("تعذّرت قراءة ملف البيانات. احفظه بترميز UTF-8 ثم حاول مرة أخرى.");
  }
});

get("new-file").addEventListener("click", () => {
  let i = 1;
  while (files.some(x => x.name === `untitled-${i}.burhan`)) i++;
  const name = `untitled-${i}.burhan`;
  if (addFile(name)) openFile(name, true);
});
const importFile = get("import-file");
get("open-file").addEventListener("click", () => importFile.click());
const cleanName = name => name.trim().replace(/[\\/\x00-\x1f\x7f]/gu, "_").slice(0, 110).replace(/\.burhan$/iu, "") + ".burhan";
function importSource(filename, text) {
  let name = cleanName(filename);
  const stem = name.slice(0, -7);
  let i = 2;
  while (files.some(file => file.name === name)) name = `${stem}-${i++}.burhan`;
  if (!addFile(name, text)) return false;
  openFile(name, true);
  return true;
}
const packagePanel = get("package-panel");
const packageStatus = get("package-status");
const packageOpen = get("package-open");
let pendingSource;
let inspection = 0;
packagePanel.addEventListener("close", () => {
  if (packagePanel.open) return;
  inspection++;
  pendingSource = undefined;
  get("package-preview").textContent = "";
  get("package-targets").replaceChildren();
});
packageOpen.addEventListener("click", () => {
  if (!pendingSource || !packagePanel.open) return;
  if (files.length >= maxFiles) {
    packageStatus.textContent = "بلغت مساحة العمل الحد الأقصى للملفات؛ لا يمكن إضافة نسخة جديدة.";
    return;
  }
  const { name, text } = pendingSource;
  pendingSource = undefined;
  packagePanel.close();
  importSource(name + ".burhan", text);
});
async function inspectPackage(selected) {
  const request = ++inspection;
  pendingSource = undefined;
  packageOpen.hidden = true;
  get("package-summary").hidden = true;
  packageStatus.textContent = "جارٍ فحص المصدر وكل الأهداف محليًا…";
  if (!packagePanel.open) packagePanel.showModal();
  try {
    if (selected.size > brpLimits.package) throw new Error("حجم الحزمة يتجاوز 8 ميبيبايت.");
    const report = await verifyPackageBytes(new Uint8Array(await selected.arrayBuffer()));
    if (request !== inspection || !packagePanel.open) return;
    get("package-name").textContent = report.name;
    get("package-version").textContent = report.version;
    get("package-targets").replaceChildren(...report.targets.map(({target, size, sha256}) => {
      const row = document.createElement("li");
      row.textContent = `${target} · ${size} B · ${sha256}`;
      return row;
    }));
    const preview = report.source.text.slice(0, 4000);
    get("package-preview").textContent = preview + (preview.length < report.source.text.length ? "\n…" : "");
    get("package-preview").parentElement.open = false;
    get("package-summary").hidden = false;
    if (report.source.size > maxSourceBytes) {
      packageStatus.textContent = "الحزمة سليمة، لكن حجم المصدر يتجاوز حد المحرّر (32 كيلوبايت).";
      return;
    }
    pendingSource = { name:report.name, text:report.source.text };
    packageStatus.textContent = "الحزمة سليمة. فتح المصدر يضيف نسخة إلى مساحة عملك المحلية دون تشغيله.";
    packageOpen.hidden = false;
  } catch (error) {
    if (request === inspection && packagePanel.open) packageStatus.textContent = "لم تُفتح الحزمة: " + error.message;
  }
}
importFile.addEventListener("change", async () => {
  const selected = importFile.files[0];
  importFile.value = "";
  if (!selected) return;
  if (/\.brp$/iu.test(selected.name)) { await inspectPackage(selected); return; }
  if (selected.size > maxSourceBytes) {
    status.textContent = "حجم الملف يتجاوز 32 كيلوبايت.";
    return;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await selected.arrayBuffer());
    importSource(selected.name, text);
  } catch {
    status.textContent = "تعذّرت قراءة الملف كنص UTF-8.";
  }
});
get("rename-file").addEventListener("submit", event => {
  event.preventDefault();
  const field = get("file-name");
  const name = cleanName(field.value);
  if (name === current) return;
  if (name === ".burhan" || files.some(file => file.name === name)) {
    status.textContent = "اختر اسم ملف غير مستخدم.";
    return;
  }
  files.find(file => file.name === current).name = name;
  tabs = tabs.map(tab => tab === current ? name : tab);
  current = name;
  renderFiles();
  storeWorkspace();
});
get("save-source").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([program.value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = current;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
for (const name of names) {
  const item = document.createElement("button");
  item.type = "button";
  fileLabel(item, name + ".burhan");
  if (name === "masar") item.setAttribute("aria-label", "مسار · masar.burhan");
  item.addEventListener("click", () => {
    examples.value = name;
    examples.dispatchEvent(new Event("change"));
  });
  get("example-files").append(item);
}
examples.addEventListener("change", async () => {
  const sample = examples.value;
  if (!names.includes(sample)) return;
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
    if (!files.some(file => file.name === name) && !addFile(name, text, samples[sample], "app")) return;
    openFile(name, true);
  } catch {
    status.textContent = "تعذّر تحميل المثال.";
  }
});

get("share").addEventListener("click", async () => {
  try {
    const link = new URL(location.href);
    link.hash = "code=" + shareEncode(program.value, mode.value);
    const field = get("share-link");
    field.value = link.href;
    get("shared").hidden = false;
    try {
      await navigator.clipboard.writeText(link.href);
      status.textContent = "نُسخ رابط الشيفرة دون المدخلات.";
    } catch {
      field.focus();
      field.select();
      status.textContent = "انسخ الرابط من الحقل. لا يتضمّن المدخلات.";
    }
  } catch (error) {
    status.textContent = error.message;
  }
});

const compilerURL = new URL("./compiler.wasm", import.meta.url).href;
const makeWorker = () => new Worker(new URL("./runner.mjs", import.meta.url), { type: "module" });
let worker;
let ready = false;
let pending;
let timer;
let downloadURL;
const download = get("download-wasm");

function clearDownload() {
  if (downloadURL) URL.revokeObjectURL(downloadURL);
  downloadURL = null;
  download.hidden = true;
  download.removeAttribute("href");
}

function write(text, isError = false) {
  const timeline = get("timeline");
  const rows = get("timeline-rows");
  timeline.hidden = true;
  timeline.open = false;
  rows.replaceChildren();
  const plan = !isError && readTimeline(text);
  if (plan) {
    const fragment = document.createDocumentFragment();
    for (const {name, start, end, slack} of plan.jobs) {
      const item = document.createElement("li");
      const label = document.createElement("bdi");
      label.textContent = name;
      const values = document.createElement("span");
      values.textContent = `بدء: ${start} · انتهاء: ${end} · هامش: ${slack}`;
      const track = document.createElement("span");
      track.className = "timeline-track";
      track.setAttribute("aria-hidden", "true");
      const bar = document.createElement("span");
      bar.className = "timeline-bar";
      bar.toggleAttribute("data-zero-slack", slack === 0);
      bar.toggleAttribute("data-milestone", start === end);
      const scale = plan.total || 1;
      bar.style.insetInlineStart = (100 * start / scale) + "%";
      bar.style.inlineSize = (100 * (end - start) / scale) + "%";
      track.append(bar);
      item.append(label, values, track);
      fragment.append(item);
    }
    rows.append(fragment);
    timeline.hidden = false;
  }
  output.textContent = text;
  output.toggleAttribute("data-error", isError);
}
function idle(message) {
  clearTimeout(timer);
  pending = null;
  engine.textContent = message;
  run.disabled = false;
  cancel.hidden = true;
}
function stop(text, isError = true) {
  worker?.terminate();
  worker = null;
  ready = false;
  write(text, isError);
  idle("يمكنك إعادة التشغيل.");
}
function startRun() {
  clearTimeout(timer);
  engine.textContent = "جارٍ تنفيذ البرنامج…";
  worker.postMessage(pending);
  timer = setTimeout(() => stop("توقّف البرنامج لأنه استغرق وقتًا طويلًا."), 20000);
}
function startWorker() {
  try {
    worker = makeWorker();
    worker.onerror = event => { event.preventDefault(); stop("تعذّر تشغيل مترجم برهان في هذا المتصفح."); };
    worker.onmessage = ({ data }) => {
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
      const error = data.kind === "error";
      write(data.text || "انتهى البرنامج بلا مخرجات.", error);
      if (!error && data.wasm instanceof Uint8Array) {
        downloadURL = URL.createObjectURL(new Blob([data.wasm], {type: "application/wasm"}));
        download.href = downloadURL;
        download.hidden = false;
      }
      idle(error ? "راجع رسالة الخطأ." : "اكتمل التشغيل.");
    };
    timer = setTimeout(() => stop("تأخّر تحميل مترجم برهان."), 20000);
    worker.postMessage({ type: "init" });
  } catch {
    stop("تعذّر تشغيل مترجم برهان في هذا المتصفح.");
  }
}
run.addEventListener("click", () => {
  showConsole("output");
  clearDownload();
  if (new TextEncoder().encode(program.value).length > maxSourceBytes) {
    write("حجم الشيفرة يتجاوز 32 كيلوبايت.", true);
    return;
  }
  const data = sessionInputs.get(activeFile());
  const entered = data ? withInputPrefix(data.prefix, data.text) : input.value;
  if (new TextEncoder().encode(entered).length > maxInputBytes) {
    write("حجم المدخلات يتجاوز 128 كيلوبايت.", true);
    return;
  }
  pending = { type: "run", source: program.value, input: entered, mode: mode.value };
  run.disabled = true;
  cancel.hidden = false;
  write("جارٍ التشغيل…");
  if (ready) startRun();
  else {
    engine.textContent = "جارٍ تحميل مترجم برهان…";
    startWorker();
  }
});
cancel.addEventListener("click", () => stop("أُوقف التشغيل.", false));
program.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    if (!run.disabled) run.click();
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
  let session = "", waiting = false, worker, ready = false, pending, timer;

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
    ready = false;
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
          if (data.kind === "ready") {
            ready = true;
            started.postMessage(pending);
          } else if (data.kind === "dialog") receive(data.result);
          else failed(typeof data.text === "string" ? data.text : "تعذّر تشغيل جلسة برهان.");
        };
        started.postMessage({ type: "init" });
      } else if (ready) worker.postMessage(pending);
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

async function installOffline() {
  if (!("serviceWorker" in navigator)) {
    offline.textContent = "العمل بلا إنترنت يحتاج HTTPS أو localhost.";
    return;
  }
  try {
    await navigator.serviceWorker.register(new URL("./sw.js", import.meta.url));
    const registration = await navigator.serviceWorker.ready;
    const channel = new MessageChannel();
    const ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("offline cache timeout")), 20000);
      channel.port1.onmessage = ({ data }) => {
        clearTimeout(timeout);
        data.ok ? resolve() : reject(data.error);
      };
    });
    const assets = [
      new URL("./", import.meta.url).href,
      ...["index.html", "core.mjs", "brp-format.mjs", "ide.mjs", "runner.mjs", "sw.js",
        "runtime.mjs", "transport.mjs", "linker.mjs", "text.burhan", "csv.burhan", "money.burhan", "istidlal.burhan",
        ...Object.keys(samples).map(name => `${name}.burhan`)]
        .map(name => new URL(`./${name}`, import.meta.url).href),
      ...Array.from(document.querySelectorAll('link[rel="stylesheet"]'), link => link.href),
      compilerURL,
    ];
    registration.active.postMessage({ type: "CACHE_IDE", urls: assets }, [channel.port2]);
    await ready;
    offline.textContent = "جاهز للعمل بلا إنترنت.";
  } catch {
    offline.textContent = "لم يكتمل التخزين بلا إنترنت. أعد التحميل عند الاتصال.";
  }
}
installOffline();
