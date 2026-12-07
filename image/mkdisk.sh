#!/bin/bash
# Make a bootable disk image (for a USB stick, or the cabinet's SSD) from a
# release built by build.sh.
#
#   image/mkdisk.sh OUTDIR VERSION   → OUTDIR/arcade-VERSION-usb.img
#
# Layout (GPT):
#   1  ARCADE-BOOT  FAT32 512 MB  boot loader and boot entries (EFI system
#                                 partition: Windows never shows it)
#   2  ARCADE-CFG   FAT   32 MB   arcade.conf + README — shows up in Windows
#   3  ARCADE-DATA  ext4          system images, games, media, settings
# The data partition is written small and grows to fill the drive on first boot.
set -euo pipefail
OUT=$(realpath "${1:?outdir}"); V=${2:?version}
HERE=$(cd "$(dirname "$0")" && pwd)
EFI_IMG=$OUT/esp.img; CFG_IMG=$OUT/cfg.img; DATA_IMG=$OUT/data.img; IMG=$OUT/arcade-$V-usb.img
SQ=$OUT/rootfs-$V.squashfs; UKI=$OUT/arcade-$V.efi
SDBOOT=${SDBOOT:-/usr/lib/systemd/boot/efi/systemd-bootx64.efi}

ESP_MB=512
CFG_MB=32
SQ_MB=$(( $(stat -c %s "$SQ") / 1048576 ))
DATA_MB=$(( SQ_MB + 768 ))

# --- boot partition (built as a file with mtools: no loop devices needed)
rm -f "$EFI_IMG"; truncate -s ${ESP_MB}M "$EFI_IMG"
mkfs.vfat -F 32 -n ARCADE-BOOT "$EFI_IMG" >/dev/null
export MTOOLS_SKIP_CHECK=1
mmd -i "$EFI_IMG" ::/EFI ::/EFI/BOOT ::/EFI/systemd ::/EFI/Linux ::/loader
mcopy -i "$EFI_IMG" "$SDBOOT" ::/EFI/BOOT/BOOTX64.EFI
mcopy -i "$EFI_IMG" "$SDBOOT" ::/EFI/systemd/systemd-bootx64.efi
mcopy -i "$EFI_IMG" "$UKI" "::/EFI/Linux/arcade-$V.efi"
printf 'timeout 0\ndefault arcade-*\neditor no\nconsole-mode keep\nauto-firmware no\n' > "$OUT/loader.conf"
mcopy -i "$EFI_IMG" "$OUT/loader.conf" ::/loader/loader.conf

# --- settings partition (a normal FAT drive, so Windows gives it a letter)
rm -f "$CFG_IMG"; truncate -s ${CFG_MB}M "$CFG_IMG"
mkfs.vfat -F 16 -n ARCADE-CFG "$CFG_IMG" >/dev/null
sed 's/$/\r/' "$HERE/boot/arcade.conf" > "$OUT/arcade.conf"
mcopy -i "$CFG_IMG" "$OUT/arcade.conf" ::/arcade.conf
sed 's/$/\r/' "$HERE/boot/README.txt" > "$OUT/README.txt"
mcopy -i "$CFG_IMG" "$OUT/README.txt" ::/README.txt

# --- data partition
STAGE=$OUT/data-stage; rm -rf "$STAGE"; mkdir -p "$STAGE/system"
ln "$SQ" "$STAGE/system/rootfs-$V.squashfs" 2>/dev/null || cp "$SQ" "$STAGE/system/"
rm -f "$DATA_IMG"
mkfs.ext4 -q -L ARCADE-DATA -m 1 -O ^metadata_csum_seed -d "$STAGE" "$DATA_IMG" ${DATA_MB}M
rm -rf "$STAGE"

# --- whole disk
TOTAL_MB=$(( 1 + ESP_MB + CFG_MB + DATA_MB + 1 ))
rm -f "$IMG"; truncate -s ${TOTAL_MB}M "$IMG"
sgdisk -o \
  -n 1:2048:+${ESP_MB}M -t 1:ef00 -c 1:ARCADE-BOOT \
  -n 2:0:+${CFG_MB}M    -t 2:0700 -c 2:ARCADE-CFG \
  -n 3:0:+${DATA_MB}M   -t 3:8300 -c 3:ARCADE-DATA "$IMG" >/dev/null
dd if="$EFI_IMG" of="$IMG" bs=1M seek=1 conv=notrunc status=none
dd if="$CFG_IMG" of="$IMG" bs=1M seek=$(( 1 + ESP_MB )) conv=notrunc status=none
dd if="$DATA_IMG" of="$IMG" bs=1M seek=$(( 1 + ESP_MB + CFG_MB )) conv=notrunc status=none
rm -f "$EFI_IMG" "$CFG_IMG" "$DATA_IMG" "$OUT/loader.conf" "$OUT/arcade.conf" "$OUT/README.txt"
sgdisk -v "$IMG" | tail -1
echo "$IMG ($(du -h "$IMG" | cut -f1))"
