// render.js — all drawing: the hedge maze, keeper, wraiths, HUD, minimap
// and screens. One job: make the state readable at a glance, exit first.

import { VIEW, MAZE_BOX, PANEL, PALETTE as C, LEVELS, TUNING, fmtTime } from './config.js';
import { parseEdge } from './maze.js';
import { hash2 } from './rng.js';

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = '"Segoe UI", system-ui, -apple-system, sans-serif';

export function mazeTransform(world) {
  const { cols, rows } = world.maze;
  const cell = Math.floor(Math.min(MAZE_BOX.w / cols, MAZE_BOX.h / rows));
  return {
    cell,
    ox: MAZE_BOX.x + Math.floor((MAZE_BOX.w - cell * cols) / 2),
    oy: MAZE_BOX.y + Math.floor((MAZE_BOX.h - cell * rows) / 2),
  };
}

export function cellFromPoint(world, px, py) {
  const t = mazeTransform(world);
  return { x: (px - t.ox) / t.cell, y: (py - t.oy) / t.cell, inside: px >= t.ox && py >= t.oy && px <= t.ox + t.cell * world.maze.cols && py <= t.oy + t.cell * world.maze.rows };
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function text(ctx, str, x, y, { font = `600 15px ${SANS}`, color = C.ink, align = 'left', alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
  ctx.restore();
}
function glowDot(ctx, x, y, r, color, alpha = 0.5) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}

export function render(ctx, world, input) {
  world.buttons = [];
  const t = world.time;
  // Night backdrop with drifting fireflies.
  const bg = ctx.createLinearGradient(0, 0, 0, VIEW.h);
  bg.addColorStop(0, C.night2); bg.addColorStop(1, C.night);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  for (let i = 0; i < 46; i++) {
    const fx = hash2(i, 7) * VIEW.w + Math.sin(t * 0.4 + i) * 14;
    const fy = hash2(i, 13) * VIEW.h + Math.cos(t * 0.3 + i * 1.7) * 10;
    glowDot(ctx, fx, fy, 7, '#ffe9a3', 0.10 + 0.08 * Math.sin(t * 1.6 + i * 2.3));
  }

  ctx.save();
  if (world.shake > 0) {
    ctx.translate((Math.random() - 0.5) * world.shake * 9, (Math.random() - 0.5) * world.shake * 9);
  }
  drawMaze(ctx, world);
  ctx.restore();

  drawHud(ctx, world);
  drawPanel(ctx, world, input);

  if (world.flash > 0) {
    ctx.fillStyle = `rgba(154,123,255,${world.flash * 0.28})`;
    ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  }
  if (world.toast && t < world.toast.until && world.screen === 'playing') drawToast(ctx, world);
  if (world.screen === 'playing' && world.intro > 0) drawIntro(ctx, world);
  if (world.screen === 'title') drawTitle(ctx, world, input);
  if (world.screen === 'paused') drawPaused(ctx, world, input);
  if (world.screen === 'complete' || world.screen === 'victory') drawComplete(ctx, world, input);
  if (world.screen === 'gameover') drawGameOver(ctx, world, input);

  // Mouse aim reticle over the maze: click = flare there.
  if (world.screen === 'playing' && input) {
    const { x, y } = input.mouse;
    if (cellFromPoint(world, x, y).inside) {
      ctx.save();
      ctx.strokeStyle = 'rgba(127,212,255,0.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, y, 11 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 16, y); ctx.lineTo(x - 6, y); ctx.moveTo(x + 6, y); ctx.lineTo(x + 16, y);
      ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 6); ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 16);
      ctx.stroke(); ctx.restore();
    }
  }
}

// ---------------------------------------------------------------- maze ----
function drawMaze(ctx, world) {
  const m = world.maze;
  const { ox, oy, cell } = mazeTransform(world);
  const X = (cx) => ox + cx * cell;
  const Y = (cy) => oy + cy * cell;
  const t = world.time;

  // Frame and soil. Explored ground is warm; unexplored is cold and dim, so
  // the map visibly fills in as the keeper walks.
  rr(ctx, ox - 10, oy - 10, cell * m.cols + 20, cell * m.rows + 20, 16);
  ctx.fillStyle = '#0a1a22'; ctx.fill();
  ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 2; ctx.stroke();
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
    const seen = world.explored[y][x];
    ctx.fillStyle = seen ? ((x + y) % 2 ? C.soilSeen : C.soilLit) : ((x + y) % 2 ? '#16242c' : '#1a2a33');
    ctx.fillRect(X(x), Y(y), cell, cell);
    if (seen && hash2(x, y) > 0.72) { // pebbles and grass tufts on walked ground
      ctx.fillStyle = 'rgba(87,184,119,0.35)';
      const gx = X(x) + cell * (0.2 + hash2(x, y + 40) * 0.6), gy = Y(y) + cell * 0.78;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(gx + i * 3, gy); ctx.lineTo(gx + i * 4.4, gy - cell * 0.16); ctx.lineTo(gx + i * 3 + 2, gy); ctx.fill();
      }
    }
  }

  // Lantern trail: where the keeper has just walked, still glowing.
  for (const p of world.player.trail) {
    const age = t - p.t;
    if (age > 6) continue;
    glowDot(ctx, X(p.x), Y(p.y), cell * 0.34, '#ffc94d', 0.16 * (1 - age / 6));
  }

  drawPortal(ctx, world, X, Y, cell);
  for (const b of m.braziers) drawBrazier(ctx, world, b, X, Y, cell);

  drawHedges(ctx, world, X, Y, cell);
  for (const v of m.vines) if (!v.burned) drawVine(ctx, world, v, X, Y, cell);
  for (const g of m.gates) drawGate(ctx, world, g, X, Y, cell);

  // Start marker.
  glowDot(ctx, X(m.start.x + 0.5), Y(m.start.y + 0.5), cell * 0.8, '#2ec4b6', 0.35);
  rr(ctx, X(m.start.x + 0.5) - 27, Y(m.start.y + 0.06), 54, 17, 8);
  ctx.fillStyle = 'rgba(8,40,38,0.92)'; ctx.fill();
  ctx.strokeStyle = C.keeper; ctx.lineWidth = 1.3; ctx.stroke();
  text(ctx, 'START', X(m.start.x + 0.5), Y(m.start.y + 0.06) + 9, { font: `800 10.5px ${SANS}`, color: '#7fe8db', align: 'center' });

  for (const w of world.wraiths) drawWraith(ctx, world, w, X, Y, cell);
  drawKeeper(ctx, world, X, Y, cell);

  // Particles and rings, in cell space.
  for (const r of world.rings) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, r.life) * 0.8;
    ctx.strokeStyle = r.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(X(r.x), Y(r.y), r.r * cell, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  for (const p of world.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(1.4, p.size * cell), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Darkness falls away from the lantern; the maze stays readable, the
  // keeper's pool of light is the warm heart of the picture.
  const px = X(world.player.x), py = Y(world.player.y);
  const dark = ctx.createRadialGradient(px, py, cell * TUNING.lightRadius * 0.55, px, py, cell * TUNING.lightRadius * 2.5);
  dark.addColorStop(0, 'rgba(3,10,16,0)');
  dark.addColorStop(1, 'rgba(3,10,16,0.52)');
  ctx.save();
  rr(ctx, ox, oy, cell * m.cols, cell * m.rows, 8); ctx.clip();
  ctx.fillStyle = dark; ctx.fillRect(ox, oy, cell * m.cols, cell * m.rows);
  ctx.restore();
  glowDot(ctx, px, py, cell * TUNING.lightRadius * 1.15, '#ffbe55', 0.20);
  for (const s of m.seeds) if (!s.taken) drawSeed(ctx, world, s, X, Y, cell);
  for (const e of m.embers) if (!e.taken) drawFlame(ctx, X(e.x + 0.5), Y(e.y + 0.55), cell * 0.30, t + e.x, '#ff8a3d');
  for (const f of m.flares) if (!f.taken) drawCrystal(ctx, world, f, X, Y, cell);
  drawPortalLabel(ctx, world, X, Y, cell);

  // Gate countdown strip across the top of the maze.
  if (world.screen === 'playing' && m.gates.length) {
    const frac = Math.max(0, world.gateClock / world.level.gatePeriod);
    const warn = world.gateClock <= 1.0;
    const bw = 300, bx = ox + (cell * m.cols - bw) / 2, by = oy - 34;
    rr(ctx, bx, by, bw, 22, 11);
    ctx.fillStyle = warn ? 'rgba(160,44,78,0.92)' : 'rgba(14,36,48,0.92)'; ctx.fill();
    ctx.strokeStyle = warn ? C.thornHi : C.brass; ctx.lineWidth = 1.6; ctx.stroke();
    rr(ctx, bx + 3, by + 3, (bw - 6) * frac, 16, 8);
    ctx.fillStyle = warn ? '#ffb3c6' : 'rgba(201,151,63,0.55)'; ctx.fill();
    text(ctx, warn ? '⚠ THE HEDGES TURN NOW' : `⚙ HEDGES TURN IN ${world.gateClock.toFixed(1)}s`,
      bx + bw / 2, by + 11.5, { font: `800 12.5px ${SANS}`, color: warn ? '#fff' : C.brassHi, align: 'center' });
  }
}

function hedgeSegment(ctx, x0, y0, x1, y1, cell, seedA, seedB) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#123524'; ctx.lineWidth = cell * 0.40;
  ctx.beginPath(); ctx.moveTo(x0, y0 + cell * 0.045); ctx.lineTo(x1, y1 + cell * 0.045); ctx.stroke();
  ctx.strokeStyle = C.hedge; ctx.lineWidth = cell * 0.34;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = C.hedgeHi; ctx.lineWidth = cell * 0.15;
  ctx.beginPath(); ctx.moveTo(x0, y0 - cell * 0.05); ctx.lineTo(x1, y1 - cell * 0.05); ctx.stroke();
  // Leaf speckle, stable per segment.
  ctx.fillStyle = 'rgba(120,220,150,0.5)';
  for (let i = 0; i < 5; i++) {
    const f = 0.12 + hash2(seedA * 7 + i, seedB * 11) * 0.76;
    const lx = x0 + (x1 - x0) * f + (hash2(seedB + i, seedA) - 0.5) * cell * 0.14;
    const ly = y0 + (y1 - y0) * f + (hash2(seedA + i, seedB + 3) - 0.5) * cell * 0.14;
    ctx.beginPath(); ctx.arc(lx, ly, Math.max(1.2, cell * 0.045), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawHedges(ctx, world, X, Y, cell) {
  const m = world.maze;
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
    const c = m.cells[y][x];
    if (c.n) hedgeSegment(ctx, X(x), Y(y), X(x + 1), Y(y), cell, x, y * 3);
    if (c.w) hedgeSegment(ctx, X(x), Y(y), X(x), Y(y + 1), cell, x * 5, y);
    if (x === m.cols - 1 && c.e) hedgeSegment(ctx, X(x + 1), Y(y), X(x + 1), Y(y + 1), cell, x * 5, y + 9);
    if (y === m.rows - 1 && c.s) hedgeSegment(ctx, X(x), Y(y + 1), X(x + 1), Y(y + 1), cell, x, y * 3 + 9);
  }
  // Stone posts where hedges meet.
  ctx.fillStyle = '#5a6b66';
  for (let y = 0; y <= m.rows; y++) for (let x = 0; x <= m.cols; x++) {
    ctx.beginPath(); ctx.arc(X(x), Y(y), Math.max(1.6, cell * 0.07), 0, Math.PI * 2); ctx.fill();
  }
}

function edgeEnds(gate, X, Y) {
  const { x, y, side } = parseEdge(gate.edge ?? gate);
  return side === 'e'
    ? { x0: X(x + 1), y0: Y(y), x1: X(x + 1), y1: Y(y + 1), mx: X(x + 1), my: Y(y + 0.5), vertical: true }
    : { x0: X(x), y0: Y(y + 1), x1: X(x + 1), y1: Y(y + 1), mx: X(x + 0.5), my: Y(y + 1), vertical: false };
}

function drawGate(ctx, world, gate, X, Y, cell) {
  const e = edgeEnds(gate, X, Y);
  const warn = world.screen === 'playing' && world.gateClock <= 1.0;
  const { x, y } = parseEdge(gate.edge);
  if (gate.open) {
    // Open: brass posts and a dashed ghost of where the hedge will swing shut.
    ctx.save();
    ctx.strokeStyle = warn ? 'rgba(224,82,122,0.95)' : 'rgba(242,201,107,0.55)';
    ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
    ctx.setLineDash([]);
    for (const [px, py] of [[e.x0, e.y0], [e.x1, e.y1]]) {
      ctx.fillStyle = C.brass;
      ctx.beginPath(); ctx.arc(px, py, cell * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.brassHi;
      ctx.beginPath(); ctx.arc(px - cell * 0.04, py - cell * 0.04, cell * 0.055, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  } else {
    hedgeSegment(ctx, e.x0, e.y0, e.x1, e.y1, cell, x + 31, y + 17);
    ctx.save();
    ctx.strokeStyle = warn ? C.thornHi : C.brassHi; ctx.lineWidth = Math.max(2.6, cell * 0.09);
    const pxn = e.vertical ? cell * 0.13 : 0, pyn = e.vertical ? 0 : cell * 0.13;
    for (const sgn of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(e.x0 + pxn * sgn, e.y0 + pyn * sgn); ctx.lineTo(e.x1 + pxn * sgn, e.y1 + pyn * sgn); ctx.stroke();
    }
    ctx.restore();
  }
  // Gear at the hinge centre: the "this turns" tell, spinning as it swings.
  const spin = world.time * 0.7 + gate.anim * 9 + (gate.phase * Math.PI);
  ctx.save();
  ctx.translate(e.mx, e.my); ctx.rotate(spin);
  ctx.fillStyle = warn ? '#ffb3c6' : C.brassHi;
  const gr = cell * 0.205;
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.fillRect(-gr * 0.28, -gr * 1.25, gr * 0.56, gr * 0.55);
  }
  ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5c4315';
  ctx.beginPath(); ctx.arc(0, 0, gr * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (warn) glowDot(ctx, e.mx, e.my, cell * 0.85, '#e0527a', 0.4 + 0.25 * Math.sin(world.time * 14));
}

function drawVine(ctx, world, vine, X, Y, cell) {
  const e = edgeEnds(vine, X, Y);
  const t = world.time;
  ctx.save();
  ctx.lineCap = 'round';
  // Thorny bramble: two crossing zigzag stems with spikes and dark leaves.
  for (const [off, color, w] of [[0, C.thorn, 0.16], [0.09, '#6e1d38', 0.11]]) {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2.4, cell * w);
    ctx.beginPath();
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const sway = Math.sin(f * Math.PI * 3 + t * 1.3) * cell * 0.10;
      const px = e.x0 + (e.x1 - e.x0) * f + (e.vertical ? sway + off * cell : 0);
      const py = e.y0 + (e.y1 - e.y0) * f + (e.vertical ? 0 : sway + off * cell);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.fillStyle = C.thornHi;
  for (let i = 0; i < 7; i++) {
    const f = 0.08 + i * 0.14;
    const px = e.x0 + (e.x1 - e.x0) * f, py = e.y0 + (e.y1 - e.y0) * f;
    const dir = i % 2 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + (e.vertical ? dir * cell * 0.22 : cell * 0.06), py + (e.vertical ? cell * 0.06 : dir * cell * 0.22));
    ctx.lineTo(px + (e.vertical ? 0 : cell * 0.12), py + (e.vertical ? cell * 0.12 : 0));
    ctx.fill();
  }
  ctx.restore();
  const near = world.screen === 'playing' && world.nearestVine()?.vine === vine;
  if (near) {
    glowDot(ctx, e.mx, e.my, cell * 0.9, '#ff8a3d', 0.45);
    rr(ctx, e.mx - 52, e.my - cell * 0.72 - 13, 104, 24, 12);
    ctx.fillStyle = 'rgba(20,12,6,0.92)'; ctx.fill();
    ctx.strokeStyle = C.ember; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, world.embers > 0 ? '🔥 E — BURN VINE' : '🔥 NEED AN EMBER', e.mx, e.my - cell * 0.72, { font: `800 11.5px ${SANS}`, color: '#ffd9ae', align: 'center' });
  }
}

function drawPortal(ctx, world, X, Y, cell) {
  const m = world.maze, t = world.time;
  const cx = X(m.exit.x + 0.5), cy = Y(m.exit.y + 0.5);
  const open = world.portalOpen;
  const main = open ? C.gold : '#c8a24d';
  // Beacon column so the exit is findable from anywhere.
  const beam = ctx.createLinearGradient(0, cy - cell * 2.6, 0, cy);
  beam.addColorStop(0, 'rgba(0,0,0,0)');
  beam.addColorStop(1, open ? 'rgba(255,201,77,0.40)' : 'rgba(255,201,77,0.26)');
  ctx.fillStyle = beam;
  ctx.fillRect(cx - cell * 0.30, cy - cell * 2.6, cell * 0.60, cell * 2.6);
  glowDot(ctx, cx, cy, cell * (open ? 1.7 : 1.35), '#ffc94d', open ? 0.55 : 0.42);
  // Stone arch.
  ctx.save();
  ctx.strokeStyle = open ? '#8a6a3c' : '#97a89e'; ctx.lineWidth = cell * 0.22; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy + cell * 0.28, cell * 0.42, Math.PI, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - cell * 0.42, cy + cell * 0.28); ctx.lineTo(cx - cell * 0.42, cy + cell * 0.46); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + cell * 0.42, cy + cell * 0.28); ctx.lineTo(cx + cell * 0.42, cy + cell * 0.46); ctx.stroke();
  // Swirl.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = i % 2 ? main : (open ? '#fff3c4' : '#a9bfd2');
    ctx.globalAlpha = 0.85 - i * 0.2;
    ctx.lineWidth = Math.max(2, cell * (0.10 - i * 0.025));
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.10, cell * (0.34 - i * 0.09), t * (open ? 2.2 : 0.7) + i * 2.1, t * (open ? 2.2 : 0.7) + i * 2.1 + Math.PI * 1.35);
    ctx.stroke();
  }
  ctx.restore();

}

function drawPortalLabel(ctx, world, X, Y, cell) {
  const m = world.maze;
  const cx = X(m.exit.x + 0.5), cy = Y(m.exit.y + 0.5);
  const open = world.portalOpen;
  // Seed pips above the arch: what the portal still wants.
  for (let i = 0; i < world.level.seeds; i++) {
    const px = cx + (i - (world.level.seeds - 1) / 2) * cell * 0.34;
    const py = cy - cell * 0.58;
    ctx.save();
    ctx.fillStyle = i < world.seedsHeld ? C.gold : 'rgba(20,34,44,0.9)';
    ctx.strokeStyle = C.gold; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(px, py, cell * 0.13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  const exitLabel = open ? '✦ EXIT OPEN ✦' : '★ EXIT ★';
  ctx.font = `900 ${Math.max(11, cell * 0.32)}px ${SANS}`;
  const lw = ctx.measureText(exitLabel).width + 16;
  rr(ctx, cx - lw / 2, cy - cell * 1.12, lw, Math.max(18, cell * 0.44), 9);
  ctx.fillStyle = open ? 'rgba(92,67,21,0.95)' : 'rgba(10,28,38,0.92)'; ctx.fill();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 1.6; ctx.stroke();
  text(ctx, exitLabel, cx, cy - cell * 1.12 + Math.max(18, cell * 0.44) / 2 + 1,
    { font: `900 ${Math.max(11, cell * 0.32)}px ${SANS}`, color: '#ffe9a3', align: 'center' });
}

function drawBrazier(ctx, world, b, X, Y, cell) {
  const cx = X(b.x + 0.5), cy = Y(b.y + 0.62);
  ctx.save();
  ctx.fillStyle = '#4c5a55';
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.30, cy); ctx.lineTo(cx + cell * 0.30, cy);
  ctx.lineTo(cx + cell * 0.17, cy + cell * 0.24); ctx.lineTo(cx - cell * 0.17, cy + cell * 0.24);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(cx - cell * 0.05, cy + cell * 0.24, cell * 0.10, cell * 0.14);
  ctx.restore();
  if (b.lit) drawFlame(ctx, cx, cy + cell * 0.04, cell * 0.34, world.time * 1.4 + b.x, '#ff8a3d');
  else {
    ctx.fillStyle = '#2c2c30';
    ctx.beginPath(); ctx.ellipse(cx, cy, cell * 0.24, cell * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawFlame(ctx, cx, cy, size, t, color) {
  glowDot(ctx, cx, cy - size * 0.4, size * 2.1, color, 0.5);
  for (const [scale, col] of [[1, color], [0.62, '#ffc94d'], [0.34, '#fff3c4']]) {
    const sway = Math.sin(t * 7 + scale * 4) * size * 0.10;
    ctx.save(); ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.42 * scale, cy);
    ctx.quadraticCurveTo(cx - size * 0.5 * scale, cy - size * 0.75 * scale, cx + sway, cy - size * 1.45 * scale);
    ctx.quadraticCurveTo(cx + size * 0.5 * scale, cy - size * 0.75 * scale, cx + size * 0.42 * scale, cy);
    ctx.quadraticCurveTo(cx, cy + size * 0.22 * scale, cx - size * 0.42 * scale, cy);
    ctx.fill(); ctx.restore();
  }
}

function drawSeed(ctx, world, s, X, Y, cell) {
  const cx = X(s.x + 0.5), cy = Y(s.y + 0.5) + Math.sin(world.time * 2.6 + s.x) * cell * 0.06;
  glowDot(ctx, cx, cy, cell * 1.15, '#ffc94d', 0.75);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,201,77,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, cell * (0.34 + 0.05 * Math.sin(world.time * 3.4)), 0, Math.PI * 2); ctx.stroke();
  const g = ctx.createLinearGradient(cx, cy - cell * 0.3, cx, cy + cell * 0.3);
  g.addColorStop(0, '#fff3c4'); g.addColorStop(1, '#f59e0b');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.32);
  ctx.quadraticCurveTo(cx + cell * 0.26, cy + cell * 0.05, cx, cy + cell * 0.30);
  ctx.quadraticCurveTo(cx - cell * 0.26, cy + cell * 0.05, cx, cy - cell * 0.32);
  ctx.fill();
  ctx.strokeStyle = '#57b877'; ctx.lineWidth = Math.max(2, cell * 0.06); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy - cell * 0.30); ctx.quadraticCurveTo(cx + cell * 0.16, cy - cell * 0.46, cx + cell * 0.30, cy - cell * 0.44); ctx.stroke();
  ctx.restore();
}

function drawCrystal(ctx, world, f, X, Y, cell) {
  const cx = X(f.x + 0.5), cy = Y(f.y + 0.5) + Math.sin(world.time * 3 + f.y) * cell * 0.06;
  glowDot(ctx, cx, cy, cell * 0.9, '#7fd4ff', 0.5);
  ctx.save(); ctx.fillStyle = '#aee6ff';
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.34); ctx.lineTo(cx + cell * 0.20, cy);
  ctx.lineTo(cx, cy + cell * 0.34); ctx.lineTo(cx - cell * 0.20, cy);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3d9bd6';
  ctx.beginPath(); ctx.moveTo(cx, cy - cell * 0.34); ctx.lineTo(cx + cell * 0.20, cy); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawKeeper(ctx, world, X, Y, cell0) {
  const cell = cell0 * 1.30;
  const p = world.player, t = world.time;
  const cx = X(p.x), cy = Y(p.y);
  const bob = p.moving ? Math.abs(Math.sin(p.bob)) * cell * 0.07 : Math.sin(t * 2.2) * cell * 0.02;
  if (p.invuln > 0 && Math.floor(t * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  // Shadow and ground ring: the keeper is always findable.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.34, cell * 0.30, cell * 0.11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(46,196,182,0.85)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.34, cell * 0.36, cell * 0.14, 0, 0, Math.PI * 2); ctx.stroke();
  glowDot(ctx, cx, cy - cell * 0.1, cell * 1.5, '#ffbe55', 0.5);
  // Cloak.
  const sway = p.moving ? Math.sin(p.bob) * cell * 0.05 : 0;
  const cloak = ctx.createLinearGradient(cx, cy - cell * 0.55, cx, cy + cell * 0.36);
  cloak.addColorStop(0, '#4fe3cd'); cloak.addColorStop(1, '#178a7c');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.58 - bob);
  ctx.quadraticCurveTo(cx + cell * 0.34, cy - cell * 0.18 - bob, cx + cell * 0.30 + sway, cy + cell * 0.34);
  ctx.quadraticCurveTo(cx, cy + cell * 0.24, cx - cell * 0.30 + sway, cy + cell * 0.34);
  ctx.quadraticCurveTo(cx - cell * 0.34, cy - cell * 0.18 - bob, cx, cy - cell * 0.58 - bob);
  ctx.fill();
  // Hood and face.
  ctx.fillStyle = '#0f5f56';
  ctx.beginPath(); ctx.arc(cx, cy - cell * 0.34 - bob, cell * 0.235, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd9b3';
  ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.045, cy - cell * 0.32 - bob, cell * 0.165, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#263238';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.045 + s * cell * 0.07, cy - cell * 0.34 - bob, Math.max(1.4, cell * 0.028), 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = '#b06a3b'; ctx.lineWidth = Math.max(1.4, cell * 0.035); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.045, cy - cell * 0.27 - bob, cell * 0.07, 0.25, Math.PI - 0.25); ctx.stroke();
  // Scarf.
  ctx.strokeStyle = '#ffc94d'; ctx.lineWidth = cell * 0.11;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.16, cy - cell * 0.14 - bob);
  ctx.quadraticCurveTo(cx - p.facing * cell * 0.42, cy - cell * 0.05 - bob + sway, cx - p.facing * cell * 0.52, cy + cell * 0.14 + sway * 1.6);
  ctx.stroke();
  // Lantern in the leading hand.
  const lx = cx + p.facing * cell * 0.42, ly = cy - cell * 0.02 - bob + Math.sin(t * 3.2) * cell * 0.03;
  glowDot(ctx, lx, ly, cell * 0.85, '#ffc94d', 0.75);
  ctx.strokeStyle = '#5c4315'; ctx.lineWidth = Math.max(2, cell * 0.055);
  ctx.beginPath(); ctx.moveTo(cx + p.facing * cell * 0.20, cy - cell * 0.16 - bob); ctx.lineTo(lx, ly - cell * 0.20); ctx.stroke();
  ctx.fillStyle = '#3a2c10';
  rr(ctx, lx - cell * 0.13, ly - cell * 0.20, cell * 0.26, cell * 0.36, cell * 0.06); ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  rr(ctx, lx - cell * 0.085, ly - cell * 0.13, cell * 0.17, cell * 0.22, cell * 0.04); ctx.fill();
  drawFlame(ctx, lx, ly + cell * 0.07, cell * 0.13, t * 1.7, '#ff8a3d');
  ctx.globalAlpha = 1;
}

function drawWraith(ctx, world, w, X, Y, cell) {
  const cx = X(w.x), cy = Y(w.y) + Math.sin(w.wobble) * cell * 0.06;
  glowDot(ctx, cx, cy, cell * 1.05, '#9a7bff', w.hunting ? 0.55 : 0.34);
  const body = ctx.createLinearGradient(cx, cy - cell * 0.5, cx, cy + cell * 0.5);
  body.addColorStop(0, 'rgba(196,181,253,0.96)');
  body.addColorStop(1, 'rgba(109,40,217,0.55)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.32, cy + cell * 0.42);
  ctx.quadraticCurveTo(cx - cell * 0.40, cy - cell * 0.30, cx, cy - cell * 0.52);
  ctx.quadraticCurveTo(cx + cell * 0.40, cy - cell * 0.30, cx + cell * 0.32, cy + cell * 0.42);
  for (let i = 0; i < 4; i++) {
    const fx = cx + cell * 0.32 - (i + 0.5) * cell * 0.16;
    ctx.quadraticCurveTo(fx, cy + cell * (0.42 + (i % 2 ? 0.16 : -0.02) + Math.sin(w.wobble * 2 + i) * 0.05), fx - cell * 0.08, cy + cell * 0.42);
  }
  ctx.closePath(); ctx.fill();
  // Eyes: red when hunting, pale when drifting, spirals when stunned.
  if (w.stun > 0) {
    text(ctx, '✦ ✦', cx, cy - cell * 0.16, { font: `900 ${cell * 0.34}px ${SANS}`, color: '#7fd4ff', align: 'center' });
    text(ctx, 'STUNNED', cx, cy - cell * 0.66, { font: `800 ${Math.max(9, cell * 0.26)}px ${SANS}`, color: '#aee6ff', align: 'center' });
  } else {
    for (const s of [-1, 1]) {
      glowDot(ctx, cx + s * cell * 0.14, cy - cell * 0.16, cell * 0.16, w.hunting ? '#ff4757' : '#e9e4ff', 0.9);
      ctx.fillStyle = w.hunting ? '#ff2233' : '#2a1a4a';
      ctx.beginPath(); ctx.arc(cx + s * cell * 0.14, cy - cell * 0.16, cell * 0.062, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(42,26,74,0.8)'; ctx.lineWidth = Math.max(1.6, cell * 0.045); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy + cell * 0.10, cell * 0.10, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  }
  if (w.hunting && w.stun <= 0) {
    text(ctx, '!', cx, cy - cell * 0.78, { font: `900 ${cell * 0.5}px ${SANS}`, color: '#ff6b81', align: 'center' });
  }
}

// ------------------------------------------------------------------ HUD ----
function drawHud(ctx, world) {
  rr(ctx, 12, 10, VIEW.w - 24, 48, 14);
  ctx.fillStyle = 'rgba(10,28,38,0.94)'; ctx.fill();
  ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 1.6; ctx.stroke();

  text(ctx, '🌿 EMBERROOT', 30, 27, { font: `900 19px ${SERIF}`, color: '#ffe9a3' });
  text(ctx, `Level ${world.levelIndex + 1}/${LEVELS.length} · ${world.level.name}`, 30, 47, { font: `600 12.5px ${SANS}`, color: C.dim });

  // Timer, centre stage: the run is timed and counted.
  const overPar = world.elapsed > world.level.par;
  text(ctx, fmtTime(world.elapsed), VIEW.w / 2 - 8, 29, { font: `900 30px ${SANS}`, color: overPar ? '#ffb3c6' : '#fff', align: 'center' });
  text(ctx, `par ${fmtTime(world.level.par)} · ${world.steps} steps · map ${world.exploredPct}%`, VIEW.w / 2 - 8, 49,
    { font: `600 12px ${SANS}`, color: C.dim, align: 'center' });

  // Hearts, seeds, tools on the right.
  let x = VIEW.w - 30;
  const chip = (label, color) => {
    ctx.font = `800 15px ${SANS}`;
    const w = ctx.measureText(label).width + 22;
    x -= w;
    rr(ctx, x, 19, w, 30, 15);
    ctx.fillStyle = 'rgba(22,48,62,0.95)'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.stroke();
    text(ctx, label, x + w / 2, 34.5, { font: `800 15px ${SANS}`, color: '#fff', align: 'center' });
    x -= 8;
  };
  chip(`💎 ${world.flares}`, C.flare);
  chip(`🔥 ${world.embers}`, C.ember);
  chip(`🌰 ${world.seedsHeld}/${world.level.seeds}`, C.gold);
  chip(`${'❤️'.repeat(Math.max(0, world.hearts))}${'🖤'.repeat(Math.max(0, TUNING.hearts - world.hearts))}`, '#e0527a');
}

function drawPanel(ctx, world, input) {
  const { x, y, w, h } = PANEL;
  rr(ctx, x, y, w, h, 16);
  ctx.fillStyle = 'rgba(10,28,38,0.94)'; ctx.fill();
  ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 1.6; ctx.stroke();
  const px = x + 18, pw = w - 36;
  let cy = y + 26;

  text(ctx, '🗺  MAP — fills as you explore', px, cy, { font: `800 14.5px ${SANS}`, color: '#ffe9a3' });
  text(ctx, `${world.exploredPct}%`, x + w - 18, cy, { font: `900 16px ${SANS}`, color: C.gold, align: 'right' });
  cy += 14;
  cy = drawMinimap(ctx, world, px, cy, pw) + 16;

  // Objective checklist.
  text(ctx, 'OBJECTIVE', px, cy, { font: `800 12px ${SANS}`, color: C.dim });
  cy += 20;
  const rows = [
    [`Gather sun-seeds  ${world.seedsHeld}/${world.level.seeds}`, world.portalOpen],
    [world.portalOpen ? 'Reach the EXIT portal — it is open!' : 'Reach the EXIT portal', false],
    [world.elapsed <= world.level.par ? `Beat par ${fmtTime(world.level.par)} — on pace` : `Par ${fmtTime(world.level.par)} has passed`, false],
  ];
  for (const [label, done] of rows) {
    text(ctx, done ? '✅' : '⬜', px, cy, { font: '14px ' + SANS });
    text(ctx, label, px + 26, cy, { font: `600 14px ${SANS}`, color: done ? '#8fe3b0' : C.ink });
    cy += 23;
  }
  cy += 8;

  // Tool buttons: mouse-playable, with counts and keys.
  text(ctx, 'TOOLS', px, cy, { font: `800 12px ${SANS}`, color: C.dim });
  cy += 14;
  const near = world.nearestVine();
  cy = toolButton(ctx, world, input, px, cy, pw, 'burn',
    `🔥 Burn thorn vine  ×${world.embers}`, 'E',
    near ? 'a vine is in reach!' : 'stand beside a vine', world.embers > 0 && !!near) + 8;
  cy = toolButton(ctx, world, input, px, cy, pw, 'flare',
    `💎 Flare burst  ×${world.flares}`, 'F / click',
    'reveal map · stun wraiths', false) + 14;

  // Dash stamina.
  text(ctx, 'DASH  (Shift / Space)', px, cy, { font: `800 12px ${SANS}`, color: C.dim });
  cy += 12;
  rr(ctx, px, cy, pw, 10, 5); ctx.fillStyle = '#16303e'; ctx.fill();
  rr(ctx, px, cy, pw * world.player.stamina, 10, 5); ctx.fillStyle = C.keeper; ctx.fill();
  cy += 28;

  // Legend: every symbol on the maze, named once.
  text(ctx, 'LEGEND', px, cy, { font: `800 12px ${SANS}`, color: C.dim });
  cy += 20;
  const legend = [
    ['⚙', C.brassHi, 'turning gate — pink = turning now'],
    ['❦', C.thornHi, 'thorn vine — burn with an ember'],
    ['☾', C.wraith, 'wraith — caught = +8s, −1 heart'],
    ['♨', C.ember, 'brazier — checkpoint'],
    ['☀', C.gold, 'sun-seed — opens the portal'],
  ];
  for (const [icon, color, label] of legend) {
    text(ctx, icon, px + 2, cy, { font: '900 15px ' + SANS, color });
    text(ctx, label, px + 28, cy, { font: `600 13px ${SANS}`, color: C.ink });
    cy += 21;
  }
  cy += 8;
  text(ctx, 'WASD / arrows move · P pause · R restart · M mute', px, cy, { font: `600 11.5px ${SANS}`, color: C.dim });
}

function toolButton(ctx, world, input, x, y, w, id, label, key, hint, hot) {
  const h = 46;
  const hover = input && input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
  rr(ctx, x, y, w, h, 12);
  ctx.fillStyle = hot ? 'rgba(92,67,21,0.95)' : hover ? '#1a3a4c' : '#122c3a';
  ctx.fill();
  ctx.strokeStyle = hot ? C.gold : C.panelEdge; ctx.lineWidth = hot ? 2.2 : 1.4; ctx.stroke();
  text(ctx, label, x + 14, y + 16, { font: `800 15px ${SANS}`, color: '#fff' });
  text(ctx, hint, x + 14, y + 34, { font: `600 11.5px ${SANS}`, color: hot ? '#ffe9a3' : C.dim });
  rr(ctx, x + w - 74, y + 9, 62, 28, 8);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
  text(ctx, key, x + w - 43, y + 23.5, { font: `800 12px ${SANS}`, color: '#ffe9a3', align: 'center' });
  world.buttons.push({ id, x, y, w, h });
  return y + h;
}

function drawMinimap(ctx, world, x, y, w) {
  const m = world.maze;
  const cell = Math.min(w / m.cols, 236 / m.rows);
  const mw = cell * m.cols, mh = cell * m.rows;
  const ox = x + (w - mw) / 2;
  rr(ctx, ox - 6, y - 6, mw + 12, mh + 12, 10);
  ctx.fillStyle = C.parchment; ctx.fill();
  ctx.strokeStyle = '#2c4a3a'; ctx.lineWidth = 1.6; ctx.stroke();
  for (let cy = 0; cy < m.rows; cy++) for (let cx = 0; cx < m.cols; cx++) {
    if (!world.explored[cy][cx]) continue;
    ctx.fillStyle = (cx + cy) % 2 ? '#7a5c33' : '#8a6a3c';
    ctx.fillRect(ox + cx * cell, y + cy * cell, cell, cell);
  }
  ctx.strokeStyle = '#1d4d33'; ctx.lineWidth = Math.max(1.4, cell * 0.22); ctx.lineCap = 'round';
  for (let cy = 0; cy < m.rows; cy++) for (let cx = 0; cx < m.cols; cx++) {
    if (!world.explored[cy][cx]) continue;
    const c = m.cells[cy][cx];
    const seg = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(ox + x0 * cell, y + y0 * cell); ctx.lineTo(ox + x1 * cell, y + y1 * cell); ctx.stroke(); };
    if (c.n) seg(cx, cy, cx + 1, cy);
    if (c.w) seg(cx, cy, cx, cy + 1);
    if (cx === m.cols - 1 && c.e) seg(cx + 1, cy, cx + 1, cy + 1);
    if (cy === m.rows - 1 && c.s) seg(cx, cy + 1, cx + 1, cy + 1);
  }
  // Gates and vines the keeper has seen.
  for (const g of m.gates) {
    const { x: gx, y: gy } = parseEdge(g.edge);
    if (!world.explored[gy][gx]) continue;
    const e = edgeEnds(g, (v) => ox + v * cell, (v) => y + v * cell);
    ctx.strokeStyle = g.open ? 'rgba(242,201,107,0.5)' : C.brassHi;
    ctx.lineWidth = Math.max(2, cell * 0.3);
    ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
  }
  for (const s of m.seeds) {
    if (s.taken || !world.explored[s.y][s.x]) continue;
    ctx.fillStyle = C.gold;
    ctx.beginPath(); ctx.arc(ox + (s.x + 0.5) * cell, y + (s.y + 0.5) * cell, Math.max(2.4, cell * 0.26), 0, Math.PI * 2); ctx.fill();
  }
  // Exit is always marked: the way out is worth finding.
  const ex = ox + (m.exit.x + 0.5) * cell, ey = y + (m.exit.y + 0.5) * cell;
  glowDot(ctx, ex, ey, cell * 1.1, '#ffc94d', 0.8);
  text(ctx, '★', ex, ey + 1, { font: `900 ${Math.max(13, cell * 1.05)}px ${SANS}`, color: '#ffe9a3', align: 'center' });
  for (const w of world.wraiths) {
    const wc = world.cellOf(w);
    if (!world.explored[wc.y]?.[wc.x]) continue;
    ctx.fillStyle = C.wraith;
    ctx.beginPath(); ctx.arc(ox + w.x * cell, y + w.y * cell, Math.max(2.6, cell * 0.3), 0, Math.PI * 2); ctx.fill();
  }
  const p = world.player;
  glowDot(ctx, ox + p.x * cell, y + p.y * cell, cell * 0.9, '#2ec4b6', 0.9);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(ox + p.x * cell, y + p.y * cell, Math.max(3, cell * 0.34), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = C.keeper; ctx.lineWidth = 2; ctx.stroke();
  return y + mh + 6;
}

// --------------------------------------------------------------- screens ----
function dim(ctx, alpha = 0.62) {
  ctx.fillStyle = `rgba(4,14,20,${alpha})`;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
}

function bigButton(ctx, world, input, x, y, w, h, id, label, primary = false) {
  const hover = input && input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
  rr(ctx, x, y, w, h, 14);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  if (primary) { g.addColorStop(0, hover ? '#ffd97a' : '#ffc94d'); g.addColorStop(1, '#f59e0b'); }
  else { g.addColorStop(0, hover ? '#21506a' : '#16303e'); g.addColorStop(1, '#10242f'); }
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = primary ? '#fff3c4' : C.panelEdge; ctx.lineWidth = 1.8; ctx.stroke();
  let fs = h > 52 ? 21 : 17;
  ctx.font = `900 ${fs}px ${SANS}`;
  while (ctx.measureText(label).width > w - 28 && fs > 12) { fs -= 1; ctx.font = `900 ${fs}px ${SANS}`; }
  text(ctx, label, x + w / 2, y + h / 2 + 1, {
    font: `900 ${fs}px ${SANS}`, color: primary ? '#4a2f04' : '#fff', align: 'center',
  });
  world.buttons.push({ id, x, y, w, h });
}

function drawToast(ctx, world) {
  ctx.font = `800 17px ${SANS}`;
  const w = ctx.measureText(world.toast.text).width + 44;
  const x = (MAZE_BOX.x + MAZE_BOX.w / 2) - w / 2, y = VIEW.h - 52;
  rr(ctx, x, y, w, 40, 20);
  ctx.fillStyle = 'rgba(10,28,38,0.94)'; ctx.fill();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 1.8; ctx.stroke();
  text(ctx, world.toast.text, x + w / 2, y + 20.5, { font: `800 17px ${SANS}`, color: '#ffe9a3', align: 'center' });
}

function drawIntro(ctx, world) {
  const a = Math.min(1, world.intro / 0.8, (2.6 - world.intro) / 0.35 + 0.2);
  ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a));
  const cx = MAZE_BOX.x + MAZE_BOX.w / 2, cy = 150;
  rr(ctx, cx - 320, cy - 52, 640, 104, 18);
  ctx.fillStyle = 'rgba(8,24,32,0.92)'; ctx.fill();
  ctx.strokeStyle = C.brass; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, `LEVEL ${world.levelIndex + 1} — ${world.level.name.toUpperCase()}`, cx, cy - 24,
    { font: `900 27px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, world.level.blurb, cx, cy + 8, { font: `600 15.5px ${SANS}`, color: C.ink, align: 'center' });
  text(ctx, `🌰 gather ${world.level.seeds} sun-seeds   ·   ⚙ hedges turn every ${world.level.gatePeriod}s   ·   par ${fmtTime(world.level.par)}`,
    cx, cy + 33, { font: `700 14px ${SANS}`, color: C.dim, align: 'center' });
  ctx.restore();
}

function drawTitle(ctx, world, input) {
  dim(ctx, 0.55);
  const x = 118, y = 96, w = 640, h = 608;
  rr(ctx, x, y, w, h, 24);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(13,38,50,0.97)'); g.addColorStop(1, 'rgba(8,24,32,0.97)');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.brass; ctx.lineWidth = 2.4; ctx.stroke();
  const cx = x + w / 2;
  text(ctx, '🌿 EMBERROOT 🌿', cx, y + 62, { font: `900 54px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, 'THE LIVING MAZE', cx, y + 104, { font: `800 19px ${SANS}`, color: C.keeper, align: 'center' });
  text(ctx, 'The hedges turn. The thorns choke the shortcuts. Carry the light out.', cx, y + 134,
    { font: `italic 600 16px ${SERIF}`, color: C.dim, align: 'center' });

  const how = [
    ['⚙', 'Turning hedges', 'Brass gates swing shut and open on a timer — routes change under you.'],
    ['🔥', 'Burn the thorns', 'Spend embers (E) to burn vine shortcuts. Flares (click) reveal map, stun wraiths.'],
    ['🌰', 'Sun-seeds & the portal', 'Gather every seed to unseal the EXIT portal, marked ★ on your filling map.'],
    ['👻', 'Mind the wraiths', 'Caught means −1 heart, +8 seconds, and waking at the last lit brazier.'],
  ];
  let cy = y + 176;
  for (const [icon, head, body] of how) {
    text(ctx, icon, x + 52, cy + 12, { font: '26px ' + SANS, align: 'center' });
    text(ctx, head, x + 88, cy, { font: `800 16.5px ${SANS}`, color: '#fff' });
    text(ctx, body, x + 88, cy + 23, { font: `600 13.5px ${SANS}`, color: C.dim });
    cy += 56;
  }

  bigButton(ctx, world, input, cx - 170, cy + 6, 340, 60, 'start', '▶  ENTER THE MAZE', true);
  cy += 88;
  text(ctx, 'CHOOSE A LEVEL', cx, cy, { font: `800 12px ${SANS}`, color: C.dim, align: 'center' });
  cy += 16;
  const bw = 92, gap = 10, total = LEVELS.length * bw + (LEVELS.length - 1) * gap;
  LEVELS.forEach((lv, i) => {
    const bx = cx - total / 2 + i * (bw + gap);
    const locked = i + 1 > world.unlocked;
    rr(ctx, bx, cy, bw, 62, 12);
    ctx.fillStyle = locked ? 'rgba(16,36,46,0.8)' : i === world.levelIndex ? 'rgba(92,67,21,0.95)' : '#16303e';
    ctx.fill();
    ctx.strokeStyle = i === world.levelIndex && !locked ? C.gold : C.panelEdge; ctx.lineWidth = 1.6; ctx.stroke();
    text(ctx, locked ? '🔒' : `${i + 1}`, bx + bw / 2, cy + 20, { font: `900 19px ${SANS}`, color: locked ? C.dim : '#fff', align: 'center' });
    text(ctx, ['Sprout','Thorn','Turning','Hollow','Ember','Heart'][i], bx + bw / 2, cy + 40, { font: `700 10.5px ${SANS}`, color: C.dim, align: 'center' });
    text(ctx, world.best[i] ? `★ ${fmtTime(world.best[i])}` : `par ${fmtTime(lv.par)}`, bx + bw / 2, cy + 54,
      { font: `600 10px ${SANS}`, color: world.best[i] ? C.gold : C.dim, align: 'center' });
    if (!locked) world.buttons.push({ id: `level:${i}`, x: bx, y: cy, w: bw, h: 62 });
  });
  text(ctx, 'WASD / arrows move · Shift dash · E burn · click flare · P pause · M mute', cx, y + h - 24,
    { font: `600 12.5px ${SANS}`, color: C.dim, align: 'center' });
}

function statGrid(ctx, world, cx, cy) {
  const stats = [
    ['TIME', fmtTime(world.elapsed), world.elapsed <= world.level.par ? `beat par ${fmtTime(world.level.par)}` : `par ${fmtTime(world.level.par)}`],
    ['STEPS', `${world.steps}`, 'cells walked'],
    ['MAP', `${world.exploredPct}%`, 'explored'],
    ['HEARTS', `${world.hearts}/${TUNING.hearts}`, world.penalty ? `+${world.penalty}s penalties` : 'never caught'],
    ['SCORE', `${world.score}`, world.best[world.levelIndex] ? `best time ${fmtTime(world.best[world.levelIndex])}` : ''],
  ];
  const bw = 118, gap = 10, total = stats.length * bw + (stats.length - 1) * gap;
  stats.forEach(([label, value, sub], i) => {
    const bx = cx - total / 2 + i * (bw + gap);
    rr(ctx, bx, cy, bw, 84, 14);
    ctx.fillStyle = '#122c3a'; ctx.fill();
    ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 1.4; ctx.stroke();
    text(ctx, label, bx + bw / 2, cy + 18, { font: `800 11px ${SANS}`, color: C.dim, align: 'center' });
    text(ctx, value, bx + bw / 2, cy + 44, { font: `900 25px ${SANS}`, color: '#fff', align: 'center' });
    text(ctx, sub, bx + bw / 2, cy + 68, { font: `600 10.5px ${SANS}`, color: C.gold, align: 'center' });
  });
}

function drawComplete(ctx, world, input) {
  dim(ctx, 0.58);
  const victory = world.screen === 'victory';
  const w = 760, h = 470, x = 92, y = (VIEW.h - h) / 2 - 10;
  rr(ctx, x, y, w, h, 24);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(16,44,52,0.98)'); g.addColorStop(1, 'rgba(8,24,32,0.98)');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2.6; ctx.stroke();
  const cx = x + w / 2;
  text(ctx, victory ? '🌟 THE LIGHT IS OUT 🌟' : '✦ LEVEL COMPLETE ✦', cx, y + 58,
    { font: `900 40px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, victory
    ? 'You crossed the Heart of the Root and carried the lantern home.'
    : `${world.level.name} is behind you. The hedges settle… for now.`,
    cx, y + 96, { font: `italic 600 16px ${SERIF}`, color: C.dim, align: 'center' });
  const stars = world.stars;
  for (let i = 0; i < 3; i++) {
    const sx = cx + (i - 1) * 76, sy = y + 152;
    if (i < stars) glowDot(ctx, sx, sy, 44, '#ffc94d', 0.65);
    text(ctx, '★', sx, sy, { font: '58px ' + SANS, color: i < stars ? C.gold : '#33505f', align: 'center' });
  }
  statGrid(ctx, world, cx, y + 196);
  if (!victory) bigButton(ctx, world, input, cx - 320, y + 318, 300, 58, 'next', `▶  LEVEL ${world.levelIndex + 2}: ${LEVELS[world.levelIndex + 1].name.toUpperCase()}`, true);
  else bigButton(ctx, world, input, cx - 320, y + 318, 300, 58, 'again', '▶  PLAY AGAIN', true);
  bigButton(ctx, world, input, cx + 20, y + 318, 140, 58, 'replay', '↻ Replay');
  bigButton(ctx, world, input, cx + 180, y + 318, 140, 58, 'title', '⌂ Title');
  text(ctx, victory ? 'Every hedge you turned, every vine you burned — the maze remembers.' : 'Next maze: bigger, quicker hedges, more thorns.',
    cx, y + 412, { font: `600 13.5px ${SANS}`, color: C.dim, align: 'center' });
}

function drawGameOver(ctx, world, input) {
  dim(ctx, 0.66);
  const w = 620, h = 400, x = (VIEW.w - w) / 2, y = (VIEW.h - h) / 2;
  rr(ctx, x, y, w, h, 24);
  ctx.fillStyle = 'rgba(20,16,36,0.98)'; ctx.fill();
  ctx.strokeStyle = C.wraith; ctx.lineWidth = 2.4; ctx.stroke();
  const cx = VIEW.w / 2;
  text(ctx, '🕯 THE LANTERN GOES OUT', cx, y + 66, { font: `900 34px ${SERIF}`, color: '#d9ccff', align: 'center' });
  text(ctx, `The wraiths of ${world.level.name} kept their maze this time.`, cx, y + 106,
    { font: `italic 600 15.5px ${SERIF}`, color: C.dim, align: 'center' });
  statGrid(ctx, world, cx, y + 140);
  bigButton(ctx, world, input, cx - 260, y + 268, 250, 58, 'retry', '↻  TRY AGAIN', true);
  bigButton(ctx, world, input, cx + 10, y + 268, 250, 58, 'title', '⌂  TITLE');
}

function drawPaused(ctx, world, input) {
  dim(ctx, 0.6);
  const w = 520, h = 420, x = (VIEW.w - w) / 2, y = (VIEW.h - h) / 2;
  rr(ctx, x, y, w, h, 24);
  ctx.fillStyle = 'rgba(10,28,38,0.98)'; ctx.fill();
  ctx.strokeStyle = C.brass; ctx.lineWidth = 2.2; ctx.stroke();
  const cx = VIEW.w / 2;
  text(ctx, '⏸ PAUSED', cx, y + 58, { font: `900 36px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, `${world.level.name} · ${fmtTime(world.elapsed)} · map ${world.exploredPct}%`, cx, y + 94,
    { font: `600 15px ${SANS}`, color: C.dim, align: 'center' });
  bigButton(ctx, world, input, cx - 160, y + 126, 320, 56, 'resume', '▶  RESUME', true);
  bigButton(ctx, world, input, cx - 160, y + 196, 320, 52, 'restart', '↻  RESTART LEVEL');
  bigButton(ctx, world, input, cx - 160, y + 260, 320, 52, 'title', '⌂  TITLE');
  text(ctx, 'WASD move · Shift dash · E burn vine · click / F flare', cx, y + 348,
    { font: `600 13px ${SANS}`, color: C.dim, align: 'center' });
  text(ctx, 'The hedges turn on their timer — watch the brass bar.', cx, y + 374,
    { font: `600 13px ${SANS}`, color: C.dim, align: 'center' });
}
