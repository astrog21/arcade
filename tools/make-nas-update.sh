#!/bin/bash
# Package a built release for the NAS in ≤23 MiB pieces, plus a Windows script
# that joins them into the NAS updates folder and checks them. The manifest is
# copied last, so the cabinet never sees a half-copied release.
#   tools/make-nas-update.sh RELEASE_DIR VERSION OUTDIR
#   (OUTDIR is meant to sit next to the updates folder, e.g. A:\arcade\update-parts)
set -euo pipefail
REL=$1; VER=$2; OUT=$3
EFI=arcade-$VER.efi; FS=rootfs-$VER.squashfs
for f in "$EFI" "$FS" manifest.json manifest.json.sig; do [ -f "$REL/$f" ] || { echo "missing $REL/$f" >&2; exit 1; }; done
grep -q "\"version\": \"$VER\"" "$REL/manifest.json" || { echo "manifest is not for $VER" >&2; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT"
split -b 23M -d -a 3 "$REL/$EFI" "$OUT/$EFI.part"
split -b 23M -d -a 3 "$REL/$FS" "$OUT/$FS.part"
cp "$REL/manifest.json" "$REL/manifest.json.sig" "$OUT/"

join() {	# join <name>
  local first=1
  printf 'copy /b /y '
  for p in $(cd "$OUT" && ls "$1".part* | sort); do
    [ $first = 1 ] && first=0 || printf ' + '
    printf '"%s"' "$p"
  done
  printf ' "%%DEST%%\\%s" >nul\n' "$1"
  printf 'certutil -hashfile "%%DEST%%\\%s" SHA256 | find /i "%s" >nul || goto bad\n' "$1" "$(sha256sum "$REL/$1" | cut -d' ' -f1)"
}
{
  echo '@echo off'
  echo "rem Puts arcade $VER into the NAS updates folder. Double-click to run."
  echo 'cd /d "%~dp0"'
  echo 'set DEST=%~dp0..\updates'
  echo 'if not exist "%DEST%" mkdir "%DEST%"'
  echo 'rem Take the old release out of view first, so nothing half-copied is offered.'
  echo 'del /q "%DEST%\manifest.json" "%DEST%\manifest.json.sig" 2>nul'
  echo "echo Copying arcade $VER (about a minute)..."
  join "$EFI"
  join "$FS"
  echo 'copy /y manifest.json.sig "%DEST%\" >nul'
  echo 'copy /y manifest.json "%DEST%\" >nul'
  echo "echo."
  echo "echo OK: arcade $VER is in the updates folder."
  echo "echo On the cabinet: yellow PAUSE button, Menu - Check for updates now, then Restart."
  echo 'pause'
  echo 'exit /b 0'
  echo ':bad'
  echo 'echo A piece is damaged - copy the update-parts folder again. Nothing was offered to the cabinet.'
  echo 'pause'
  echo 'exit /b 1'
} | sed 's/$/\r/' > "$OUT/put-update-on-nas.cmd"
ls "$OUT" | wc -l
