// Rebuild the current desktop host, or wrap the immutable first portable preview.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = dirname(fileURLToPath(import.meta.url));
const root = resolve(source, "../..");
const args = process.argv.slice(2);
const current = args[0] === "--current";
if (current) args.shift();
if (args.length > 1 || args[0]?.startsWith("--")) throw Error("Usage: build-installer.mjs [--current] [output directory]");
const version = current
  ? readFileSync(join(source, "policy.go"), "utf8").match(/^const version = "([0-9]+\.[0-9]+\.[0-9]+)"$/m)?.[1]
  : "0.1.0";
if (!version || version.split(".").some(n => Number(n) > 65535)) throw Error("Invalid installer version");
const preview = resolve(source, "../../release-preview/windows-x64-0.1.0-preview");
const portableName = "BurhanIDE-Windows-x64-0.1.0-preview.zip";
const setupName = "BurhanIDE-Setup-Windows-x64-" + version + "-preview.exe";
const dest = resolve(args[0] ?? join(source, "dist"));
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
const stage = mkdtempSync(join(tmpdir(), "burhan-setup-"));
try {
  const payload = join(stage, "payload");
  mkdirSync(join(payload, "licenses"), {recursive:true});
  if (current) {
    execFileSync(process.execPath, [join(source, "build-windows.mjs"), join(payload, "BurhanIDE.exe")], {stdio:"inherit"});
    for (const name of ["LICENSE", "NOTICE", "LICENSING.md", "UPSTREAM"]) copyFileSync(join(root, name), join(payload, name));
    copyFileSync(join(source, "README.md"), join(payload, "README.md"));
    const names = new Set();
    for (const dir of [join(root, "licenses"), join(source, "licenses")]) {
      for (const name of readdirSync(dir)) {
        if (!/^[A-Za-z0-9_-]+\.txt$/.test(name) || names.has(name))
          throw Error("Unexpected or duplicate notices filename: " + name);
        names.add(name);
        copyFileSync(join(dir, name), join(payload, "licenses", name));
      }
    }
  } else {
    if (hashMap(readFileSync(join(preview, "SHA256SUMS"))).get(portableName) !== sha(readFileSync(zip)))
      throw Error("Published portable archive does not match SHA256SUMS");
    const readEntry = name => execFileSync("unzip", ["-p", zip, name], {maxBuffer: 16 * 1024 ** 2});
    const entries = hashMap(readEntry("SHA256SUMS"));
    const core = new Set(["LICENSE", "LICENSING.md", "UPSTREAM", "BurhanIDE.exe", "اقرأني.md"]);
    for (const [name, hash] of entries) {
      if (!core.delete(name) && !/^licenses\/[A-Za-z0-9_-]+\.txt$/.test(name))
        throw Error("Unexpected portable archive path: " + name);
      const bytes = readEntry(name);
      if (hash !== sha(bytes)) throw Error("Portable archive member mismatch: " + name);
      writeFileSync(join(payload, name === "اقرأني.md" ? "README.md" : name), bytes);
    }
    if (core.size) throw Error("Portable archive is incomplete");
  }
  copyFileSync(join(source, "installer.nsi"), join(stage, "installer.nsi"));
  execFileSync(process.env.BURHAN_MAKENSIS || "makensis", ["-NOCD", "-WX", "-DAPP_VERSION=" + version, ...(current ? ["-DCURRENT_NOTICE"] : []), "installer.nsi"],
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
