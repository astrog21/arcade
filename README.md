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
| **Hardware** | i5-11400F · GTX 1650 · Ultimarc I-PAC · 2 players × 4 buttons, 6 system buttons, 2 flippers |
| **Look** | accent colour is Dulux Wing Commander (#006BAC), the cabinet's paint |

## Using it

The panel: blue joystick and four blue buttons for player 1, red joystick and
four red buttons for player 2, six yellow buttons across the top (left to
right: **Back**, P1 Coin, P1 Start, P2 Coin, P2 Start, **Pause**) and a
pinball flipper button on each side.

| On the panel | Does |
|---|---|
| Joystick ▲▼ | browse (speeds up when held) |
| Joystick ◀▶ | previous / next letter — hold to spin the letter wheel |
| Flippers | previous / next collection (the pills along the top) |
| Button 1 or Start | play |
| Button 2 | add to / remove from favourites |
| Button 3 | all collections, as rows of cards (your games, picks, genres, decades) |
| Button 4 | random game |
| Yellow **Pause** | menu: volume, controls, sync, updates, restart, shut down |
| Yellow **Back** | close the menu or collections; in a collection, back to All games |
| **In a game:** yellow **Back** | back to the game list |
| **In a game:** yellow **Pause** | pause |
| **In a game:** flippers | player 1 buttons 5 and 6 (pinball games) |

On the keyboard: F1 or Tab opens the menu, Esc is Back.

Before each game a **How to play** screen shows that game's buttons for 5
seconds (Button 1 starts straight away, Back cancels; Menu › Show game
controls before playing sets 3, 5 or 8 seconds, or off). Button names come
from MAME and controls.dat; games that don't name their buttons show them
by number.

**Continue where you left off.** Leaving a game (Back) keeps your place in
it. Next time you start that game, the How to play screen offers Button 2 to
continue or Button 1 for a new game, and **Continue playing** (first row of
collections) lists every game with a saved place. Most games support this
(1,583 of 1,962); for the others Start just starts.

**Consistent buttons.** Button 1 is the main action and Button 2 is jump in
every game whose button names say so: 17 games that put them elsewhere (TMNT,
Athena, Double Dribble…) are re-ordered for this cabinet only, and their How
to play screen shows the new order.

**Picture and sound** (Menu): artwork around games (bezels, from the NAS, on
by default), picture style Sharp or CRT, and *Even out game volume* (MAME's
compressor: loud games come down, quiet ones up a little; on by default).

**Updates restart themselves.** An installed update waits for a restart;
once the cabinet goes quiet enough for attract mode it restarts into it (about
20 seconds), once per version.

**For parties** (Menu › Settings): *Free play* (on): Start puts a coin in
first, so guests just press Start (a small MAME plugin, `/opt/arcade/plugins/freeplay`).
*Guest lock* (on): the panel's Pause must be held 3 seconds to open the menu;
F1 on the keyboard still opens it at once. *Switch off when left in attract
mode* (after 2 h): shuts down, backing up first.

**Hide a game**: open the menu with the game selected, *Hide “…”*. Hidden
games live in the *Hidden games* collection, where the same menu item brings
them back.

**Search** (keyboard): press `/` or F3 in the game list and type part of a
name, maker or year; Enter keeps the results as a collection, Esc cancels.

**Low input lag** (on): MAME draws each frame before waiting (`-lowlatency`)
and the graphics card queues one frame instead of two.

**Status page**: `http://<cabinet address>:8080` from a phone or PC on the
home network: version, games, NAS sync, updates, backups, graphics, and
buttons to check for updates, copy games, back up, restart or shut down.
`/log` on the same page is the system log from the last time the cabinet was
on, up to the moment it switched off (`/log?now` for this time); the log is
kept on the data partition, so it survives a forced power-off.

**How to play.** Before each game a controls card shows what the game's
buttons do. Twin-stick games (Robotron, Smash TV, Battle Zone…) get their own
card: one player uses both joysticks, the blue one in the left hand and the
red one in the right, each labelled with its job ("Move" / "Fire", "Left
tread" / "Right tread"; from MAME's own input names, data/twin-sticks.json).

**No MAME pop-ups.** MAME's startup warning screens (imperfect emulation,
ROMs that don't match this MAME version) are skipped: the cabinet's MAME
build carries a small patch (mame/patches) that makes ui.ini's skip_warnings
cover all of them, and the front end sets it. The quietstart plugin hides
the "Load state file not found" / "Loaded state" messages as a game starts.

**Switching off.** The menu's Shut down, the PC's power button (a short
press) and the auto switch-off all do the same thing: show "Shutting down…",
let a running game save its scores, back up to the NAS (45 s at most), let
go of the NAS and switch off, normally within half a minute. No service may
hold things up for more than 15 s, and if switching off is still stuck after
2 minutes the cabinet switches off regardless. A shutdown command that fails
says so on screen.

**Test buttons** (Menu): each control lights while held, with how long the
encoder reported it; presses that bounce (worn microswitch) are flagged, and
any unmapped key code is shown. Handy for tracking down a flaky switch or a
loose wire.

**Backups.** After every game and when the cabinet shuts down, high scores,
game settings, saved places, favourites, play counts and controls are copied
to `arcade/backup` on the NAS (never passwords). The NAS user needs write
access to that folder. A freshly installed cabinet restores them by itself;
Menu › Restore does it on demand.

After a few idle minutes it runs attract mode (random video snaps). Sound
plays for the first 30 seconds, then goes quiet until someone plays.

## Changing Wi-Fi or NAS settings

On the cabinet, open the Menu (yellow Pause button, or F1 on the keyboard) and choose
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
| `data/` | catver.ini, mature.ini, bestgames.ini (progettoSNAPS); button names: `button-labels.json` (from [MAMEMapper](https://github.com/TVsIan/MAMEMapper), GPL-3.0: MAME's own port names + controls.dat), `button-labels-history.json` (Arcade-History's history.dat, used only where button order is certain: one-button and Neo Geo games), `button-labels-series.json` (Neo Geo series layouts, sources inside), `button-ports.json` (port details for re-ordered games) |
| `image/` | the operating system: package list, system files, build scripts |
| `keys/update-signing.pub` | public key the cabinet uses to check updates |
| `.github/workflows/` | **Build MAME** and **Release** pipelines |
| `docs/` | install, updates, how it works |

More: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) · [docs/UPDATES.md](docs/UPDATES.md)
