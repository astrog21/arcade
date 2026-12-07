# How it works

## Start-up

```
UEFI firmware
 └─ systemd-boot (ARCADE-BOOT partition, no menu unless Space is held)
     └─ newest good entry: EFI/Linux/arcade-<version>.efi
         (Linux kernel + initramfs + command line in one file)
         └─ initramfs: mounts ARCADE-DATA, then the read-only system image
            /data/system/rootfs-<version>.squashfs with a RAM layer on top
             └─ systemd
                 ├─ arcade-config   applies arcade.conf (Wi-Fi, NAS login, SSH, time zone)
                 ├─ arcade-session  X server → the front end, full screen, as user "arcade"
                 ├─ arcade-health   good boot = the game list appeared (else roll back)
                 ├─ arcade-sync     NAS → cabinet, 2 min after start and 2:30 am nightly
                 ├─ arcade-verify   MAME -verifyroms on anything new
                 └─ arcade-update   signed updates, overnight
```

The system can't drift or be broken by a power cut: it's a read-only image,
and every boot starts from a clean copy of it. Everything that should last —
games, media, favourites, play counts, controls, MAME's per-game settings,
high scores — lives on the data partition (`/data`).

## The game list

`tools/build-gamedb.py` reads MAME's own machine database (`mame -listxml`)
plus genre and adult-content lists, and keeps, for each game, the one version
the cabinet should show:

- arcade games only (coin-op, real game genres; no slot machines, mahjong,
  quiz, consoles, computers, BIOS or device sets)
- working in MAME, no hard-disk image needed
- controls the panel has: joysticks and up to 4 buttons, up to 2 players;
  nothing needing a trackball, spinner, wheel, pedals, light gun or analogue
  stick. Twin-stick games (Robotron, Smash TV) use both players' joysticks.
- the parent set if it qualifies, otherwise the best clone: World > US >
  Europe > Japan, official over bootleg/hack. Four-player games come in
  through their 2-player versions where MAME has one (TMNT, The Simpsons).

On the cabinet, a game only shows once its zip is present **and** MAME's
`-verifyroms` passes it against the actual files from the NAS.

## Controls

The I-PAC is a keyboard. The front end's mapping wizard records which key
each panel control sends and writes **one** mapping: the front end reads it,
and the same mapping is written as MAME's controller file
(`/data/mame/ctrlr/arcade.cfg`) used by every game. Re-running the wizard
also clears per-game control overrides so nothing stale survives.

## Files on the cabinet

| Path | What |
|---|---|
| `/config/arcade.conf` | settings you edit from Windows (ARCADE-CFG drive) |
| `/efi/EFI/Linux/arcade-*.efi` | one boot entry per installed version |
| `/data/system/rootfs-*.squashfs` | the matching system images |
| `/data/roms` | ROM zips (merged set) + BIOS/device zips |
| `/data/media/{snap,marquee,wheel}` | video snaps, marquees, wheel logos |
| `/data/state` | favourites, plays, controls, settings, sync/update status |
| `/data/mame` | MAME's cfg, nvram, high scores, controller file |
| `/data/cache/verify.json` | ROM check results |
| `/data/logs/frontend.log` | front end log |
