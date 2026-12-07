# Arcade

A purpose-built system for Harry's 2-player MAME cabinet. It boots straight
into its own front end — no Windows, no desktop, no pop-ups — keeps its games
in step with the Synology NAS, and updates itself overnight.

| | |
|---|---|
| **Boots to** | the game list, in about 10–15 seconds |
| **Games** | MAME 0.278 — 1,962 games curated to what this cabinet can play (then checked against your ROMs) |
| **Storage** | games and media copied from the NAS onto the cabinet (or played straight from it) |
| **Updates** | signed, installed overnight, automatic rollback if a version doesn't start |
| **Hardware** | i5-11400F · GTX 1650 · Ultimarc I-PAC · 2 players × 4 buttons |

## Using it

| On the panel | Does |
|---|---|
| Joystick ▲▼ | browse (speeds up when held) |
| Joystick ◀▶ | previous / next letter — hold to spin the letter wheel |
| Button 1 or Start | play |
| Button 2 | add to / remove from favourites |
| Button 3 | collections (favourites, most played, genres, decades…) |
| Button 4 | random game |
| 1P + 2P Start together | menu: volume, controls, sync, updates, restart, shut down |
| **In a game:** 1P + 2P Start together | back to the game list |
| **In a game:** 1P Start + Button 4 | pause |

After a few idle minutes it runs attract mode (random video snaps). Sound
plays for the first 30 seconds, then goes quiet until someone plays.

## Changing Wi-Fi or NAS settings

On the cabinet, open the Menu (1P + 2P Start, or Esc on the keyboard) and choose
**Network & NAS settings**. Type with the cabinet's USB keyboard (the mouse works
too), then **Save and connect**: it reconnects, retries the NAS and shows a
network check. Passwords are kept on the cabinet, not on the USB stick's
settings drive. You can still edit `arcade.conf` on the ARCADE-CFG drive from a PC.

## Getting it onto the cabinet

See **[docs/INSTALL.md](docs/INSTALL.md)**: write the USB image, fill in
`arcade.conf`, boot from the stick, then (when happy) install onto the SSD
from the menu.

## What's in this repository

| Path | What |
|---|---|
| `frontend/` | the front end (Electron; plain HTML/CSS/JS, no framework) |
| `tools/build-gamedb.py` | turns MAME's database into the curated game list |
| `data/` | catver.ini, mature.ini, bestgames.ini (progettoSNAPS) |
| `image/` | the operating system: package list, system files, build scripts |
| `keys/update-signing.pub` | public key the cabinet uses to check updates |
| `.github/workflows/` | **Build MAME** and **Release** pipelines |
| `docs/` | install, updates, how it works |

More: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) · [docs/UPDATES.md](docs/UPDATES.md)
