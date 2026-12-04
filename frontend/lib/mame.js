'use strict';
// Starts and stops MAME. The front end window hides while a game runs so the
// GPU is MAME's alone, and comes straight back when MAME exits.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const paths = require('./paths');

let child = null;

function ensureDirs() {
  for (const d of ['cfg', 'nvram', 'hiscore', 'ctrlr', 'ini', 'snap', 'inp', 'comments', 'diff', 'sta'])
    fs.mkdirSync(path.join(paths.mameData, d), { recursive: true });
}

function args(id) {
  const d = (x) => path.join(paths.mameData, x);
  const home = paths.mameHome;
  return [
    id,
    '-rompath', [paths.roms, path.join(paths.DATA, 'roms-bios')].filter(fs.existsSync).join(';'),
    '-inipath', `${d('ini')};${path.join(paths.SYSTEM, 'mame')}`,
    '-cfg_directory', d('cfg'),
    '-nvram_directory', d('nvram'),
    '-state_directory', d('sta'),
    '-snapshot_directory', d('snap'),
    '-input_directory', d('inp'),
    '-diff_directory', d('diff'),
    '-comment_directory', d('comments'),
    '-ctrlrpath', d('ctrlr'),
    '-ctrlr', 'arcade',
    '-homepath', d(''),
    '-pluginspath', path.join(home, 'plugins'),
    '-plugin', 'hiscore',
    '-artpath', path.join(home, 'artwork'),
    '-bgfx_path', path.join(home, 'bgfx'),
    '-languagepath', path.join(home, 'language'),
    '-skip_gameinfo',
  ];
}

function launch(id, onExit) {
  if (child) return false;
  ensureDirs();
  const started = Date.now();
  child = spawn(paths.mameBin, args(id), {
    cwd: paths.mameData,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, SDL_VIDEO_MINIMIZE_ON_FOCUS_LOSS: '0' },
  });
  let err = '';
  child.stderr.on('data', (b) => { err = (err + b).slice(-4000); });
  child.on('error', (e) => { err += String(e); });
  child.on('exit', (code, signal) => {
    child = null;
    onExit({ id, code, signal, seconds: (Date.now() - started) / 1000, error: code ? err.trim() : '' });
  });
  return true;
}

function stop() {
  if (child) child.kill('SIGTERM');
}

module.exports = { launch, stop, running: () => !!child, args };
