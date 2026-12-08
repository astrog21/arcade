'use strict';
// Cabinet housekeeping for the hidden admin menu: volume, power, sync, status.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('./store');
const paths = require('./paths');

const SETTINGS_DEFAULTS = {
  snapVolume: 70,          // % of system volume for video snaps while browsing
  attractAfterMinutes: 3,  // idle time before attract mode
  attractSoundSeconds: 30, // attract mode goes silent after this
  attractSwapSeconds: 20,  // a different game every N seconds
  controlsCardSeconds: 5,  // how long the controls screen shows before a game (0 = off)
  levelling: true,         // even out loudness between games (MAME's compressor)
  bezels: true,            // artwork around the game picture, where there is some
  crt: false,              // CRT-style picture (MAME's bgfx crt-geom)
  freeplay: true,          // Start puts a coin in first (MAME plugin)
  lowLag: true,            // -lowlatency + one queued frame on the graphics card
  menuHold: true,          // guest lock: hold Pause 3 s for the menu (keyboard F1 is instant)
  autoOffHours: 2,         // switch off after this long in attract mode (0 = never)
};

const SETTINGS = () => path.join(paths.state, 'settings.json');

function settings() { return { ...SETTINGS_DEFAULTS, ...store.read(SETTINGS(), {}) }; }
function saveSettings(patch) { const s = { ...settings(), ...patch }; store.write(SETTINGS(), s); return s; }

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: cmd === 'wpctl' ? 2500 : 15000 }, (err, stdout) => resolve(err ? null : String(stdout).trim()));
  });
}

async function getVolume() {
  const out = await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']);
  const m = out && /([0-9.]+)/.exec(out);
  return m ? Math.round(parseFloat(m[1]) * 100) : null;
}

async function setVolume(pct) {
  pct = Math.max(0, Math.min(100, Math.round(pct)));
  await run('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', (pct / 100).toFixed(2)]);
  return pct;
}

// Sound outputs (HDMI on the graphics card, the motherboard's line out…).
async function sinks() {
  const out = await run('wpctl', ['status']);
  if (!out) return [];
  const audio = out.split(/\n(?=Video|Settings)/)[0];
  const block = (audio.split('Sinks:')[1] || '').split(/\n\s*[│├└]─/)[0];
  const list = [];
  for (const line of block.split('\n')) {
    const m = /(\*)?\s+(\d+)\.\s+(.+?)\s+\[vol/.exec(line);
    if (m) list.push({ id: Number(m[2]), name: m[3].trim(), current: !!m[1] });
  }
  return list;
}
async function setSink(id) { await run('wpctl', ['set-default', String(id)]); return sinks(); }

// Privileged actions go through sudo rules the image installs for exactly
// these commands (see image/rootfs/etc/sudoers.d/arcade).
const power = (what) => run('sudo', ['-n', '/usr/bin/systemctl', what === 'off' ? 'poweroff' : 'reboot']);
const netcheck = () => new Promise((resolve) => {
  execFile('sudo', ['-n', '/usr/local/sbin/arcade-netcheck'], { timeout: 90000 }, (err, stdout, stderr) =>
    resolve(String(stdout || '').trim() || String(stderr || err || 'Network check failed to run').trim()));
});
// Settings edited on the cabinet (Wi-Fi, NAS). Values go to the root helper
// on stdin, never on a command line.
function settingsHelper(cmd, input) {
  return new Promise((resolve) => {
    const { spawn } = require('child_process');
    const p = spawn('sudo', ['-n', '/usr/local/sbin/arcade-settings', cmd]);
    let out = '', err = '';
    const t = setTimeout(() => p.kill(), 45000);
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', (b) => { err += b; });
    p.on('error', (e) => { err += String(e); });
    p.on('close', () => { clearTimeout(t); try { resolve(JSON.parse(out)); } catch { resolve({ error: (err || out || 'failed').trim() }); } });
    if (input) p.stdin.end(JSON.stringify(input)); else p.stdin.end();
  });
}
const syncNow = () => run('sudo', ['-n', '/usr/bin/systemctl', 'start', '--no-block', 'arcade-sync.service']);
const updateNow = () => run('sudo', ['-n', '/usr/bin/systemctl', 'start', '--no-block', 'arcade-update.service']);
const backupNow = () => run('sudo', ['-n', '/usr/bin/systemctl', 'start', '--no-block', 'arcade-backup.service']);
const restoreBackup = () => new Promise((resolve) => {
  execFile('sudo', ['-n', '/usr/local/sbin/arcade-backup', 'restore'], { timeout: 300000 }, () =>
    resolve(store.read(path.join(paths.state, 'backup-status.json'), null)));
});

async function installTargets() {
  const out = await run('sudo', ['-n', '/usr/local/sbin/arcade-install', '--list']);
  try { return JSON.parse(out); } catch { return null; }
}

// Streams progress lines to onLine; resolves true when it finished cleanly.
function installTo(disk, onLine) {
  return new Promise((resolve) => {
    const { spawn } = require('child_process');
    const p = spawn('sudo', ['-n', '/usr/local/sbin/arcade-install', '--yes', disk]);
    let tail = '';
    const feed = (b) => { tail += b; const parts = tail.split('\n'); tail = parts.pop(); parts.filter(Boolean).forEach(onLine); };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('exit', (code) => { if (tail) onLine(tail); resolve(code === 0); });
  });
}

function ips() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal) out.push(`${a.address} (${name})`);
  }
  return out;
}

function status(library) {
  let version = 'dev';
  try { version = fs.readFileSync(paths.version, 'utf8').trim(); } catch {}
  return {
    version,
    ips: ips(),
    games: library.summary(),
    sync: store.read(paths.syncStatus, null),
    update: store.read(paths.updateStatus, null),
    backup: store.read(path.join(paths.state, 'backup-status.json'), null),
    uptimeHours: Math.round(os.uptime() / 360) / 10,
  };
}

module.exports = { settingsHelper, netcheck, sinks, setSink, installTargets, installTo, settings, saveSettings, getVolume, setVolume, power, syncNow, updateNow, backupNow, restoreBackup, status };
