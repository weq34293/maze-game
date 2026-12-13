// config.js — level table, palette and tuning constants for EMBERROOT.
// One job: every number the rest of the game reads, in one place.

export const VIEW = { w: 1280, h: 800 };
export const HUD_H = 66;
// v3: the side panel slimmed (306 -> 260) so the maze itself grows.
export const MAZE_BOX = { x: 14, y: 78, w: 982, h: 668 };
export const PANEL = { x: 1008, y: 78, w: 260, h: 702 };

export const LEVELS = [
  { name: 'Sprout Court',       cols: 15, rows: 11, gates: 2,  vines: 1, wraiths: 0, seeds: 2, blooms: 1, par: 75,  gatePeriod: 15, blurb: 'The hedges are young here. Learn their turning.' },
  { name: 'Thorn Rows',         cols: 17, rows: 13, gates: 3,  vines: 2, wraiths: 1, seeds: 2, blooms: 1, par: 105, gatePeriod: 14, blurb: 'Thorn vines choke the shortcuts. Embers open them.' },
  { name: 'The Turning Hedges', cols: 19, rows: 13, gates: 5,  vines: 3, wraiths: 1, seeds: 3, blooms: 2, par: 135, gatePeriod: 12, blurb: 'Every hedge turns on the same breath. Plan for it.' },
  { name: 'Wraith Hollow',      cols: 21, rows: 15, gates: 6,  vines: 4, wraiths: 2, seeds: 3, blooms: 2, par: 165, gatePeriod: 11, blurb: 'Two wraiths hunt the dark. A flare stops them cold.' },
  { name: 'Ember Deep',         cols: 23, rows: 17, gates: 8,  vines: 5, wraiths: 2, seeds: 3, blooms: 2, par: 195, gatePeriod: 10, blurb: 'Deep roots, quick hedges, long way home.' },
  { name: 'Heart of the Root',  cols: 25, rows: 19, gates: 10, vines: 6, wraiths: 3, seeds: 4, blooms: 2, par: 245, gatePeriod: 9,  blurb: 'The maze itself is awake. Carry the light out.' },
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
  emberTrailLifeSec: 4,     // dash leaves a burning trail this long
  emberTrailStunSec: 2.5,   // a wraith that steps in it is stunned
  exitHintSec: 5,           // flare wind-leaves point to the exit this long
  // NEW in v3: moon-bloom switch — stand on the flower, press Q, and every
  // brass gate in the maze turns at once (manual reroute, then it recharges).
  moonBloomCooldownSec: 6,
  // NEW in v3: combo chain — seed / burn / trail-stun / flare-stun / bloom
  // inside the window raise the multiplier; points land in the score.
  comboWindowSec: 6,
  comboPoints: { seed: 100, burn: 150, trailStun: 200, flareStun: 150, bloom: 100 },
  // NEW in v4: firefly swarm. Every combo event wakes more fireflies; they
  // orbit the keeper as a living halo, and a guide stream of them drifts
  // along the true route toward the next sun-seed (or the open EXIT).
  fireflyBase: 5,           // always a few around the lantern (v4.1: denser halo)
  fireflyPerCombo: 6,       // extra fireflies per combo multiplier step
  fireflyMax: 28,
  fireflyGuideSec: 7,       // how long the guide stream flows after an event
  fireflyGuideDots: 18,     // glowing dots strung along the route
};

export const PALETTE = {
  // v4 garden at golden dusk: warm flagstones where the keeper has walked,
  // cool dusky lilac where the maze still sleeps, deep layered shrub hedges
  // with sunlit crowns. Warm-vs-cool carries explored state; depth comes
  // from hedge shadow, stone joints and a soft vignette, not from darkness.
  night: '#241736', night2: '#46254e',
  soil: '#e8d9b0', soilLit: '#f6e3ba', soilSeen: '#eec987',
  soilCold: '#948db4', soilCold2: '#857ea9',
  hedge: '#175c31', hedgeHi: '#2e9e57', hedgeEdge: '#8fe3a8', hedgeShadow: '#0d3319',
  hedgeMid: '#1f7a3f', moss: '#7fae5a', firefly: '#ffe97a',
  brass: '#b97e1e', brassHi: '#ffd166',
  thorn: '#c2185b', thornHi: '#ff5c8a',
  gold: '#ffb703', ember: '#fb8500', flare: '#219ebc',
  wraith: '#7b2cbf', keeper: '#e4572e',
  ink: '#fff7e6', dim: '#d8c9e8', panel: '#33204d', panelEdge: '#7b5ea7',
  parchment: '#f7ead0',
};

export const fmtTime = (s) => {
  s = Math.max(0, Math.floor(s));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
