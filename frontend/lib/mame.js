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

// MAME's startup warning screens ("imperfect emulation", "ROMs don't match")
// wait for a key press, and players can't act on them. The cabinet's MAME
// build (mame/patches) skips all of them when ui.ini says skip_warnings 1;
// set here, keeping anything else MAME has saved in the file.
function quietWarnings() {
  const file = path.join(paths.mameData, 'ini', 'ui.ini');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  if (/^skip_warnings\s+1\s*$/m.test(text)) return;
  text = /^skip_warnings\b.*$/m.test(text)
    ? text.replace(/^skip_warnings\b.*$/m, 'skip_warnings             1')
    : text + (text && !text.endsWith('\n') ? '\n' : '') + 'skip_warnings             1\n';
  fs.writeFileSync(file, text);
}

// Even out loudness between games with MAME's own compressor (audio effect
// step 2 in cfg/default.cfg): loud games are pulled down, quiet ones lifted
// a little, and nothing clips. Written before each game so MAME's menu can't
// leave it in a surprising state.
function setLevelling(on) {
  const file = path.join(paths.mameData, 'cfg', 'default.cfg');
  const effect = on
    ? '<effect step="2" type="Compressor" mode="1" threshold="-20" ratio="4" attack="8" release="250" input_gain="0" output_gain="5" ceiling="0.9" />'
    : '<effect step="2" type="Compressor" mode="0" />';
  const block = `<audio_effects>\n            ${effect}\n        </audio_effects>`;
  let xml = '';
  try { xml = fs.readFileSync(file, 'utf8'); } catch {}
  if (!/<system name="default">/.test(xml)) {
    xml = '<?xml version="1.0"?>\n<mameconfig version="10">\n    <system name="default">\n    </system>\n</mameconfig>\n';
  }
  // MAME keeps these inside <mixer> (and rewrites the file on exit).
  xml = xml.replace(/\s*<audio_effects>[\s\S]*?<\/audio_effects>|\s*<audio_effects\s*\/>/g, '');
  xml = xml.replace(/<mixer\s*\/>/, '<mixer>\n        </mixer>');
  if (/<mixer>/.test(xml)) xml = xml.replace(/<mixer>/, `<mixer>\n            ${block}`);
  else xml = xml.replace(/<system name="default">/, `<system name="default">\n        <mixer>\n            ${block}\n        </mixer>`);
  fs.writeFileSync(file, xml);
}

// Saved place in a game: MAME's -autosave keeps one state per game, saved
// when you leave and restored when you start it again.
const autoState = (id) => path.join(paths.mameData, 'sta', id, 'auto.sta');
function savedPlace(id) {
  try { return fs.statSync(autoState(id)).mtime.toISOString(); } catch { return null; }
}
function forgetPlace(id) {
  try { fs.renameSync(autoState(id), autoState(id) + '.old'); } catch {}
}

function args(id, opts = {}) {
  const d = (x) => path.join(paths.mameData, x);
  const home = paths.mameHome;
  const art = [opts.bezels !== false ? paths.media.artwork : null, path.join(home, 'artwork')].filter(Boolean);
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
    '-pluginspath', [path.join(home, 'plugins'), paths.plugins].join(';'),
    '-plugin', ['hiscore', 'quietstart', opts.freeplay ? 'freeplay' : null].filter(Boolean).join(','),
    '-artpath', art.join(';'),
    '-bgfx_path', path.join(home, 'bgfx'),
    '-languagepath', path.join(home, 'language'),
    '-skip_gameinfo',
    ...(opts.savestate ? ['-autosave'] : []),
    // Lower input lag: draw the new frame before waiting, instead of after.
    ...(opts.lowLag ? ['-lowlatency'] : []),
    ...(opts.crt ? ['-video', 'bgfx', '-bgfx_screen_chains', 'crt-geom'] : []),
  ];
}

function launch(id, onExit, opts = {}) {
  if (child) return false;
  ensureDirs();
  try { setLevelling(opts.levelling !== false); } catch {}
  try { quietWarnings(); } catch {}
  if (opts.fresh) forgetPlace(id);
  const started = Date.now();
  child = spawn(paths.mameBin, args(id, opts), {
    cwd: paths.mameData,
    stdio: ['ignore', 'ignore', 'pipe'],
    // NVIDIA queues up to two frames ahead by default; one is enough and
    // takes a frame of delay off every button press.
    env: { ...process.env, SDL_VIDEO_MINIMIZE_ON_FOCUS_LOSS: '0', ...(opts.lowLag ? { __GL_MaxFramesAllowed: '1' } : {}) },
  });
  let err = '';
  child.stderr.on('data', (b) => { err = (err + b).slice(-4000); });
  child.on('error', (e) => { err += String(e); });
  child.on('exit', (code, signal) => {
    child = null;
    // The CRT look needs MAME's bgfx renderer; if that won't start on this
    // graphics card, run the game without it rather than not at all.
    if (code && opts.crt && Date.now() - started < 8000 && /bgfx/i.test(err)) {
      return launch(id, onExit, { ...opts, crt: false, fresh: false });
    }
    onExit({ id, code, signal, seconds: (Date.now() - started) / 1000, error: code ? err.trim() : '' });
  });
  return true;
}

function stop() {
  if (child) child.kill('SIGTERM');
}

module.exports = { launch, stop, running: () => !!child, args, savedPlace, forgetPlace, setLevelling };
