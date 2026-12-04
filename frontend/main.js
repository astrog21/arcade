'use strict';
// Electron main process: one full-screen window, plus the pieces that need the
// operating system (MAME, files, volume, power).
const { app, BrowserWindow, ipcMain, protocol, net, session } = require('electron');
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

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 720,
    fullscreen: !DEV, kiosk: !DEV, frame: DEV, autoHideMenuBar: true,
    backgroundColor: '#0A0C12', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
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

// Hold both Start buttons for 2 s during a game → back to the front end.
let exitHold = null;
function watchExitHold() {
  const held = new Set();
  evdev.watch((code, down) => {
    if (down) held.add(code); else held.delete(code);
    const m = controls.load().mapping;
    const a = keys.linuxCode(m.p1.start), b = keys.linuxCode(m.p2.start);
    const both = held.has(a) && held.has(b);
    if (both && mame.running() && !exitHold) exitHold = setTimeout(() => mame.stop(), 2000);
    if (!both && exitHold) { clearTimeout(exitHold); exitHold = null; }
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
ipcMain.handle('controls:save', (_e, mapping) => controls.save(mapping));
ipcMain.handle('settings', (_e, patch) => (patch ? system.saveSettings(patch) : system.settings()));
ipcMain.handle('volume', (_e, pct) => (pct == null ? system.getVolume() : system.setVolume(pct)));
ipcMain.handle('status', () => system.status(library));
ipcMain.handle('action', async (_e, name) => {
  if (name === 'reboot') return system.power('reboot');
  if (name === 'poweroff') return system.power('off');
  if (name === 'sync') return system.syncNow();
  if (name === 'update') return system.updateNow();
  if (name === 'rescan') return library.load();
  if (name === 'sinks') return system.sinks();
  if (name.startsWith('sink:')) return system.setSink(Number(name.slice(5)));
  if (name === 'install-targets') return system.installTargets();
  if (name.startsWith('install:')) {
    return system.installTo(name.slice(8), (line) => win.webContents.send('install-progress', line));
  }
  return null;
});
ipcMain.handle('play', (_e, id) => {
  const ok = mame.launch(id, (res) => {
    if (res.seconds > 20) library.recordPlay(id, res.seconds);
    win.show(); win.focus();
    if (!DEV) win.setKiosk(true);
    win.webContents.send('game-ended', { id, ok: !res.code || res.seconds > 20, error: res.error });
  });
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
ipcMain.on('activity', (_e, screen) => {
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
  watchExitHold();
  watchLibrary();
  // Make sure MAME's controls match the panel even before anyone runs the wizard.
  try { controls.writeMameDefaults(controls.load().mapping); } catch {}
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
