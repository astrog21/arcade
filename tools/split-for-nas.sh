#!/bin/bash
# Package a USB image for copying to the NAS in ≤23 MiB pieces, plus a Windows
# script that joins them and checks the result.
#   tools/split-for-nas.sh path/to/arcade-V-usb.img OUTDIR
set -euo pipefail
IMG=$1; OUT=$2; NAME=$(basename "$IMG").gz
mkdir -p "$OUT"
# Streamed straight into pieces (some destinations cap single file sizes).
SUM=$(gzip -6 -c "$IMG" | tee >(split -b 23M -d -a 3 - "$OUT/$NAME.part") | sha256sum | cut -d' ' -f1)
sleep 2
PARTS=$(cd "$OUT" && ls "$NAME".part* | sort)
{
  echo '@echo off'
  echo 'rem Joins the pieces into the USB image and checks it. Double-click to run.'
  echo 'cd /d "%~dp0"'
  printf 'copy /b /y '
  first=1
  for p in $PARTS; do [ $first = 1 ] && first=0 || printf ' + '; printf '"%s"' "$p"; done
  printf ' "%s" >nul\r\n' "$NAME"
  echo "certutil -hashfile \"$NAME\" SHA256 | find /i \"$SUM\" >nul && (echo OK: $NAME is ready. Write it with Rufus or balenaEtcher.) || (echo The joined file is damaged - copy the pieces again.)"
  echo 'pause'
} | sed 's/$/\r/' > "$OUT/join-usb-image.cmd"
echo "$SUM  $NAME" > "$OUT/$NAME.sha256"
ls "$OUT" | wc -l
