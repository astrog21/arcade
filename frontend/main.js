'use strict';
// Electron main process: one full-screen window, plus the pieces that need the
// operating system (MAME, files, volume, power).
const { app, BrowserWindow, ipcMain, protocol, net, session, screen, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const url = require('url');

const paths = require('./lib/paths');
const library = require('./lib/library');
const controls = require('./lib/controls');
const mame = require('./lib/mame');
const evdev = require('./lib/evdev');
const keys = require('./lib/keys');
const system = require('./lib/system');

const DEV = process.argv.includes('--dev');
let win = null;

// If the graphics driver keeps crashing Chromium's GPU process (a driver
// update gone wrong, a different graphics card), fall back to drawing in
// software rather than showing a black screen. Cleared again when a newer
// system version is installed.
const GPU_FLAG = path.join(paths.state, 'gpu-fallback.json');
let gpuFallback = false;
try {
  const f = JSON.parse(fs.readFileSync(GPU_FLAG, 'utf8'));
  const ver = fs.existsSync(paths.version) ? fs.readFileSync(paths.version, 'utf8').trim() : 'dev';
  gpuFallback = f.version === ver;
} catch {}
if (gpuFallback) app.disableHardwareAcceleration();

// Kiosk hygiene: no GPU blocklist surprises on the GTX 1650, autoplay with
// sound allowed, no background throttling while a game runs.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');
app.commandLine.appendSwitch('disable-background-timer-throttling');

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

// The game list covers exactly the primary screen (arcade-displays makes the
// cabinet monitor primary). Not "fullscreen": with no window manager that
// would stretch across every connected output.
function mainBounds() {
  return screen.getPrimaryDisplay().bounds;
}

let marqueeWins = [];
function createMarqueeWindows() {
  const primary = screen.getPrimaryDisplay();
  for (const d of screen.getAllDisplays()) {
    if (d.id === primary.id) continue;
    const m = new BrowserWindow({
      ...d.bounds, frame: false, resizable: false, focusable: false, skipTaskbar: true,
      backgroundColor: '#000000', show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
    });
    m.loadFile(path.join(__dirname, 'renderer', 'marquee.html'));
    m.once('ready-to-show', () => { m.setBounds(d.bounds); m.showInactive(); });
    marqueeWins.push(m);
  }
}

function createWindow() {
  const b = DEV ? { width: 1280, height: 720 } : mainBounds();
  win = new BrowserWindow({
    ...b,
    fullscreen: false, kiosk: false, frame: DEV, resizable: DEV, autoHideMenuBar: true,
    backgroundColor: '#0A0C12', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!DEV) win.setBounds(mainBounds()); win.show(); win.focus(); });
  screen.on('display-metrics-changed', () => { if (!DEV) win.setBounds(mainBounds()); });
  // No window manager hands focus back, so keep the keyboard (the I-PAC)
  // pointed at the game list whenever MAME isn't running.
  win.on('blur', () => setTimeout(() => { if (!mame.running() && !win.isDestroyed()) win.focus(); }, 300));
  win.webContents.on('render-process-gone', () => setTimeout(() => win.reload(), 1000));
}

// media://snap/galaga.mp4 → /data/media/snap/galaga.mp4 (only those folders).
function registerMedia() {
  protocol.handle('media', (req) => {
    const u = new URL(req.url);
    const dir = paths.media[u.hostname];
    const name = path.basename(decodeURIComponent(u.pathname));
    if (!dir || !name) return new Response('not found', { status: 404 });
    return net.fetch(url.pathToFileURL(path.join(dir, name)).toString(), { headers: req.headers });
  });
}

// The yellow Back button closes a game. MAME handles it itself; this is the
// fallback for a game that has taken over the keyboard (watching the panel
// directly), and also catches both Start buttons held for 2 s.
let exitHold = null;
function watchExitHold() {
  const held = new Set();
  evdev.watch((code, down) => {
    if (down) held.add(code); else held.delete(code);
    if (!mame.running()) return;
    const m = controls.load().mapping;
    const back = held.has(keys.linuxCode(m.sys.back));
    const both = held.has(keys.linuxCode(m.p1.start)) && held.has(keys.linuxCode(m.p2.start));
    if ((back || both) && !exitHold) exitHold = setTimeout(() => mame.stop(), back ? 1500 : 2000);
    if (!back && !both && exitHold) { clearTimeout(exitHold); exitHold = null; }
  });
}

ipcMain.handle('init', () => ({
  summary: library.load(),
  controls: controls.load(),
  steps: controls.STEPS,
  settings: system.settings(),
  dev: DEV,
}));
ipcMain.handle('games', () => library.list());
ipcMain.handle('favourite', (_e, id) => library.toggleFavourite(id));
ipcMain.handle('hide', (_e, id, on) => library.setHidden(id, on));
ipcMain.handle('controls:save', (_e, mapping) => controls.save(mapping));
ipcMain.handle('settings', (_e, patch) => (patch ? system.saveSettings(patch) : system.settings()));
ipcMain.handle('volume', (_e, pct) => (pct == null ? system.getVolume() : system.setVolume(pct)));
ipcMain.handle('status', () => {
  const st = system.status(library);
  // How the screen is drawn: on the graphics card, or in software (slow).
  try { st.graphics = app.getGPUFeatureStatus().gpu_compositing; } catch {}
  return st;
});

// An update is installed and waiting for a restart: if the cabinet has gone
// quiet enough for attract mode, restart into it now (about 20 seconds).
// Only once per version, so a version that won't start (the boot falls back
// to the previous one) can't cause a restart loop.
function restartForUpdate() {
  if (DEV || screenNow !== 'attract' || mame.running()) return;
  let pending = null, running = null, tried = null;
  try { pending = JSON.parse(fs.readFileSync(paths.updateStatus, 'utf8')).pending; } catch {}
  try { running = fs.readFileSync(paths.version, 'utf8').trim(); } catch {}
  if (!pending || pending === running) return;
  const flag = path.join(paths.state, 'update-restart.json');
  try { tried = JSON.parse(fs.readFileSync(flag, 'utf8')).version; } catch {}
  if (tried === pending) return;
  try { fs.writeFileSync(flag, JSON.stringify({ version: pending, at: new Date().toISOString() })); } catch { return; }
  system.power('reboot');
}
setInterval(restartForUpdate, 30000);

// Left on after a party: switch off after a while in attract mode. The
// backup runs as it shuts down.
setInterval(() => {
  const h = system.settings().autoOffHours;
  if (DEV || !h || screenNow !== 'attract' || mame.running()) return;
  if (Date.now() - attractSince >= h * 3600e3) system.power('off');
}, 60000);

require('./lib/webstatus').start({ library, system, mame, screen: () => screenNow, graphics: () => { try { return app.getGPUFeatureStatus().gpu_compositing; } catch { return null; } } });
ipcMain.handle('settings:set', (_e, values) => system.settingsHelper('set', values));
// What the marquee screen(s) should show: the selected game's marquee art.
ipcMain.on('marquee', (_e, m) => { for (const w of marqueeWins) if (!w.isDestroyed()) w.webContents.send('marquee', m); });
ipcMain.handle('action', async (_e, name) => {
  if (name === 'reboot') return system.power('reboot');
  if (name === 'poweroff') return system.power('off');
  if (name === 'sync') return system.syncNow();
  if (name === 'update') return system.updateNow();
  if (name === 'backup') return system.backupNow();
  if (name === 'restore') { const r = await system.restoreBackup(); library.load(); return r; }
  if (name === 'rescan') return library.load();
  if (name === 'sinks') return system.sinks();
  if (name === 'netcheck') return system.netcheck();
  if (name === 'settings:get') return system.settingsHelper('get');
  if (name === 'settings:wifi') return system.settingsHelper('wifi-scan');
  if (name.startsWith('sink:')) return system.setSink(Number(name.slice(5)));
  if (name === 'install-targets') return system.installTargets();
  if (name.startsWith('install:')) {
    return system.installTo(name.slice(8), (line) => win.webContents.send('install-progress', line));
  }
  return null;
});
ipcMain.handle('play', (_e, id, how = {}) => {
  const s = system.settings();
  const g = library.get(id) || {};
  const opts = { levelling: s.levelling, bezels: s.bezels, crt: s.crt, freeplay: s.freeplay, lowLag: s.lowLag, savestate: !!g.savestate, fresh: !!how.fresh };
  const ok = mame.launch(id, (res) => {
    if (res.seconds > 20) library.recordPlay(id, res.seconds);
    // Scores, settings and the saved place only exist here: copy them to the NAS.
    if (!DEV && res.seconds > 20) system.backupNow();
    if (!DEV) win.setBounds(mainBounds());
    win.show(); win.focus();
    win.webContents.send('game-ended', { id, ok: !res.code || res.seconds > 20, error: res.error });
  }, opts);
  if (ok) { activity('playing'); setTimeout(() => { if (mame.running()) win.hide(); }, 600); }
  return ok;
});
// What the cabinet is doing, for the updater (it only restarts when idle).
function activity(screen) {
  try {
    fs.mkdirSync('/run/arcade', { recursive: true });
    fs.writeFileSync('/run/arcade/activity.json', JSON.stringify({ screen, lastInput: Date.now() / 1000 }));
  } catch {}
}
let lastActivity = 0;
let screenNow = 'browser', attractSince = 0;
ipcMain.on('activity', (_e, screen) => {
  if (screen === 'shutting-down') return console.error(new Date().toISOString(), 'switching off: message on screen');
  if (screen !== 'input') {
    if (screen === 'attract' && screenNow !== 'attract') attractSince = Date.now();
    screenNow = screen;
  }
  const t = Date.now();
  if (screen === 'input' && t - lastActivity < 30000) return;
  lastActivity = t;
  activity(mame.running() ? 'playing' : screen);
});

// A finished NAS sync or ROM check → reload the list (the renderer waits
// until nobody is mid-game).
function watchLibrary() {
  let t = null;
  const kick = () => { clearTimeout(t); t = setTimeout(() => { library.load(); win && win.webContents.send('library-changed'); }, 3000); };
  for (const f of [path.join(paths.cache, 'verify.json'), paths.syncStatus]) {
    try { fs.watchFile(f, { interval: 20000 }, kick); } catch {}
  }
  // While games are still being copied, add them to the list as they land
  // (every 30 s) instead of only when the whole copy finishes.
  let lastTotal = -1;
  setInterval(() => {
    let running = false;
    try { running = !!JSON.parse(fs.readFileSync(paths.syncStatus, 'utf8')).running; } catch {}
    if (!running || mame.running()) return;
    const total = library.load().total;
    if (total !== lastTotal) { lastTotal = total; win && win.webContents.send('library-changed'); }
  }, 30000);
}

ipcMain.on('ready', () => {
  // Tells systemd (via arcade-session) that the front end came up, which is
  // what lets a freshly installed update count as a good boot.
  try { fs.writeFileSync('/run/arcade/frontend-ready', String(Date.now())); } catch {}
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  registerMedia();
  createWindow();
  if (!DEV) createMarqueeWindows();
  watchExitHold();
  watchLibrary();
  // Make sure MAME's controls match the panel even before anyone runs the wizard.
  try { controls.writeMameDefaults(controls.load().mapping); } catch {}
  // The PC's power button (or any other way of switching off): say so on
  // screen. Holding this up lets the screen draw; logind lets it last 2 s
  // at most (InhibitDelayMaxSec), then switching off carries on.
  try {
    // Electron 33 only takes the shutdown delay lock for a 'shutdown' listener
    // that isn't the first powerMonitor listener (its setup runs before the
    // first listener is counted), so add a harmless one first.
    powerMonitor.on('resume', () => {});
    powerMonitor.on('shutdown', (e) => {
      console.error(new Date().toISOString(), 'switching off: showing "Shutting down…"');
      if (win && !win.isDestroyed()) win.webContents.send('shutting-down');
      if (e && e.preventDefault) e.preventDefault();
    });
  } catch {}
});
let gpuCrashes = 0;
app.on('child-process-gone', (_e, d) => {
  if (d.type !== 'GPU' || gpuFallback) return;
  if (++gpuCrashes < 3) return;
  try {
    const ver = fs.existsSync(paths.version) ? fs.readFileSync(paths.version, 'utf8').trim() : 'dev';
    fs.mkdirSync(paths.state, { recursive: true });
    fs.writeFileSync(GPU_FLAG, JSON.stringify({ version: ver, at: new Date().toISOString(), reason: d.reason }));
  } catch {}
  // The X session ends with us and systemd starts it again, now in software mode.
  app.exit(0);
});

app.on('window-all-closed', () => app.quit());
