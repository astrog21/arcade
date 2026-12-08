'use strict';
// The game list the front end shows: the curated database baked into the
// image (tools/build-gamedb.py), cut down to what is actually playable on
// this cabinet: ROMs present, and not failed by MAME's own ROM check.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const paths = require('./paths');

const STATE = {
  favourites: () => path.join(paths.state, 'favourites.json'),
  plays: () => path.join(paths.state, 'plays.json'),
  hidden: () => path.join(paths.state, 'hidden.json'),
  verify: () => path.join(paths.cache, 'verify.json'),
};

let db = null;
let games = [];
let favourites = new Set();
let hidden = new Set();   // games hidden from the cabinet's lists (Menu › Hide)
let plays = {};

function listDir(dir) {
  try { return new Set(fs.readdirSync(dir)); } catch { return new Set(); }
}

function mediaFor(dirSet, keys, ext) {
  for (const k of keys) if (dirSet.has(k + ext)) return k + ext;
  return null;
}

function load() {
  db = store.read(paths.gamedb, { games: [] });
  favourites = new Set(store.read(STATE.favourites(), []));
  hidden = new Set(store.read(STATE.hidden(), []));
  plays = store.read(STATE.plays(), {});
  const verify = store.read(STATE.verify(), { results: {} }).results || {};
  const roms = listDir(paths.roms);
  const snaps = listDir(paths.media.snap);
  const marquees = listDir(paths.media.marquee);
  const wheels = listDir(paths.media.wheel);

  games = [];
  for (const g of db.games) {
    // Merged set: a clone's ROMs live in its parent's zip.
    if (!roms.has(g.zip + '.zip')) continue;
    if (verify[g.id] === 'bad') continue;
    const keys = g.media || [g.id];
    games.push({
      ...g,
      snap: mediaFor(snaps, keys, '.mp4'),
      marquee: mediaFor(marquees, keys, '.png'),
      wheel: mediaFor(wheels, keys, '.png'),
    });
  }
  games.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  return summary();
}

function summary() {
  return {
    total: games.length,
    inDatabase: db ? db.games.length : 0,
    mameVersion: db && db.mameVersion,
    built: db && db.built,
  };
}

// Games with a saved place (MAME's -autosave state), newest first.
function savedPlaces() {
  const out = {};
  const dir = path.join(paths.mameData, 'sta');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const n of names) {
    try { out[n] = fs.statSync(path.join(dir, n, 'auto.sta')).mtime.toISOString(); } catch {}
  }
  return out;
}

function list() {
  const saved = savedPlaces();
  return games.map((g) => ({
    ...g,
    saved: g.savestate ? saved[g.id] || null : null,
    favourite: favourites.has(g.id),
    hidden: hidden.has(g.id),
    plays: (plays[g.id] || {}).count || 0,
    lastPlayed: (plays[g.id] || {}).last || null,
  }));
}

function toggleFavourite(id) {
  if (favourites.has(id)) favourites.delete(id); else favourites.add(id);
  store.write(STATE.favourites(), [...favourites].sort());
  return favourites.has(id);
}

function recordPlay(id, seconds) {
  const p = plays[id] || { count: 0, seconds: 0 };
  p.count += 1;
  p.seconds = (p.seconds || 0) + Math.round(seconds);
  p.last = new Date().toISOString();
  plays[id] = p;
  store.write(STATE.plays(), plays);
}

function get(id) { return games.find((g) => g.id === id); }

function setHidden(id, on) {
  if (on) hidden.add(id); else hidden.delete(id);
  store.write(STATE.hidden(), [...hidden].sort());
  return hidden.has(id);
}

module.exports = { load, list, summary, toggleFavourite, setHidden, recordPlay, get };
