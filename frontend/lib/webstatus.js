'use strict';
// A small status page on the home network: http://<cabinet>:8080
// Shows what the menu's status lines show (version, games, NAS sync, updates,
// backups, graphics, what the cabinet is doing) and offers the menu's
// housekeeping buttons: check for updates, copy new games, back up, restart,
// shut down. Only answers addresses on the local network.
const http = require('http');
const { execFile } = require('child_process');

const PORT = Number(process.env.ARCADE_WEB_PORT || 8080);

function local(addr) {
  const a = String(addr || '').replace(/^::ffff:/, '');
  return a === '127.0.0.1' || a === '::1' || /^10\./.test(a) || /^192\.168\./.test(a) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(a) || /^169\.254\./.test(a) || /^f[cd]/i.test(a) || /^fe80:/i.test(a);
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Arcade cabinet</title>
<style>
  :root { --bg:#0A0C12; --card:#131722; --line:#232838; --text:#E8EAF2; --text2:#AEB4C6; --text3:#8C93A8; --accent:#006BAC; --hi:#4FA6E0; --bad:#FF7A6E; --ok:#7FE0A8; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.45 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 28px 18px 40px; }
  h1 { font-size: 24px; margin: 0 0 4px; letter-spacing: 2px; }
  .sub { color: var(--text3); margin-bottom: 22px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; margin-bottom: 14px; }
  .row { display: flex; justify-content: space-between; gap: 16px; padding: 7px 0; border-top: 1px solid var(--line); }
  .row:first-child { border-top: 0; }
  .row b { color: var(--text2); font-weight: 600; min-width: 120px; }
  .row span { text-align: right; }
  .bad { color: var(--bad); } .ok { color: var(--ok); }
  .btns { display: flex; flex-wrap: wrap; gap: 10px; }
  button { font: inherit; font-weight: 600; padding: 10px 16px; border-radius: 10px; border: 1px solid var(--line); background: #1A1F2E; color: var(--text); cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.danger { color: var(--bad); }
  button:disabled { opacity: .5; cursor: default; }
  a { color: var(--hi); }
  #msg { color: var(--hi); min-height: 22px; margin-top: 10px; }
</style></head><body><main>
<h1>ARCADE</h1><div class="sub" id="now">Loading…</div>
<div class="card" id="status"></div>
<div class="card"><div class="btns">
  <button class="primary" data-a="update">Check for updates</button>
  <button data-a="sync">Copy new games from the NAS</button>
  <button data-a="backup">Back up scores &amp; settings</button>
  <button data-a="reboot" data-confirm="Restart the cabinet now?">Restart</button>
  <button class="danger" data-a="poweroff" data-confirm="Shut the cabinet down? You'll need to switch it back on at the cabinet.">Shut down</button>
</div><div id="msg"></div></div>
<div class="sub">System log: <a href="/log">last time it was on</a> · <a href="/log?now">since it was switched on</a></div>
<script>
const ago = (iso) => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SCREENS = { browser: 'Showing the game list', attract: 'Attract mode (nobody playing)', playing: 'Someone is playing', menu: 'Menu open', launching: 'Starting a game', mapping: 'Setting up controls', btest: 'Testing buttons', settings: 'Network settings open', collections: 'Choosing a collection' };
async function load() {
  try {
    const s = await (await fetch('/api/status')).json();
    document.getElementById('now').textContent = (SCREENS[s.screen] || s.screen || '') + ' · up ' + s.uptimeHours + ' h';
    const rows = [
      ['Version', esc(s.version) + (s.update && s.update.pending && s.update.pending !== s.version ? ' <span class="ok">→ ' + esc(s.update.pending) + ' on next restart</span>' : '')],
      ['Games', s.games ? esc(s.games.total.toLocaleString()) + ' playable of ' + esc(s.games.inDatabase.toLocaleString()) + ' (MAME ' + esc(s.games.mameVersion) + ')' + (s.hidden ? ' · ' + s.hidden + ' hidden' : '') : '—'],
      ['Network', esc((s.ips || []).join(', ') || 'not connected')],
      ['NAS sync', s.sync ? '<span class="' + (s.sync.ok === false ? 'bad' : '') + '">' + esc(s.sync.message) + '</span> · ' + ago(s.sync.finished) : 'not yet'],
      ['Updates', s.update ? '<span class="' + (/fail|couldn|error/i.test(s.update.message || '') ? 'bad' : '') + '">' + esc(s.update.message) + '</span> · ' + ago(s.update.checked) : 'not checked yet'],
      ['Backup', s.backup ? '<span class="' + (s.backup.ok ? '' : 'bad') + '">' + esc(s.backup.message) + '</span> · ' + ago(s.backup.ok ? s.backup.last : s.backup.checked) : 'not yet'],
      ['Graphics', s.graphics === 'enabled' ? 'graphics card' : '<span class="bad">' + esc(s.graphics || '—') + '</span>'],
    ];
    document.getElementById('status').innerHTML = rows.map(([k, v]) => '<div class="row"><b>' + k + '</b><span>' + v + '</span></div>').join('');
  } catch { document.getElementById('now').textContent = "Can't reach the cabinet."; }
}
for (const b of document.querySelectorAll('button[data-a]')) {
  b.onclick = async () => {
    if (b.dataset.confirm && !confirm(b.dataset.confirm)) return;
    b.disabled = true;
    const r = await fetch('/api/action/' + b.dataset.a, { method: 'POST' }).then((x) => x.json()).catch(() => ({ message: 'No answer' }));
    document.getElementById('msg').textContent = r.message || 'Done';
    b.disabled = false; setTimeout(load, 1500);
  };
}
load(); setInterval(load, 10000);
</script></main></body></html>`;

function start({ library, system, mame, screen, graphics }) {
  const actions = {
    update: () => { system.updateNow(); return 'Checking for updates…'; },
    sync: () => { system.syncNow(); return 'Copying new games from the NAS…'; },
    backup: () => { system.backupNow(); return 'Backing up to the NAS…'; },
    reboot: () => { if (mame.running()) return 'Someone is playing — try again when the game ends.'; setTimeout(() => system.power('reboot'), 500); return 'Restarting (about 20 seconds)…'; },
    poweroff: () => { if (mame.running()) return 'Someone is playing — try again when the game ends.'; setTimeout(() => system.power('off'), 500); return 'Shutting down…'; },
  };
  const server = http.createServer((req, res) => {
    if (!local(req.socket.remoteAddress)) { res.writeHead(403); return res.end(); }
    const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) return send(200, 'text/html; charset=utf-8', PAGE);
    if (req.method === 'GET' && req.url === '/api/status') {
      const st = system.status(library);
      st.screen = mame.running() ? 'playing' : screen();
      st.graphics = graphics();
      try { st.hidden = library.list().filter((g) => g.hidden).length; } catch {}
      return send(200, 'application/json', JSON.stringify(st));
    }
    // The system log, to see what held up a shutdown: /log is the last time
    // the cabinet was on (up to and including switching off), /log?now this time.
    if (req.method === 'GET' && /^\/log(\?now)?$/.test(req.url)) {
      const boot = req.url.endsWith('?now') ? '0' : '-1';
      return execFile('journalctl', ['-b', boot, '-n', '600', '--no-pager', '-o', 'short-precise'], { timeout: 15000, maxBuffer: 8 << 20 }, (err, out, errOut) =>
        send(200, 'text/plain; charset=utf-8', String(out || '').trim() || `No log for that start yet. ${String(errOut || (err && err.message) || '').trim()}`));
    }
    const m = req.method === 'POST' && /^\/api\/action\/(\w+)$/.exec(req.url);
    if (m && actions[m[1]]) return send(200, 'application/json', JSON.stringify({ message: actions[m[1]]() }));
    send(404, 'text/plain', 'Not found');
  });
  server.on('error', () => {});   // port taken (e.g. a second copy in development): no page, nothing else affected
  server.listen(PORT);
  return server;
}

module.exports = { start };
