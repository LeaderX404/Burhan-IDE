// File System Access accepts only ASCII extension filters. Omitting types
// allows Arabic names and prevents a picker from appending a Latin suffix.
// https://wicg.github.io/file-system-access/#valid-suffix-code-point
export function diskPickerOptions(name) {
  return name === undefined ? {multiple:false} : {suggestedName:name.split("/").at(-1)};
}
// Explicit File System Access adapter. No directories, background writes, or
// overwrite of externally modified content. Handles never enter saved projects.
export async function readDiskFile(handle, limit) {
  const file = await handle.getFile();
  if (file.size > limit) throw new Error("حجم الملف يتجاوز الحد.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > limit) throw new Error("حجم الملف يتجاوز الحد.");
  const source = new TextDecoder("utf-8", {fatal:true}).decode(bytes);
  return {name:file.name, source, bytes};
}
export async function saveDiskFile(handle, baseline, source, limit) {
  const bytes = new TextEncoder().encode(source);
  if (bytes.length > limit) throw new Error("حجم الملف يتجاوز الحد.");
  const current = await readDiskFile(handle, limit);
  if (current.bytes.length !== baseline.length || current.bytes.some((v,i)=>v!==baseline[i]))
    throw new Error("تغيّر الملف خارج المحرّر. افتحه من جديد أو احفظ نسخة أخرى.");
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(()=>{});
    throw error;
  }
  return bytes;
}
