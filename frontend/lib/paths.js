'use strict';
// Where everything lives. On the cabinet the data partition is mounted at
// /data and the read-only system at /opt. ARCADE_DATA / ARCADE_SYSTEM override
// them for development.
const path = require('path');

const DATA = process.env.ARCADE_DATA || '/data';
const SYSTEM = process.env.ARCADE_SYSTEM || '/opt/arcade';

module.exports = {
  DATA,
  SYSTEM,
  roms: path.join(DATA, 'roms'),
  media: {
    snap: path.join(DATA, 'media', 'snap'),
    marquee: path.join(DATA, 'media', 'marquee'),
    wheel: path.join(DATA, 'media', 'wheel'),
    artwork: path.join(DATA, 'media', 'artwork'),
  },
  state: path.join(DATA, 'state'),
  cache: path.join(DATA, 'cache'),
  mameData: path.join(DATA, 'mame'),
  gamedb: process.env.ARCADE_GAMEDB || path.join(SYSTEM, 'gamedb.json'),
  mameBin: process.env.ARCADE_MAME || '/opt/mame/mame',
  mameHome: process.env.ARCADE_MAME_HOME || '/opt/mame',
  plugins: process.env.ARCADE_PLUGINS || '/opt/arcade/plugins',  // our own MAME plugins (free play)
  version: path.join(SYSTEM, 'VERSION'),
  // Written by arcade-sync / arcade-update; read for the status screen.
  syncStatus: path.join(DATA, 'state', 'sync-status.json'),
  updateStatus: path.join(DATA, 'state', 'update-status.json'),
};
