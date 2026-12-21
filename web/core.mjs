import { isWorkspacePath, resolveWorkspacePath } from "./paths.mjs";
// Re-export for the editor.
export const validWorkspacePath = isWorkspacePath;

export const maxSourceBytes = 32 * 1024;
export const maxFiles = 24;

export async function readFolder(entries) {
  const selected = [...entries].filter(item => item.name.endsWith(".burhan"));
  if (!selected.length || selected.length > maxFiles) throw new Error("اختر مجلدًا يحتوي على 1 إلى 24 ملف برهان.");
  const names = new Set();
  let root;
  const files = [];
  for (const item of selected) {
    const relative = item.webkitRelativePath || "";
    const slash = relative.indexOf("/");
    const prefix = relative.slice(0, slash);
    const name = relative.slice(slash + 1);
    if (slash < 1 || (root !== undefined && prefix !== root) ||
        !isWorkspacePath(name) || resolveWorkspacePath("", name) !== name || names.has(name) || name.split("/").at(-1) !== item.name) {
      throw new Error("يتضمّن المجلد مسارًا غير صالح أو مكررًا.");
    }
    if (item.size > maxSourceBytes) throw new Error(`تجاوز «${name}» حد 32 كيلوبايت.`);
    root = prefix;
    names.add(name);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(await item.arrayBuffer());
    files.push({ name, source, mode: "app" });
  }
  files.sort((a,b) => a.name.localeCompare(b.name));
  return { files, current: names.has("main.burhan") ? "main.burhan" :
    files.find(file => !file.name.includes("/"))?.name ?? files[0].name };
}
const keyword = new Set("دالة أرجع إن وإلا نهاية طالما لكل في توقف تابع اجعل اطبع اطبع_سطر اقرأ و أو ليس حق باطل لاشيء استورد احمل اجمع اطرح قارن اقفز إلى نادِ ارجع إذا تساوى اختلف مقاطعة".split(" "));
const pattern = /#[^\n]*|"(?:\\[^\n]|[^"\\\n])*"?|[\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*|[0-9٠-٩۰-۹]+(?:[.٫][0-9٠-٩۰-۹]+)?|[=+*/%<>!−:-]/gu;

export function lex(text) {
  const tokens = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const word = match[0];
    if (match.index > end) tokens.push(["", text.slice(end, match.index)]);
    let kind = "";
    if (word.startsWith("#")) kind = "comment";
    else if (word.startsWith('"')) kind = "string";
    else if (/^[0-9٠-٩۰-۹]/u.test(word)) kind = "number";
    else if (keyword.has(word)) kind = "keyword";
    else if (/^[=+*/%<>!−:-]$/u.test(word)) kind = "operator";
    tokens.push([kind, word]);
    end = match.index + word.length;
  }
  if (text.length > end) tokens.push(["", text.slice(end)]);
  return tokens;
}

export function shareEncode(source, mode) {
  if (new TextEncoder().encode(source).length > maxSourceBytes) {
    throw new Error("الشيفرة أطول من حد المشاركة (32 كيلوبايت).");
  }
  const data = new TextEncoder().encode(JSON.stringify({ v: 1, source, mode }));
  let bytes = "";
  for (const byte of data) bytes += String.fromCharCode(byte);
  return btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

export function shareDecode(fragment) {
  if (!fragment.startsWith("#code=")) return null;
  const code = fragment.slice(6);
  if (code.length > maxSourceBytes * 9 || !/^[A-Za-z0-9_-]+$/u.test(code)) {
    throw new Error("رابط المشاركة غير صالح أو طويل جدًا.");
  }
  const raw = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  const state = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (state?.v !== 1 || typeof state.source !== "string" ||
      !["app", "asm"].includes(state.mode) ||
      new TextEncoder().encode(state.source).length > maxSourceBytes) {
    throw new Error("رابط المشاركة غير صالح أو طويل جدًا.");
  }
  return state;
}

export function readProject(raw) {
  const parsed = JSON.parse(raw);
  const size = source => new TextEncoder().encode(source).length;
  if (parsed?.format !== "burhan-ide-project" || parsed.version !== 1 ||
      !Array.isArray(parsed.files) || !parsed.files.length || parsed.files.length > maxFiles ||
      !parsed.files.every(file => file && isWorkspacePath(file.name) && typeof file.source === "string" &&
        size(file.source) <= maxSourceBytes && ["app", "asm"].includes(file.mode)) ||
      new Set(parsed.files.map(file => file.name)).size !== parsed.files.length ||
      !parsed.files.some(file => file.name === parsed.current)) {
    throw new Error("ملف مساحة العمل غير صالح.");
  }
  return { files: parsed.files.map(({ name, source, mode }) => ({ name, source, mode })), current: parsed.current };
}
