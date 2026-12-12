// config.js — level table, palette and tuning constants for EMBERROOT.
// One job: every number the rest of the game reads, in one place.

export const VIEW = { w: 1280, h: 800 };
export const HUD_H = 66;
export const MAZE_BOX = { x: 22, y: 84, w: 902, h: 652 };
export const PANEL = { x: 942, y: 84, w: 316, h: 692 };

export const LEVELS = [
  { name: 'Sprout Court',       cols: 15, rows: 11, gates: 2,  vines: 1, wraiths: 0, seeds: 2, par: 75,  gatePeriod: 15, blurb: 'The hedges are young here. Learn their turning.' },
  { name: 'Thorn Rows',         cols: 17, rows: 13, gates: 3,  vines: 2, wraiths: 1, seeds: 2, par: 105, gatePeriod: 14, blurb: 'Thorn vines choke the shortcuts. Embers open them.' },
  { name: 'The Turning Hedges', cols: 19, rows: 13, gates: 5,  vines: 3, wraiths: 1, seeds: 3, par: 135, gatePeriod: 12, blurb: 'Every hedge turns on the same breath. Plan for it.' },
  { name: 'Wraith Hollow',      cols: 21, rows: 15, gates: 6,  vines: 4, wraiths: 2, seeds: 3, par: 165, gatePeriod: 11, blurb: 'Two wraiths hunt the dark. A flare stops them cold.' },
  { name: 'Ember Deep',         cols: 23, rows: 17, gates: 8,  vines: 5, wraiths: 2, seeds: 3, par: 195, gatePeriod: 10, blurb: 'Deep roots, quick hedges, long way home.' },
  { name: 'Heart of the Root',  cols: 25, rows: 19, gates: 10, vines: 6, wraiths: 3, seeds: 4, par: 245, gatePeriod: 9,  blurb: 'The maze itself is awake. Carry the light out.' },
];

export const TUNING = {
  playerSpeed: 4.35,        // cells per second
  dashSpeed: 7.4,
  playerRadius: 0.30,       // in cells
  wraithSpeed: 2.55,
  wraithChaseSpeed: 3.15,
  wraithSense: 7,           // BFS distance at which a wraith starts hunting
  catchPenaltySec: 8,       // wrong turns cost time, visibly
  hearts: 3,
  startEmbers: 1,
  startFlares: 2,
  lightRadius: 3.6,         // cells of warm light around the keeper
  exploreRadius: 2,         // cells marked explored around the keeper
  flareRadius: 4.2,
  flareStunSec: 4,
};

export const PALETTE = {
  night: '#07131a', night2: '#0b1e28',
  soil: '#2a2118', soilLit: '#4a3823', soilSeen: '#382b1c',
  hedge: '#1d4d33', hedgeHi: '#2f7a4c', hedgeEdge: '#57b877',
  brass: '#c9973f', brassHi: '#f2c96b',
  thorn: '#a02c4e', thornHi: '#e0527a',
  gold: '#ffc94d', ember: '#ff8a3d', flare: '#7fd4ff',
  wraith: '#9a7bff', keeper: '#2ec4b6',
  ink: '#eaf6f0', dim: '#9db8ad', panel: '#0e2430', panelEdge: '#1f4256',
  parchment: '#16282f',
};

export const fmtTime = (s) => {
  s = Math.max(0, Math.floor(s));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
