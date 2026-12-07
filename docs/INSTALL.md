# Installing on the cabinet

Try it from a USB stick first: nothing on the cabinet's SSD (Windows) is
touched until you choose **Install onto…** in the menu.

## 1. Firmware settings (once)

On the Gigabyte B560M DS3H AC, press **Del** at power-on:

- **Boot › Secure Boot → Disabled.** The cabinet's boot loader isn't signed by
  Microsoft, so Secure Boot would refuse it.
- **Boot › CSM Support → Disabled** (UEFI only).
- Save and exit.

To boot the stick, press **F12** at power-on and pick the USB drive.

## 2. Write the USB stick

You need a stick of 16 GB or more (all games copied onto it needs more; see
step 3).

1. In `A:\arcade\image\` on the NAS, double-click **join-usb-image.cmd**. It
   joins the pieces into `arcade-<version>-usb.img.gz` and checks it.
   (Later versions also come as `arcade-<version>-usb.img.zst` on the GitHub
   release page.)
2. Write the `.img.gz` with **Rufus** (pick the file; it handles .gz) or
   **balenaEtcher**. This erases the stick.

## 3. Fill in arcade.conf

After writing, unplug the stick and plug it back in. Windows shows a small
drive called **ARCADE-CFG**. (If Windows says another drive on the stick
"needs to be formatted", click **Cancel** — that's the cabinet's own Linux
storage.) Open `arcade.conf` in Notepad and fill in:

- `WIFI_SSID` / `WIFI_PASSWORD` — or leave blank and plug in a network cable
  (recommended for a cabinet).
- `NAS_HOST`, `NAS_SHARE`, `NAS_USER`, `NAS_PASSWORD` — the share you map as
  `A:`. A read-only NAS user is fine.
- `STORAGE` — `sync` copies the curated games and media onto the cabinet
  (fast, works with the NAS off). For a first test from a small stick use
  `stream`, which plays straight from the NAS.

The cabinet moves the passwords into its own storage the first time it reads
them and replaces them in this file with `(saved)`.

## 4. First boot

- Boot from the stick (F12). The first start takes a little longer: it
  grows its storage to fill the stick.
- The **controls set-up** opens on its own. Press each control as it asks:
  each player's joystick and buttons 1–4, then the yellow row left to right
  (Back, P1 Coin, P1 Start, P2 Coin, P2 Start, Pause), then the flippers. Hold any
  button for 3 seconds to skip a control you don't have. This one mapping
  drives both the front end and every game in MAME.
- About 2 minutes after boot the cabinet starts copying games from the NAS
  (or connects to it in stream mode). Games appear as they arrive; each new
  game is checked with MAME's own ROM check first, and any that fail stay
  hidden. Progress is under **Menu** (yellow Pause button).

## 5. Install onto the SSD

When you're happy, press the yellow **Pause** button for the menu and choose
**Install onto <drive> — erases it**, pressing Button 1 three times to
confirm. It copies the system, your settings, favourites, controls and any
games already on the stick, then tells you to shut down and remove the stick.

That erases Windows on that drive. Make sure there's nothing on it you need.

## Remote access

Paste an SSH public key into `SSH_KEY` in `arcade.conf` and the cabinet
accepts `ssh arcade@arcade` (or its IP, shown in the menu). Passwords are
never accepted over SSH.

## If something goes wrong

- **Black screen, no game list:** hold **Space** on a USB keyboard during
  start-up to pick the previous version. A version that fails to reach the
  game list is set aside on its own after one try.
- **No games:** Menu shows the NAS sync status, the cabinet's IP and the
  version. Most often a typo in `NAS_SHARE` or the folder names in
  `arcade.conf`.
- **Controls wrong:** Menu › Set up controls.
