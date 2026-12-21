// Pure workspace paths. No filesystem access or URL resolution.
const maxPath = 240;
const safeSegment = segment => segment && segment.length <= 120 && segment === segment.trim() &&
  !/[:*?"<>|\\\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(segment);
export function isWorkspacePath(value) {
  return typeof value === "string" && value.length <= maxPath && value.endsWith(".burhan") &&
    value.split("/").every(p => safeSegment(p) && p !== "." && p !== "..") &&
    value.split("/").at(-1).length > ".burhan".length;
}
export function resolveWorkspacePath(importer, target) {
  if (typeof target !== "string" || target.length > maxPath) return null;
  const result = importer ? importer.split("/").slice(0, -1) : [];
  for (const segment of target.split("/")) {
    if (!safeSegment(segment)) return null;
    if (segment === ".") continue;
    if (segment === "..") {
      if (!result.length) return null;
      result.pop();
    } else {
      result.push(segment);
    }
  }
  const name = result.join("/");
  return isWorkspacePath(name) ? name : null;
}
