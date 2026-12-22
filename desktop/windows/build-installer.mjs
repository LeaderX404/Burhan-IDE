// Wrap the already published portable preview without rebuilding the IDE.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = dirname(fileURLToPath(import.meta.url));
const preview = resolve(source, "../../release-preview/windows-x64-0.1.0-preview");
const portableName = "BurhanIDE-Windows-x64-0.1.0-preview.zip";
const setupName = "BurhanIDE-Setup-Windows-x64-0.1.0-preview.exe";
const dest = resolve(process.argv[2] ?? join(source, "dist"));
const zip = join(preview, portableName);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hashMap = bytes => {
  const values = new Map();
  for (const line of bytes.toString("utf8").trimEnd().split("\n")) {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (!match || values.has(match[2])) throw Error("Invalid SHA256SUMS entry");
    values.set(match[2], match[1]);
  }
  return values;
};
if (hashMap(readFileSync(join(preview, "SHA256SUMS"))).get(portableName) !== sha(readFileSync(zip)))
  throw Error("Published portable archive does not match SHA256SUMS");
const readEntry = name => execFileSync("unzip", ["-p", zip, name], {maxBuffer: 16 * 1024 ** 2});
const entries = hashMap(readEntry("SHA256SUMS"));
const core = new Set(["LICENSE", "LICENSING.md", "UPSTREAM", "BurhanIDE.exe", "اقرأني.md"]);
const stage = mkdtempSync(join(tmpdir(), "burhan-setup-"));
try {
  mkdirSync(join(stage, "payload/licenses"), {recursive:true});
  for (const [name, hash] of entries) {
    if (!core.delete(name) && !/^licenses\/[A-Za-z0-9_-]+\.txt$/.test(name))
      throw Error("Unexpected portable archive path: " + name);
    const bytes = readEntry(name);
    if (hash !== sha(bytes)) throw Error("Portable archive member mismatch: " + name);
    writeFileSync(join(stage, "payload", name === "اقرأني.md" ? "README.md" : name), bytes);
  }
  if (core.size) throw Error("Portable archive is incomplete");
  copyFileSync(join(source, "installer.nsi"), join(stage, "installer.nsi"));
  execFileSync(process.env.BURHAN_MAKENSIS || "makensis", ["-NOCD", "-WX", "installer.nsi"],
    {cwd:stage, stdio:"inherit"});
  const output = readFileSync(join(stage, setupName));
  if (output.toString("ascii", 0, 2) !== "MZ") throw Error("Setup is not a Windows executable");
  mkdirSync(dest, {recursive:true});
  writeFileSync(join(dest, setupName), output);
  writeFileSync(join(dest, "SHA256SUMS"), sha(output) + "  " + setupName + "\n");
  console.log(join(dest, setupName));
} finally {
  rmSync(stage, {recursive:true, force:true});
}
