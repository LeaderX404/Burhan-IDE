#!/usr/bin/env bash
set -euo pipefail
usage() {
  echo 'usage: بناء-ويندوز.sh IDE Burhan seed1 [Mazal pinned checkout] [--wasm-seed seed1.wasm]' >&2
  exit 2
}
[[ $# -ge 3 ]] || usage
I="$(realpath "$1")"; C="$(realpath "$2")"; S="$(realpath "$3")"
shift 3
# The word-core and the Wasm compiler seed are independent upstream pins.
# Preserve the historical fourth positional Mazal argument.
M=""; WASM="$C/واسم/سيادي/بذرة1.wasm"; explicit_wasm=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --wasm-seed)
      [[ $# -ge 2 && $explicit_wasm == 0 ]] || usage
      WASM="$(realpath "$2")"; explicit_wasm=1; shift 2 ;;
    --*)
      usage ;;
    *)
      [[ -z "$M" ]] || usage
      M="$(realpath "$1")/ويندوز"; shift ;;
  esac
done
W="$I/سطح_المكتب/ويندوز"
printf '9717e99cbc4d4c7ddec4c516ace066d7c6d986dd9ffc900d442b0b64d7fd09d2  %s\n' "$S" | sha256sum -c -
printf 'be0c00ef6e7c18f79e7e521d7ae8986cbf7b2ae2cf8074a0878e05126310d877  %s\n' "$W/معاينة/بذرة1.wasm" | sha256sum -c -
if ! cmp "$WASM" "$W/معاينة/بذرة1.wasm"; then
  echo 'Supply the exact Wasm seed from Burhan 30b420a1461072dc58238db7a3257766a8d86ee0 via --wasm-seed.' >&2
  exit 1
fi
cmp "$I/wasm/ide-core.wasm" "$W/معاينة/نواة-ربط.wasm"
for lib in "$I/مكتبة/"*.برهان; do
  cmp "$lib" "$W/معاينة/مكتبة/${lib##*/}"
done
(cd "$W" && sha256sum -c SHA256SUMS)
printf '24430b0ea7ffa4caf6ee04bb8f66a6eec3b241cfb29a40290efc5db2b47a5831  %s\n' "$W/معاينة/معزل.exe" | sha256sum -c -
printf 'adf59a00aac6c088839199b50c27ccb7ccd6d067fb4dc18fa4c1801438694ae3  %s\n' "$W/معاينة/ضيف.exe" | sha256sum -c -
if [[ -n "$M" ]]; then
  for exe in معزل.exe ضيف.exe; do
    cmp "$M/معاينة/$exe" "$W/معاينة/$exe"
  done
fi
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT
"$S" "$C/لينكس/إكس86_64/ربط_نواة.برهان" -o "$D/رابط-نواة"
"$D/رابط-نواة" "$C" > "$D/نواة.برهان"
"$S" "$W/تهيئة-المترجم.برهان" -o "$D/تهيئة"
"$D/تهيئة" "$D/نواة.برهان" > "$D/نواة-ويندوز.برهان"
"$S" "$D/نواة-ويندوز.برهان" -o "$D/مترجم"
"$S" "$W/ربط-تنفيذي.برهان" -o "$D/رابط"
"$S" "$W/بناء.برهان" -o "$D/بناء"
"$D/بناء" "$W" "$C" > "$D/محرر.برهان"
"$D/مترجم" < "$D/محرر.برهان" > "$D/محرر.hex"
"$D/رابط" "$D/محرر.hex" "$D/محرر.exe"
cmp "$D/محرر.exe" "$W/معاينة/محرر.exe"
"$S" "$C/واسم/مشغل/تمديد.برهان" -o "$D/تمديد"
"$D/تمديد" "$D/نواة.برهان" core "$C/واسم/مشغل/أساسيات.برهان" > "$D/نواة-عامل.برهان"
"$D/تهيئة" "$D/نواة-عامل.برهان" > "$D/نواة-عامل-ويندوز.برهان"
"$S" "$D/نواة-عامل-ويندوز.برهان" -o "$D/مترجم-عامل"
"$S" "$W/عامل/بناء.برهان" -o "$D/بناء-عامل"
"$D/بناء-عامل" "$C" "$W" > "$D/عامل.برهان"
"$D/مترجم-عامل" < "$D/عامل.برهان" > "$D/عامل.hex"
"$D/رابط" "$D/عامل.hex" "$D/مترجم.exe" عامل
cmp "$D/مترجم.exe" "$W/معاينة/مترجم.exe"
"$D/بناء-عامل" "$C" "$W" رابط > "$D/عامل-ربط.برهان"
"$D/مترجم-عامل" < "$D/عامل-ربط.برهان" > "$D/عامل-ربط.hex"
"$D/رابط" "$D/عامل-ربط.hex" "$D/رابط.exe" عامل
cmp "$D/رابط.exe" "$W/معاينة/رابط.exe"
objdump -p "$D/محرر.exe" > "$D/pe.txt"
grep -q 'Windows GUI' "$D/pe.txt"
grep -q 'NX_COMPAT' "$D/pe.txt"
awk '/DLL Name:/{print $3}' "$D/pe.txt" > "$D/imports"
printf 'KERNEL32.dll\nUSER32.dll\nCOMDLG32.dll\nGDI32.dll\n' > "$D/expected"
cmp "$D/imports" "$D/expected"
objdump -p "$D/مترجم.exe" > "$D/worker.txt"
grep -q 'Windows CUI' "$D/worker.txt"
grep -q 'NX_COMPAT' "$D/worker.txt"
awk '/DLL Name:/{print $3}' "$D/worker.txt" > "$D/worker-imports"
printf 'KERNEL32.dll\n' > "$D/expected-worker"
cmp "$D/worker-imports" "$D/expected-worker"
# Import table has four functions, no filesystem/process/network APIs in worker.
awk '/^[[:space:]]*000510[0-9a-f][0-9a-f][[:space:]]+<none>/{print $NF}' "$D/worker.txt" > "$D/functions"
printf 'ExitProcess\nGetStdHandle\nReadFile\nWriteFile\n' > "$D/expected-functions"
cmp "$D/functions" "$D/expected-functions"
objdump -p "$D/رابط.exe" > "$D/planner.txt"
grep -q 'Windows CUI' "$D/planner.txt"
grep -q 'NX_COMPAT' "$D/planner.txt"
awk '/DLL Name:/{print $3}' "$D/planner.txt" > "$D/planner-imports"
cmp "$D/planner-imports" "$D/expected-worker"
awk '/^[[:space:]]*000510[0-9a-f][0-9a-f][[:space:]]+<none>/{print $NF}' "$D/planner.txt" > "$D/planner-functions"
cmp "$D/planner-functions" "$D/expected-functions"
echo 'PASS exact Windows editor, planner and compiler PE rebuild (not Windows runtime qualification)' 
