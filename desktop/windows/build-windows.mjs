// Cross-build the native host around the verified, bundled editor.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const source = dirname(fileURLToPath(import.meta.url));
const root = resolve(source,"../..");
const output = resolve(process.argv[2] ?? join(source,"dist","BurhanIDE.exe"));
const temp = mkdtempSync(join(tmpdir(),"burhan-windows-"));
const go = process.env.BURHAN_GO || "go";
try {
  execFileSync(process.execPath,[join(root,"wasm/bundle.mjs"),"--check"],{cwd:root,stdio:"inherit"});
  for(const name of readdirSync(source).filter(p=>p.endsWith(".go") || p==="go.mod" || p==="go.sum"))
    cpSync(join(source,name),join(temp,name));
  mkdirSync(join(temp,"assets"));
  cpSync(join(root,"index.html"),join(temp,"assets","editor.html"));
  execFileSync(go,["test","-mod=readonly","./..."],{cwd:temp,stdio:"inherit"});
  mkdirSync(dirname(output),{recursive:true});
  execFileSync(go,["build","-buildvcs=false","-trimpath","-mod=readonly","-ldflags=-H windowsgui -s -w","-o",output,"."],{
    cwd:temp,stdio:"inherit",env:{...process.env,GOOS:"windows",GOARCH:"amd64",CGO_ENABLED:"0"}
  });
  const binary=readFileSync(output);
  const peOffset=binary.readUInt32LE(0x3c);
  if(binary.toString("ascii",0,2)!=="MZ" || binary.readUInt32LE(peOffset)!==0x00004550 ||
    binary.readUInt16LE(peOffset+4)!==0x8664 || binary.readUInt16LE(peOffset+24)!==0x20b ||
    binary.readUInt16LE(peOffset+24+68)!==2) throw Error("Output is not a Windows x64 GUI executable.");
  console.log(output);
} finally { rmSync(temp,{recursive:true,force:true}); }
