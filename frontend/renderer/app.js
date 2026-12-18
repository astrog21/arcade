'use strict';
/* Arcade front end — renderer. Vanilla JS on purpose: no framework between a
   joystick press and the screen. */
const api = window.arcade;
const $ = (id) => document.getElementById(id);
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3 1.7-1.8 3.1-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"/></svg>';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = {
  all: [], view: [], idx: 0, coll: 'all', mapping: null, settings: null, screen: 'browser',
  busy: false, controlsConfigured: false, steps: [],
};

/* ---------- button glyphs: player 1's four blue buttons, the Nth lit ---------- */
function glyphs(root) {
  for (const el of (root || document).querySelectorAll('.bg[data-b]')) {
    if (el.childElementCount) continue;
    const n = Number(el.dataset.b);
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Button ${n}`);
    el.innerHTML = [1, 2, 3, 4].map((i) => `<i class="${i === n ? 'on' : ''}"></i>`).join('');
  }
}

/* ---------- stage scaling ---------- */
function fit() {
  const s = Math.min(innerWidth / 1280, innerHeight / 720);
  $('stage').style.transform = `scale(${s}) translate(-50%, -50%)`;
}
addEventListener('resize', fit);

/* ---------- collections ---------- */
const letterOf = (g) => { const c = (g.sortKey || g.title)[0].toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; };
const byTitle = (a, b) => a.sortKey.localeCompare(b.sortKey);

// Every collection, in the order the flippers step through them. `group`
// is the row it sits in on the Collections screen.
function collections() {
  const out = [
    { id: 'all', group: 'Your games', name: 'All games', games: S.all },
    { id: 'fav', group: 'Your games', name: 'Favourites', games: S.all.filter((g) => g.favourite) },
    { id: 'recent', group: 'Your games', name: 'Recently played', games: S.all.filter((g) => g.lastPlayed).sort((a, b) => b.lastPlayed.localeCompare(a.lastPlayed)).slice(0, 60), ordered: true },
    { id: 'most', group: 'Your games', name: 'Most played', games: S.all.filter((g) => g.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 60), ordered: true },
    ...(S.search ? [{ id: 'search', group: 'Your games', name: `Search: ${S.search.q}`, games: S.search.games, ordered: true }] : []),
    { id: 'continue', group: 'Your games', name: 'Continue playing', games: S.all.filter((g) => g.saved).sort((a, b) => b.saved.localeCompare(a.saved)), ordered: true },
    { id: 'classics', group: 'Picks', name: 'Classics', games: S.all.filter((g) => (g.rating || 0) >= 80) },
    { id: 'two', group: 'Picks', name: '2 players at once', games: S.all.filter((g) => g.players >= 2) },
    { id: 'easy', group: 'Picks', name: 'Pick up and play', games: S.all.filter((g) => (g.buttons || 0) <= 2 && (g.rating || 0) >= 60) },
  ];
  const hiddenGames = (S.every || []).filter((g) => g.hidden);
  if (hiddenGames.length) out.push({ id: 'hidden', group: 'Your games', name: 'Hidden games', games: hiddenGames });
  const genres = new Map();
  for (const g of S.all) if (g.genre) { const k = g.genre.split(' / ')[0]; (genres.get(k) || genres.set(k, []).get(k)).push(g); }
  [...genres.entries()].filter(([, v]) => v.length >= 8).sort((a, b) => b[1].length - a[1].length)
    .forEach(([k, v]) => out.push({ id: 'genre:' + k, group: 'Genres', name: k, games: v }));
  for (const [from, label] of [[1970, '1970s'], [1980, '1980s'], [1990, '1990s'], [2000, '2000s +']]) {
    const v = S.all.filter((g) => { const y = parseInt(g.year, 10); return y >= from && (from === 2000 || y < from + 10); });
    if (v.length) out.push({ id: 'decade:' + from, group: 'Decades', name: label, games: v });
  }
  return out;
}
// What the flippers cycle through: everything that has games in it.
const cyclable = () => collections().filter((c) => c.id === 'all' || c.id === S.coll || c.games.length);
function stepCollection(dir) {
  const list = cyclable();
  const i = Math.max(0, list.findIndex((c) => c.id === S.coll));
  const next = list[(i + dir + list.length) % list.length];
  setCollection(next.id, (S.view[S.idx] || {}).id);
}

function setCollection(id, keepGameId) {
  const c = collections().find((x) => x.id === id) || collections()[0];
  S.coll = c.id;
  S.collName = c.name;
  S.ordered = !!c.ordered;
  S.view = c.games;
  const at = keepGameId ? S.view.findIndex((g) => g.id === keepGameId) : -1;
  S.idx = at >= 0 ? at : 0;
  drawChips(); drawRail(); drawList(); drawDetail();
}

/* ---------- browser ---------- */
const ROWS = 11, MID = 5;
let rowEls = [];

function buildList() {
  const list = $('list');
  list.innerHTML = '';
  rowEls = [];
  for (let i = 0; i < ROWS; i++) {
    const r = document.createElement('div');
    r.className = 'row';
    r.innerHTML = '<div class="stack"><div class="t"></div><div class="sub"></div></div><div class="r"><span class="h"></span><span class="y"></span></div>';
    list.appendChild(r);
    rowEls.push(r);
  }
}

function drawList() {
  for (let i = 0; i < ROWS; i++) {
    const r = rowEls[i];
    const n = S.view.length;
    const j = S.idx + i - MID;
    const g = n > ROWS ? S.view[((j % n) + n) % n] : S.view[j];
    if (!g) { r.className = 'row blank'; continue; }
    const d = Math.abs(i - MID);
    r.className = 'row' + (d === 0 ? ' sel' : '');
    r.style.opacity = d === 0 ? 1 : Math.max(0.32, 1 - d * 0.11);
    r.querySelector('.t').textContent = g.title;
    r.querySelector('.sub').textContent = [g.maker, g.year].filter(Boolean).join(' · ');
    r.querySelector('.h').innerHTML = g.favourite ? HEART : '';
    r.querySelector('.y').textContent = g.year || '';
  }
  const g = S.view[S.idx];
  if (g && !S.ordered) highlightRail(letterOf(g));
  $('empty').classList.toggle('hidden', S.view.length > 0);
  $('browser').classList.toggle('is-empty', !S.view.length);
  if (!S.view.length) {
    $('empty').innerHTML = S.coll === 'fav'
      ? 'No favourites yet.<br>Press <span class="bg" data-b="2"></span> (button 2) on any game to add it.'
      : S.all.length ? 'Nothing in this collection yet.' : 'No games found yet.<br>The cabinet copies games from the NAS on its own — press the yellow <span class="yb">PAUSE</span> button for the Menu and sync status.';
    glyphs($('empty'));
  }
}

function drawChips() {
  const list = cyclable();
  const track = $('chips');
  track.innerHTML = list.map((c) => `<div class="chip${c.id === S.coll ? ' on' : ''}">${esc(c.name)}${c.id === S.coll ? ` <i>${c.games.length.toLocaleString()}</i>` : ''}</div>`).join('');
  // Slide the strip so the current pill sits in the middle (or as far left as it can).
  requestAnimationFrame(() => {
    const on = track.querySelector('.on'); if (!on) return;
    const vw = track.parentElement.clientWidth;
    const max = Math.max(0, track.scrollWidth - vw);
    const x = Math.min(max, Math.max(0, on.offsetLeft + on.offsetWidth / 2 - vw / 2));
    track.style.transform = `translateX(${-x}px)`;
    track.parentElement.classList.toggle('more-l', x > 2);
    track.parentElement.classList.toggle('more-r', x < max - 2);
  });
}

function drawRail() {
  const has = new Set(S.view.map(letterOf));
  $('rail').innerHTML = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `<span data-l="${c}" class="${has.has(c) ? 'has' : ''}">${c}</span>`).join('');
  $('rail').style.visibility = S.ordered ? 'hidden' : 'visible';
}
let railOn = null;
function highlightRail(l) {
  if (railOn === l) return;
  const rail = $('rail');
  const prev = rail.querySelector('.on'); if (prev) prev.classList.remove('on');
  const el = rail.querySelector(`[data-l="${l}"]`); if (el) el.classList.add('on');
  railOn = l;
}

let snapTimer = null, marqueeT = null;
function drawDetail() {
  const g = S.view[S.idx];
  const video = $('snap'), box = $('snapbox');
  clearTimeout(snapTimer);
  video.pause(); box.classList.remove('playing', 'waiting');
  if (!g) { $('title').textContent = ''; return; }
  // Only the visible list may drive the video and the marquee screen: a
  // background refresh (new games arriving) must not start sound behind
  // attract mode, a game or the menu.
  const onScreen = () => S.screen === 'browser' && !S.busy;
  clearTimeout(marqueeT);
  if (onScreen()) marqueeT = setTimeout(() => { if (onScreen()) api.marquee({ file: g.marquee, title: g.title }); }, 150);
  $('title').textContent = g.title;
  $('title').classList.toggle('long', g.title.length > 22);
  $('maker').textContent = [g.maker, g.year].filter(Boolean).join(' · ');
  $('genre').textContent = g.genre ? g.genre.replace(' / ', ' · ') : '—';
  $('players').textContent = g.playersText || (g.players > 1 ? `1–${g.players}` : '1');
  $('ctrl').textContent = g.controlsText || '';
  $('played').textContent = g.plays ? `${g.plays} time${g.plays === 1 ? '' : 's'}` : 'Not yet';
  $('favline').classList.toggle('on', !!g.favourite);
  $('variants').textContent = g.hiddenVariants ? `${g.hiddenVariants} other version${g.hiddenVariants === 1 ? '' : 's'} hidden · showing ${g.versionLabel ? 'the ' + String(g.versionLabel).replace(/^the\s+/i, '').replace(/\s+version$/i, '') + ' version' : 'the best version'}` : '';
  const mq = $('marquee'), img = mq.querySelector('img');
  mq.querySelector('.ph').textContent = g.title;
  if (g.marquee) { img.src = 'media://marquee/' + encodeURIComponent(g.marquee); mq.classList.add('has'); }
  else { img.removeAttribute('src'); mq.classList.remove('has'); }
  if (g.snap) {
    box.classList.add('waiting');
    // Only start video once the selection settles, so fast scrolling stays fast.
    snapTimer = setTimeout(() => {
      if (!onScreen()) return;
      video.src = 'media://snap/' + encodeURIComponent(g.snap);
      video.muted = false;
      video.volume = (S.settings.snapVolume || 70) / 100;
      video.play().catch(() => {});
    }, 400);
  } else video.removeAttribute('src');
}
$('snap').addEventListener('playing', () => $('snapbox').classList.add('playing'));
$('snap').addEventListener('error', () => $('snapbox').classList.remove('waiting', 'playing'));

function move(delta) {
  if (!S.view.length) return;
  const n = S.view.length;
  S.idx = ((S.idx + delta) % n + n) % n;
  drawList(); drawDetail();
}

function jumpLetter(dir) {
  if (!S.view.length) return;
  if (S.ordered) return move(dir * 10);
  const cur = letterOf(S.view[S.idx]);
  const n = S.view.length;
  let i = S.idx;
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    if (letterOf(S.view[i]) !== cur) break;
  }
  if (dir < 0) { const l = letterOf(S.view[i]); while (i > 0 && letterOf(S.view[i - 1]) === l) i--; }
  S.idx = i;
  drawList(); drawDetail();
}

/* ---------- letter wheel (hold ◀▶) ---------- */
let wheelLetters = [], wheelPos = 0, wheelTimer = null;
function openWheel(dir) {
  wheelLetters = [...new Set(S.view.map(letterOf))];
  if (wheelLetters.length < 2) return;
  wheelPos = Math.max(0, wheelLetters.indexOf(letterOf(S.view[S.idx])));
  $('letters').classList.add('active');
  spinWheel(dir);
  wheelTimer = setInterval(() => spinWheel(dir), 170);
}
function spinWheel(dir) {
  wheelPos = (wheelPos + dir + wheelLetters.length) % wheelLetters.length;
  const sizes = [40, 56, 76, 104, 190, 104, 76, 56, 40], op = [0.18, 0.3, 0.45, 0.65, 1, 0.65, 0.45, 0.3, 0.18];
  let html = '';
  for (let k = -4; k <= 4; k++) {
    const L = wheelLetters[(wheelPos + k + wheelLetters.length * 9) % wheelLetters.length];
    html += `<span style="font-size:${sizes[k + 4]}px;opacity:${op[k + 4]};color:${k ? 'var(--text)' : 'var(--accent-hi)'}">${L}</span>`;
  }
  $('wheel').innerHTML = html;
  const L = wheelLetters[wheelPos];
  const games = S.view.filter((g) => letterOf(g) === L);
  $('lj-count').textContent = `${games.length} game${games.length === 1 ? '' : 's'} starting with ${L === '#' ? 'a number' : L}`;
  $('lj-peek').innerHTML = games.slice(0, 8).map((g) => `<span>${esc(g.title)}</span>`).join('');
}
function closeWheel() {
  clearInterval(wheelTimer); wheelTimer = null;
  if (!$('letters').classList.contains('active')) return false;
  $('letters').classList.remove('active');
  const L = wheelLetters[wheelPos];
  const i = S.view.findIndex((g) => letterOf(g) === L);
  if (i >= 0) { S.idx = i; drawList(); drawDetail(); }
  return true;
}

/* ---------- toast ---------- */
let toastT = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- playing ---------- */
/* ---------- controls screen before a game ---------- */
let howto = null;   // { g, timer } while it's showing
function drawHowto(g) {
  const L = g.labels || [];
  const n = Math.max(0, Math.min(4, g.uses ?? g.buttons ?? 0));
  const named = L.some(Boolean);
  const two = (g.players || 1) >= 2;
  const btn = (p, i) => {
    const used = i < n;
    const label = used ? (L[i] || `Button ${i + 1}`) : '';
    return `<div class="ht-b ${p}${used ? ' on' : ''}"><div class="dot">${i + 1}</div><span>${esc(label)}</span></div>`;
  };
  const side = (p, title) => `<div class="ht-side ${p}"><div class="ht-who">${title}</div>
      <div class="ht-cluster"><div class="ht-stick ${p}"><i></i><span>${esc(g.controlsText ? g.controlsText.split(' · ')[0] : 'Joystick')}</span></div>
      <div class="ht-btns">${[0, 1, 2, 3].map((i) => btn(p, i)).join('')}</div></div></div>`;
  const y = (t, d) => `<div class="ht-y"><div class="dot"></div><b>${t}</b><span>${d}</span></div>`;
  if (g.twin) return drawTwinHowto(g, btn, y, n);
  $('htTitle').textContent = g.title;
  $('htMeta').textContent = [g.maker, g.year, two ? '1–2 players' : '1 player'].filter(Boolean).join(' · ');
  $('htPanel').innerHTML = `
    <div class="ht-yrow">${y('BACK', 'Leave the game')}${y('P1 COIN', 'Credit')}${y('P1 START', 'Start')}${two ? y('P2 COIN', 'Credit') + y('P2 START', 'Join in') : ''}${y('PAUSE', 'Pause')}</div>
    <div class="ht-sides">${side('p1', 'PLAYER 1')}${two ? side('p2', 'PLAYER 2') : ''}</div>`;
  $('htNote').textContent = n === 0 ? 'Joystick only — no buttons in this game.'
    : named ? 'Coin, then Start. Player 2 joins with their own coin and Start.'
    : "This game doesn't name its buttons, so they're shown by number.";
  if (!two) $('htNote').textContent = $('htNote').textContent.replace(' Player 2 joins with their own coin and Start.', '');
  howtoFooter(g);
}
// A saved place: offer to carry on (no countdown, so nobody loses it by waiting).
function howtoFooter(g) {
  const when = g.saved ? agoText(g.saved) : '';
  $('htGo').innerHTML = g.saved
    ? `<span class="ht-choice"><span class="bg" data-b="1"></span> New game</span><span class="ht-choice on"><span class="bg" data-b="2"></span> Continue where you left off <i>${esc(when)}</i></span><span class="yb">BACK</span>`
    : '<span class="bg" data-b="1"></span> start now · <span class="yb">BACK</span> cancel';
  glyphs($('htGo'));
  $('howto').classList.toggle('saved', !!g.saved);
}
// Twin-stick games (Robotron, Smash TV, Battle Zone): one player stands in
// the middle and uses both joysticks, the blue one in the left hand and the
// red one in the right (controls.js maps MAME's right stick to the red one).
function drawTwinHowto(g, btn, y, n) {
  const [a, b] = g.sticks || ['Left stick', 'Right stick'];
  const stick = (p, hand, colour, job, buttons) => `<div class="ht-side ${p} twin"><div class="ht-who">${hand} · ${colour} JOYSTICK</div>
      <div class="ht-cluster"><div class="ht-stick big ${p}"><i></i><span>${esc(job)}</span></div>
      ${buttons ? `<div class="ht-btns">${[0, 1, 2, 3].map((i) => btn('p1', i)).join('')}</div>` : ''}</div></div>`;
  $('htTitle').textContent = g.title;
  $('htMeta').textContent = [g.maker, g.year, '1 player · both joysticks'].filter(Boolean).join(' · ');
  $('htPanel').innerHTML = `
    <div class="ht-yrow">${y('BACK', 'Leave the game')}${y('P1 COIN', 'Credit')}${y('P1 START', 'Start')}${y('PAUSE', 'Pause')}</div>
    <div class="ht-sides twin">${stick('p1', 'LEFT HAND', 'BLUE', a, n > 0)}<div class="ht-plus">+</div>${stick('p2', 'RIGHT HAND', 'RED', b, false)}</div>`;
  $('htNote').textContent = 'One player uses both joysticks: stand in the middle of the panel.'
    + ((g.players || 1) >= 2 ? " Two players can't play this one together here, since each would need two joysticks." : '');
  howtoFooter(g);
}
function agoText(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
function showHowto(g) {
  const secs = S.settings.controlsCardSeconds ?? 5;
  if (!secs && !g.saved) return launch(g);
  drawHowto(g);
  const bar = $('htBar');
  bar.style.transition = 'none'; bar.style.width = '0%';
  $('howto').classList.add('active');
  shownAt = performance.now();
  if (g.saved) { howto = { g, timer: null }; return; }
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = `width ${secs}s linear`; bar.style.width = '100%'; }));
  howto = { g, timer: setTimeout(() => howtoGo(), secs * 1000) };
}
// fresh: start the game from the beginning (forgetting any saved place).
function howtoGo(resume) {
  if (!howto) return;
  const { g, timer } = howto; clearTimeout(timer); howto = null;
  $('howto').classList.remove('active');
  launch(g, { fresh: !!g.saved && !resume });
}
function howtoCancel() {
  if (!howto) return;
  clearTimeout(howto.timer); howto = null;
  $('howto').classList.remove('active');
  S.busy = false; resetIdle();
}

async function play(g) {
  if (!g || S.busy) return;
  S.busy = true;
  stopAttract(true);
  $('snap').pause();
  showHowto(g);
}
async function launch(g, how = {}) {
  $('launchTitle').textContent = g.title;
  $('launching').classList.add('active');
  const ok = await api.play(g.id, how);
  if (!ok) { $('launching').classList.remove('active'); S.busy = false; }
}
api.on('game-ended', async ({ id, ok, error }) => {
  $('launching').classList.remove('active');
  S.busy = false;
  await refreshGames(id);
  if (!ok) toast("That game didn't start — it may need a ROM the NAS doesn't have.");
  if (error) console.warn(error);
  resetIdle();
});

// Hidden games (Menu › Hide) stay out of every list except "Hidden games".
function setGames(list) { S.every = list; S.all = list.filter((g) => !g.hidden); }
async function refreshGames(keepId) {
  setGames(await api.games());
  setCollection(S.coll, keepId || (S.view[S.idx] || {}).id);
}

async function hideGame(g, on) {
  closeAdmin();
  await api.hide(g.id, on);
  const i = S.idx;
  await refreshGames();
  // Stay at the same place in the list (the next game slides up).
  if (on && S.view.length) { S.idx = Math.min(i, S.view.length - 1); drawList(); drawDetail(); }
  toast(on ? `Hidden ${g.title} — "Hidden games" in collections brings it back` : `${g.title} is back in the list`);
}

async function toggleFav() {
  const g = S.view[S.idx]; if (!g) return;
  const on = await api.toggleFavourite(g.id);
  g.favourite = on;
  const ga = S.all.find((x) => x.id === g.id); if (ga) ga.favourite = on;
  toast(on ? `Added ${g.title} to favourites` : `Removed ${g.title} from favourites`);
  if (S.coll === 'fav') setCollection('fav', g.id); else { drawChips(); drawList(); drawDetail(); }
}

function randomGame() {
  if (!S.view.length) return;
  S.idx = Math.floor(Math.random() * S.view.length);
  drawList(); drawDetail();
}

/* ---------- collections screen: rows of cards, joystick moves in 2D ---------- */
let colRows = [], colR = 0, colC = 0;
function openCollections() {
  const groups = new Map();
  for (const c of collections()) (groups.get(c.group) || groups.set(c.group, []).get(c.group)).push(c);
  colRows = [...groups.entries()].map(([name, items]) => ({ name, items }));
  colR = 0; colC = 0;
  colRows.forEach((r, ri) => r.items.forEach((c, ci) => { if (c.id === S.coll) { colR = ri; colC = ci; } }));
  $('cvRows').innerHTML = colRows.map((r, ri) => `<div class="cv-row" data-r="${ri}"><div class="cv-label">${esc(r.name)}</div>
    <div class="cv-view"><div class="cv-track">${r.items.map((c, ci) => card(c, ri, ci)).join('')}</div></div></div>`).join('');
  show('collections'); drawCollections();
}
function card(c, ri, ci) {
  // Up to four logos from the best-rated games in it that have art.
  const pics = c.games.filter((g) => g.wheel || g.marquee).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 4)
    .map((g) => g.wheel ? `<img src="media://wheel/${encodeURIComponent(g.wheel)}" alt="">` : `<img class="mq" src="media://marquee/${encodeURIComponent(g.marquee)}" alt="">`);
  const n = c.games.length;
  return `<div class="cv-card" data-r="${ri}" data-c="${ci}"><div class="cv-art n${pics.length}">${pics.join('') || `<b>${esc(c.name)}</b>`}</div>
    <div class="cv-nm">${esc(c.name)}</div><div class="cv-ct">${n ? `${n.toLocaleString()} game${n === 1 ? '' : 's'}` : 'Nothing yet'}</div></div>`;
}
function drawCollections() {
  for (const el of document.querySelectorAll('.cv-card')) el.classList.toggle('on', +el.dataset.r === colR && +el.dataset.c === colC);
  for (const el of document.querySelectorAll('.cv-row')) el.classList.toggle('on', +el.dataset.r === colR);
  // Keep the chosen card in view: rows slide sideways, the page slides up.
  const row = document.querySelector(`.cv-row[data-r="${colR}"]`);
  const track = row.querySelector('.cv-track'), on = row.querySelector('.cv-card.on');
  const vw = track.parentElement.clientWidth, max = Math.max(0, track.scrollWidth - vw);
  track.style.transform = `translateX(${-Math.min(max, Math.max(0, on.offsetLeft - 40))}px)`;
  const rows = $('cvRows'), vh = rows.parentElement.clientHeight;
  const y = Math.min(Math.max(0, rows.scrollHeight - vh), Math.max(0, row.offsetTop - 10));
  rows.style.transform = `translateY(${-y}px)`;
  const c = colRows[colR].items[colC];
  $('cvNow').textContent = c.name;
}
function colKey(a) {
  if (a === 'up' || a === 'down') {
    colR = (colR + (a === 'up' ? -1 : 1) + colRows.length) % colRows.length;
    colC = Math.min(colC, colRows[colR].items.length - 1);
  } else if (a === 'left' || a === 'right' || a === 'flipL' || a === 'flipR') {
    const n = colRows[colR].items.length, d = a === 'left' || a === 'flipL' ? -1 : 1;
    colC = (colC + d + n) % n;
  } else return false;
  drawCollections(); return true;
}
function openChosenCollection() { show('browser'); setCollection(colRows[colR].items[colC].id, (S.view[S.idx] || {}).id); }

/* ---------- guest lock: hold Pause for the menu ---------- */
let menuHold = null;
function startMenuHold(code) {
  if (menuHold) return;
  const bar = $('holdBar');
  $('hold').classList.add('active');
  bar.style.transition = 'none'; bar.style.width = '0%';
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = 'width 3s linear'; bar.style.width = '100%'; }));
  menuHold = { code, t: setTimeout(() => { endMenuHold(); openAdmin(); }, 3000) };
}
function endMenuHold() {
  if (!menuHold) return;
  clearTimeout(menuHold.t); clearTimeout(menuHold.letGo); menuHold = null;
  $('hold').classList.remove('active');
}
// Let go: stop, unless the press comes straight back (a bouncing switch).
function menuHoldKeyUp(code) {
  if (!menuHold || menuHold.code !== code) return;
  clearTimeout(menuHold.letGo);
  menuHold.letGo = setTimeout(() => { if (!down.has(code)) endMenuHold(); }, 150);
}

/* ---------- search (keyboard) ---------- */
let searchPrev = null;
function openSearch() {
  if (S.screen !== 'browser') show('browser');
  searchPrev = { coll: S.coll === 'search' ? 'all' : S.coll, id: (S.view[S.idx] || {}).id };
  $('search').classList.add('active');
  $('srInput').value = S.search ? S.search.q : '';
  $('srInput').focus();
  runSearch();
}
const norm = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
function runSearch() {
  const q = norm($('srInput').value);
  if (!q) { S.search = null; $('srCount').textContent = 'Type part of a name, a maker or a year'; setCollection(searchPrev.coll, searchPrev.id); return; }
  const words = q.split(' ');
  const hits = S.all.map((g) => {
    const t = norm(g.title), hay = `${t} ${norm(g.maker)} ${g.year || ''}`;
    if (!words.every((w) => hay.includes(w))) return null;
    return { g, rank: t.startsWith(q) ? 0 : t.includes(q) ? 1 : 2 };
  }).filter(Boolean).sort((a, b) => a.rank - b.rank || a.g.title.localeCompare(b.g.title)).map((x) => x.g);
  S.search = { q: $('srInput').value.trim(), games: hits };
  $('srCount').textContent = hits.length ? `${hits.length} game${hits.length === 1 ? '' : 's'} · Enter or Button 1 to choose · Esc to cancel` : 'No games match';
  setCollection('search');
}
function closeSearch(keep) {
  $('search').classList.remove('active');
  $('srInput').blur();
  if (!keep || !S.search || !S.search.games.length) { S.search = null; setCollection(searchPrev.coll, searchPrev.id); }
}
function searchKey(e) {
  const act = actionFor(e.code);
  if (e.code === 'Escape') { e.preventDefault(); return closeSearch(false); }
  if (e.code === 'Enter' || (act && act.a === 'b1' && e.code !== 'Space')) { e.preventDefault(); return closeSearch(true); }
  if (e.code === 'ArrowUp' || e.code === 'ArrowDown') { e.preventDefault(); move(e.code === 'ArrowUp' ? -1 : 1); return; }
}

/* ---------- button test: find a worn switch or loose wire ---------- */
// Each control lights while held, with how long the encoder reported it.
// Two presses a few milliseconds apart = the switch is bouncing; a tap that
// never lights = the press isn't reaching the encoder (switch or wiring).
let bt = null;
function openButtonTest() {
  closeAdmin();
  bt = { downAt: {}, upAt: {}, counts: {}, log: [], exitT: null };
  drawPlayers($('btPanel'));
  $('btLog').innerHTML = '<div class="bt-empty">Press any control.</div>';
  show('btest');
}
function btName(act, code) {
  if (!act) return `Unmapped key ${code}`;
  if (act.p === 'sys') return { back: 'Back', pause: 'Pause', flipL: 'Left flipper', flipR: 'Right flipper' }[act.a];
  if (act.a === 'start' || act.a === 'coin') return `P${act.p[1]} ${act.a === 'start' ? 'Start' : 'Coin'}`;
  return `P${act.p[1]} ${/^b\d$/.test(act.a) ? 'button ' + act.a[1] : 'joystick ' + act.a}`;
}
function btLine(html, cls) {
  bt.log.unshift(`<div class="${cls || ''}">${html}</div>`);
  bt.log = bt.log.slice(0, 9);
  $('btLog').innerHTML = bt.log.join('');
}
function btKey(e, isDown) {
  const t = performance.now();
  const act = actionFor(e.code);
  const key = act ? `${act.p}.${act.a}` : e.code;
  const el = document.querySelector(`#btPanel [data-k="${key}"]`);
  if (isDown) {
    if (e.repeat) return;
    const gap = bt.upAt[key] != null ? t - bt.upAt[key] : Infinity;
    bt.downAt[key] = t;
    bt.counts[key] = (bt.counts[key] || 0) + 1;
    if (el) el.classList.add('done', 'now');
    if (gap < 40) btLine(`<b>${esc(btName(act, e.code))}</b> bounced — pressed again ${Math.round(gap)} ms after letting go`, 'bad');
    // Leave: hold Pause for 2 seconds (or Esc / F10 on a keyboard).
    if ((act && act.a === 'pause') || e.code === 'F10') { clearTimeout(bt.exitT); bt.exitT = setTimeout(closeButtonTest, 2000); }
    if (e.code === 'Escape' && !(act && act.a === 'back')) closeButtonTest();
  } else {
    if (el) el.classList.remove('now');
    if ((act && act.a === 'pause') || e.code === 'F10') clearTimeout(bt.exitT);
    if (bt.downAt[key] == null) return;
    const held = t - bt.downAt[key];
    bt.upAt[key] = t;
    btLine(`<b>${esc(btName(act, e.code))}</b> · held ${Math.round(held)} ms · ${bt.counts[key]} press${bt.counts[key] === 1 ? '' : 'es'}`, held < 15 ? 'bad' : '');
  }
}
function closeButtonTest() { clearTimeout(bt && bt.exitT); bt = null; show('browser'); }

/* ---------- screens ---------- */
function show(name) {
  api.activity(name);
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === name);
  S.screen = name;
  if (name !== 'browser') { $('snap').pause(); }
  else drawDetail();
}

/* ---------- attract mode ---------- */
let idleT = null, attractSwap = null, attractStart = 0, attractFade = null, attractGame = null;
function resetIdle() {
  api.activity('input');
  clearTimeout(idleT);
  idleT = setTimeout(startAttract, (S.settings.attractAfterMinutes || 3) * 60000);
}
function startAttract() {
  if (S.busy || S.screen !== 'browser' || $('admin').classList.contains('active')) return resetIdle();
  const pool = S.all.filter((g) => g.snap);
  if (!pool.length) return;
  show('attract');
  attractStart = Date.now();
  nextAttract(pool);
  attractSwap = setInterval(() => nextAttract(pool), (S.settings.attractSwapSeconds || 20) * 1000);
  attractFade = setInterval(attractVolume, 250);
}
function nextAttract(pool) {
  attractGame = pool[Math.floor(Math.random() * pool.length)];
  const v = $('attractVideo');
  v.src = 'media://snap/' + encodeURIComponent(attractGame.snap);
  v.loop = true;
  attractVolume();
  v.play().catch(() => {});
  $('atTitle').textContent = attractGame.title;
  api.marquee({ file: attractGame.marquee, title: attractGame.title });
  $('atMeta').textContent = [attractGame.maker, attractGame.year, attractGame.players > 1 ? `1–${attractGame.players} players` : '1 player'].filter(Boolean).join(' · ');
}
// Sound for the first N seconds of attract mode (fading over the last 3), then silence.
function attractVolume() {
  const v = $('attractVideo');
  const left = (S.settings.attractSoundSeconds || 30) - (Date.now() - attractStart) / 1000;
  const vol = Math.max(0, Math.min(1, left / 3)) * ((S.settings.snapVolume || 70) / 100);
  v.muted = vol <= 0; v.volume = vol;
  $('atSound').innerHTML = vol > 0
    ? 'Sound goes off in ' + Math.ceil(left) + ' s'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m23 9-6 6M17 9l6 6"/></svg>Sound off · comes back when someone plays';
}
function stopAttract(silent) {
  if (S.screen !== 'attract') return null;
  clearInterval(attractSwap); clearInterval(attractFade);
  const v = $('attractVideo'); v.pause(); v.removeAttribute('src'); v.load();
  const g = attractGame;
  if (!silent) { show('browser'); if (g) setCollection('all', g.id); }
  return g;
}

/* ---------- control mapping wizard ---------- */
let mapState = null;
const LABEL = { up: 'joystick up', down: 'joystick down', left: 'joystick left', right: 'joystick right', b1: 'button 1', b2: 'button 2', b3: 'button 3', b4: 'button 4', start: 'Start', coin: 'Coin',
  back: 'Back / exit', pause: 'Pause', flipL: 'Left flipper', flipR: 'Right flipper' };
function stepName(p, c) {
  if (p === 'sys') return `the yellow ${LABEL[c]} button`.replace('yellow Left flipper button', 'left flipper (side of the cabinet)').replace('yellow Right flipper button', 'right flipper (side of the cabinet)');
  if (c === 'start' || c === 'coin') return `the yellow Player ${p[1]} ${LABEL[c]} button`;
  return `Player ${p[1]} ${p === 'p1' ? '(blue)' : '(red)'} · ${LABEL[c]}`;
}
// The panel drawn the way it's built: yellow row on top, flippers on the sides.
function drawPlayers(target) {
  const stick = (p) => `<div class="stick ${p}">${['up', 'down', 'left', 'right'].map((c) => `<i data-k="${p}.${c}" data-c="${c}">${{ up: '▲', down: '▼', left: '◀', right: '▶' }[c]}</i>`).join('')}</div>`;
  const btns = (p) => `<div class="brow">${[1, 2, 3, 4].map((b) => `<div class="btn ${p}" data-k="${p}.b${b}">${b}</div>`).join('')}</div>`;
  const y = (k, t) => `<div class="yb-wrap"><div class="ybtn" data-k="${k}"></div><span>${t}</span></div>`;
  (target || $('panel')).innerHTML = `
    <div class="flipper" data-k="sys.flipL">FLIPPER</div>
    <div class="cp">
      <div class="yrow">${y('sys.back', 'BACK')}<div class="ymid">${y('p1.coin', 'P1 COIN')}${y('p1.start', 'P1 START')}${y('p2.coin', 'P2 COIN')}${y('p2.start', 'P2 START')}</div>${y('sys.pause', 'PAUSE')}</div>
      <div class="prow"><div class="pl">${stick('p1')}${btns('p1')}</div><div class="pl">${stick('p2')}${btns('p2')}</div></div>
    </div>
    <div class="flipper" data-k="sys.flipR">FLIPPER</div>`;
}
function openMapping() {
  closeAdmin();
  drawPlayers();
  mapState = { step: 0, mapping: { p1: {}, p2: {}, sys: {} }, used: new Map(), downAt: 0, downCode: null };
  show('mapping'); drawMapping();
}
function drawMapping() {
  const steps = S.steps;
  const [p, c] = steps[mapState.step];
  $('mapPrompt').textContent = `Press ${stepName(p, c)}`;
  $('mapStep').textContent = `Step ${mapState.step + 1} of ${steps.length}`;
  for (const el of document.querySelectorAll('[data-k]')) {
    const [pp, cc] = el.dataset.k.split('.');
    el.classList.toggle('now', pp === p && cc === c);
    el.classList.toggle('done', !!mapState.mapping[pp][cc]);
    el.classList.toggle('skipped', mapState.mapping[pp][cc] === null);
  }
}
function mapKeyDown(e) {
  if (e.repeat) return;
  // A real keyboard's Esc backs out without saving (only once controls exist).
  // F10 on the keyboard leaves without saving. (Esc can't: the panel's Back
  // button usually sends Esc, and it has to be mappable.)
  if (e.code === 'F10' && S.controlsConfigured) { mapState = null; show('browser'); return; }
  mapState.downAt = Date.now(); mapState.downCode = e.code;
  clearTimeout(mapState.holdT);
  mapState.holdT = setTimeout(() => { mapState.skipNext = true; $('mapMsg').textContent = 'Let go to skip this control'; }, 3000);
}
async function mapKeyUp(e) {
  clearTimeout(mapState.holdT);
  if (e.code !== mapState.downCode) return;
  const [p, c] = S.steps[mapState.step];
  if (mapState.skipNext) {
    mapState.skipNext = false; mapState.mapping[p][c] = null; $('mapMsg').textContent = '';
  } else {
    const prev = mapState.used.get(e.code);
    if (prev) { $('mapMsg').textContent = `That one is already ${prev}. Try another.`; return; }
    mapState.mapping[p][c] = e.code;
    mapState.used.set(e.code, stepName(p, c));
    $('mapMsg').textContent = '';
  }
  mapState.step++;
  if (mapState.step >= S.steps.length) return finishMapping();
  drawMapping();
}
async function finishMapping() {
  const m = { p1: {}, p2: {}, sys: {} };
  for (const p of ['p1', 'p2', 'sys']) for (const [k, v] of Object.entries(mapState.mapping[p])) if (v) m[p][k] = v;
  S.mapping = await api.saveControls(m);
  S.controlsConfigured = true;
  mapState = null;
  show('browser');
  toast('Controls saved for the menus and for every game');
}

/* ---------- menu ---------- */
let adminIdx = 0, adminItems = [], confirmAt = null, confirmCount = 0, adminPage = 'main';
function toggle(key, label) {
  const flip = () => setLocal({ [key]: !S.settings[key] });
  return { id: key, label, val: () => (S.settings[key] ? 'On' : 'Off'), adjust: flip, run: () => { flip(); drawAdmin(); } };
}
async function openAdmin(page = 'main') {
  closeWheel();
  shownAt = performance.now();
  $('snap').pause();   // nothing to decode behind the menu
  // Open straight away; volume and sound outputs fill in when the sound
  // system answers.
  if (S.volume == null) S.volume = 80;
  S.sinks = S.sinks || [];
  api.volume().then((v) => { if (v != null) { S.volume = v; drawAdmin(); } });
  api.action('sinks').then((s) => { if (s) { S.sinks = s; drawAdmin(); } });
  adminPage = page;
  $('adminTitle').textContent = page === 'settings' ? 'MENU › SETTINGS' : 'MENU';
  const g = S.screen === 'browser' ? S.view[S.idx] : null;
  const short = (t) => (t.length > 26 ? t.slice(0, 25) + '…' : t);
  const main = [
    ...(g ? [g.hidden
      ? { id: 'unhide', label: `Show “${short(g.title)}” again`, run: () => hideGame(g, false) }
      : { id: 'hide', label: `Hide “${short(g.title)}”`, confirm: true, run: () => hideGame(g, true) }] : []),
    { id: 'volume', label: 'Volume', val: () => `${S.volume}%`, adjust: (d) => { const v = Math.max(0, Math.min(100, S.volume + d * 5)); S.volume = v; saveLater(() => api.volume(v)); } },
    { id: 'search', label: 'Search (keyboard: / or F3)', run: () => { closeAdmin(); openSearch(); } },
    { id: 'controls', label: 'Set up controls', run: openMapping },
    { id: 'btest', label: 'Test buttons', run: openButtonTest },
    { id: 'sync', label: 'Copy new games from the NAS now', run: async () => { await api.action('sync'); toast('Sync started — new games appear as they arrive'); } },
    { id: 'update', label: 'Check for updates now', run: async () => { await api.action('update'); toast('Checking for updates in the background'); } },
    { id: 'backup', label: 'Back up scores & settings now', run: async () => { await api.action('backup'); toast('Backing up to the NAS…'); } },
    { id: 'settingsPage', label: 'Settings', run: () => openAdmin('settings') },
    { id: 'reboot', label: 'Restart', confirm: true, run: () => powerScreen('Restarting…', 'reboot') },
    { id: 'poweroff', label: 'Shut down', confirm: true, run: () => powerScreen('Shutting down…', 'poweroff') },
    { id: 'close', label: 'Close menu', run: closeAdmin },
  ];
  const settings = [
    { id: 'output', label: 'Sound output', val: () => (S.sinks.find((x) => x.current) || { name: '—' }).name.slice(0, 34),
      adjust: async (d) => {
        if (S.sinks.length < 2) return;
        const i = Math.max(0, S.sinks.findIndex((x) => x.current));
        const next = S.sinks[(i + d + S.sinks.length) % S.sinks.length];
        S.sinks = S.sinks.map((x) => ({ ...x, current: x.id === next.id }));
        drawAdmin();
        saveLater(async () => { const r = await api.action('sink:' + next.id); if (r) { S.sinks = r; drawAdmin(); } });
      } },
    { id: 'snapVolume', label: 'Video snap volume', val: () => `${S.settings.snapVolume}%`, adjust: (d) => setLocal({ snapVolume: Math.max(0, Math.min(100, S.settings.snapVolume + d * 10)) }) },
    toggle('levelling', 'Even out game volume'),
    toggle('freeplay', 'Free play (Start adds a credit)'),
    toggle('lowLag', 'Low input lag'),
    toggle('bezels', 'Artwork around games (bezels)'),
    { id: 'crt', label: 'Picture style', val: () => (S.settings.crt ? 'CRT' : 'Sharp'), adjust: () => setLocal({ crt: !S.settings.crt }), run: () => { setLocal({ crt: !S.settings.crt }); drawAdmin(); } },
    { id: 'howto', label: 'Show game controls before playing', val: () => (S.settings.controlsCardSeconds ? `${S.settings.controlsCardSeconds} s` : 'Off'),
      adjust: (d) => { const v = [0, 3, 5, 8]; const i = Math.max(0, v.indexOf(S.settings.controlsCardSeconds ?? 5)); setLocal({ controlsCardSeconds: v[Math.max(0, Math.min(v.length - 1, i + d))] }); } },
    { id: 'attract', label: 'Attract mode after', val: () => `${S.settings.attractAfterMinutes} min`, adjust: (d) => setLocal({ attractAfterMinutes: Math.max(1, Math.min(30, S.settings.attractAfterMinutes + d)) }) },
    { id: 'autoOff', label: 'Switch off when left in attract mode', val: () => (S.settings.autoOffHours ? `after ${S.settings.autoOffHours} h` : 'Never'),
      adjust: (d) => { const v = [0, 1, 2, 4]; const i = Math.max(0, v.indexOf(S.settings.autoOffHours ?? 2)); setLocal({ autoOffHours: v[Math.max(0, Math.min(v.length - 1, i + d))] }); } },
    { id: 'menuHold', label: 'Guest lock (hold Pause 3 s for this menu)', val: () => (S.settings.menuHold ? 'On' : 'Off'), adjust: () => setLocal({ menuHold: !S.settings.menuHold }), run: () => { setLocal({ menuHold: !S.settings.menuHold }); drawAdmin(); } },
    { id: 'netsettings', label: 'Network & NAS settings', run: openSettings },
    { id: 'netcheck', label: 'Network check', run: openReport },
    { id: 'rescan', label: 'Reload game list', run: async () => { await api.action('rescan'); await refreshGames(); toast(`${S.all.length} games`); } },
    { id: 'restore', label: 'Restore scores & settings from the NAS', confirm: true,
      run: async () => {
        closeAdmin(); toast('Restoring from the NAS backup…');
        const r = await api.action('restore');
        if (r && r.ok) { toast('Restored — reloading'); setTimeout(() => location.reload(), 1500); }
        else toast('Restore failed: ' + ((r && r.message) || 'no answer'));
      } },
    { id: 'backToMenu', label: '‹ Back to the menu', run: () => openAdmin('main') },
  ];
  adminItems = page === 'settings' ? settings : main;
  adminIdx = 0; confirmAt = null;
  $('admin').classList.add('active');
  drawAdmin();
  // Booted from the USB stick with an internal drive present → offer to move
  // the cabinet onto it (this erases that drive, so it asks twice).
  api.action('install-targets').then((t) => {
    if (!t || !t.bootIsUsb || !t.targets.length || !$('admin').classList.contains('active') || adminPage !== 'main') return;
    const d = t.targets[0];
    // Keep the highlight (and any "press again") on the same item.
    const at = adminItems.length - 3;
    if (adminIdx >= at) adminIdx++;
    if (confirmAt != null && confirmAt >= at) confirmAt++;
    adminItems.splice(at, 0, {
      id: 'install', label: `Install onto ${d.model} (${d.sizeGB} GB) — erases it`, confirm: true, twice: true,
      run: async () => {
        closeAdmin();
        $('launchTitle').textContent = 'Installing…';
        $('launching').querySelector('.launch-sub').textContent = 'Keep the cabinet switched on.';
        $('launching').classList.add('active');
        S.busy = true;
        const ok = await api.action('install:' + d.path);
        $('launching').querySelector('.launch-sub').textContent = ok ? 'Done. Shut down, take out the USB stick, then switch on.' : 'Install failed — the USB stick still works as before.';
        setTimeout(() => { $('launching').classList.remove('active'); S.busy = false; }, ok ? 600000 : 8000);
      },
    });
    drawAdmin();
  });
  const st = await api.status();
  const ago = (iso) => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  $('adminStatus').innerHTML = [
    `Version ${esc(st.version)} · ${st.games.total.toLocaleString()} games playable (of ${st.games.inDatabase.toLocaleString()} curated for MAME ${esc(st.games.mameVersion || '')})`,
    `Network: ${esc(st.ips.join(', ') || 'not connected')}`,
    `Last NAS sync: ${st.sync ? `${ago(st.sync.finished)} — ${esc(st.sync.message || '')}` : 'never'}`,
    `Updates: ${st.update ? `${esc(st.update.message || '')} (${ago(st.update.checked)})` : 'not checked yet'}`,
    `Graphics: ${st.graphics === 'enabled' ? 'graphics card' : st.graphics ? `software (${esc(st.graphics)}) — slower` : '—'}`,
    `Backup: ${st.backup ? (st.backup.ok ? `${ago(st.backup.last)} — ${esc(st.backup.message || '')}` : esc(st.backup.message || '')) : 'not yet (runs after each game)'}`,
  ].join('<br>');
}
/* ---------- settings (USB keyboard + mouse on the cabinet) ---------- */
const PLAIN = ['WIFI_SSID', 'NAS_HOST', 'NAS_SHARE', 'NAS_USER', 'NAS_ROMS', 'NAS_BIOS', 'NAS_SNAPS', 'NAS_MARQUEES', 'NAS_WHEELS', 'NAS_ARTWORK', 'NAS_BACKUP', 'STORAGE'];
const SECRET = ['WIFI_PASSWORD', 'NAS_PASSWORD'];
let setOrig = {};
async function openSettings() {
  closeAdmin();
  show('settings');
  $('f_NAS_HOST').focus();
  $('setMsg').textContent = 'Loading…';
  const cur = await api.action('settings:get');
  if (!cur || cur.error) { $('setMsg').textContent = 'Could not read the settings: ' + ((cur && cur.error) || ''); return; }
  setOrig = cur;
  for (const k of PLAIN) $('f_' + k).value = cur[k] || (k === 'STORAGE' ? 'sync' : '');
  for (const k of SECRET) {
    $('f_' + k).value = '';
    $('f_' + k).placeholder = cur[k] && cur[k].set ? 'Saved — leave blank to keep it' : 'Not set';
  }
  const w = cur._wifi || {};
  $('wifiNow').textContent = w.connected ? `connected to ${w.connected} (signal ${w.signal}%)` : 'not connected';
  $('wifiNets').innerHTML = '';
  $('setMsg').textContent = '';
  $('f_NAS_HOST').focus();
}
async function scanWifi() {
  $('wifiNets').innerHTML = '<span class="set-note">Looking for networks…</span>';
  const nets = await api.action('settings:wifi');
  if (!Array.isArray(nets)) { $('wifiNets').innerHTML = '<span class="set-note">Could not scan for Wi-Fi.</span>'; return; }
  $('wifiNets').innerHTML = nets.slice(0, 12).map((n, i) => `<span class="net" data-i="${i}">${esc(n.ssid)} · ${n.signal}%${n.secure ? ' 🔒' : ''}</span>`).join('') || '<span class="set-note">No networks found.</span>';
  for (const el of $('wifiNets').querySelectorAll('.net')) {
    el.addEventListener('click', () => { $('f_WIFI_SSID').value = nets[el.dataset.i].ssid; $('f_WIFI_PASSWORD').focus(); });
  }
}
async function saveSettings() {
  const changes = {};
  for (const k of PLAIN) { const v = $('f_' + k).value.trim(); if (v !== (setOrig[k] || (k === 'STORAGE' ? 'sync' : ''))) changes[k] = v; }
  for (const k of SECRET) { const v = $('f_' + k).value; if (v) changes[k] = v; }
  if (!Object.keys(changes).length) { $('setMsg').textContent = 'Nothing changed.'; return; }
  $('setMsg').textContent = 'Saving…';
  const r = await api.saveSettings(changes);
  if (!r || r.error) { $('setMsg').textContent = 'Could not save: ' + ((r && r.error) || 'unknown error'); return; }
  $('setMsg').textContent = 'Saved. Connecting… the network check opens in 20 seconds.';
  setTimeout(() => { if (S.screen === 'settings') openReport(); }, 20000);
}
function leaveSettings() { document.activeElement && document.activeElement.blur(); show('browser'); }
$('scanBtn').addEventListener('click', scanWifi);
$('saveBtn').addEventListener('click', saveSettings);
$('checkBtn').addEventListener('click', () => openReport());
$('backBtn').addEventListener('click', leaveSettings);
$('setForm').addEventListener('submit', (e) => { e.preventDefault(); saveSettings(); });
addEventListener('mousemove', () => { if (S.screen === 'settings') resetIdle(); });

async function openReport() {
  closeAdmin();
  $('reportText').textContent = 'Checking the network, NAS and GitHub… (up to a minute)';
  $('report').classList.add('active');
  $('reportText').scrollTop = 0;
  const text = await api.action('netcheck');
  $('reportText').textContent = text + '\n\n(Also saved as arcade-diagnostics.txt on the ARCADE-CFG drive.)';
}
function drawAdmin() {
  $('adminItems').style.gridTemplateRows = `repeat(${Math.ceil(adminItems.length / 2)}, auto)`;
  $('adminItems').innerHTML = adminItems.map((it, i) =>
    `<div class="ai${i === adminIdx ? ' on' : ''}"><span>${esc(confirmAt === i ? (it.twice && confirmCount < 1 ? 'This erases that drive (Windows too). Press again…' : `Press again to ${it.label.split(' — ')[0].toLowerCase()}`) : it.label)}</span><span class="val">${it.val ? esc(it.val()) : (it.adjust ? '' : '›')}</span></div>`).join('');
}
// Restart / shut down: say so on screen straight away.
let powerWatch = null;
function powerMessage(title, sub) {
  closeAdmin();
  $('launchTitle').textContent = title;
  $('launching').querySelector('.launch-sub').textContent = sub;
  $('launching').classList.add('active');
  S.busy = true;
}
async function powerScreen(text, what) {
  const sub = what === 'reboot' ? 'Saving scores to the NAS, then starting again.' : 'Saving scores to the NAS, then switching off.';
  powerMessage(text, sub);
  const r = await api.action(what);
  // null: the command itself failed, so nothing is going to happen.
  if (r === null) {
    powerMessage(what === 'reboot' ? "Couldn't restart" : "Couldn't shut down", 'Hold the PC\'s power button for 5 seconds to switch off. Any control goes back to the list.');
    S.powerFailed = true;
    return r;
  }
  // Normally this screen is gone within half a minute. Still here after 90 s
  // means something is holding things up (the cabinet forces it after 2 min).
  clearTimeout(powerWatch);
  powerWatch = setTimeout(() => powerMessage(text, 'This is taking longer than it should. It will finish on its own within a minute; if not, hold the PC\'s power button for 5 seconds.'), 90000);
  return r;
}
// Switching off some other way (the PC's power button): main tells us.
api.on('shutting-down', () => { if (!$('launching').classList.contains('active') || !/^(Shutting|Restarting)/.test($('launchTitle').textContent)) powerMessage('Shutting down…', 'Saving scores to the NAS, then switching off.'); requestAnimationFrame(() => api.activity('shutting-down')); });
function closeAdmin() {
  $('admin').classList.remove('active'); confirmAt = null;
  if (S.screen === 'browser' && !S.busy && $('snap').src) $('snap').play().catch(() => {});
}
// Settings change on screen at once and are saved in the background, so the
// menu never waits on the system (which can be slow while games are copying).
let saveChain = Promise.resolve();
function saveLater(fn) { saveChain = saveChain.then(fn).catch(() => {}); }
function hints() { $('pauseHint').textContent = S.settings.menuHold ? 'HOLD PAUSE' : 'PAUSE'; }
function setLocal(patch) { S.settings = { ...S.settings, ...patch }; hints(); saveLater(async () => { S.settings = { ...S.settings, ...(await api.settings(patch)) }; }); }
async function adminKey(a) {
  const it = adminItems[adminIdx];
  const half = Math.ceil(adminItems.length / 2);
  if (a === 'up' || a === 'down') { adminIdx = (adminIdx + (a === 'up' ? -1 : 1) + adminItems.length) % adminItems.length; confirmAt = null; }
  else if ((a === 'left' || a === 'right') && !it.adjust) { const j = adminIdx + (a === 'left' ? -half : half); if (j >= 0 && j < adminItems.length) adminIdx = j; confirmAt = null; }
  else if ((a === 'left' || a === 'right') && it.adjust) it.adjust(a === 'left' ? -1 : 1);
  else if (a === 'b1' || a === 'start' || (confirmAt === adminIdx && ['b2', 'b3', 'b4'].includes(a))) {
    // Confirming accepts Start or any button, so one worn switch can't stop it.
    if (it.confirm && confirmAt !== adminIdx) { confirmAt = adminIdx; confirmCount = 0; }
    else if (it.twice && confirmCount < 1) confirmCount++;
    else if (it.run) return it.run();
  } else if (a === 'b3' || a === 'back') return adminPage === 'settings' ? openAdmin('main') : closeAdmin();
  drawAdmin();
}

/* ---------- input ---------- */
// Which logical control a key is, for either player.
function actionFor(code) {
  const m = S.mapping;
  for (const p of ['p1', 'p2', 'sys']) for (const [k, v] of Object.entries(m[p] || {})) if (v === code) return { p, a: k };
  if (code === 'Escape' || code === 'Backspace') return { p: 'sys', a: 'back' };
  if (code === 'F1' || code === 'Tab') return { p: 'sys', a: 'pause' };
  if (code === 'Enter') return { p: 'p1', a: 'b1' };
  return null;
}

const held = {};
let startHoldT = null, lrHoldT = null, menuOpenedByHold = false;

const down = new Set();
const BOUNCE_MS = 60;
const lastUp = {}, bounced = new Set();
// Screens that react to a press ignore presses in their first moments, so a
// double press can't open and close them in one go.
let shownAt = 0;
const justShown = () => performance.now() - shownAt < 350;
// The PC's power button also arrives as a key: it's never a control.
const SYSTEM_KEYS = new Set(['Power', 'Sleep', 'WakeUp']);
addEventListener('keydown', (e) => {
  if (SYSTEM_KEYS.has(e.code)) return e.preventDefault();
  // Search box open: letters type into it; Esc, Enter and the arrows are ours.
  if ($('search').classList.contains('active')) { resetIdle(); return searchKey(e); }
  // Keyboard: / or F3 (or Ctrl+F) searches from the game list.
  if ((e.key === '/' || e.code === 'F3' || (e.ctrlKey && e.code === 'KeyF')) && S.screen === 'browser' && !S.busy && !$('admin').classList.contains('active')) {
    e.preventDefault(); resetIdle(); stopAttract(false); return openSearch();
  }
  // Settings: a real keyboard types into the boxes; only Esc and Enter are ours.
  if (S.screen === 'settings' && !$('report').classList.contains('active')) {
    resetIdle();
    if (e.key === 'Escape') { e.preventDefault(); leaveSettings(); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); saveSettings(); }
    return;
  }
  e.preventDefault();
  down.add(e.code);
  resetIdle();
  if (S.screen === 'btest' && bt) return btKey(e, true);
  // Worn microswitches "bounce": one press arrives as two a few ms apart.
  // Ignore a press that comes back within 60 ms of the same key letting go,
  // and its release too.
  if (!e.repeat && performance.now() - (lastUp[e.code] || -1e9) < BOUNCE_MS) { bounced.add(e.code); return; }
  if (howto) {
    if (e.repeat) return;
    const k = (actionFor(e.code) || {}).a;
    if (justShown()) return;
    if (k === 'back') howtoCancel();
    else if (k === 'b1' || k === 'start') howtoGo(false);
    else if (k === 'b2' && howto.g.saved) howtoGo(true);
    return;
  }
  if (S.powerFailed && !e.repeat) { S.powerFailed = false; $('launching').classList.remove('active'); S.busy = false; resetIdle(); return; }
  if (S.busy) return;
  if (S.screen === 'mapping' && mapState) return mapKeyDown(e);
  const act = actionFor(e.code);
  const a = act && act.a;

  if (S.screen === 'attract') {
    if (e.repeat) return;
    const g = stopAttract(a === 'start');
    if (a === 'start' && g) { show('browser'); setCollection('all', g.id); play(g); }
    return;
  }
  if (!act) return;
  if ($('report').classList.contains('active')) {
    const t = $('reportText');
    if (a === 'up' || a === 'down') t.scrollTop += (a === 'up' ? -1 : 1) * 60;
    else if (!e.repeat && ['b1', 'b3', 'back', 'start'].includes(a)) $('report').classList.remove('active');
    return;
  }
  // Yellow PAUSE button: menu on/off (F1 or Tab on a keyboard).
  if (a === 'pause') {
    if (e.repeat) return;
    if ($('admin').classList.contains('active')) { if (!justShown()) closeAdmin(); return; }
    clearTimeout(startHoldT); startHoldT = null;
    if (S.screen === 'collections') show('browser');
    // Guest lock: on the panel the menu needs Pause held for 3 seconds, so a
    // party guest can't wander into Restart or the settings. The keyboard's
    // F1 / Tab still open it at once.
    if (S.settings.menuHold && e.code !== 'F1' && e.code !== 'Tab') return startMenuHold(e.code);
    return openAdmin();
  }
  // Yellow BACK button: close whatever is open.
  if (a === 'back') {
    if (e.repeat) return;
    if ($('admin').classList.contains('active')) return adminPage === 'settings' ? openAdmin('main') : closeAdmin();
    if (S.coll === 'search') S.search = null;
    if (closeWheel()) return;
    if (S.screen === 'collections') return show('browser');
    if (S.screen === 'browser' && S.coll !== 'all') return setCollection('all', (S.view[S.idx] || {}).id);
    return;
  }
  // Pinball flippers: previous / next collection (the pills along the top).
  if (a === 'flipL' || a === 'flipR') {
    if (S.screen === 'browser' && !$('admin').classList.contains('active')) { closeWheel(); stepCollection(a === 'flipL' ? -1 : 1); }
    else if (S.screen === 'collections') colKey(a);
    return;
  }
  if ($('admin').classList.contains('active')) { if (!e.repeat || a === 'up' || a === 'down') adminKey(a); return; }

  // Start buttons act on release, so pressing both for the menu never starts
  // a game first. Holding 1P Start for 2 s also opens the menu.
  if (a === 'start') {
    if (!e.repeat && !startHoldT) {
      menuOpenedByHold = false;
      startHoldT = setTimeout(() => {}, 60000);
    }
    return;
  }

  if (S.screen === 'collections') {
    if (colKey(a)) return;
    if (e.repeat) return;
    if (a === 'b1') openChosenCollection();
    else if (a === 'b3') show('browser');
    return;
  }

  // Browser.
  if (a === 'up' || a === 'down') {
    held.ud = e.repeat ? (held.ud || 0) + 1 : 0;
    const step = held.ud > 25 ? 4 : held.ud > 10 ? 2 : 1; // speeds up the longer it's held
    move((a === 'up' ? -1 : 1) * step);
  } else if (a === 'left' || a === 'right') {
    if (e.repeat) return;
    const dir = a === 'left' ? -1 : 1;
    jumpLetter(dir);
    if (!S.ordered) lrHoldT = setTimeout(() => openWheel(dir), 450);
  } else if (e.repeat) {
    return;
  } else if (a === 'b1' || a === 'start') play(S.view[S.idx]);
  else if (a === 'b2') toggleFav();
  else if (a === 'b3') openCollections();
  else if (a === 'b4') randomGame();
});

addEventListener('keyup', (e) => {
  if (SYSTEM_KEYS.has(e.code)) return;
  if (S.screen === 'settings') return;
  e.preventDefault();
  down.delete(e.code);
  if (S.screen === 'btest' && bt) return btKey(e, false);
  menuHoldKeyUp(e.code);
  if (bounced.delete(e.code)) return;
  lastUp[e.code] = performance.now();
  if (S.screen === 'mapping' && mapState) return mapKeyUp(e);
  const act = actionFor(e.code);
  if (!act) return;
  if (act.a === 'start' && startHoldT) {
    clearTimeout(startHoldT); startHoldT = null;
    if (menuOpenedByHold || S.busy || $('admin').classList.contains('active')) return;
    if (S.screen === 'browser') play(S.view[S.idx]);
    else if (S.screen === 'collections') openChosenCollection();
  }
  if (act.a === 'left' || act.a === 'right') { clearTimeout(lrHoldT); closeWheel(); }
  if (act.a === 'up' || act.a === 'down') held.ud = 0;
});

api.on('install-progress', (line) => { $('launching').querySelector('.launch-sub').textContent = line; });

api.on('library-changed', async () => {
  // New games from the NAS or a finished ROM check: refresh quietly, keeping
  // the selection. Never while a game is starting or running.
  if (S.busy) return;
  const keep = (S.view[S.idx] || {}).id;
  await refreshGames(keep);
});

$('srInput').addEventListener('input', () => { resetIdle(); runSearch(); });

/* ---------- boot ---------- */
(async function boot() {
  fit();
  glyphs();
  buildList();
  const init = await api.init();
  S.mapping = init.controls.mapping;
  S.controlsConfigured = init.controls.configured;
  S.steps = init.steps;
  S.settings = init.settings;
  setGames(await api.games());
  hints();
  setCollection('all');
  show('browser');
  resetIdle();
  api.ready();
  // First boot: ask for the controls once. Until then the I-PAC's factory
  // layout is assumed, so the cabinet is usable straight away.
  if (!S.controlsConfigured && !init.dev) setTimeout(openMapping, 800);
})();
