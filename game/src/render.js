// render.js — all drawing: the twilight-garden maze, keeper, wraiths, HUD,
// minimap and screens. One job: stay readable shrunk to a contact sheet —
// bright cream stone, thick hedges, oversized subjects, exit first.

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

export function mazeXRange(world) {
  const t = mazeTransform(world);
  return [t.ox - 6, t.ox + t.cell * world.maze.cols + 6];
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
function pill(ctx, cx, cy, label, { font = `900 14px ${SANS}`, bg = 'rgba(51,32,77,0.95)', fg = '#fff7e6', edge = C.gold, clamp = null } = {}) {
  ctx.font = font;
  const w = ctx.measureText(label).width + 22, h = 26;
  if (clamp) cx = Math.max(clamp[0] + w / 2, Math.min(clamp[1] - w / 2, cx));
  rr(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, label, cx, cy + 1, { font, color: fg, align: 'center' });
  return w;
}

export function render(ctx, world, input) {
  world.buttons = [];
  const t = world.time;
  // Twilight sky backdrop with drifting petals — a garden at dusk, not a cave.
  const bg = ctx.createLinearGradient(0, 0, 0, VIEW.h);
  bg.addColorStop(0, '#5b2a63'); bg.addColorStop(0.55, '#3d2050'); bg.addColorStop(1, '#2b1d3f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  for (let i = 0; i < 40; i++) {
    const fx = hash2(i, 7) * VIEW.w + Math.sin(t * 0.35 + i) * 16;
    const fy = hash2(i, 13) * VIEW.h + Math.cos(t * 0.28 + i * 1.7) * 12;
    glowDot(ctx, fx, fy, 8, '#ffd6e8', 0.10 + 0.07 * Math.sin(t * 1.4 + i * 2.3));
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
    ctx.fillStyle = `rgba(123,44,191,${world.flash * 0.30})`;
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
      ctx.strokeStyle = 'rgba(33,158,188,0.95)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(x, y, 13 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 19, y); ctx.lineTo(x - 7, y); ctx.moveTo(x + 7, y); ctx.lineTo(x + 19, y);
      ctx.moveTo(x, y - 19); ctx.lineTo(x, y - 7); ctx.moveTo(x, y + 7); ctx.lineTo(x, y + 19);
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

  // Garden frame and stone-slab floor. Explored slabs are warm gold-cream;
  // unexplored are pale lilac — the whole maze stays legible, and the map
  // visibly fills with gold as the keeper walks.
  rr(ctx, ox - 12, oy - 12, cell * m.cols + 24, cell * m.rows + 24, 18);
  ctx.fillStyle = '#f7ead0'; ctx.fill();
  ctx.strokeStyle = C.brass; ctx.lineWidth = 3; ctx.stroke();
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
    const seen = world.explored[y][x];
    ctx.fillStyle = seen
      ? ((x + y) % 2 ? C.soilSeen : C.soilLit)
      : ((x + y) % 2 ? C.soilCold : C.soilCold2);
    ctx.fillRect(X(x), Y(y), cell, cell);
    ctx.strokeStyle = seen ? 'rgba(185,126,30,0.28)' : 'rgba(90,80,130,0.30)';
    ctx.lineWidth = 1;
    ctx.strokeRect(X(x) + 0.5, Y(y) + 0.5, cell - 1, cell - 1);
    if (seen && hash2(x, y) > 0.90) { // a few flowers on walked ground (v3: less noise)
      const fx = X(x) + cell * (0.22 + hash2(x, y + 40) * 0.56), fy = Y(y) + cell * 0.80;
      ctx.fillStyle = hash2(x + 9, y) > 0.5 ? '#ff5c8a' : '#ffb703';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(fx + Math.cos(a) * cell * 0.055, fy + Math.sin(a) * cell * 0.055, cell * 0.05, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#fff7e6';
      ctx.beginPath(); ctx.arc(fx, fy, cell * 0.04, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawVisitedFootprints(ctx, world, X, Y, cell);
  drawEmberTrail(ctx, world, X, Y, cell);
  if (world.time < world.exitHintUntil) drawExitHintLeaves(ctx, world, X, Y, cell);

  drawHedges(ctx, world, X, Y, cell);
  for (const v of m.vines) if (!v.burned) drawVine(ctx, world, v, X, Y, cell);
  // Only the nearest gate earns the TURN! pill; the rest show countdown rings.
  let nearestGate = null, nearestD = 1e9;
  for (const g of m.gates) {
    const { x, y, side } = parseEdge(g.edge);
    const gx = side === 'e' ? x + 1 : x + 0.5, gy = side === 's' ? y + 1 : y + 0.5;
    const d = Math.hypot(gx - world.player.x, gy - world.player.y);
    if (d < nearestD) { nearestD = d; nearestGate = g; }
  }
  for (const g of m.gates) drawGate(ctx, world, g, X, Y, cell, g === nearestGate);
  for (const b of m.moonBlooms) drawMoonBloom(ctx, world, b, X, Y, cell);
  drawPortal(ctx, world, X, Y, cell);
  for (const b of m.braziers) drawBrazier(ctx, world, b, X, Y, cell);

  // Start marker, big enough to read at thumbnail size.
  glowDot(ctx, X(m.start.x + 0.5), Y(m.start.y + 0.5), cell * 0.9, '#2ec4b6', 0.4);
  pill(ctx, X(m.start.x + 0.5), Y(m.start.y + 0.16), 'START',
    { font: `900 13px ${SANS}`, bg: 'rgba(10,80,74,0.95)', fg: '#a7f3ea', edge: '#2ec4b6' });

  for (const w of world.wraiths) drawWraith(ctx, world, w, X, Y, cell);
  drawKeeper(ctx, world, X, Y, cell);

  // NEW in v3: standing on a moon-bloom shows the big Q prompt — only then.
  const bloom = world.screen === 'playing' ? world.standingBloom() : null;
  if (bloom) {
    const ready = world.time >= bloom.readyAt;
    const pulse = 1 + Math.sin(t * 6) * 0.03;
    ctx.save();
    ctx.translate(X(world.player.x), Y(world.player.y) - cell * 1.55);
    ctx.scale(pulse, pulse);
    const [rx0, rx1] = mazeXRange(world);
    pill(ctx, 0, 0, ready ? '🌸 Q — TURN THE HEDGES NOW' : `🌸 reopening… ${(bloom.readyAt - world.time).toFixed(1)}s`,
      { font: `900 17px ${SANS}`, bg: ready ? '#5a189a' : 'rgba(51,32,77,0.95)', fg: '#f3e8ff', edge: '#e0aaff',
        clamp: [rx0 - X(world.player.x), rx1 - X(world.player.x)] });
    ctx.restore();
  }

  // NEW in v3: rising combo score floaters where the points were earned.
  for (const fl of world.floaters) {
    const age = t - fl.born;
    const a = Math.max(0, 1 - age / 1.5);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = `900 ${fl.text.includes('COMBO') ? 21 : 17}px ${SANS}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(43,29,63,0.9)';
    const fx = X(fl.x), fy = Y(fl.y) - age * cell * 0.85;
    ctx.strokeText(fl.text, fx, fy);
    ctx.fillStyle = fl.color;
    ctx.fillText(fl.text, fx, fy);
    ctx.restore();
  }

  // Particles and rings, in cell space.
  for (const r of world.rings) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, r.life) * 0.85;
    ctx.strokeStyle = r.color; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(X(r.x), Y(r.y), r.r * cell, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  for (const p of world.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(2, p.size * cell), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Pickups and the portal label sit above everything: never hidden.
  for (const s of m.seeds) if (!s.taken) drawSeed(ctx, world, s, X, Y, cell);
  for (const e of m.embers) if (!e.taken) drawFlame(ctx, X(e.x + 0.5), Y(e.y + 0.62), cell * 0.42, t + e.x, '#fb8500');
  for (const f of m.flares) if (!f.taken) drawCrystal(ctx, world, f, X, Y, cell);
  drawPortalLabel(ctx, world, X, Y, cell);

  // Gate countdown banner across the top of the maze.
  if (world.screen === 'playing' && m.gates.length) {
    const frac = Math.max(0, world.gateClock / world.level.gatePeriod);
    const warn = world.gateClock <= 1.0;
    const bw = 380, bx = ox + (cell * m.cols - bw) / 2, by = Math.max(oy - 40, 68);
    rr(ctx, bx, by, bw, 30, 15);
    ctx.fillStyle = warn ? '#c2185b' : 'rgba(51,32,77,0.95)'; ctx.fill();
    ctx.strokeStyle = warn ? '#ffd6e8' : C.brassHi; ctx.lineWidth = 2.2; ctx.stroke();
    rr(ctx, bx + 4, by + 4, (bw - 8) * frac, 22, 11);
    ctx.fillStyle = warn ? 'rgba(255,214,232,0.55)' : 'rgba(255,183,3,0.45)'; ctx.fill();
    text(ctx, warn ? '⚠ THE HEDGES TURN NOW!' : `⚙ ${m.gates.length} HEDGES TURN IN ${world.gateClock.toFixed(1)}s`,
      bx + bw / 2, by + 15.5, { font: `900 15.5px ${SANS}`, color: '#fff7e6', align: 'center' });
  }

  // NEW in v3: live combo pill under the gate banner while a chain runs —
  // multiplier, last points, and the window draining away.
  if (world.screen === 'playing' && world.combo.count >= 2 && t < world.combo.until) {
    const label = `🔥 ×${world.combo.mult} COMBO +${world.combo.lastPoints}`;
    ctx.font = `900 19px ${SANS}`;
    const w = ctx.measureText(label).width + 44, h = 38;
    const bx = ox + (cell * m.cols - w) / 2, by = oy + 24;
    rr(ctx, bx, by, w, h, h / 2);
    ctx.fillStyle = 'rgba(74,32,4,0.96)'; ctx.fill();
    ctx.strokeStyle = C.gold; ctx.lineWidth = 2.6; ctx.stroke();
    const left = Math.max(0, (world.combo.until - t) / TUNING.comboWindowSec);
    rr(ctx, bx + 5, by + h - 9, (w - 10) * left, 4.5, 2.5);
    ctx.fillStyle = C.gold; ctx.fill();
    text(ctx, label, bx + w / 2, by + h / 2 - 1, { font: `900 19px ${SANS}`, color: '#ffe9a3', align: 'center' });
  }
}

// NEW in v3: a moon-bloom — a big lavender flower with a crescent heart.
// Stand on it and press Q to turn every hedge. While it recharges the
// petals grey out and a ring shows the wait.
function drawMoonBloom(ctx, world, bloom, X, Y, cell) {
  const cx = X(bloom.x + 0.5), cy = Y(bloom.y + 0.5);
  const t = world.time;
  const ready = t >= bloom.readyAt;
  const standing = world.screen === 'playing' && world.standingBloom() === bloom;
  glowDot(ctx, cx, cy, cell * (standing ? 1.5 : 1.15), '#c77dff', ready ? 0.55 : 0.25);
  // Ground ring: full violet when ready, draining arc while recharging.
  ctx.save();
  ctx.lineWidth = Math.max(3, cell * 0.08); ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(90,24,154,0.45)';
  ctx.beginPath(); ctx.arc(cx, cy, cell * 0.52, 0, Math.PI * 2); ctx.stroke();
  const frac = ready ? 1 : Math.max(0, 1 - (bloom.readyAt - t) / TUNING.moonBloomCooldownSec);
  ctx.strokeStyle = ready ? '#e0aaff' : '#9d4edd';
  ctx.beginPath(); ctx.arc(cx, cy, cell * 0.52, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
  ctx.restore();
  // Eight big petals, slowly breathing.
  const breathe = 1 + Math.sin(t * 2.4 + bloom.x) * 0.05 + (standing ? 0.24 : 0);
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i / 8) * Math.PI * 2 + Math.sin(t * 0.8) * 0.06);
    const pg = ctx.createLinearGradient(0, 0, 0, -cell * 0.52 * breathe);
    if (ready) { pg.addColorStop(0, '#9d4edd'); pg.addColorStop(1, '#f3e8ff'); }
    else { pg.addColorStop(0, '#6d5a8a'); pg.addColorStop(1, '#b8a8cc'); }
    ctx.fillStyle = pg;
    ctx.strokeStyle = ready ? '#5a189a' : '#4a3a66'; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -cell * 0.10);
    ctx.quadraticCurveTo(cell * 0.20 * breathe, -cell * 0.34 * breathe, 0, -cell * 0.54 * breathe);
    ctx.quadraticCurveTo(-cell * 0.20 * breathe, -cell * 0.34 * breathe, 0, -cell * 0.10);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // Golden heart with a crescent moon.
  const hg = ctx.createRadialGradient(-cell * 0.05, -cell * 0.06, cell * 0.03, 0, 0, cell * 0.24);
  hg.addColorStop(0, '#fff3c4'); hg.addColorStop(1, ready ? '#f59e0b' : '#b08968');
  ctx.fillStyle = hg;
  ctx.strokeStyle = '#7c4a03'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, cell * 0.23, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  text(ctx, '☾', 0, 1, { font: `900 ${Math.max(15, cell * 0.34)}px ${SANS}`, color: '#5a189a', align: 'center' });
  ctx.restore();
  if (!standing) {
    pill(ctx, cx, cy - cell * 0.78, '🌸 MOON-BLOOM',
      { font: `900 11.5px ${SANS}`, bg: 'rgba(60,9,108,0.94)', fg: '#f3e8ff', edge: '#c77dff', clamp: mazeXRange(world) });
  }
}

// Golden footprint route: every cell the keeper has walked, joined up.
function drawVisitedFootprints(ctx, world, X, Y, cell) {
  const path = world.visitedPath;
  if (!path || path.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(251,133,0,0.55)';
  ctx.lineWidth = Math.max(5, cell * 0.20);
  ctx.beginPath();
  path.forEach((c, i) => {
    const px = X(c.x + 0.5), py = Y(c.y + 0.5);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,247,230,0.9)';
  ctx.lineWidth = Math.max(2, cell * 0.07);
  ctx.setLineDash([1, cell * 0.30]);
  ctx.beginPath();
  path.forEach((c, i) => {
    const px = X(c.x + 0.5), py = Y(c.y + 0.5);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();
}

// The dash's burning ember trail: a line of flames that stuns wraiths.
function drawEmberTrail(ctx, world, X, Y, cell) {
  for (const p of world.emberTrail) {
    const left = Math.max(0, p.until - world.time) / TUNING.emberTrailLifeSec;
    if (left <= 0) continue;
    glowDot(ctx, X(p.x), Y(p.y), cell * 0.62, '#fb8500', 0.55 * left);
    drawFlame(ctx, X(p.x), Y(p.y) + cell * 0.18, cell * 0.42 * (0.5 + left * 0.6),
      world.time * 1.6 + p.x * 3 + p.y, '#fb8500');
  }
}

// Flare wind-leaves streaming along the true route toward the exit.
function drawExitHintLeaves(ctx, world, X, Y, cell) {
  const path = world.exitHintPath;
  if (!path || path.length < 2) return;
  const fade = Math.min(1, (world.exitHintUntil - world.time) / 1.2);
  ctx.save();
  ctx.globalAlpha = 0.95 * fade;
  for (let i = 1; i < Math.min(path.length, 10); i++) {
    const a = path[i - 1], b = path[i];
    const wob = Math.sin(world.time * 6 - i * 0.9) * 0.08;
    const cx = X((a.x + b.x) / 2 + 0.5), cy = Y((a.y + b.y) / 2 + 0.5 + wob);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(ang);
    ctx.fillStyle = '#2f9e57';
    ctx.strokeStyle = '#fff7e6'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cell * 0.42, 0);
    ctx.quadraticCurveTo(0, -cell * 0.32, -cell * 0.42, 0);
    ctx.quadraticCurveTo(0, cell * 0.32, cell * 0.42, 0);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#14532d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-cell * 0.36, 0); ctx.lineTo(cell * 0.36, 0); ctx.stroke();
    ctx.fillStyle = '#ffb703';
    ctx.beginPath(); ctx.arc(cell * 0.30, 0, cell * 0.07, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function hedgeSegment(ctx, x0, y0, x1, y1, cell, seedA, seedB) {
  ctx.save();
  ctx.lineCap = 'round';
  // v3 pseudo-3D hedge: cast shadow low-right, dark side wall, thick body,
  // sunlit top face — thickness you can read at 25% zoom, almost no speckle.
  ctx.strokeStyle = 'rgba(43,29,63,0.38)'; ctx.lineWidth = cell * 0.52;
  ctx.beginPath(); ctx.moveTo(x0 + cell * 0.05, y0 + cell * 0.13); ctx.lineTo(x1 + cell * 0.05, y1 + cell * 0.13); ctx.stroke();
  ctx.strokeStyle = C.hedgeShadow; ctx.lineWidth = cell * 0.48;
  ctx.beginPath(); ctx.moveTo(x0, y0 + cell * 0.05); ctx.lineTo(x1, y1 + cell * 0.05); ctx.stroke();
  ctx.strokeStyle = C.hedge; ctx.lineWidth = cell * 0.42;
  ctx.beginPath(); ctx.moveTo(x0, y0 - cell * 0.02); ctx.lineTo(x1, y1 - cell * 0.02); ctx.stroke();
  ctx.strokeStyle = C.hedgeHi; ctx.lineWidth = cell * 0.20;
  ctx.beginPath(); ctx.moveTo(x0, y0 - cell * 0.11); ctx.lineTo(x1, y1 - cell * 0.11); ctx.stroke();
  ctx.strokeStyle = 'rgba(220,255,225,0.55)'; ctx.lineWidth = Math.max(1.6, cell * 0.055);
  ctx.beginPath(); ctx.moveTo(x0, y0 - cell * 0.185); ctx.lineTo(x1, y1 - cell * 0.185); ctx.stroke();
  // Two soft leaf puffs per segment, stable — calm, not confetti.
  for (let i = 0; i < 2; i++) {
    const f = 0.22 + hash2(seedA * 7 + i, seedB * 11) * 0.56;
    const lx = x0 + (x1 - x0) * f + (hash2(seedB + i, seedA) - 0.5) * cell * 0.12;
    const ly = y0 + (y1 - y0) * f - cell * 0.09 + (hash2(seedA + i, seedB + 3) - 0.5) * cell * 0.08;
    ctx.fillStyle = 'rgba(126,212,145,0.50)';
    ctx.beginPath(); ctx.arc(lx, ly, Math.max(2.2, cell * 0.085), 0, Math.PI * 2); ctx.fill();
    if (hash2(seedA + i * 3, seedB + 21) > 0.86) {
      ctx.fillStyle = hash2(seedB + i, seedA + 5) > 0.5 ? '#ff8fab' : '#ffd166';
      ctx.beginPath(); ctx.arc(lx + cell * 0.05, ly - cell * 0.05, Math.max(2, cell * 0.07), 0, Math.PI * 2); ctx.fill();
    }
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
  // Pale stone posts where hedges meet — small and quiet in v3.
  for (let y = 0; y <= m.rows; y++) for (let x = 0; x <= m.cols; x++) {
    ctx.fillStyle = 'rgba(232,220,192,0.85)';
    ctx.beginPath(); ctx.arc(X(x), Y(y), Math.max(1.8, cell * 0.065), 0, Math.PI * 2); ctx.fill();
  }
}

function edgeEnds(gate, X, Y) {
  const { x, y, side } = parseEdge(gate.edge ?? gate);
  return side === 'e'
    ? { x0: X(x + 1), y0: Y(y), x1: X(x + 1), y1: Y(y + 1), mx: X(x + 1), my: Y(y + 0.5), vertical: true }
    : { x0: X(x), y0: Y(y + 1), x1: X(x + 1), y1: Y(y + 1), mx: X(x + 0.5), my: Y(y + 1), vertical: false };
}

// v3 gate: a brass door leaf spanning the whole corridor on a centre hinge.
// Shut, the leaf lies along the hedge line; open, it has swung a quarter
// turn into the corridor; mid-turn (gate.anim) it visibly swings between
// the two. Stone-brass posts cap both ends, a big gear rides the hinge with
// a countdown ring and a curved direction arrow. Only the gate nearest the
// keeper gets the TURN! pill — the rest just show their rings.
function drawGate(ctx, world, gate, X, Y, cell, isNearest = false) {
  const e = edgeEnds(gate, X, Y);
  const warn = world.screen === 'playing' && world.gateClock <= 1.0;
  const turning = gate.anim > 0.04;
  // Leaf angle: 0 = along the edge (shut), PI/2 = swung open. anim counts
  // 1 -> 0 after a flip, easing the leaf from its old pose to the new one.
  const target = gate.open ? Math.PI / 2 : 0;
  const prev = gate.open ? 0 : Math.PI / 2;
  const f = gate.anim * gate.anim * (3 - 2 * gate.anim); // smoothstep
  const swing = target + (prev - target) * f;
  const baseAng = e.vertical ? Math.PI / 2 : 0; // direction along the edge
  const ang = baseAng + swing;

  if (warn && isNearest) glowDot(ctx, e.mx, e.my, cell * 1.15, '#ff2e7e', 0.45 + 0.2 * Math.sin(world.time * 14));
  // Threshold line across the corridor mouth.
  ctx.save();
  ctx.strokeStyle = gate.open ? 'rgba(185,126,30,0.55)' : 'rgba(107,74,8,0.65)';
  ctx.lineWidth = Math.max(3, cell * 0.08); ctx.setLineDash([cell * 0.14, cell * 0.11]);
  ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
  ctx.restore();

  // The door leaf itself: thick brass slab with planks and rivets.
  ctx.save();
  ctx.translate(e.mx, e.my);
  ctx.rotate(ang);
  const L = cell * 1.06, T = cell * 0.34;
  ctx.fillStyle = 'rgba(43,29,63,0.35)';
  rr(ctx, -L / 2 + cell * 0.04, -T / 2 + cell * 0.09, L, T, T * 0.42); ctx.fill();
  const slab = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
  slab.addColorStop(0, warn ? '#ffd6e8' : '#ffe1a0');
  slab.addColorStop(0.45, warn ? '#ff8fab' : '#e8a83e');
  slab.addColorStop(1, warn ? '#c2185b' : '#9a6414');
  ctx.fillStyle = slab;
  ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = Math.max(2.2, cell * 0.055);
  rr(ctx, -L / 2, -T / 2, L, T, T * 0.42); ctx.fill(); ctx.stroke();
  // Plank seams across the leaf.
  ctx.strokeStyle = 'rgba(107,74,8,0.75)'; ctx.lineWidth = Math.max(1.8, cell * 0.045);
  for (const fx of [-0.30, -0.10, 0.10, 0.30]) {
    ctx.beginPath(); ctx.moveTo(L * fx, -T / 2 + 2); ctx.lineTo(L * fx, T / 2 - 2); ctx.stroke();
  }
  // Rivets along both rails.
  ctx.fillStyle = '#6b4a08';
  for (const fx of [-0.42, -0.20, 0.20, 0.42]) for (const fy of [-0.32, 0.32]) {
    ctx.beginPath(); ctx.arc(L * fx, T * fy, Math.max(1.8, cell * 0.045), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // Posts at both ends of the corridor mouth: stone base, brass cap.
  for (const [px, py] of [[e.x0, e.y0], [e.x1, e.y1]]) {
    ctx.fillStyle = '#8d7bb5';
    ctx.strokeStyle = '#4a3566'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, cell * 0.21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = warn ? '#ffd6e8' : C.brassHi;
    ctx.strokeStyle = '#6b4a08';
    ctx.beginPath(); ctx.arc(px, py, cell * 0.135, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(px - cell * 0.045, py - cell * 0.045, cell * 0.04, 0, Math.PI * 2); ctx.fill();
  }

  // Countdown ring + curved direction arrow around the hinge gear.
  const frac = Math.max(0, Math.min(1, world.gateClock / world.level.gatePeriod));
  ctx.save();
  ctx.strokeStyle = 'rgba(51,32,77,0.55)'; ctx.lineWidth = Math.max(3.5, cell * 0.09);
  ctx.beginPath(); ctx.arc(e.mx, e.my, cell * 0.46, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = warn ? '#ff2e7e' : C.gold;
  ctx.beginPath(); ctx.arc(e.mx, e.my, cell * 0.46, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
  const aa = world.time * 1.8 + gate.phase * Math.PI;
  ctx.strokeStyle = warn ? '#ff2e7e' : 'rgba(107,74,8,0.9)';
  ctx.lineWidth = Math.max(2.6, cell * 0.07); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(e.mx, e.my, cell * 0.60, aa, aa + Math.PI * 0.85); ctx.stroke();
  const hx = e.mx + Math.cos(aa + Math.PI * 0.85) * cell * 0.60;
  const hy = e.my + Math.sin(aa + Math.PI * 0.85) * cell * 0.60;
  ctx.fillStyle = warn ? '#ff2e7e' : 'rgba(107,74,8,0.9)';
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(aa + Math.PI * 0.85 + Math.PI / 2);
  ctx.beginPath();
  ctx.moveTo(0, -cell * 0.15); ctx.lineTo(cell * 0.12, cell * 0.09); ctx.lineTo(-cell * 0.12, cell * 0.09);
  ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.restore();

  // Big gear on the hinge, spinning fast while the leaf swings.
  const spin = world.time * 0.7 + gate.anim * 9 + gate.phase * Math.PI;
  ctx.save();
  ctx.translate(e.mx, e.my); ctx.rotate(spin);
  ctx.fillStyle = warn ? '#ffd6e8' : C.brassHi;
  ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = 1.8;
  const gr = cell * 0.30;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-gr * 0.26, -gr * 1.34, gr * 0.52, gr * 0.56);
  }
  ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#6b4a08';
  ctx.beginPath(); ctx.arc(0, 0, gr * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  ctx.beginPath(); ctx.arc(0, 0, gr * 0.18, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  if ((warn || turning) && isNearest) {
    pill(ctx, e.mx, e.my - cell * 0.92, 'TURN!',
      { font: `900 13px ${SANS}`, bg: '#c2185b', fg: '#fff', edge: '#ffd6e8', clamp: mazeXRange(world) });
  }
}

// A fat magenta bramble plugging the corridor, flame badge at its heart.
function drawVine(ctx, world, vine, X, Y, cell) {
  const e = edgeEnds(vine, X, Y);
  const t = world.time;
  ctx.save();
  ctx.lineCap = 'round';
  for (const [off, color, w] of [[0, C.thorn, 0.30], [0.13, '#7f0f3e', 0.20], [-0.13, C.thornHi, 0.16]]) {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(4, cell * w);
    ctx.beginPath();
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const sway = Math.sin(f * Math.PI * 3 + t * 1.3) * cell * 0.13;
      const px = e.x0 + (e.x1 - e.x0) * f + (e.vertical ? sway + off * cell : 0);
      const py = e.y0 + (e.y1 - e.y0) * f + (e.vertical ? 0 : sway + off * cell);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  // Big thorn spikes.
  ctx.fillStyle = '#ffd6e8';
  ctx.strokeStyle = '#7f0f3e'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 7; i++) {
    const f = 0.06 + i * 0.145;
    const px = e.x0 + (e.x1 - e.x0) * f, py = e.y0 + (e.y1 - e.y0) * f;
    const dir = i % 2 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + (e.vertical ? dir * cell * 0.34 : cell * 0.08), py + (e.vertical ? cell * 0.08 : dir * cell * 0.34));
    ctx.lineTo(px + (e.vertical ? 0 : cell * 0.17), py + (e.vertical ? cell * 0.17 : 0));
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  // Dark berries.
  ctx.fillStyle = '#4a0e2e';
  for (let i = 0; i < 5; i++) {
    const f = 0.14 + i * 0.18;
    const px = e.x0 + (e.x1 - e.x0) * f + (e.vertical ? cell * 0.10 : 0);
    const py = e.y0 + (e.y1 - e.y0) * f + (e.vertical ? 0 : cell * 0.10);
    ctx.beginPath(); ctx.arc(px, py, cell * 0.09, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // Flame badge: this is the thing embers burn.
  ctx.fillStyle = '#fff7e6';
  ctx.strokeStyle = C.ember; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(e.mx, e.my, cell * 0.30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  text(ctx, '🔥', e.mx, e.my + 1, { font: `${Math.max(15, cell * 0.42)}px ${SANS}`, align: 'center' });
  const near = world.screen === 'playing' && world.nearestVine()?.vine === vine;
  if (near) {
    glowDot(ctx, e.mx, e.my, cell * 1.1, '#fb8500', 0.5);
    pill(ctx, e.mx, e.my - cell * 0.85, world.embers > 0 ? '🔥 E — BURN VINE' : '🔥 NEED AN EMBER',
      { font: `900 14px ${SANS}`, bg: 'rgba(74,32,4,0.95)', fg: '#ffe3c2', edge: C.ember, clamp: mazeXRange(world) });
  }
}

// v3 portal: a grand arch wider than its cell, a tall light column, and
// when the seeds unseal it the whole thing turns green-gold and shouts.
function drawPortal(ctx, world, X, Y, cell) {
  const m = world.maze, t = world.time;
  const cx = X(m.exit.x + 0.5), cy = Y(m.exit.y + 0.5);
  const open = world.portalOpen;
  const beam = ctx.createLinearGradient(0, cy - cell * 3.6, 0, cy);
  beam.addColorStop(0, open ? 'rgba(74,222,128,0)' : 'rgba(255,183,3,0)');
  beam.addColorStop(1, open ? 'rgba(74,222,128,0.50)' : 'rgba(255,183,3,0.34)');
  ctx.fillStyle = beam;
  ctx.fillRect(cx - cell * 0.52, cy - cell * 3.6, cell * 1.04, cell * 3.6);
  glowDot(ctx, cx, cy, cell * (open ? 2.3 : 1.8), open ? '#4ade80' : '#ffb703', open ? 0.65 : 0.45);
  ctx.save();
  // Ground shadow, then stone pillars and the arch.
  ctx.fillStyle = 'rgba(43,29,63,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.68, cell * 0.85, cell * 0.20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = open ? '#8a5a12' : '#7a6a8f';
  ctx.lineWidth = cell * 0.34; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy + cell * 0.34, cell * 0.78, Math.PI, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - cell * 0.78, cy + cell * 0.34); ctx.lineTo(cx - cell * 0.78, cy + cell * 0.72); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + cell * 0.78, cy + cell * 0.34); ctx.lineTo(cx + cell * 0.78, cy + cell * 0.72); ctx.stroke();
  ctx.strokeStyle = open ? '#4ade80' : '#cbb8e8'; ctx.lineWidth = cell * 0.12;
  ctx.beginPath(); ctx.arc(cx, cy + cell * 0.34, cell * 0.78, Math.PI, 0); ctx.stroke();
  // Pillar capitals.
  for (const s of [-1, 1]) {
    ctx.fillStyle = open ? '#ffd166' : '#d9c8f2';
    ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx + s * cell * 0.78, cy + cell * 0.34, cell * 0.17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // Swirl inside.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = i % 2 ? (open ? '#22c55e' : '#d9a441') : (open ? '#dcfce7' : '#8ecae6');
    ctx.globalAlpha = 0.95 - i * 0.2;
    ctx.lineWidth = Math.max(3.5, cell * (0.16 - i * 0.04));
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.16, cell * (0.58 - i * 0.15),
      t * (open ? 2.6 : 0.8) + i * 2.1, t * (open ? 2.6 : 0.8) + i * 2.1 + Math.PI * 1.35);
    ctx.stroke();
  }
  ctx.restore();
  // Rising sparkles when open.
  if (open) {
    for (let i = 0; i < 7; i++) {
      const f = (t * 0.55 + i / 7) % 1;
      const sx = cx + Math.sin(i * 2.4 + t * 2) * cell * 0.45;
      const sy = cy + cell * 0.5 - f * cell * 2.6;
      ctx.save(); ctx.globalAlpha = 0.9 * (1 - f);
      ctx.fillStyle = '#bbf7d0';
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(2.4, cell * 0.07), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}

function drawPortalLabel(ctx, world, X, Y, cell) {
  const m = world.maze;
  const { oy } = mazeTransform(world);
  const cx = X(m.exit.x + 0.5), cy = Y(m.exit.y + 0.5);
  const open = world.portalOpen;
  // Big seed pips: what the portal still wants (v3: much larger).
  const pipY = Math.max(cy - cell * 1.02, oy + 44);
  for (let i = 0; i < world.level.seeds; i++) {
    const px = cx + (i - (world.level.seeds - 1) / 2) * cell * 0.52;
    ctx.save();
    ctx.fillStyle = i < world.seedsHeld ? C.gold : 'rgba(51,32,77,0.94)';
    ctx.strokeStyle = '#fff7e6'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(px, pipY, cell * 0.215, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (i < world.seedsHeld) {
      text(ctx, '★', px, pipY + 1, { font: `900 ${Math.max(14, cell * 0.32)}px ${SANS}`, color: '#6b4a08', align: 'center' });
    }
    ctx.restore();
  }
  const labelY = Math.max(cy - cell * 1.52, oy + 16);
  pill(ctx, cx, labelY, open ? '✦ EXIT OPEN ✦' : '★ EXIT ★',
    { font: `900 ${Math.max(19, cell * 0.46)}px ${SANS}`,
      bg: open ? '#15803d' : 'rgba(51,32,77,0.96)',
      fg: open ? '#dcfce7' : '#ffe9a3', edge: open ? '#4ade80' : C.gold, clamp: mazeXRange(world) });
}

function drawBrazier(ctx, world, b, X, Y, cell) {
  const cx = X(b.x + 0.5), cy = Y(b.y + 0.66);
  ctx.save();
  ctx.fillStyle = '#6b5a7a';
  ctx.strokeStyle = '#3d2c50'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.40, cy); ctx.lineTo(cx + cell * 0.40, cy);
  ctx.lineTo(cx + cell * 0.22, cy + cell * 0.30); ctx.lineTo(cx - cell * 0.22, cy + cell * 0.30);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillRect(cx - cell * 0.07, cy + cell * 0.30, cell * 0.14, cell * 0.18);
  ctx.restore();
  if (b.lit) drawFlame(ctx, cx, cy + cell * 0.06, cell * 0.46, world.time * 1.4 + b.x, '#fb8500');
  else {
    ctx.fillStyle = '#3a3348';
    ctx.beginPath(); ctx.ellipse(cx, cy, cell * 0.32, cell * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawFlame(ctx, cx, cy, size, t, color) {
  glowDot(ctx, cx, cy - size * 0.4, size * 2.2, color, 0.5);
  for (const [scale, col] of [[1, color], [0.62, '#ffb703'], [0.34, '#fff3c4']]) {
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

// A sun-seed: a little sun with rays and a light column.
function drawSeed(ctx, world, s, X, Y, cell) {
  const cx = X(s.x + 0.5), cy = Y(s.y + 0.5) + Math.sin(world.time * 2.6 + s.x) * cell * 0.06;
  const beam = ctx.createLinearGradient(0, cy - cell * 1.8, 0, cy);
  beam.addColorStop(0, 'rgba(255,183,3,0)'); beam.addColorStop(1, 'rgba(255,183,3,0.35)');
  ctx.fillStyle = beam;
  ctx.fillRect(cx - cell * 0.20, cy - cell * 1.8, cell * 0.40, cell * 1.8);
  glowDot(ctx, cx, cy, cell * 1.35, '#ffb703', 0.8);
  ctx.save();
  ctx.strokeStyle = '#fb8500'; ctx.lineWidth = Math.max(3, cell * 0.09); ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = world.time * 0.9 + (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * cell * 0.40, cy + Math.sin(a) * cell * 0.40);
    ctx.lineTo(cx + Math.cos(a) * cell * 0.58, cy + Math.sin(a) * cell * 0.58);
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(cx - cell * 0.1, cy - cell * 0.12, cell * 0.05, cx, cy, cell * 0.38);
  g.addColorStop(0, '#fff3c4'); g.addColorStop(1, '#f59e0b');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(cx, cy, cell * 0.36, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#7c2d12';
  for (const sd of [-1, 1]) {
    ctx.beginPath(); ctx.arc(cx + sd * cell * 0.13, cy - cell * 0.04, cell * 0.045, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = Math.max(2, cell * 0.05);
  ctx.beginPath(); ctx.arc(cx, cy + cell * 0.06, cell * 0.14, 0.2, Math.PI - 0.2); ctx.stroke();
  ctx.restore();
}

function drawCrystal(ctx, world, f, X, Y, cell) {
  const cx = X(f.x + 0.5), cy = Y(f.y + 0.5) + Math.sin(world.time * 3 + f.y) * cell * 0.06;
  glowDot(ctx, cx, cy, cell * 1.1, '#219ebc', 0.55);
  ctx.save();
  ctx.strokeStyle = '#075985'; ctx.lineWidth = 2;
  ctx.fillStyle = '#aee6ff';
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.48); ctx.lineTo(cx + cell * 0.30, cy);
  ctx.lineTo(cx, cy + cell * 0.48); ctx.lineTo(cx - cell * 0.30, cy);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#219ebc';
  ctx.beginPath(); ctx.moveTo(cx, cy - cell * 0.48); ctx.lineTo(cx + cell * 0.30, cy); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(cx - cell * 0.08, cy - cell * 0.16, cell * 0.06, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// The keeper, oversized: coral cloak, cream hood trim, big lantern.
function drawKeeper(ctx, world, X, Y, cell0) {
  const cell = cell0 * 1.95; // v3: a size bigger again, grounded by shadow
  const p = world.player, t = world.time;
  const cx = X(p.x), cy = Y(p.y);
  const bob = p.moving ? Math.abs(Math.sin(p.bob)) * cell * 0.07 : Math.sin(t * 2.2) * cell * 0.02;
  if (p.invuln > 0 && Math.floor(t * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(43,29,63,0.42)';
  ctx.beginPath(); ctx.ellipse(cx + cell * 0.05, cy + cell * 0.38, cell * 0.40, cell * 0.14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#e4572e'; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.36, cell * 0.42, cell * 0.16, 0, 0, Math.PI * 2); ctx.stroke();
  glowDot(ctx, cx, cy - cell * 0.1, cell * 1.5, '#ffb703', 0.45);
  const sway = p.moving ? Math.sin(p.bob) * cell * 0.05 : 0;
  const cloak = ctx.createLinearGradient(cx, cy - cell * 0.58, cx, cy + cell * 0.38);
  cloak.addColorStop(0, '#ff8c42'); cloak.addColorStop(1, '#d9481c');
  ctx.fillStyle = cloak;
  ctx.strokeStyle = '#8a2a0e'; ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.60 - bob);
  ctx.quadraticCurveTo(cx + cell * 0.38, cy - cell * 0.18 - bob, cx + cell * 0.34 + sway, cy + cell * 0.36);
  ctx.quadraticCurveTo(cx, cy + cell * 0.26, cx - cell * 0.34 + sway, cy + cell * 0.36);
  ctx.quadraticCurveTo(cx - cell * 0.38, cy - cell * 0.18 - bob, cx, cy - cell * 0.60 - bob);
  ctx.fill(); ctx.stroke();
  // Hood with cream trim and face.
  ctx.fillStyle = '#b23a12';
  ctx.beginPath(); ctx.arc(cx, cy - cell * 0.36 - bob, cell * 0.27, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = cell * 0.07;
  ctx.beginPath(); ctx.arc(cx, cy - cell * 0.36 - bob, cell * 0.24, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffd9b3';
  ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.05, cy - cell * 0.34 - bob, cell * 0.19, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#263238';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.05 + s * cell * 0.08, cy - cell * 0.36 - bob, Math.max(1.8, cell * 0.035), 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,92,138,0.65)';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.05 + s * cell * 0.14, cy - cell * 0.27 - bob, cell * 0.05, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = '#8a4a1e'; ctx.lineWidth = Math.max(1.8, cell * 0.04); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx + p.facing * cell * 0.05, cy - cell * 0.28 - bob, cell * 0.08, 0.25, Math.PI - 0.25); ctx.stroke();
  // Teal scarf streaming behind.
  ctx.strokeStyle = '#2ec4b6'; ctx.lineWidth = cell * 0.13;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.18, cy - cell * 0.14 - bob);
  ctx.quadraticCurveTo(cx - p.facing * cell * 0.48, cy - cell * 0.04 - bob + sway, cx - p.facing * cell * 0.60, cy + cell * 0.16 + sway * 1.6);
  ctx.stroke();
  // Big lantern in the leading hand.
  const lx = cx + p.facing * cell * 0.48, ly = cy - cell * 0.02 - bob + Math.sin(t * 3.2) * cell * 0.03;
  glowDot(ctx, lx, ly, cell * 1.0, '#ffb703', 0.8);
  ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = Math.max(2.4, cell * 0.06);
  ctx.beginPath(); ctx.moveTo(cx + p.facing * cell * 0.22, cy - cell * 0.18 - bob); ctx.lineTo(lx, ly - cell * 0.24); ctx.stroke();
  ctx.fillStyle = '#4a2f04';
  rr(ctx, lx - cell * 0.16, ly - cell * 0.24, cell * 0.32, cell * 0.44, cell * 0.07); ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  rr(ctx, lx - cell * 0.105, ly - cell * 0.16, cell * 0.21, cell * 0.28, cell * 0.05); ctx.fill();
  drawFlame(ctx, lx, ly + cell * 0.09, cell * 0.16, t * 1.7, '#fb8500');
  ctx.globalAlpha = 1;
}

// The wraith, oversized: violet sheet, huge eyes, claws and teeth.
function drawWraith(ctx, world, w, X, Y, cell0) {
  const cell = cell0 * 1.82; // v3: bigger, with a grounded shadow
  const cx = X(w.x), cy = Y(w.y) + Math.sin(w.wobble) * cell * 0.06;
  glowDot(ctx, cx, cy, cell * 1.15, '#9d4edd', w.hunting ? 0.65 : 0.42);
  ctx.fillStyle = 'rgba(43,29,63,0.38)';
  ctx.beginPath(); ctx.ellipse(cx + cell * 0.05, cy + cell * 0.50, cell * 0.40, cell * 0.13, 0, 0, Math.PI * 2); ctx.fill();
  const body = ctx.createLinearGradient(cx, cy - cell * 0.55, cx, cy + cell * 0.5);
  body.addColorStop(0, '#c77dff');
  body.addColorStop(1, 'rgba(90,24,154,0.82)');
  ctx.fillStyle = body;
  ctx.strokeStyle = '#3c096c'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.36, cy + cell * 0.44);
  ctx.quadraticCurveTo(cx - cell * 0.46, cy - cell * 0.34, cx, cy - cell * 0.58);
  ctx.quadraticCurveTo(cx + cell * 0.46, cy - cell * 0.34, cx + cell * 0.36, cy + cell * 0.44);
  for (let i = 0; i < 4; i++) {
    const fx = cx + cell * 0.36 - (i + 0.5) * cell * 0.18;
    ctx.quadraticCurveTo(fx, cy + cell * (0.44 + (i % 2 ? 0.18 : -0.02) + Math.sin(w.wobble * 2 + i) * 0.05), fx - cell * 0.09, cy + cell * 0.44);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // Claws reaching for the keeper.
  ctx.strokeStyle = '#e0aaff'; ctx.lineWidth = Math.max(2.6, cell * 0.07); ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + s * cell * 0.34, cy + cell * (0.02 + i * 0.10));
      ctx.quadraticCurveTo(cx + s * cell * 0.56, cy + cell * (0.06 + i * 0.12),
        cx + s * cell * 0.62, cy + cell * (0.20 + i * 0.12));
      ctx.stroke();
    }
  }
  if (w.stun > 0) {
    // Spiral-dizzy eyes and a label pill that survives shrinking.
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(cx + s * cell * 0.16, cy - cell * 0.18, cell * 0.13, 0, Math.PI * 2); ctx.fill();
      text(ctx, '✦', cx + s * cell * 0.16, cy - cell * 0.17,
        { font: `900 ${cell * 0.30}px ${SANS}`, color: '#219ebc', align: 'center' });
    }
    pill(ctx, cx, cy - cell * 0.82, '💫 STUNNED',
      { font: `900 ${Math.max(14, cell * 0.30)}px ${SANS}`, bg: 'rgba(7,89,133,0.96)', fg: '#d8f4ff', edge: '#7fd4ff', clamp: mazeXRange(world) });
  } else {
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(cx + s * cell * 0.16, cy - cell * 0.18, cell * 0.115, cell * 0.15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = w.hunting ? '#e63946' : '#2a1a4a';
      ctx.beginPath(); ctx.arc(cx + s * cell * 0.16, cy - cell * 0.16, cell * 0.062, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(cx + s * cell * 0.16 + cell * 0.025, cy - cell * 0.19, cell * 0.022, 0, Math.PI * 2); ctx.fill();
    }
    // Angry brows when hunting.
    if (w.hunting) {
      ctx.strokeStyle = '#3c096c'; ctx.lineWidth = Math.max(2.6, cell * 0.06);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * cell * 0.28, cy - cell * 0.38);
        ctx.lineTo(cx + s * cell * 0.06, cy - cell * 0.30);
        ctx.stroke();
      }
    }
    // Tooth grin.
    ctx.fillStyle = '#2a0a44';
    ctx.beginPath();
    ctx.ellipse(cx, cy + cell * 0.10, cell * 0.17, cell * 0.12, 0, 0, Math.PI);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 4; i++) {
      const tx = cx - cell * 0.13 + i * cell * 0.085;
      ctx.beginPath();
      ctx.moveTo(tx, cy + cell * 0.10); ctx.lineTo(tx + cell * 0.04, cy + cell * 0.20); ctx.lineTo(tx + cell * 0.08, cy + cell * 0.10);
      ctx.closePath(); ctx.fill();
    }
  }
  if (w.hunting && w.stun <= 0) {
    pill(ctx, cx, cy - cell * 0.84, '!',
      { font: `900 ${Math.max(18, cell * 0.42)}px ${SANS}`, bg: '#e63946', fg: '#fff', edge: '#ffd6da', clamp: mazeXRange(world) });
  }
}

// ------------------------------------------------------------------ HUD ----
function drawHud(ctx, world) {
  rr(ctx, 12, 8, VIEW.w - 24, 56, 16);
  ctx.fillStyle = 'rgba(51,32,77,0.96)'; ctx.fill();
  ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 2; ctx.stroke();

  text(ctx, '🌿 EMBERROOT', 30, 28, { font: `900 22px ${SERIF}`, color: '#ffe9a3' });
  text(ctx, `Level ${world.levelIndex + 1}/${LEVELS.length} · ${world.level.name} · ${world.maze.gates.length} turning gates`,
    30, 51, { font: `700 13.5px ${SANS}`, color: C.dim });

  // Timer, centre stage: the run is timed and counted.
  const overPar = world.elapsed > world.level.par;
  text(ctx, `⏱ ${fmtTime(world.elapsed)}`, VIEW.w / 2 - 10, 30,
    { font: `900 34px ${SANS}`, color: overPar ? '#ffb3c6' : '#fff', align: 'center' });
  text(ctx, `par ${fmtTime(world.level.par)} · ${world.steps} steps · map ${world.exploredPct}%`,
    VIEW.w / 2 - 10, 53, { font: `700 13px ${SANS}`, color: C.dim, align: 'center' });

  // Hearts, seeds, tools on the right — big chips.
  let x = VIEW.w - 28;
  const chip = (label, color) => {
    ctx.font = `900 18px ${SANS}`;
    const w = ctx.measureText(label).width + 26;
    x -= w;
    rr(ctx, x, 18, w, 36, 18);
    ctx.fillStyle = 'rgba(74,44,110,0.97)'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, label, x + w / 2, 37, { font: `900 18px ${SANS}`, color: '#fff', align: 'center' });
    x -= 9;
  };
  chip(`💎 ${world.flares}`, '#7fd4ff');
  chip(`🔥 ${world.embers}`, C.ember);
  chip(`🌞 ${world.seedsHeld}/${world.level.seeds}`, C.gold);
  chip(`${'❤️'.repeat(Math.max(0, world.hearts))}${'🖤'.repeat(Math.max(0, TUNING.hearts - world.hearts))}`, '#ff5c8a');
}

// v3 side panel, slimmed hard: map title + %, objective in big type with a
// seed bar, three fat tool tiles (icon + count + key, no small print), the
// combo score, the dash bar, one line for the cost of being caught.
// Everything left earns its pixels; nothing overlaps, nothing truncates.
function drawPanel(ctx, world, input) {
  const { x, y, w, h } = PANEL;
  rr(ctx, x, y, w, h, 18);
  ctx.fillStyle = 'rgba(51,32,77,0.96)'; ctx.fill();
  ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 2; ctx.stroke();
  const px = x + 14, pw = w - 28;
  let cy = y + 26;

  text(ctx, '🗺 MAP', px, cy, { font: `900 17px ${SANS}`, color: '#ffe9a3' });
  text(ctx, `${world.exploredPct}%`, x + w - 14, cy, { font: `900 24px ${SANS}`, color: C.gold, align: 'right' });
  cy += 15;
  cy = drawMinimap(ctx, world, px, cy, pw) + 18;

  // Objective, big: seeds with a filling bar, then the portal line.
  text(ctx, world.portalOpen ? '✅' : '🌞', px, cy, { font: '20px ' + SANS });
  text(ctx, `Sun-seeds  ${world.seedsHeld}/${world.level.seeds}`, px + 30, cy,
    { font: `900 18px ${SANS}`, color: world.portalOpen ? '#8fe3b0' : '#fff' });
  cy += 17;
  rr(ctx, px + 30, cy, pw - 30, 13, 6.5); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
  if (world.seedsHeld > 0) {
    rr(ctx, px + 30, cy, (pw - 30) * (world.seedsHeld / world.level.seeds), 13, 6.5);
    ctx.fillStyle = world.portalOpen ? '#4ade80' : C.gold; ctx.fill();
  }
  cy += 28;
  text(ctx, world.portalOpen ? '✅' : '★', px, cy, { font: '20px ' + SANS, color: C.gold });
  text(ctx, world.portalOpen ? 'EXIT OPEN — run!' : 'Reach the EXIT', px + 30, cy,
    { font: `900 18px ${SANS}`, color: world.portalOpen ? '#8fe3b0' : '#fff' });
  cy += 27;
  text(ctx, '⏱', px, cy, { font: '17px ' + SANS });
  text(ctx, world.elapsed <= world.level.par
    ? `Beat par ${fmtTime(world.level.par)}`
    : `Par ${fmtTime(world.level.par)} passed`, px + 30, cy,
    { font: `800 16px ${SANS}`, color: world.elapsed <= world.level.par ? '#fff' : '#ffb3c6' });
  cy += 34;

  // Three fat tool tiles: burn (E), flare (F), moon-bloom turn (Q).
  const near = world.nearestVine();
  const bloom = world.standingBloom();
  const bloomReady = bloom && world.time >= bloom.readyAt;
  const tileW = (pw - 16) / 3;
  toolTile(ctx, world, input, px, cy, tileW, 'burn', '🔥', `×${world.embers}`, 'E',
    world.embers > 0 && !!near);
  toolTile(ctx, world, input, px + tileW + 8, cy, tileW, 'flare', '💎', `×${world.flares}`, 'F',
    false);
  toolTile(ctx, world, input, px + (tileW + 8) * 2, cy, tileW, 'bloom', '🌸',
    bloom ? (bloomReady ? 'NOW!' : `${Math.ceil(bloom.readyAt - world.time)}s`) : 'Q turn', 'Q',
    !!bloomReady);
  cy += 96;

  // Ember dash bar.
  text(ctx, '🔥 EMBER DASH — trail stuns 👻', px, cy,
    { font: `900 13px ${SANS}`, color: '#ffc59e' });
  cy += 13;
  rr(ctx, px, cy, pw, 14, 7); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
  rr(ctx, px, cy, pw * world.player.stamina, 14, 7);
  const dg = ctx.createLinearGradient(px, 0, px + pw, 0);
  dg.addColorStop(0, '#fb8500'); dg.addColorStop(1, '#ffb703');
  ctx.fillStyle = dg; ctx.fill();
  cy += 36;

  // Combo score box: live multiplier or the banked total, always legible.
  const comboLive = world.combo.count >= 2 && world.time < world.combo.until;
  rr(ctx, px, cy, pw, 56, 14);
  ctx.fillStyle = comboLive ? 'rgba(122,58,4,0.85)' : 'rgba(69,42,104,0.85)'; ctx.fill();
  ctx.strokeStyle = comboLive ? C.gold : C.panelEdge; ctx.lineWidth = comboLive ? 2.6 : 1.8; ctx.stroke();
  text(ctx, comboLive ? `🔥 ×${world.combo.mult} COMBO` : '🔥 COMBO',
    px + 14, cy + 19, { font: `900 17px ${SANS}`, color: comboLive ? '#ffe9a3' : C.dim });
  text(ctx, `${world.combo.score} pts`, px + pw - 14, cy + 19,
    { font: `900 17px ${SANS}`, color: '#fff', align: 'right' });
  text(ctx, world.combo.best >= 2 ? `best chain ×${world.combo.best} · score ${world.score}` : `chain seed·burn·stun · score ${world.score}`,
    px + 14, cy + 41, { font: `700 12.5px ${SANS}`, color: C.dim });
  cy += 70;

  // The cost of a wrong turn, one line, nobody can miss it.
  rr(ctx, px, cy, pw, 44, 14);
  ctx.fillStyle = 'rgba(90,24,154,0.55)'; ctx.fill();
  ctx.strokeStyle = '#c77dff'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, '👻 caught:  −1 ❤️  +8s', px + pw / 2, cy + 23,
    { font: `900 17px ${SANS}`, color: '#fff', align: 'center' });
  cy += 60;

  text(ctx, 'WASD move · Shift dash', px + pw / 2, cy,
    { font: `700 12.5px ${SANS}`, color: C.dim, align: 'center' });
  cy += 20;
  text(ctx, 'E burn · F flare · Q bloom · P pause', px + pw / 2, cy,
    { font: `700 12.5px ${SANS}`, color: C.dim, align: 'center' });
}

// One fat tool tile: big icon, count, key pill. No subtitle, no overlap.
function toolTile(ctx, world, input, x, y, w, id, icon, count, key, hot) {
  const h = 88;
  const hover = input && input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
  rr(ctx, x, y, w, h, 14);
  ctx.fillStyle = hot ? '#8a5a12' : hover ? '#5b3a86' : '#452a68';
  ctx.fill();
  ctx.strokeStyle = hot ? C.gold : C.panelEdge; ctx.lineWidth = hot ? 2.8 : 1.8; ctx.stroke();
  text(ctx, icon, x + w / 2, y + 27, { font: '32px ' + SANS, align: 'center' });
  text(ctx, count, x + w / 2, y + 55, { font: `900 16px ${SANS}`, color: hot ? '#ffe9a3' : '#fff', align: 'center' });
  rr(ctx, x + w / 2 - 17, y + 66, 34, 17, 8.5);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  text(ctx, key, x + w / 2, y + 75, { font: `900 12px ${SANS}`, color: '#ffe9a3', align: 'center' });
  world.buttons.push({ id, x, y, w, h });
}

// High-contrast minimap: cream parchment, gold explored, thick green walls,
// oversized player / exit / wraith markers.
function drawMinimap(ctx, world, x, y, w) {
  const m = world.maze;
  const cell = Math.min(w / m.cols, 196 / m.rows);
  const mw = cell * m.cols, mh = cell * m.rows;
  const ox = x + (w - mw) / 2;
  rr(ctx, ox - 7, y - 7, mw + 14, mh + 14, 12);
  ctx.fillStyle = C.parchment; ctx.fill();
  ctx.strokeStyle = C.brass; ctx.lineWidth = 2.4; ctx.stroke();
  for (let cy = 0; cy < m.rows; cy++) for (let cx = 0; cx < m.cols; cx++) {
    ctx.fillStyle = world.explored[cy][cx]
      ? ((cx + cy) % 2 ? '#f2d492' : '#f7ead0')
      : '#a79fc4';
    ctx.fillRect(ox + cx * cell, y + cy * cell, cell, cell);
  }
  // Golden footprint route on the map too.
  if (world.visitedPath && world.visitedPath.length > 1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(251,133,0,0.85)';
    ctx.lineWidth = Math.max(2.4, cell * 0.34);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    world.visitedPath.forEach((c, i) => {
      const px = ox + (c.x + 0.5) * cell, py = y + (c.y + 0.5) * cell;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = '#14532d'; ctx.lineWidth = Math.max(2, cell * 0.34); ctx.lineCap = 'round';
  for (let cy = 0; cy < m.rows; cy++) for (let cx = 0; cx < m.cols; cx++) {
    if (!world.explored[cy][cx]) continue;
    const c = m.cells[cy][cx];
    const seg = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(ox + x0 * cell, y + y0 * cell); ctx.lineTo(ox + x1 * cell, y + y1 * cell); ctx.stroke(); };
    if (c.n) seg(cx, cy, cx + 1, cy);
    if (c.w) seg(cx, cy, cx, cy + 1);
    if (cx === m.cols - 1 && c.e) seg(cx + 1, cy, cx + 1, cy + 1);
    if (cy === m.rows - 1 && c.s) seg(cx, cy + 1, cx + 1, cy + 1);
  }
  for (const g of m.gates) {
    const { x: gx, y: gy } = parseEdge(g.edge);
    if (!world.explored[gy][gx]) continue;
    const e = edgeEnds(g, (v) => ox + v * cell, (v) => y + v * cell);
    ctx.strokeStyle = g.open ? 'rgba(185,126,30,0.55)' : '#b45309';
    ctx.lineWidth = Math.max(3, cell * 0.42);
    ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
  }
  for (const v of m.vines) {
    if (v.burned) continue;
    const { x: vx, y: vy } = parseEdge(v.edge);
    if (!world.explored[vy][vx]) continue;
    const e = edgeEnds(v, (val) => ox + val * cell, (val) => y + val * cell);
    ctx.strokeStyle = C.thorn;
    ctx.lineWidth = Math.max(3, cell * 0.42);
    ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
  }
  for (const s of m.seeds) {
    if (s.taken || !world.explored[s.y][s.x]) continue;
    glowDot(ctx, ox + (s.x + 0.5) * cell, y + (s.y + 0.5) * cell, cell * 0.8, '#ffb703', 0.9);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(ox + (s.x + 0.5) * cell, y + (s.y + 0.5) * cell, Math.max(3.6, cell * 0.36), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  for (const b of m.moonBlooms) { // v3: moon-blooms marked once explored
    if (!world.explored[b.y][b.x]) continue;
    const bx = ox + (b.x + 0.5) * cell, by = y + (b.y + 0.5) * cell;
    glowDot(ctx, bx, by, cell * 0.85, '#c77dff', 0.9);
    ctx.fillStyle = '#e0aaff';
    ctx.strokeStyle = '#5a189a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(bx, by, Math.max(3.8, cell * 0.38), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text(ctx, '☾', bx, by + 0.5, { font: `900 ${Math.max(9, cell * 0.55)}px ${SANS}`, color: '#5a189a', align: 'center' });
  }
  // Exit is always marked, big.
  const ex = ox + (m.exit.x + 0.5) * cell, ey = y + (m.exit.y + 0.5) * cell;
  glowDot(ctx, ex, ey, cell * 1.3, '#ffb703', 0.95);
  ctx.fillStyle = '#8a5a12';
  ctx.beginPath(); ctx.arc(ex, ey, Math.max(8, cell * 0.62), 0, Math.PI * 2); ctx.fill();
  text(ctx, '★', ex, ey + 1, { font: `900 ${Math.max(14, cell * 1.0)}px ${SANS}`, color: '#ffe9a3', align: 'center' });
  for (const w of world.wraiths) {
    const wc = world.cellOf(w);
    if (!world.explored[wc.y]?.[wc.x]) continue;
    ctx.fillStyle = C.wraith;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox + w.x * cell, y + w.y * cell, Math.max(4.4, cell * 0.42), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ox + w.x * cell, y + w.y * cell, Math.max(1.8, cell * 0.16), 0, Math.PI * 2); ctx.fill();
  }
  const p = world.player;
  glowDot(ctx, ox + p.x * cell, y + p.y * cell, cell * 1.1, '#e4572e', 0.95);
  ctx.fillStyle = '#e4572e';
  ctx.beginPath(); ctx.arc(ox + p.x * cell, y + p.y * cell, Math.max(5.4, cell * 0.48), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(ox + p.x * cell, y + p.y * cell, Math.max(2.2, cell * 0.20), 0, Math.PI * 2); ctx.fill();
  return y + mh + 7;
}

// --------------------------------------------------------------- screens ----
function dim(ctx, alpha = 0.55) {
  ctx.fillStyle = `rgba(30,16,48,${alpha})`;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
}

function bigButton(ctx, world, input, x, y, w, h, id, label, primary = false) {
  const hover = input && input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
  rr(ctx, x, y, w, h, 16);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  if (primary) { g.addColorStop(0, hover ? '#ffd97a' : '#ffb703'); g.addColorStop(1, '#fb8500'); }
  else { g.addColorStop(0, hover ? '#6d439e' : '#4a2c6e'); g.addColorStop(1, '#3a2158'); }
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = primary ? '#fff3c4' : C.panelEdge; ctx.lineWidth = 2.2; ctx.stroke();
  let fs = h > 52 ? 22 : 18;
  ctx.font = `900 ${fs}px ${SANS}`;
  while (ctx.measureText(label).width > w - 28 && fs > 12) { fs -= 1; ctx.font = `900 ${fs}px ${SANS}`; }
  text(ctx, label, x + w / 2, y + h / 2 + 1, {
    font: `900 ${fs}px ${SANS}`, color: primary ? '#4a2f04' : '#fff', align: 'center',
  });
  world.buttons.push({ id, x, y, w, h });
}

function drawToast(ctx, world) {
  ctx.font = `900 19px ${SANS}`;
  const w = ctx.measureText(world.toast.text).width + 52;
  const x = (MAZE_BOX.x + MAZE_BOX.w / 2) - w / 2, y = VIEW.h - 58;
  rr(ctx, x, y, w, 46, 23);
  ctx.fillStyle = 'rgba(51,32,77,0.97)'; ctx.fill();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2.4; ctx.stroke();
  text(ctx, world.toast.text, x + w / 2, y + 23.5, { font: `900 19px ${SANS}`, color: '#ffe9a3', align: 'center' });
}

function drawIntro(ctx, world) {
  const a = Math.min(1, world.intro / 0.8, (2.6 - world.intro) / 0.35 + 0.2);
  ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a));
  const cx = MAZE_BOX.x + MAZE_BOX.w / 2, cy = 158;
  rr(ctx, cx - 340, cy - 56, 680, 112, 20);
  ctx.fillStyle = 'rgba(51,32,77,0.96)'; ctx.fill();
  ctx.strokeStyle = C.brassHi; ctx.lineWidth = 2.6; ctx.stroke();
  text(ctx, `LEVEL ${world.levelIndex + 1} — ${world.level.name.toUpperCase()}`, cx, cy - 26,
    { font: `900 30px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, world.level.blurb, cx, cy + 8, { font: `700 16.5px ${SANS}`, color: C.ink, align: 'center' });
  text(ctx, `🌞 gather ${world.level.seeds} sun-seeds   ·   ⚙ ${world.maze.gates.length} hedges turn every ${world.level.gatePeriod}s   ·   par ${fmtTime(world.level.par)}`,
    cx, cy + 36, { font: `800 15px ${SANS}`, color: C.dim, align: 'center' });
  ctx.restore();
}

function drawTitle(ctx, world, input) {
  dim(ctx, 0.60);
  const x = 118, y = 74, w = 700, h = 652;
  rr(ctx, x, y, w, h, 26);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(74,44,110,0.98)'); g.addColorStop(1, 'rgba(43,29,63,0.98)');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 3; ctx.stroke();
  const cx = x + w / 2;
  text(ctx, '🌿 EMBERROOT 🌿', cx, y + 60, { font: `900 58px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, 'THE LIVING MAZE', cx, y + 104, { font: `900 21px ${SANS}`, color: '#7ed491', align: 'center' });
  text(ctx, 'The hedges turn. The thorns choke the shortcuts. Carry the light out.', cx, y + 134,
    { font: `italic 700 17px ${SERIF}`, color: C.dim, align: 'center' });

  const how = [
    ['⚙', 'Turning hedges', 'Brass gates swing shut and open on a timer — routes change under you.'],
    ['🌸', 'Moon-bloom switch', 'Stand on a moon-bloom and press Q: every hedge turns NOW, on your timing.'],
    ['🔥', 'Burn thorns, dash in fire', 'Embers (E) burn vine shortcuts. Dashing leaves an ember trail that stuns wraiths.'],
    ['🌞', 'Sun-seeds, portal & combo', 'Gather every seed to unseal the EXIT. Chain seed·burn·stun fast for ×2 ×3 combo points.'],
    ['👻', 'Mind the wraiths', 'Caught means −1 ❤️, +8 seconds, and waking at the last lit brazier.'],
  ];
  let cy = y + 166;
  for (const [icon, head, body] of how) {
    text(ctx, icon, x + 54, cy + 11, { font: '27px ' + SANS, align: 'center' });
    text(ctx, head, x + 94, cy, { font: `900 17px ${SANS}`, color: '#fff' });
    text(ctx, body, x + 94, cy + 23, { font: `600 13.5px ${SANS}`, color: C.dim });
    cy += 50;
  }

  bigButton(ctx, world, input, cx - 185, cy + 2, 370, 62, 'start', '▶  ENTER THE MAZE', true);
  cy += 88;
  text(ctx, '6 MAZES — BIGGER, QUICKER HEDGES, MORE WRAITHS', cx, cy,
    { font: `900 13px ${SANS}`, color: C.dim, align: 'center' });
  cy += 18;
  const bw = 100, gap = 10, total = LEVELS.length * bw + (LEVELS.length - 1) * gap;
  LEVELS.forEach((lv, i) => {
    const bx = cx - total / 2 + i * (bw + gap);
    const locked = i + 1 > world.unlocked;
    rr(ctx, bx, cy, bw, 66, 14);
    ctx.fillStyle = locked ? 'rgba(43,29,63,0.85)' : i === world.levelIndex ? '#8a5a12' : '#4a2c6e';
    ctx.fill();
    ctx.strokeStyle = i === world.levelIndex && !locked ? C.gold : C.panelEdge; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, locked ? '🔒' : `${i + 1}`, bx + bw / 2, cy + 21, { font: `900 22px ${SANS}`, color: locked ? C.dim : '#fff', align: 'center' });
    text(ctx, ['Sprout', 'Thorn', 'Turning', 'Hollow', 'Ember', 'Heart'][i], bx + bw / 2, cy + 44,
      { font: `800 12px ${SANS}`, color: C.dim, align: 'center' });
    text(ctx, world.best[i] ? `★ ${fmtTime(world.best[i])}` : `⚙${lv.gates} par ${fmtTime(lv.par)}`,
      bx + bw / 2, cy + 61, { font: `700 11px ${SANS}`, color: world.best[i] ? C.gold : C.dim, align: 'center' });
    if (!locked) world.buttons.push({ id: `level:${i}`, x: bx, y: cy, w: bw, h: 66 });
  });
  text(ctx, 'WASD move · Shift dash · E burn · click/F flare · Q moon-bloom · P pause', cx, y + h - 22,
    { font: `700 13.5px ${SANS}`, color: C.dim, align: 'center' });
}

function statGrid(ctx, world, cx, cy) {
  const stats = [
    ['TIME', fmtTime(world.elapsed), world.elapsed <= world.level.par ? `beat par ${fmtTime(world.level.par)}` : `par ${fmtTime(world.level.par)}`],
    ['STEPS', `${world.steps}`, 'cells walked'],
    ['MAP', `${world.exploredPct}%`, 'explored'],
    ['HEARTS', `${world.hearts}/${TUNING.hearts}`, world.penalty ? `+${world.penalty}s penalties` : 'never caught'],
    ['COMBO', world.combo.best >= 2 ? `×${world.combo.best}` : '×1', `${world.combo.score} pts chained`],
    ['SCORE', `${world.score}`, world.best[world.levelIndex] ? `best ${fmtTime(world.best[world.levelIndex])}` : ''],
  ];
  const bw = 104, gap = 10, total = stats.length * bw + (stats.length - 1) * gap;
  stats.forEach(([label, value, sub], i) => {
    const bx = cx - total / 2 + i * (bw + gap);
    rr(ctx, bx, cy, bw, 92, 16);
    ctx.fillStyle = '#452a68'; ctx.fill();
    ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 1.8; ctx.stroke();
    text(ctx, label, bx + bw / 2, cy + 20, { font: `900 12px ${SANS}`, color: C.dim, align: 'center' });
    text(ctx, value, bx + bw / 2, cy + 50, { font: `900 25px ${SANS}`, color: '#fff', align: 'center' });
    text(ctx, sub, bx + bw / 2, cy + 76, { font: `700 11.5px ${SANS}`, color: C.gold, align: 'center' });
  });
}

function drawComplete(ctx, world, input) {
  dim(ctx, 0.45);
  const victory = world.screen === 'victory';
  // Panel sits left so the keeper standing at the open portal stays visible.
  const w = 700, h = 500, x = 36, y = (VIEW.h - h) / 2 - 6;
  rr(ctx, x, y, w, h, 26);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(74,44,110,0.98)'); g.addColorStop(1, 'rgba(43,29,63,0.98)');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 3.2; ctx.stroke();
  const cx = x + w / 2;
  text(ctx, victory ? '🌟 THE LIGHT IS OUT 🌟' : '✦ LEVEL COMPLETE ✦', cx, y + 60,
    { font: `900 44px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, victory
    ? 'You crossed the Heart of the Root and carried the lantern home.'
    : `${world.level.name} is behind you. The hedges settle… for now.`,
    cx, y + 102, { font: `italic 700 17px ${SERIF}`, color: C.dim, align: 'center' });
  const stars = world.stars;
  for (let i = 0; i < 3; i++) {
    const sx = cx + (i - 1) * 84, sy = y + 162;
    if (i < stars) glowDot(ctx, sx, sy, 50, '#ffb703', 0.7);
    text(ctx, '★', sx, sy, { font: '66px ' + SANS, color: i < stars ? C.gold : '#5b4a7a', align: 'center' });
  }
  statGrid(ctx, world, cx, y + 210);
  if (!victory) bigButton(ctx, world, input, cx - 330, y + 336, 310, 62, 'next', `▶ LEVEL ${world.levelIndex + 2}: ${LEVELS[world.levelIndex + 1].name.toUpperCase()}`, true);
  else bigButton(ctx, world, input, cx - 330, y + 336, 310, 62, 'again', '▶  PLAY AGAIN', true);
  bigButton(ctx, world, input, cx - 4, y + 336, 156, 62, 'replay', '↻ Replay');
  bigButton(ctx, world, input, cx + 168, y + 336, 156, 62, 'title', '⌂ Title');
  text(ctx, victory ? 'Every hedge you turned, every vine you burned — the maze remembers.' : 'Next maze: bigger, quicker hedges, more thorns, more wraiths.',
    cx, y + 440, { font: `700 15px ${SANS}`, color: C.dim, align: 'center' });
}

function drawGameOver(ctx, world, input) {
  dim(ctx, 0.58);
  const w = 700, h = 430, x = (VIEW.w - w) / 2, y = (VIEW.h - h) / 2;
  rr(ctx, x, y, w, h, 26);
  ctx.fillStyle = 'rgba(43,29,63,0.98)'; ctx.fill();
  ctx.strokeStyle = '#c77dff'; ctx.lineWidth = 3; ctx.stroke();
  const cx = VIEW.w / 2;
  text(ctx, '🕯 THE LANTERN GOES OUT', cx, y + 68, { font: `900 38px ${SERIF}`, color: '#e0aaff', align: 'center' });
  text(ctx, `The wraiths of ${world.level.name} kept their maze this time.`, cx, y + 110,
    { font: `italic 700 16.5px ${SERIF}`, color: C.dim, align: 'center' });
  statGrid(ctx, world, cx, y + 146);
  bigButton(ctx, world, input, cx - 270, y + 288, 260, 62, 'retry', '↻  TRY AGAIN', true);
  bigButton(ctx, world, input, cx + 10, y + 288, 260, 62, 'title', '⌂  TITLE');
}

function drawPaused(ctx, world, input) {
  dim(ctx, 0.52);
  const w = 560, h = 450, x = (VIEW.w - w) / 2, y = (VIEW.h - h) / 2;
  rr(ctx, x, y, w, h, 26);
  ctx.fillStyle = 'rgba(51,32,77,0.98)'; ctx.fill();
  ctx.strokeStyle = C.brassHi; ctx.lineWidth = 2.8; ctx.stroke();
  const cx = VIEW.w / 2;
  text(ctx, '⏸ PAUSED', cx, y + 60, { font: `900 40px ${SERIF}`, color: '#ffe9a3', align: 'center' });
  text(ctx, `${world.level.name} · ${fmtTime(world.elapsed)} · map ${world.exploredPct}%`, cx, y + 100,
    { font: `700 16.5px ${SANS}`, color: C.dim, align: 'center' });
  bigButton(ctx, world, input, cx - 175, y + 134, 350, 60, 'resume', '▶  RESUME', true);
  bigButton(ctx, world, input, cx - 175, y + 208, 350, 56, 'restart', '↻  RESTART LEVEL');
  bigButton(ctx, world, input, cx - 175, y + 278, 350, 56, 'title', '⌂  TITLE');
  text(ctx, 'WASD move · Shift dash · E burn · click/F flare · Q moon-bloom', cx, y + 376,
    { font: `700 14.5px ${SANS}`, color: C.dim, align: 'center' });
  text(ctx, 'Dash fire stuns wraiths. Chain actions for combo points.', cx, y + 404,
    { font: `700 14.5px ${SANS}`, color: C.dim, align: 'center' });
}
