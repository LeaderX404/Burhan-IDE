#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 5 ]]; then
  echo 'usage: بناء-سطح-المكتب.sh IDE Burhan seed1 Mazal upstream-wasm-seed' >&2
  exit 2
fi
I="$(realpath "$1")"; C="$(realpath "$2")"; S="$(realpath "$3")"
M="$(realpath "$4")"; WASM="$(realpath "$5")"
P="$I/سطح_المكتب/أصلي"; W="$I/سطح_المكتب/ويندوز"
# Pin the actual bootstrap bytes; no checkout, network, GitHub Actions or
# replacement compiler is performed here. The CI wrapper pins C's commit.
printf '9717e99cbc4d4c7ddec4c516ace066d7c6d986dd9ffc900d442b0b64d7fd09d2  %s\n' "$S" | sha256sum -c -
printf 'be0c00ef6e7c18f79e7e521d7ae8986cbf7b2ae2cf8074a0878e05126310d877  %s\n' "$WASM" | sha256sum -c -
cmp "$WASM" "$I/wasm/sovereign/seed1.wasm"
(cd "$P" && sha256sum -c SHA256SUMS)
(cd "$W" && sha256sum -c SHA256SUMS)
(cd "$I/مكتبة" && sha256sum -c SHA256SUMS)
cmp "$M/معزل" "$P/مورّدات/معزل/معزل-0.1.1"
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT
"$S" "$C/لينكس/إكس86_64/ربط_نواة.برهان" -o "$D/رابط-نواة"
"$D/رابط-نواة" "$C" > "$D/نواة.برهان"
"$S" "$D/نواة.برهان" -o "$D/مترجم-خام"
"$S" "$C/إكس86/ربط.برهان" -o "$D/رابط-إلف"
"$D/رابط-إلف" "$C" > "$D/إلف.برهان"
"$S" "$D/إلف.برهان" -o "$D/رابط"
"$S" "$P/بناء.برهان" -o "$D/بناء"
"$D/بناء" "$C" "$I" نواة > "$D/نواة-المحرر.برهان"
"$S" "$D/نواة-المحرر.برهان" -o "$D/نواة-المحرر"
for mode in محرر اختبارات; do
  "$D/بناء" "$C" "$I" "$mode" > "$D/$mode.برهان"
  "$D/مترجم-خام" < "$D/$mode.برهان" > "$D/$mode.hex"
  "$D/رابط" "$D/$mode.hex" "$D/$mode"
done
cmp "$D/محرر" "$P/معاينة/محرر"
cmp "$D/نواة-المحرر" "$P/معاينة/نواة-المحرر"
env -i PATH=/not-present "$D/اختبارات" "$D/محرر" "$P/مورّدات/واجهة/خط.بت" "$D/نواة-المحرر" "$S" "$M" "$WASM" "$I/مكتبة"
for f in محرر نواة-المحرر; do
  if readelf -l "$D/$f" | grep -E 'INTERP|DYNAMIC'; then exit 1; fi
done
bash "$I/تأهيل/بناء-ويندوز.sh" "$I" "$C" "$S" --wasm-seed "$WASM"
echo 'PASS native Linux suite and exact Windows PE rebuild (NOT actual Windows runtime qualification)'
