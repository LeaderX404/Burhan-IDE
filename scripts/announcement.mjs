// Read only GitHub's event JSON. Drafts are plain text for review, never commands.
import {readFile, mkdir, writeFile} from "node:fs/promises";
const event = JSON.parse(await readFile(process.argv[2] ?? process.env.GITHUB_EVENT_PATH,"utf8"));
const release=event.release;
if(!release || release.draft || release.published_at == null) throw Error("Published release required");
const clean=(v,max)=>{if(typeof v!=="string") throw Error("Invalid release text");return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu,"").slice(0,max);};
const tag=clean(release.tag_name,160), title=clean(release.name || tag,240), notes=clean(release.body ?? "",12000);
const url=new URL(release.html_url);
if(url.origin!=="https://github.com" || !url.pathname.startsWith("/LeaderX404/Burhan-IDE/releases/tag/")) throw Error("Unexpected release URL");
const live="https://leaderx404.github.io/Burhan-IDE/";
const state=release.prerelease ? ["معاينة تطويرية","Pre-release preview"] : ["إصدار منشور","Published release"];
const out=process.argv[3] ?? "announcement-draft";
await mkdir(out,{recursive:true});
await writeFile(out+"/ar.txt",`[مسودة للمراجعة]\nبرهان Studio — ${state[0]}: ${title} (${tag})\nملاحظات الإصدار الأصلية:\n${notes}\n\nالإصدار: ${url.href}\nالتجربة: ${live}\n`);
await writeFile(out+"/en.txt",`[Draft for review]\nBurhan Studio — ${state[1]}: ${title} (${tag})\nOriginal release notes:\n${notes}\n\nRelease: ${url.href}\nPlay: ${live}\n`);
