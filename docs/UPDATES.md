# Updates

The cabinet keeps two versions of its system: the one it's running and, when
there is one, a newer one waiting. It never asks anything and never
interrupts a game.

## How the cabinet updates itself

1. **3 minutes after it starts, then every 30 minutes** (waiting while a game is being played)
   (or straight away from Menu › Check for updates now), it looks for a
   newer release, in this order:
   - the NAS folder `NAS_UPDATES` (default `arcade/updates` in the share), so
     you can hand it a release without GitHub;
   - the latest release of `UPDATE_REPO` on GitHub (`astrog21/arcade`).
2. Every release carries a signed `manifest.json`. The cabinet checks the
   signature against `keys/update-signing.pub` (baked into the system) and
   every file's SHA-256. Anything that doesn't match is ignored.
3. It writes the new system image to its data drive and the new boot entry to
   its boot drive, marked "3 tries left".
4. Between 3 and 6 am, once nobody has touched it for 15 minutes, it
   restarts into the new version. Otherwise the new version starts the next
   time the cabinet is switched on.
5. The new version only counts as good once the game list is on screen. If
   that doesn't happen within 3 minutes it marks itself bad and restarts into
   the previous version.

## Publishing an update

1. Push your changes to `main`.
2. GitHub › Actions › **Release** › Run workflow. Leave the version blank for
   today's date. About 20–30 minutes later the release appears and cabinets
   pick it up overnight.

If `mame/VERSION` changes, the **Build MAME** workflow compiles that MAME
version first (about 2–3 hours). Change it together with the ROM set on the
NAS, and the folder names in `arcade.conf`.

## One-time set-up

- **Signing key.** The release workflow signs with the repository secret
  `UPDATE_SIGNING_KEY`. Paste the contents of
  `A:\arcade\keys\update-signing.key` into
  GitHub › repo › Settings › Secrets and variables › Actions › New
  repository secret. Keep that file private (not in git): anyone with it can
  sign updates your cabinet will accept.
- **Private repository.** The cabinet downloads releases without logging in,
  which only works if the repository is public (Settings › General ›
  Danger Zone › Change visibility). If you'd rather keep it private, put a
  read-only fine-grained token in `GITHUB_TOKEN` in `arcade.conf`, or copy
  release files into the NAS updates folder instead.

## Handing the cabinet a release by hand

Copy these four files from a release into `arcade/updates` on the NAS:
`manifest.json`, `manifest.json.sig`, `arcade-<v>.efi`,
`rootfs-<v>.squashfs`. Then Menu › Check for updates now.
