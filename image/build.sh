#!/bin/bash
# Build one release of the cabinet's system.
#
#   sudo image/build.sh VERSION OUTDIR
#
# Inputs (environment):
#   MAME_TARBALL   mame-<v>-linux-x86_64.tar.zst from the "Build MAME" workflow
#   GAMEDB         gamedb.json made by tools/build-gamedb.py from that MAME
#   SIGNING_KEY    Ed25519 private key (PEM) to sign the release   [optional]
#   UPDATE_PUBKEY  matching public key baked into the image (default: keys/update-signing.pub)
#   MIRROR         Ubuntu mirror (default http://archive.ubuntu.com/ubuntu)
#
# Outputs in OUTDIR:
#   rootfs-VERSION.squashfs   the read-only system
#   arcade-VERSION.efi        boot entry: kernel + initramfs + command line
#   manifest.json(.sig)       what the cabinet's updater downloads and checks
set -euo pipefail

VERSION=${1:?version}
OUT=$(realpath -m "${2:?outdir}")
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/.." && pwd)
MIRROR=${MIRROR:-http://archive.ubuntu.com/ubuntu}
SUITE=noble
ROOT=$OUT/rootfs
UPDATE_PUBKEY=${UPDATE_PUBKEY:-$REPO/keys/update-signing.pub}

: "${MAME_TARBALL:?set MAME_TARBALL}"
: "${GAMEDB:?set GAMEDB}"
[ -f "$UPDATE_PUBKEY" ] || { echo "missing $UPDATE_PUBKEY"; exit 1; }

log() { printf '\n==> %s\n' "$*"; }
die() { printf '\nbuild failed: %s\n' "$*" >&2; exit 1; }

cleanup() {
	for m in dev/pts dev proc sys run; do
		mountpoint -q "$ROOT/$m" && umount -l "$ROOT/$m" || true
	done
}
trap cleanup EXIT

mkdir -p "$OUT"

# ---------------------------------------------------------------- base system
if [ ! -f "$ROOT/.base-done" ]; then
	log "debootstrap $SUITE"
	rm -rf "$ROOT"
	debootstrap --variant=minbase --components=main,restricted,universe,multiverse \
		"$SUITE" "$ROOT" "$MIRROR"
	touch "$ROOT/.base-done"
fi

cat > "$ROOT/etc/apt/sources.list" <<EOF
deb $MIRROR $SUITE main restricted universe multiverse
deb $MIRROR $SUITE-updates main restricted universe multiverse
deb $MIRROR $SUITE-security main restricted universe multiverse
EOF
# Keep the image lean: no docs, man pages or translations.
cat > "$ROOT/etc/dpkg/dpkg.cfg.d/01-arcade-nodoc" <<'EOF'
path-exclude=/usr/share/doc/*
path-include=/usr/share/doc/*/copyright
path-exclude=/usr/share/man/*
path-exclude=/usr/share/info/*
path-exclude=/usr/share/locale/*
path-include=/usr/share/locale/en*
path-exclude=/usr/share/lintian/*
EOF
cat > "$ROOT/etc/apt/apt.conf.d/01-arcade" <<'EOF'
APT::Install-Recommends "false";
APT::Install-Suggests "false";
Acquire::Languages "none";
EOF
# The initramfs is built once, at the end, not after every package.
mkdir -p "$ROOT/etc/initramfs-tools"
printf 'MODULES=most\nCOMPRESS=zstd\n' > "$ROOT/etc/initramfs-tools/initramfs.conf"

for m in dev dev/pts proc sys run; do mkdir -p "$ROOT/$m"; done
mount --bind /dev "$ROOT/dev"; mount --bind /dev/pts "$ROOT/dev/pts"
mount -t proc proc "$ROOT/proc"; mount -t sysfs sys "$ROOT/sys"; mount -t tmpfs tmpfs "$ROOT/run"
rm -f "$ROOT/etc/resolv.conf"; cp -L /etc/resolv.conf "$ROOT/etc/resolv.conf"
# Let packages install without trying to start services in the chroot.
printf '#!/bin/sh\nexit 101\n' > "$ROOT/usr/sbin/policy-rc.d"; chmod +x "$ROOT/usr/sbin/policy-rc.d"

in_root() { chroot "$ROOT" /usr/bin/env -i DEBIAN_FRONTEND=noninteractive PATH=/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 "$@"; }

log "packages"
PKGS=$(grep -v '^\s*#' "$HERE/packages.txt" | grep -v '^\s*$' | tr '\n' ' ')
in_root apt-get update -qq
in_root apt-get -y -qq -o Dpkg::Options::=--force-confold dist-upgrade
in_root apt-get -y -qq -o Dpkg::Options::=--force-confold install $PKGS
# Drop kernels replaced by the upgrade above (each one is ~350 MB of modules).
in_root apt-get -y -qq autoremove --purge
for k in $(ls "$ROOT/usr/lib/modules" | sort -V | head -n -1); do
	rm -rf "$ROOT/usr/lib/modules/$k" "$ROOT/boot/vmlinuz-$k" "$ROOT/boot/initrd.img-$k" "$ROOT/boot/config-$k" "$ROOT/boot/System.map-$k"
done

log "trim: firmware, kernel drivers and GPU compute libraries this cabinet never uses"
# This PC: NVIDIA GTX 1650 + Realtek LAN/Wi-Fi/Bluetooth (B560M DS3H AC).
if [ -d "$ROOT/usr/lib/firmware" ]; then
	find "$ROOT/usr/lib/firmware" -mindepth 1 -maxdepth 1 \
		! -name 'rtw88' ! -name 'rtw89' ! -name 'rtl_nic' ! -name 'rtl_bt' ! -name 'rtlwifi' \
		! -name 'nvidia' ! -name 'regulatory.db*' -exec rm -rf {} +
fi
KMOD=$(ls -d "$ROOT"/usr/lib/modules/*/kernel | sort -V | tail -1)
for d in drivers/infiniband drivers/gpu/drm/amd drivers/gpu/drm/radeon drivers/gpu/drm/nouveau \
	drivers/gpu/drm/xe drivers/gpu/drm/i915 drivers/staging drivers/media drivers/isdn drivers/iio \
	drivers/comedi drivers/scsi/lpfc drivers/scsi/qla2xxx drivers/scsi/qla4xxx drivers/scsi/mpt3sas \
	drivers/scsi/megaraid drivers/scsi/aacraid drivers/scsi/bfa drivers/scsi/be2iscsi drivers/scsi/csiostor \
	drivers/net/ethernet/mellanox drivers/net/ethernet/chelsio drivers/net/ethernet/qlogic \
	drivers/net/ethernet/cavium drivers/net/ethernet/huawei drivers/net/ethernet/netronome \
	drivers/net/ethernet/sfc drivers/net/ethernet/intel/ice drivers/net/ethernet/intel/i40e \
	drivers/net/ethernet/intel/ixgbe drivers/net/ethernet/broadcom/bnxt drivers/net/ethernet/marvell \
	drivers/net/wireless/ath drivers/net/wireless/intel drivers/net/wireless/mediatek \
	drivers/net/wireless/marvell drivers/net/wireless/broadcom drivers/net/wireless/ti \
	drivers/net/can drivers/net/wan sound/soc net/sunrpc fs/ocfs2 fs/gfs2 fs/ceph fs/nfs fs/nfsd fs/xfs fs/btrfs fs/bcachefs; do
	rm -rf "${KMOD:?}/$d"
done
rm -f "$ROOT"/usr/lib/x86_64-linux-gnu/libcuda.so* "$ROOT"/usr/lib/x86_64-linux-gnu/libnvidia-opencl.so* \
	"$ROOT"/usr/lib/x86_64-linux-gnu/libnvoptix.so* "$ROOT"/usr/lib/x86_64-linux-gnu/libnvidia-rtcore.so* \
	"$ROOT"/usr/lib/x86_64-linux-gnu/libnvidia-nvvm.so* "$ROOT"/usr/lib/x86_64-linux-gnu/libnvidia-ptxjitcompiler.so* \
	"$ROOT"/usr/lib/x86_64-linux-gnu/libcudadebugger.so*

# ---------------------------------------------------------------- our files
log "users and system files"
in_root id arcade >/dev/null 2>&1 || in_root useradd -m -s /bin/bash -G input,video,audio,render arcade
in_root passwd -l arcade >/dev/null
# The status page shows the system log (http://<cabinet>:8080/log).
in_root usermod -aG systemd-journal arcade
in_root passwd -l root >/dev/null
# Never keep the checkout's owner (on GitHub that is the runner, uid 1001):
# sudo ignores a sudoers file it doesn't own, so Restart and Shut down failed.
cp -a --no-preserve=ownership "$HERE/rootfs/." "$ROOT/"
mkdir -p "$ROOT/etc/arcade" "$ROOT/data" "$ROOT/efi" "$ROOT/config"
cp "$UPDATE_PUBKEY" "$ROOT/etc/arcade/update-signing.pub"
chmod 440 "$ROOT/etc/sudoers.d/arcade"

log "MAME"
rm -rf "$ROOT/opt/mame"
mkdir -p "$ROOT/opt"
tar -C "$ROOT/opt" -I zstd --no-same-owner -xf "$MAME_TARBALL"
mkdir -p "$ROOT/opt/arcade/mame"
cp "$HERE/mame.ini" "$ROOT/opt/arcade/mame/mame.ini"

log "front end"
APP=$ROOT/opt/arcade/app
rm -rf "$APP"; mkdir -p "$APP/resources/app"
cp -a --no-preserve=ownership "$REPO/frontend/node_modules/electron/dist/." "$APP/"
mv "$APP/electron" "$APP/arcade"
rm -f "$APP/resources/default_app.asar"
for f in main.js preload.js package.json lib renderer; do cp -a --no-preserve=ownership "$REPO/frontend/$f" "$APP/resources/app/"; done
chown root:root "$APP/chrome-sandbox"; chmod 4755 "$APP/chrome-sandbox"
cp "$GAMEDB" "$ROOT/opt/arcade/gamedb.json"
echo "$VERSION" > "$ROOT/opt/arcade/VERSION"

log "services"
for u in arcade-config.service arcade-session.service arcade-health.service arcade-sync.timer \
	arcade-update.timer arcade-firstboot.service arcade-backup-shutdown.service var-log-journal.mount NetworkManager.service systemd-timesyncd.service \
	systemd-networkd-wait-online.service; do
	in_root systemctl enable "$u" >/dev/null 2>&1 || echo "  (not enabling $u)"
done
# NetworkManager's wait-online, not networkd's, decides network-online.target.
in_root systemctl disable systemd-networkd-wait-online.service >/dev/null 2>&1 || true
in_root systemctl enable NetworkManager-wait-online.service >/dev/null 2>&1 || true
in_root systemctl disable ssh.service ssh.socket 2>/dev/null || true
in_root systemctl mask getty@tty1.service apt-daily.timer apt-daily-upgrade.timer \
	motd-news.timer e2scrub_reread.service 2>/dev/null || true
in_root systemctl set-default graphical.target
in_root systemctl --global enable pipewire.socket pipewire-pulse.socket wireplumber.service 2>/dev/null || true
in_root sh -c 'echo "en_AU.UTF-8 UTF-8" > /etc/locale.gen; locale-gen >/dev/null; update-locale LANG=en_AU.UTF-8'
ln -sf /usr/share/zoneinfo/Australia/Sydney "$ROOT/etc/localtime"
echo "Australia/Sydney" > "$ROOT/etc/timezone"
# The ESP (with arcade.conf and the boot entries) is mounted at /efi.
mkdir -p "$ROOT/efi"

if [ -n "${DEBUG_IMAGE:-}" ]; then
	# Test builds only: root shell on the serial port, kernel messages there too.
	in_root passwd -d root >/dev/null
	mkdir -p "$ROOT/etc/systemd/system/serial-getty@ttyS0.service.d"
	printf '[Service]\nExecStart=\nExecStart=-/sbin/agetty --autologin root --keep-baud 115200 %%I $TERM\n' \
		> "$ROOT/etc/systemd/system/serial-getty@ttyS0.service.d/autologin.conf"
fi

log "initramfs"
KVER=$(ls "$ROOT/lib/modules" | sort -V | tail -1)
in_root depmod -a "$KVER"
in_root update-initramfs -c -k "$KVER" >/dev/null 2>&1 || in_root update-initramfs -u -k "$KVER"

log "tidy"
in_root apt-get clean
rm -rf "$ROOT"/var/lib/apt/lists/* "$ROOT"/var/cache/apt/* "$ROOT"/var/log/* "$ROOT"/tmp/* \
	"$ROOT/usr/sbin/policy-rc.d" "$ROOT/etc/resolv.conf" "$ROOT/.base-done" \
	"$ROOT"/etc/ssh/ssh_host_* "$ROOT/etc/machine-id"
ln -sf ../run/NetworkManager/resolv.conf "$ROOT/etc/resolv.conf"
: > "$ROOT/etc/machine-id"
cleanup

log "boot entry (unified kernel image)"
CMDLINE="boot=arcade arcade.version=$VERSION${DEBUG_IMAGE:+ console=tty0 console=ttyS0,115200} quiet loglevel=3 udev.log_level=3 rd.udev.log_level=3 vt.global_cursor_default=0 consoleblank=0 nvidia-drm.modeset=1 systemd.show_status=false"
ukify build \
	--linux "$ROOT/boot/vmlinuz-$KVER" \
	--initrd "$ROOT/boot/initrd.img-$KVER" \
	--cmdline "$CMDLINE" \
	--os-release "@$ROOT/etc/os-release" \
	--uname "$KVER" \
	--output "$OUT/arcade-$VERSION.efi" >/dev/null

# Everything in the image belongs to root (or to an account in the image):
# stop here if anything still carries the owner of the build's own files.
if [ -n "${SUDO_UID:-}" ] && [ "$SUDO_UID" != "$(in_root id -u arcade)" ]; then
	bad=$(find "$ROOT" -xdev \( -uid "$SUDO_UID" -o -gid "$SUDO_GID" \) -print | head -5)
	[ -z "$bad" ] || die "files owned by the build user (uid $SUDO_UID) in the image: $bad"
fi

log "system image"
rm -f "$OUT/rootfs-$VERSION.squashfs"
mksquashfs "$ROOT" "$OUT/rootfs-$VERSION.squashfs" -comp zstd -Xcompression-level 15 -b 1M \
	-noappend -quiet -e boot/initrd.img-"$KVER" -e .base-done

# Keep the unpacked tree for the next build's base stage only.
touch "$ROOT/.base-done"

log "manifest"
python3 - "$OUT" "$VERSION" <<'EOF'
import hashlib, json, os, sys
out, v = sys.argv[1], sys.argv[2]
files = {}
for name in (f'arcade-{v}.efi', f'rootfs-{v}.squashfs'):
    p = os.path.join(out, name)
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    files[name] = {'sha256': h.hexdigest(), 'size': os.path.getsize(p)}
json.dump({'version': v, 'files': files}, open(os.path.join(out, 'manifest.json'), 'w'), indent=2)
EOF
if [ -n "${SIGNING_KEY:-}" ]; then
	openssl pkeyutl -sign -inkey "$SIGNING_KEY" -rawin -in "$OUT/manifest.json" | base64 -w0 > "$OUT/manifest.json.sig"
	openssl pkeyutl -verify -pubin -inkey "$UPDATE_PUBKEY" -rawin -in "$OUT/manifest.json" \
		-sigfile <(base64 -d "$OUT/manifest.json.sig") >/dev/null
	echo "signed"
fi
ls -la "$OUT"
