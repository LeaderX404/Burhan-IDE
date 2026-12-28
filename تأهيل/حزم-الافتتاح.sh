#!/usr/bin/env bash
# Reproducible packaging of existing pinned artifacts only. No compilation,
# network access or changes to previous releases.
set -euo pipefail
export LC_ALL=C TZ=UTC
if [[ $# != 1 ]]; then echo 'usage: bash تأهيل/حزم-الافتتاح.sh NEW_OUTPUT_DIRECTORY' >&2; exit 2; fi
I="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
O="$(realpath -m "$1")"
if [[ -e "$O" ]]; then echo "refusing to overwrite: $O" >&2; exit 2; fi
for t in sha256sum tar gzip zip find sort realpath; do command -v "$t" >/dev/null; done
# Hashes of all input binaries and the archive containing the exact Linux seed.
for d in "$I" "$I/سطح_المكتب/أصلي" "$I/سطح_المكتب/ويندوز" "$I/مكتبة" "$I/release-preview/linux-x64-0.2.0-app-preview"; do
    (cd "$d" && sha256sum -c SHA256SUMS)
done
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT
A="$I/release-preview/linux-x64-0.2.0-app-preview/Studio-Linux-x86_64-0.2.0-App-preview.tar.gz"
tar --no-same-owner -xzf "$A" -C "$D"
A="$D/Studio-Linux-x86_64-0.2.0-App-preview"
(cd "$A" && sha256sum -c SHA256SUMS)
printf '9717e99cbc4d4c7ddec4c516ace066d7c6d986dd9ffc900d442b0b64d7fd09d2  %s\n' "$A/بذرة1" | sha256sum -c -
for kind in web linux windows; do
    P="$D/$kind"
    mkdir -p "$P/licenses"
    cp "$I"/{LICENSE,NOTICE,LICENSING.md,UPSTREAM} "$P/"
    for l in "$I"/licenses/*.txt; do case "${l##*/}" in Mazal-*) ;; *) cp "$l" "$P/licenses/";; esac; done
    cp "$A"/licenses/Burhan-Apache-2.0.txt "$A"/licenses/Burhan-LICENSING.md "$A"/licenses/Burhan-NOTICE.txt "$P/licenses/"
    cp "$I/تأهيل/مواد-الافتتاح/$kind.md" "$P/README.md"
    case "$kind" in
        web)
            mkdir -p "$P/web"
            cp "$I"/{Burhan-Editor.html,index.html,manifest.json,sw.js} "$P/"
            cp "$I/web/Burhan-Editor.html" "$P/web/"
            cp -r "$I/icons" "$P/"
            ;;
        linux)
            N="$P/سطح_المكتب/أصلي"
            mkdir -p "$N/مورّدات/واجهة" "$P/أمثلة" "$P/wasm/sovereign"
            cp -r "$I/سطح_المكتب/أصلي/معاينة" "$N/"
            cp "$I/سطح_المكتب/أصلي/مورّدات/واجهة/"{خط.بت,رخصة-الخط.txt} "$N/مورّدات/واجهة/"
            cp "$I/أمثلة/مرحبا.برهان" "$P/أمثلة/"
            cp -r "$I/مكتبة" "$P/"
            cp "$I/wasm/sovereign/seed1.wasm" "$P/wasm/sovereign/"
            cp "$A/بذرة1" "$P/"
            ;;
        windows)
            cp -r "$I/سطح_المكتب/ويندوز/معاينة" "$P/"
            cp "$I/licenses/Mazal-LICENSE.txt" "$I/licenses/Mazal-NOTICE.txt" "$P/licenses/"
            ;;
    esac
    # Pack only the known payloads above, preserve executable bits on Linux.
    find "$P" -type d -exec chmod 755 {} +
    find "$P" -type f -exec chmod 644 {} +
    if [[ "$kind" = linux ]]; then chmod 755 "$P/بذرة1" "$P/سطح_المكتب/أصلي/معاينة/"*; fi
    (cd "$P" && find . -type f -print0 | sort -z | xargs -0 sha256sum > "$D/$kind.sha256")
    mv "$D/$kind.sha256" "$P/SHA256SUMS"
    find "$P" -exec touch -t 200001010000 {} +
done
# No output until every input is checked and all payloads are staged.
mkdir -p "$D/out"
(cd "$D/web" && find . -type f -print | sort | zip -q -X -9 "$D/out/Burhan-Studio-Web-0.2.0-launch-preview-r2.zip" -@)
(cd "$D/windows" && find . -type f -print | sort | zip -q -X -9 "$D/out/Studio-Native-Windows-x64-0.2.0-launch-preview-r2.zip" -@)
tar --sort=name --format=gnu --owner=0 --group=0 --numeric-owner --mtime='2000-01-01 00:00:00Z' -C "$D/linux" -cf - . | gzip -n -9 > "$D/out/Studio-Native-Linux-x86_64-0.2.0-launch-preview-r2.tar.gz"
(cd "$D/out" && sha256sum *.zip *.tar.gz > SHA256SUMS)
mkdir "$O"
cp "$D/out/"* "$O/"
