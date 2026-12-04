'use strict';
// Watches the panel directly (Linux /dev/input) so a held "both Start buttons"
// can close a game even while MAME has the screen and the keyboard focus.
// Needs the arcade user in the "input" group, which the image sets up.
const fs = require('fs');

const EV_KEY = 1;

function keyboards() {
  let out = [];
  try {
    const txt = fs.readFileSync('/proc/bus/input/devices', 'utf8');
    for (const block of txt.split('\n\n')) {
      const h = /H: Handlers=([^\n]*)/.exec(block);
      const ev = /B: EV=([0-9a-f]+)/.exec(block);
      if (!h || !ev) continue;
      // EV bitmask with EV_KEY and EV_REP set = keyboard-like (I-PAC included).
      const mask = parseInt(ev[1], 16);
      if (!(mask & (1 << EV_KEY)) || !(mask & (1 << 20))) continue;
      const m = /event(\d+)/.exec(h[1]);
      if (m) out.push('/dev/input/event' + m[1]);
    }
  } catch { /* not Linux */ }
  return out;
}

// onKey(linuxCode, down) for every key press/release on any keyboard.
function watch(onKey) {
  const streams = [];
  for (const dev of keyboards()) {
    try {
      const s = fs.createReadStream(dev, { highWaterMark: 24 * 16 });
      let buf = Buffer.alloc(0);
      s.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 24) {
          const type = buf.readUInt16LE(16), code = buf.readUInt16LE(18), value = buf.readInt32LE(20);
          if (type === EV_KEY && value !== 2) onKey(code, value === 1);
          buf = buf.subarray(24);
        }
      });
      s.on('error', () => {});
      streams.push(s);
    } catch { /* no permission: fall back to MAME's own exit combo */ }
  }
  return () => streams.forEach((s) => s.destroy());
}

module.exports = { watch, keyboards };
