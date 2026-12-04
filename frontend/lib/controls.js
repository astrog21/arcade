'use strict';
// One control map for the whole cabinet. The front end reads it to know which
// key is which button, and writeMameDefaults() turns the same map into MAME's
// default controls, so the two can never disagree.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const keys = require('./keys');
const paths = require('./paths');

// Ultimarc I-PAC factory layout (which is also MAME's own default layout).
const DEFAULTS = {
  p1: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
        b1: 'ControlLeft', b2: 'AltLeft', b3: 'Space', b4: 'ShiftLeft', start: 'Digit1', coin: 'Digit5' },
  p2: { up: 'KeyR', down: 'KeyF', left: 'KeyD', right: 'KeyG',
        b1: 'KeyA', b2: 'KeyS', b3: 'KeyQ', b4: 'KeyW', start: 'Digit2', coin: 'Digit6' },
};

// Order the mapping wizard asks for controls in.
const STEPS = [];
for (const p of ['p1', 'p2']) {
  for (const c of ['up', 'down', 'left', 'right', 'b1', 'b2', 'b3', 'b4', 'start', 'coin']) STEPS.push([p, c]);
}

const FILE = () => path.join(paths.state, 'controls.json');

function load() {
  const saved = store.read(FILE(), null);
  return { mapping: merge(saved && saved.mapping), configured: !!(saved && saved.configured) };
}

function merge(m) {
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  if (m) for (const p of ['p1', 'p2']) Object.assign(out[p], m[p] || {});
  return out;
}

function save(mapping) {
  const m = merge(mapping);
  store.write(FILE(), { configured: true, mapping: m, savedAt: new Date().toISOString() });
  writeMameDefaults(m);
  return m;
}

function seq(...codes) {
  return codes.filter(Boolean).map(keys.mameName).filter(Boolean).join(' OR ');
}

// MAME's ctrlr/default.cfg: every port set explicitly so stale MAME defaults
// (e.g. P2 on R/F/D/G when the panel says otherwise) can't leak through.
function mameDefaultCfg(m) {
  const ports = [];
  const add = (type, s) => s && ports.push(`      <port type="${type}">\n        <newseq type="standard">${s}</newseq>\n      </port>`);
  for (const [p, n] of [['p1', 1], ['p2', 2]]) {
    const c = m[p];
    add(`P${n}_JOYSTICK_UP`, seq(c.up)); add(`P${n}_JOYSTICK_DOWN`, seq(c.down));
    add(`P${n}_JOYSTICK_LEFT`, seq(c.left)); add(`P${n}_JOYSTICK_RIGHT`, seq(c.right));
    // Twin-stick games (Robotron, Smash TV): one player uses both sticks, so
    // each player's "right stick" is the other player's joystick.
    const o = m[p === 'p1' ? 'p2' : 'p1'];
    add(`P${n}_JOYSTICKLEFT_UP`, seq(c.up)); add(`P${n}_JOYSTICKLEFT_DOWN`, seq(c.down));
    add(`P${n}_JOYSTICKLEFT_LEFT`, seq(c.left)); add(`P${n}_JOYSTICKLEFT_RIGHT`, seq(c.right));
    add(`P${n}_JOYSTICKRIGHT_UP`, seq(o.up)); add(`P${n}_JOYSTICKRIGHT_DOWN`, seq(o.down));
    add(`P${n}_JOYSTICKRIGHT_LEFT`, seq(o.left)); add(`P${n}_JOYSTICKRIGHT_RIGHT`, seq(o.right));
    for (let b = 1; b <= 4; b++) add(`P${n}_BUTTON${b}`, seq(c['b' + b]));
    add(`START${n}`, seq(c.start)); add(`COIN${n}`, seq(c.coin));
  }
  // Menus inside MAME follow the panel too.
  add('UI_UP', seq(m.p1.up, 'ArrowUp')); add('UI_DOWN', seq(m.p1.down, 'ArrowDown'));
  add('UI_LEFT', seq(m.p1.left, 'ArrowLeft')); add('UI_RIGHT', seq(m.p1.right, 'ArrowRight'));
  add('UI_SELECT', seq(m.p1.b1, 'Enter'));
  // Exit: Esc on a keyboard, or both Start buttons held together (the front end
  // also watches for a 2-second hold, which is the one the help text mentions).
  const both = [keys.mameName(m.p1.start), keys.mameName(m.p2.start)].filter(Boolean).join(' ');
  add('UI_CANCEL', ['KEYCODE_ESC', both].filter(Boolean).join(' OR '));
  // Pause: P1 Start + P1 button 4.
  add('UI_PAUSE', [keys.mameName(m.p1.start), keys.mameName(m.p1.b4)].filter(Boolean).join(' ') + ' OR KEYCODE_P');
  return `<?xml version="1.0"?>
<!-- Written by the arcade front end from the panel mapping. Edit controls in the front end, not here. -->
<mameconfig version="10">
  <system name="default">
    <input>
${ports.join('\n')}
    </input>
  </system>
</mameconfig>
`;
}

function writeMameDefaults(m) {
  const dir = path.join(paths.mameData, 'ctrlr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'arcade.cfg'), mameDefaultCfg(m));
  // Per-game overrides MAME saved before the remap would shadow the new map:
  // strip their <input> sections, keep everything else (DIP switches etc.).
  const cfgDir = path.join(paths.mameData, 'cfg');
  if (fs.existsSync(cfgDir)) {
    for (const f of fs.readdirSync(cfgDir)) {
      if (!f.endsWith('.cfg')) continue;
      const p = path.join(cfgDir, f);
      const txt = fs.readFileSync(p, 'utf8');
      const stripped = txt.replace(/\s*<input>[\s\S]*?<\/input>/g, '');
      if (stripped !== txt) fs.writeFileSync(p, stripped);
    }
  }
}

module.exports = { DEFAULTS, STEPS, load, save, mameDefaultCfg, writeMameDefaults };
