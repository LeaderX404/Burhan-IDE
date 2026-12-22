// Render only a non-executable, freshly reconstructed document. Never assign raw HTML to srcdoc.
const HTML_LIMIT = 256 * 1024;
const ASSET_LIMIT = 3 * 1024 * 1024;
const CSS_LIMIT = 128 * 1024;
const htmlNS = "http://www.w3.org/1999/xhtml";
const tags = new Set(("address article aside b blockquote br button caption code col colgroup dd del details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p pre q s samp section small span strong sub summary sup table tbody td th thead tfoot time tr u ul var").split(" "));
const drop = new Set(("script noscript iframe frame frameset object embed template textarea select input svg math audio video canvas").split(" "));
const attrs = new Set(("class id dir lang title style role colspan rowspan scope width height alt open datetime hidden disabled").split(" "));
const raster = new Map([["png","image/png"],["jpeg","image/jpeg"],["jpg","image/jpeg"],["webp","image/webp"],["gif","image/gif"]]);
const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const fileExt = name => name.split(".").pop().toLowerCase();
const htmlFile = path => /\.html?$/iu.test(path);
const textFile = path => /\.(?:txt|log|json|csv)$/iu.test(path);
function filePath(file) {
  const supplied = file.webkitRelativePath ? file.webkitRelativePath.split("/").slice(1).join("/") : file.name;
  const parts = supplied.split("/");
  if (!supplied || supplied.length > 240 || /[\u0000-\u001f\u007f\\:?#]/u.test(supplied) ||
      parts.some(p => !p || p === "." || p === "..")) throw new Error("اسم ملف غير صالح للمعاينة.");
  return supplied;
}
function resolveAsset(base, raw) {
  let path;
  try { path = decodeURIComponent(raw.trim()); } catch { return ""; }
  if (!path || path.startsWith("/") || /[\u0000-\u001f\u007f\\:?#]/u.test(path)) return "";
  const folders = base.split("/").slice(0, -1);
  for (const segment of path.split("/")) {
    if (segment === "..") { if (!folders.length) return ""; folders.pop(); }
    else if (segment && segment !== ".") folders.push(segment);
  }
  return folders.join("/");
}
export function indexPreviewFiles(files) {
  if (files.length > 200) throw new Error("اختر مجلدًا يحتوي حتى 200 ملف.");
  const assets = new Map();
  let total = 0;
  for (const file of files) {
    if (!htmlFile(file.name) && !textFile(file.name) && fileExt(file.name) !== "css" && !raster.has(fileExt(file.name))) continue;
    const path = filePath(file);
    if (assets.has(path)) throw new Error("يوجد اسمان متطابقان. اختر المجلد بدل الملفات المتفرقة.");
    if (assets.size >= 32 || (total += file.size) > ASSET_LIMIT)
      throw new Error("المعاينة تدعم حتى 32 ملفًا مدعومًا بإجمالي 3 ميغابايت.");
    assets.set(path, file);
  }
  const entries = [...assets.keys()].filter(path => htmlFile(path) || textFile(path) || raster.has(fileExt(path))).sort((a,b)=>{
    const rank = p => p === "index.html" ? 0 : htmlFile(p) ? 1 : 2;
    return rank(a) - rank(b) || a.localeCompare(b,"ar");
  });
  return { assets, entries };
}
async function readText(file, limit) {
  if (file.size > limit) throw new Error("حجم الملف أكبر من حد المعاينة.");
  return new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
}
async function imageData(file, type) {
  const data = new Uint8Array(await file.arrayBuffer());
  const at = (offset, signature) => signature.every((byte,i)=>data[offset+i]===byte);
  const verified =
    (type === "image/png" && at(0,[137,80,78,71,13,10,26,10])) ||
    (type === "image/jpeg" && at(0,[255,216,255])) ||
    (type === "image/gif" && (at(0,[71,73,70,56,55,97]) || at(0,[71,73,70,56,57,97]))) ||
    (type === "image/webp" && at(0,[82,73,70,70]) && at(8,[87,69,66,80]));
  if (!verified) throw new Error("محتوى الصورة لا يطابق الامتداد.");
  let bytes = "";
  for (let i = 0; i < data.length; i += 8192) bytes += String.fromCharCode(...data.subarray(i,i+8192));
  return "data:" + type + ";base64," + btoa(bytes);
}
function frame(body) {
  return '<!doctype html><html lang="ar" dir="auto"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
    '<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{margin:1rem;font:16px/1.5 system-ui,sans-serif}img{max-width:100%;height:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>' +
    '</he' + 'ad><body>' + body + '</bo' + 'dy></ht' + 'ml>';
}
export async function buildStaticPreview(document, index, entry, output = null) {
  const file = index.assets.get(entry);
  const ext = fileExt(entry);
  if (output === null && !file) throw new Error("اختر ملفًا للمعاينة.");
  if (output === null && raster.has(ext))
    return { srcdoc: frame('<img alt="' + esc(entry) + '" src="' + await imageData(file,raster.get(ext)) + '">'), removed:0 };
  if (output === null && textFile(entry))
    return { srcdoc: frame("<pre>" + esc(await readText(file,HTML_LIMIT)) + "</pre>"), removed:0 };
  const html = output === null ? await readText(file,HTML_LIMIT) : output;
  if (new TextEncoder().encode(html).length > HTML_LIMIT) throw new Error("صفحة HTML أكبر من 256 كيلوبايت.");
  const detached = document.implementation.createHTMLDocument("");
  // Template content is inert, even before policies are applied to the separate output frame.
  const template = detached.createElement("template");
  template.innerHTML = html;
  const outputNodes = detached.createElement("div");
  const cache = new Map();
  let removed = 0, visited = 0, embedded = 0;
  function budget(text) {
    embedded += text.length;
    if (embedded > 5 * 1024 * 1024) throw new Error("تجاوز تضمين أصول المعاينة حد الحجم.");
    return text;
  }
  function makeStyle(css) {
    const style=detached.createElement("style");
    // HTML serializes style text verbatim; prevent local stylesheets from closing the tag.
    style.textContent = budget(css).replaceAll("<","\\3c ");
    return style;
  }
  async function build(node, parent, depth) {
    if (++visited > 12000 || depth > 72) throw new Error("بنية الصفحة أكبر من حد المعاينة.");
    if (node.nodeType === 3) { parent.append(detached.createTextNode(node.nodeValue)); return; }
    if (node.nodeType !== 1) return;
    const tag = node.localName;
    if (node.namespaceURI !== htmlNS || drop.has(tag) || ["base","meta","title"].includes(tag)) { removed++; return; }
    if (tag === "style") { parent.append(makeStyle(node.textContent)); return; }
    if (tag === "link") {
      const path = resolveAsset(entry, node.getAttribute("href") || "");
      const stylesheet = index.assets.get(path);
      if (node.getAttribute("rel")?.trim().toLowerCase() !== "stylesheet" || !stylesheet || fileExt(path) !== "css") {
        removed++; return;
      }
      if (!cache.has(path)) cache.set(path,readText(stylesheet,CSS_LIMIT));
      parent.append(makeStyle(await cache.get(path)));
      return;
    }
    if (!tags.has(tag)) {
      removed++;
      for (const child of node.childNodes) await build(child,parent,depth+1);
      return;
    }
    const item = detached.createElement(tag);
    for (const attr of node.attributes) {
      if (attrs.has(attr.name) && attr.value.length <= 8192) item.setAttribute(attr.name,attr.value);
    }
    if (tag === "button") item.type = "button";
    if (tag === "img") {
      const path = resolveAsset(entry,node.getAttribute("src") || "");
      const asset = index.assets.get(path);
      const type = raster.get(fileExt(path));
      if (asset && type) {
        if (!cache.has(path)) cache.set(path,imageData(asset,type));
        item.setAttribute("src",budget(await cache.get(path)));
      } else removed++;
    }
    parent.append(item);
    for (const child of node.childNodes) await build(child,item,depth+1);
  }
  for (const node of template.content.childNodes) await build(node,outputNodes,0);
  if (outputNodes.innerHTML.length > 6 * 1024 * 1024) throw new Error("المعاينة أطول من الحد بعد تضمين الصور.");
  return { srcdoc: frame(outputNodes.innerHTML), removed };
}
