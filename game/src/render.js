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

  // v4 floor: warm flagstones where the keeper has walked, cool dusky
  // stone where the maze still sleeps. Each slab is inset with a soft
  // joint, a whisper of moss in some corners, and a rare tiny flower —
  // material and depth, but calm enough to read at thumbnail size.
  rr(ctx, ox - 12, oy - 12, cell * m.cols + 24, cell * m.rows + 24, 18);
  const frameG = ctx.createLinearGradient(ox, oy, ox, oy + cell * m.rows);
  frameG.addColorStop(0, '#f3dfae'); frameG.addColorStop(1, '#d9b978');
  ctx.fillStyle = frameG; ctx.fill();
  ctx.strokeStyle = C.brass; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#6d5a8a';
  ctx.fillRect(X(0), Y(0), cell * m.cols, cell * m.rows); // joints show through
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
    const seen = world.explored[y][x];
    const tone = hash2(x * 3 + 1, y * 5 + 2);
    ctx.fillStyle = seen
      ? ((x + y) % 2 ? (tone > 0.5 ? '#f0cf8e' : C.soilSeen) : (tone > 0.5 ? C.soilLit : '#f2dcab'))
      : ((x + y) % 2 ? C.soilCold : C.soilCold2);
    const inset = Math.max(1.5, cell * 0.045);
    rr(ctx, X(x) + inset, Y(y) + inset, cell - inset * 2, cell - inset * 2, cell * 0.14);
    ctx.fill();
    // Sun-kissed top edge on walked stone; cool sheen on sleeping stone.
    ctx.strokeStyle = seen ? 'rgba(255,250,230,0.55)' : 'rgba(220,215,245,0.28)';
    ctx.lineWidth = Math.max(1.2, cell * 0.035);
    ctx.beginPath();
    ctx.moveTo(X(x) + cell * 0.16, Y(y) + inset + 1.5);
    ctx.lineTo(X(x) + cell * 0.84, Y(y) + inset + 1.5);
    ctx.stroke();
    if (hash2(x + 31, y + 7) > 0.82) { // moss creeping into a corner
      ctx.fillStyle = seen ? 'rgba(127,174,90,0.35)' : 'rgba(90,120,110,0.30)';
      ctx.beginPath();
      ctx.ellipse(X(x) + cell * (0.18 + hash2(x, y + 9) * 0.2), Y(y) + cell * 0.86,
        cell * 0.20, cell * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (seen && hash2(x, y) > 0.93) { // a rare flower on walked ground
      const fx = X(x) + cell * (0.24 + hash2(x, y + 40) * 0.52), fy = Y(y) + cell * 0.78;
      ctx.fillStyle = hash2(x + 9, y) > 0.5 ? '#ff8fab' : '#ffd166';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(fx + Math.cos(a) * cell * 0.05, fy + Math.sin(a) * cell * 0.05, cell * 0.045, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#fff7e6';
      ctx.beginPath(); ctx.arc(fx, fy, cell * 0.036, 0, Math.PI * 2); ctx.fill();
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
  // v4 declutter: only the nearest ready moon-bloom carries a name tag;
  // the rest are just glowing flowers. One label, no shouting chorus.
  let nearestBloom = null, nearestBloomD = 1e9;
  for (const b of m.moonBlooms) {
    if (world.time < b.readyAt) continue;
    const d = Math.hypot(b.x + 0.5 - world.player.x, b.y + 0.5 - world.player.y);
    if (d < nearestBloomD) { nearestBloomD = d; nearestBloom = b; }
  }
  for (const b of m.moonBlooms) drawMoonBloom(ctx, world, b, X, Y, cell, b === nearestBloom);
  drawPortal(ctx, world, X, Y, cell);
  for (const b of m.braziers) drawBrazier(ctx, world, b, X, Y, cell);

  // v4 depth: a soft dusk vignette settles over floor and hedges (subjects
  // are drawn after it, so they stay bright), and warm lantern light pools
  // around the keeper.
  const vg = ctx.createRadialGradient(
    ox + cell * m.cols / 2, oy + cell * m.rows / 2, cell * Math.min(m.cols, m.rows) * 0.34,
    ox + cell * m.cols / 2, oy + cell * m.rows / 2, cell * Math.max(m.cols, m.rows) * 0.72);
  vg.addColorStop(0, 'rgba(36,18,54,0)');
  vg.addColorStop(1, 'rgba(36,18,54,0.30)');
  ctx.fillStyle = vg;
  ctx.fillRect(X(0), Y(0), cell * m.cols, cell * m.rows);
  glowDot(ctx, X(world.player.x), Y(world.player.y), cell * 3.4, '#ffb703', 0.20);
  drawFireflyGuide(ctx, world, X, Y, cell);

  // Start marker, big enough to read at thumbnail size.
  glowDot(ctx, X(m.start.x + 0.5), Y(m.start.y + 0.5), cell * 0.9, '#2ec4b6', 0.4);
  pill(ctx, X(m.start.x + 0.5), Y(m.start.y + 0.16), 'START',
    { font: `900 13px ${SANS}`, bg: 'rgba(10,80,74,0.95)', fg: '#a7f3ea', edge: '#2ec4b6' });

  for (const w of world.wraiths) drawWraith(ctx, world, w, X, Y, cell);
  drawFireflyHalo(ctx, world, X, Y, cell); // behind the keeper: face stays clean
  drawKeeper(ctx, world, X, Y, cell);

  // NEW in v3: standing on a moon-bloom shows the big Q prompt — only then.
  const bloom = world.screen === 'playing' ? world.standingBloom() : null;
  if (bloom) {
    const ready = world.time >= bloom.readyAt;
    const pulse = 1 + Math.sin(t * 6) * 0.03;
    ctx.save();
    // Well below the keeper (v4.1): hat, face and cloak stay fully visible.
    ctx.translate(X(world.player.x), Y(world.player.y) + cell * 2.10);
    ctx.scale(pulse, pulse);
    const [rx0, rx1] = mazeXRange(world);
    pill(ctx, 0, 0, ready ? '🌸 Q — TURN HEDGES!' : `🌸 reopening… ${(bloom.readyAt - world.time).toFixed(1)}s`,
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

  // v4 declutter: ONE voice at the top of the maze. The gate countdown is
  // a small quiet chip in the corner; it only becomes a banner in the last
  // second — and not even then if the EXIT is open, because "run!" is the
  // one message that matters. No more four banners shouting at once.
  if (world.screen === 'playing' && m.gates.length) {
    const warn = world.gateClock <= 1.0;
    if (warn && !world.portalOpen) {
      const bw = 340, bx = ox + (cell * m.cols - bw) / 2, by = Math.max(oy - 40, 68);
      rr(ctx, bx, by, bw, 30, 15);
      ctx.fillStyle = '#c2185b'; ctx.fill();
      ctx.strokeStyle = '#ffd6e8'; ctx.lineWidth = 2.2; ctx.stroke();
      text(ctx, '⚠ THE HEDGES TURN NOW!', bx + bw / 2, by + 15.5,
        { font: `900 15.5px ${SANS}`, color: '#fff7e6', align: 'center' });
    } else {
      pill(ctx, ox + cell * m.cols - 92, oy + 20,
        warn ? '⚙ hedges turn!' : `⚙ hedges turn ${world.gateClock.toFixed(1)}s`,
        { font: `800 12.5px ${SANS}`,
          bg: warn ? 'rgba(194,24,91,0.94)' : 'rgba(51,32,77,0.88)',
          fg: warn ? '#ffe3ef' : '#e8dcff', edge: warn ? '#ffd6e8' : 'rgba(255,209,102,0.7)' });
    }
  }

  // Live combo pill, top centre, while a chain runs — multiplier, last
  // points, and the window draining away. The only big pill up here.
  if (world.screen === 'playing' && world.combo.count >= 2 && t < world.combo.until) {
    const label = `🔥 ×${world.combo.mult} COMBO +${world.combo.lastPoints}`;
    ctx.font = `900 19px ${SANS}`;
    const w = ctx.measureText(label).width + 44, h = 38;
    const bx = ox + (cell * m.cols - w) / 2, by = oy + 10;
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
function drawMoonBloom(ctx, world, bloom, X, Y, cell, labelled = false) {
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
  if (labelled && !standing) { // v4: only the nearest ready bloom is named
    pill(ctx, cx, cy - cell * 0.82, '🌸 MOON-BLOOM · Q',
      { font: `900 12.5px ${SANS}`, bg: 'rgba(60,9,108,0.94)', fg: '#f3e8ff', edge: '#c77dff', clamp: mazeXRange(world) });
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

// NEW in v4: the firefly guide stream — a flowing string of glowing dots
// along the true route to the next sun-seed or the open EXIT, woken by
// combo events. It reads at thumbnail size as a dotted light-path.
function drawFireflyGuide(ctx, world, X, Y, cell) {
  const f = world.fireflies;
  if (!f || world.time >= f.guideUntil || !f.guidePath || f.guidePath.length < 2) return;
  const fade = Math.min(1, (f.guideUntil - world.time) / 1.4);
  const pts = f.guidePath.map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 }));
  const segLen = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segLen.push(d); total += d;
  }
  if (total <= 0) return;
  const at = (dist) => {
    let d = dist;
    for (let i = 0; i < segLen.length; i++) {
      if (d <= segLen[i] || i === segLen.length - 1) {
        const k = segLen[i] ? Math.min(1, d / segLen[i]) : 0;
        return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k,
                 y: pts[i].y + (pts[i + 1].y - pts[i].y) * k };
      }
      d -= segLen[i];
    }
    return pts[pts.length - 1];
  };
  // A faint golden thread under the dots, so the route reads as one path.
  ctx.save();
  ctx.globalAlpha = 0.78 * fade;
  ctx.strokeStyle = C.firefly;
  ctx.lineWidth = Math.max(4.5, cell * 0.17);
  ctx.setLineDash([cell * 0.24, cell * 0.13]);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => {
    const px = X(p.x), py = Y(p.y) - cell * 0.12;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();
  const dots = TUNING.fireflyGuideDots;
  for (let i = 0; i < dots; i++) {
    const frac = (i / dots + world.time * 0.10) % 1; // stream flows to target
    const p = at(frac * total);
    const px = X(p.x), py = Y(p.y) - cell * 0.12 + Math.sin(world.time * 5 + i * 1.7) * cell * 0.05;
    const r = cell * (0.19 + 0.14 * frac);
    glowDot(ctx, px, py, r * 4.4, C.firefly, 0.95 * fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = '#fffbe0';
    ctx.beginPath(); ctx.arc(px, py, Math.max(3.4, r * 0.62), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d9a400';
    ctx.beginPath(); ctx.arc(px, py, Math.max(2, r * 0.32), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

// NEW in v4: fireflies orbiting the keeper — a living halo whose size
// grows with the combo multiplier. Golden, soft, unmistakably alive.
function drawFireflyHalo(ctx, world, X, Y, cell) {
  const f = world.fireflies;
  if (!f || !f.count) return;
  const cx = X(world.player.x), cy = Y(world.player.y) - cell * 0.25;
  for (let i = 0; i < f.count; i++) {
    const ang = i * 2.39996 + world.time * (0.55 + (i % 5) * 0.13);
    const rad = cell * (1.02 + 0.30 * Math.sin(world.time * 1.3 + i * 2.1) + (i % 3) * 0.16); // orbit clear of the face
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad * 0.62 + Math.sin(world.time * 3.1 + i * 1.3) * cell * 0.07;
    const pulse = 0.70 + 0.30 * Math.sin(world.time * 4.2 + i * 2.7);
    glowDot(ctx, px, py, cell * 0.38, C.firefly, 0.90 * pulse);
    ctx.fillStyle = '#fffbe0';
    ctx.beginPath(); ctx.arc(px, py, Math.max(2.8, cell * 0.075), 0, Math.PI * 2); ctx.fill();
  }
}

// v4 hedge: a real shrub, not a green tube. A cast shadow grounds it,
// a dark under-canopy gives it thickness, then overlapping leaf puffs in
// three greens build a rounded crown lit from the upper left, with a rare
// flower or berry. Deterministic per segment, so it never shimmers.
function hedgeSegment(ctx, x0, y0, x1, y1, cell, seedA, seedB) {
  ctx.save();
  ctx.lineCap = 'round';
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len, py = dx / len; // perpendicular
  // Cast shadow, low and to the right.
  ctx.strokeStyle = 'rgba(43,29,63,0.34)'; ctx.lineWidth = cell * 0.54;
  ctx.beginPath();
  ctx.moveTo(x0 + cell * 0.07, y0 + cell * 0.15);
  ctx.lineTo(x1 + cell * 0.07, y1 + cell * 0.15);
  ctx.stroke();
  // Dark under-canopy: the shaded side wall of the shrub.
  ctx.strokeStyle = C.hedgeShadow; ctx.lineWidth = cell * 0.50;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + cell * 0.06);
  ctx.lineTo(x1, y1 + cell * 0.06);
  ctx.stroke();
  // Leaf puffs: big dark ones low, mid greens, sunlit crowns on top.
  const puffs = 5;
  for (let i = 0; i < puffs; i++) {
    const f = (i + 0.5) / puffs + (hash2(seedA * 7 + i, seedB * 11) - 0.5) * 0.10;
    const wob = (hash2(seedB + i * 3, seedA) - 0.5) * cell * 0.14;
    const bx = x0 + dx * f + px * wob;
    const by = y0 + dy * f + py * wob;
    const r = cell * (0.235 + hash2(seedA + i, seedB + 4) * 0.07);
    ctx.fillStyle = C.hedge;
    ctx.beginPath(); ctx.arc(bx, by + cell * 0.045, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = i % 2 ? C.hedgeMid : '#1d6b36';
    ctx.beginPath(); ctx.arc(bx - cell * 0.03, by - cell * 0.035, r * 0.86, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(74,176,102,0.55)';
    ctx.beginPath(); ctx.arc(bx - cell * 0.07, by - cell * 0.10, r * 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(170,230,180,0.45)';
    ctx.beginPath(); ctx.arc(bx - cell * 0.10, by - cell * 0.135, r * 0.27, 0, Math.PI * 2); ctx.fill();
    // A rare flower or berry cluster nestled in the crown.
    const roll = hash2(seedA + i * 13, seedB + 21);
    if (roll > 0.90) {
      ctx.fillStyle = roll > 0.96 ? '#ff8fab' : '#ffd166';
      for (const [ox2, oy2] of [[0, 0], [0.09, 0.05], [-0.08, 0.06]]) {
        ctx.beginPath();
        ctx.arc(bx + cell * ox2, by - cell * 0.10 + cell * oy2, Math.max(2, cell * 0.052), 0, Math.PI * 2);
        ctx.fill();
      }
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
  // Shrub crowns where hedges meet, so corners read as one living bush.
  for (let y = 0; y <= m.rows; y++) for (let x = 0; x <= m.cols; x++) {
    const touches =
      (y < m.rows && x < m.cols && (m.cells[y][x].n || m.cells[y][x].w)) ||
      (y > 0 && x < m.cols && m.cells[y - 1][x].s) ||
      (x > 0 && y < m.rows && m.cells[y][x - 1].e);
    if (!touches) continue;
    ctx.fillStyle = C.hedge;
    ctx.beginPath(); ctx.arc(X(x), Y(y) + cell * 0.04, cell * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.hedgeMid;
    ctx.beginPath(); ctx.arc(X(x) - cell * 0.03, Y(y) - cell * 0.04, cell * 0.19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(120,214,140,0.8)';
    ctx.beginPath(); ctx.arc(X(x) - cell * 0.08, Y(y) - cell * 0.11, cell * 0.10, 0, Math.PI * 2); ctx.fill();
  }
}

function edgeEnds(gate, X, Y) {
  const { x, y, side } = parseEdge(gate.edge ?? gate);
  return side === 'e'
    ? { x0: X(x + 1), y0: Y(y), x1: X(x + 1), y1: Y(y + 1), mx: X(x + 1), my: Y(y + 0.5), vertical: true }
    : { x0: X(x), y0: Y(y + 1), x1: X(x + 1), y1: Y(y + 1), mx: X(x + 0.5), my: Y(y + 1), vertical: false };
}

// v4 gate: an actual door. Two brass-capped frame posts stand at the
// corridor mouth; a plank door hangs from the hinge post and swings —
// shut it spans post to post, open it stands ajar into the corridor, and
// mid-turn it visibly sweeps with a dashed motion arc. A small hinge gear
// (not an eyeball) carries the mechanism; only the nearest gate shows a
// countdown arc and the TURN! pill. Same door in every screenshot.
function drawGate(ctx, world, gate, X, Y, cell, isNearest = false) {
  const e = edgeEnds(gate, X, Y);
  const warn = world.screen === 'playing' && world.gateClock <= 1.0;
  const hot = warn && isNearest; // only the nearest door flushes pink
  const turning = gate.anim > 0.04;
  // Door angle from shut: 0 = spanning the mouth, ~1.15 rad = swung open.
  const target = gate.open ? 1.15 : 0;
  const prev = gate.open ? 0 : 1.15;
  const f = gate.anim * gate.anim * (3 - 2 * gate.anim); // smoothstep
  const swing = target + (prev - target) * f;
  const baseAng = e.vertical ? Math.PI / 2 : 0; // hinge -> latch direction
  const ang = baseAng + swing;
  const hinge = { x: e.x0, y: e.y0 };
  const L = cell * 1.04; // door length, post to post (v4.1: slight overhang)

  if (warn && isNearest) glowDot(ctx, e.mx, e.my, cell * 1.25, '#ff2e7e', 0.45 + 0.18 * Math.sin(world.time * 14));
  // Worn threshold stones across the corridor mouth.
  ctx.save();
  ctx.strokeStyle = gate.open ? 'rgba(120,200,130,0.85)' : 'rgba(150,90,40,0.9)';
  ctx.lineWidth = Math.max(4.5, cell * 0.14); ctx.setLineDash([cell * 0.22, cell * 0.12]);
  ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
  ctx.restore();
  // Motion arc: where the door's free edge sweeps, shown while it moves
  // or is about to — "this door turns" in one glance.
  if (turning || (warn && isNearest)) {
    ctx.save();
    ctx.strokeStyle = warn ? 'rgba(255,46,126,0.85)' : 'rgba(255,209,102,0.85)';
    ctx.lineWidth = Math.max(2.6, cell * 0.065);
    ctx.setLineDash([cell * 0.13, cell * 0.10]); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(hinge.x, hinge.y, L * 0.92, baseAng, baseAng + 1.15); ctx.stroke();
    ctx.restore();
  }

  // The door itself: warm planks with two brass bands and a ring handle,
  // hanging from the hinge post. Wood-brown against green hedge and pale
  // stone, so it can never be mistaken for foliage or a coin.
  ctx.save();
  ctx.translate(hinge.x, hinge.y);
  ctx.rotate(ang);
  const T = cell * 0.42; // door thickness as drawn (v4.1: 1.4x, reads at 768px)
  ctx.fillStyle = 'rgba(43,29,63,0.38)';
  rr(ctx, cell * 0.05, -T / 2 + cell * 0.11, L, T, T * 0.30); ctx.fill();
  const wood = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
  wood.addColorStop(0, hot ? '#f2a0b5' : '#f0bc66');
  wood.addColorStop(0.5, hot ? '#c2185b' : '#d18a2e');
  wood.addColorStop(1, hot ? '#8e0f42' : '#9c5f18');
  ctx.fillStyle = wood;
  ctx.strokeStyle = '#3d2206'; ctx.lineWidth = Math.max(3.2, cell * 0.08);
  rr(ctx, 0, -T / 2, L, T, T * 0.30); ctx.fill(); ctx.stroke();
  // Plank seams along the door.
  ctx.strokeStyle = 'rgba(61,34,6,0.85)'; ctx.lineWidth = Math.max(2.4, cell * 0.06);
  for (const fx of [0.25, 0.5, 0.75]) {
    ctx.beginPath(); ctx.moveTo(L * fx, -T / 2 + 2); ctx.lineTo(L * fx, T / 2 - 2); ctx.stroke();
  }
  // Two brass bands with rivets.
  for (const fx of [0.14, 0.86]) {
    ctx.fillStyle = hot ? '#ffd6e8' : C.brassHi;
    ctx.fillRect(L * fx - cell * 0.065, -T / 2 + 1, cell * 0.13, T - 2);
    ctx.fillStyle = '#6b4a08';
    for (const fy of [-0.30, 0.30]) {
      ctx.beginPath(); ctx.arc(L * fx, T * fy, Math.max(2.4, cell * 0.058), 0, Math.PI * 2); ctx.fill();
    }
  }
  // Ring handle near the free edge.
  ctx.strokeStyle = hot ? '#ffd6e8' : '#ffe9b0';
  ctx.lineWidth = Math.max(3.4, cell * 0.085);
  ctx.beginPath(); ctx.arc(L * 0.68, 0, cell * 0.145, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#6b4a08';
  ctx.beginPath(); ctx.arc(L * 0.68, 0, Math.max(2.6, cell * 0.068), 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Frame posts at both ends of the mouth: stone pillars standing across
  // the hedge line, brass caps on top. A door frame, unmistakably.
  for (const [px, py] of [[e.x0, e.y0], [e.x1, e.y1]]) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(baseAng);
    ctx.fillStyle = 'rgba(43,29,63,0.38)';
    rr(ctx, -cell * 0.18 + 2, -cell * 0.38 + 3, cell * 0.36, cell * 0.76, cell * 0.10); ctx.fill();
    const stone = ctx.createLinearGradient(-cell * 0.18, 0, cell * 0.18, 0);
    stone.addColorStop(0, '#c9b8de'); stone.addColorStop(0.5, '#9a84c2'); stone.addColorStop(1, '#6d5a8a');
    ctx.fillStyle = stone;
    ctx.strokeStyle = '#3d2a55'; ctx.lineWidth = 2.8;
    rr(ctx, -cell * 0.18, -cell * 0.38, cell * 0.36, cell * 0.76, cell * 0.10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = hot ? '#ffd6e8' : C.brassHi;
    ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = 2.4;
    rr(ctx, -cell * 0.24, -cell * 0.47, cell * 0.48, cell * 0.19, cell * 0.06); ctx.fill(); ctx.stroke();
    rr(ctx, -cell * 0.24, cell * 0.28, cell * 0.48, cell * 0.19, cell * 0.06); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // Small hinge gear on the hinge post, spinning fast while the door
  // swings. Only the nearest gate also gets the countdown arc around it.
  if (isNearest && world.screen === 'playing') {
    const frac = Math.max(0, Math.min(1, world.gateClock / world.level.gatePeriod));
    ctx.save();
    ctx.strokeStyle = 'rgba(51,32,77,0.60)'; ctx.lineWidth = Math.max(4, cell * 0.10);
    ctx.beginPath(); ctx.arc(hinge.x, hinge.y, cell * 0.46, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = warn ? '#ff2e7e' : C.gold;
    ctx.beginPath(); ctx.arc(hinge.x, hinge.y, cell * 0.46, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  const spin = world.time * 0.7 + gate.anim * 9 + gate.phase * Math.PI;
  ctx.save();
  ctx.translate(hinge.x, hinge.y); ctx.rotate(spin);
  ctx.fillStyle = hot ? '#ffd6e8' : C.brassHi;
  ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = 2.4;
  const gr = cell * 0.23;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-gr * 0.26, -gr * 1.38, gr * 0.52, gr * 0.58);
  }
  ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#6b4a08';
  ctx.beginPath(); ctx.arc(0, 0, gr * 0.40, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  if ((warn || turning) && isNearest) {
    pill(ctx, e.mx, e.my - cell * 1.05, 'TURN!',
      { font: `900 16px ${SANS}`, bg: '#c2185b', fg: '#fff', edge: '#ffd6e8', clamp: mazeXRange(world) });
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
  const beam = ctx.createLinearGradient(0, cy - cell * 3.9, 0, cy);
  beam.addColorStop(0, open ? 'rgba(74,222,128,0)' : 'rgba(255,183,3,0)');
  beam.addColorStop(1, open ? 'rgba(74,222,128,0.70)' : 'rgba(255,183,3,0.44)');
  ctx.fillStyle = beam;
  ctx.fillRect(cx - cell * 0.68, cy - cell * 3.9, cell * 1.36, cell * 3.9);
  glowDot(ctx, cx, cy, cell * (open ? 2.9 : 2.2), open ? '#4ade80' : '#ffb703', open ? 0.78 : 0.55);
  ctx.save();
  // Ground shadow, then stone pillars and the arch (v4.1: bigger, second
  // focal point of the cover after the keeper).
  ctx.fillStyle = 'rgba(43,29,63,0.38)';
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.74, cell * 1.02, cell * 0.23, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = open ? '#8a5a12' : '#7a6a8f';
  ctx.lineWidth = cell * 0.42; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy + cell * 0.36, cell * 0.95, Math.PI, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - cell * 0.95, cy + cell * 0.36); ctx.lineTo(cx - cell * 0.95, cy + cell * 0.78); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + cell * 0.95, cy + cell * 0.36); ctx.lineTo(cx + cell * 0.95, cy + cell * 0.78); ctx.stroke();
  ctx.strokeStyle = open ? '#4ade80' : '#cbb8e8'; ctx.lineWidth = cell * 0.16;
  ctx.beginPath(); ctx.arc(cx, cy + cell * 0.36, cell * 0.95, Math.PI, 0); ctx.stroke();
  // Pillar capitals.
  for (const s of [-1, 1]) {
    ctx.fillStyle = open ? '#ffd166' : '#d9c8f2';
    ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(cx + s * cell * 0.95, cy + cell * 0.36, cell * 0.21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // Swirl inside.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = i % 2 ? (open ? '#22c55e' : '#d9a441') : (open ? '#dcfce7' : '#8ecae6');
    ctx.globalAlpha = 0.98 - i * 0.18;
    ctx.lineWidth = Math.max(4.5, cell * (0.20 - i * 0.05));
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.18, cell * (0.72 - i * 0.18),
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
    { font: `900 ${Math.max(21, cell * 0.54)}px ${SANS}`,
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

// v4 keeper: a little lantern-bearer with a tall bent pointed hat, a
// streaming teal scarf and a coral cloak — a character, not a clown.
// Face fully visible, lantern held high in the leading hand, warm light
// ring at the feet. Oversized on purpose: the hero of every frame.
function drawKeeper(ctx, world, X, Y, cell0) {
  const cell = cell0 * 2.24; // v4.1: 1.15x — hero reads first at thumbnail size
  const p = world.player, t = world.time;
  const cx = X(p.x), cy = Y(p.y);
  const bob = p.moving ? Math.abs(Math.sin(p.bob)) * cell * 0.07 : Math.sin(t * 2.2) * cell * 0.02;
  if (p.invuln > 0 && Math.floor(t * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  // Ground shadow and the lantern's warm ring of light.
  ctx.fillStyle = 'rgba(43,29,63,0.42)';
  ctx.beginPath(); ctx.ellipse(cx + cell * 0.05, cy + cell * 0.40, cell * 0.42, cell * 0.15, 0, 0, Math.PI * 2); ctx.fill();
  glowDot(ctx, cx, cy - cell * 0.05, cell * 1.65, '#ffb703', 0.45);
  ctx.strokeStyle = 'rgba(255,183,3,0.9)'; ctx.lineWidth = 3.8;
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.38, cell * 0.44, cell * 0.17, 0, 0, Math.PI * 2); ctx.stroke();
  const sway = p.moving ? Math.sin(p.bob) * cell * 0.05 : Math.sin(t * 2.2) * cell * 0.015;
  // Scarf tail streaming behind, drawn first so the body overlaps it.
  ctx.strokeStyle = '#14b8a6'; ctx.lineWidth = cell * 0.15; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - p.facing * cell * 0.10, cy - cell * 0.20 - bob);
  ctx.quadraticCurveTo(cx - p.facing * cell * 0.52, cy - cell * 0.14 - bob + sway,
    cx - p.facing * cell * 0.68, cy + cell * 0.10 + sway * 1.8);
  ctx.stroke();
  ctx.strokeStyle = '#0f766e'; ctx.lineWidth = cell * 0.15;
  ctx.beginPath();
  ctx.moveTo(cx - p.facing * cell * 0.68, cy + cell * 0.10 + sway * 1.8);
  ctx.lineTo(cx - p.facing * cell * 0.78, cy + cell * 0.22 + sway * 1.8);
  ctx.stroke();
  // Coral cloak over a cream tunic, belted, with little boots below.
  const cloak = ctx.createLinearGradient(cx, cy - cell * 0.42, cx, cy + cell * 0.40);
  cloak.addColorStop(0, '#ff8c42'); cloak.addColorStop(1, '#d9481c');
  ctx.fillStyle = cloak;
  ctx.strokeStyle = '#8a2a0e'; ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.26, cy - cell * 0.30 - bob);
  ctx.quadraticCurveTo(cx + cell * 0.02, cy - cell * 0.40 - bob, cx + cell * 0.26, cy - cell * 0.30 - bob);
  ctx.quadraticCurveTo(cx + cell * 0.38, cy + cell * 0.05 - bob, cx + cell * 0.34 + sway, cy + cell * 0.38);
  ctx.quadraticCurveTo(cx, cy + cell * 0.28, cx - cell * 0.34 + sway, cy + cell * 0.38);
  ctx.quadraticCurveTo(cx - cell * 0.38, cy + cell * 0.05 - bob, cx - cell * 0.26, cy - cell * 0.30 - bob);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.13, cy - cell * 0.26 - bob);
  ctx.lineTo(cx + cell * 0.13, cy - cell * 0.26 - bob);
  ctx.lineTo(cx + cell * 0.07, cy + cell * 0.24);
  ctx.lineTo(cx - cell * 0.07, cy + cell * 0.24);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#6b4a08';
  ctx.fillRect(cx - cell * 0.20, cy + cell * 0.10 - bob * 0.4, cell * 0.40, cell * 0.085);
  ctx.fillStyle = C.brassHi;
  ctx.fillRect(cx - cell * 0.055, cy + cell * 0.10 - bob * 0.4, cell * 0.11, cell * 0.085);
  ctx.fillStyle = '#5b3a1a';
  for (const s of [-1, 1]) {
    const step = p.moving ? Math.sin(p.bob + (s > 0 ? 0 : Math.PI)) * cell * 0.07 : 0;
    rr(ctx, cx + s * cell * 0.17 - cell * 0.085, cy + cell * 0.36 + Math.max(0, step), cell * 0.17, cell * 0.10, cell * 0.04);
    ctx.fill();
  }
  // Face: warm, clear, determined — nothing may cover it.
  const fx = cx + p.facing * cell * 0.04, fy = cy - cell * 0.40 - bob;
  ctx.fillStyle = '#ffd9b3';
  ctx.strokeStyle = '#c47b4a'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(fx, fy, cell * 0.225, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#263238';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(fx + s * cell * 0.085, fy - cell * 0.015, cell * 0.034, cell * 0.052, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(fx + s * cell * 0.085 + cell * 0.014, fy - cell * 0.04, cell * 0.016, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#263238';
  }
  ctx.strokeStyle = '#8a4a1e'; ctx.lineWidth = Math.max(1.8, cell * 0.038); ctx.lineCap = 'round';
  for (const s of [-1, 1]) { // brave little brows
    ctx.beginPath();
    ctx.moveTo(fx + s * cell * 0.135, fy - cell * 0.115);
    ctx.lineTo(fx + s * cell * 0.045, fy - cell * 0.09);
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(fx, fy + cell * 0.045, cell * 0.085, 0.3, Math.PI - 0.3); ctx.stroke();
  ctx.fillStyle = 'rgba(255,120,130,0.55)';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(fx + s * cell * 0.145, fy + cell * 0.055, cell * 0.048, 0, Math.PI * 2); ctx.fill();
  }
  // Scarf wrapped at the neck.
  ctx.strokeStyle = '#14b8a6'; ctx.lineWidth = cell * 0.13;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.20, cy - cell * 0.24 - bob);
  ctx.quadraticCurveTo(cx, cy - cell * 0.14 - bob, cx + cell * 0.20, cy - cell * 0.24 - bob);
  ctx.stroke();
  // Tall bent pointed hat, deep teal with a gold band and a star.
  const hatG = ctx.createLinearGradient(cx, cy - cell * 1.05, cx, cy - cell * 0.5);
  hatG.addColorStop(0, '#12836f'); hatG.addColorStop(1, '#0b5a4c');
  ctx.fillStyle = hatG;
  ctx.strokeStyle = '#063f34'; ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.23, cy - cell * 0.62 - bob);
  ctx.quadraticCurveTo(cx - cell * 0.10, cy - cell * 0.98 - bob, cx + p.facing * cell * 0.30, cy - cell * 1.04 - bob);
  ctx.quadraticCurveTo(cx + cell * 0.10, cy - cell * 0.82 - bob, cx + cell * 0.23, cy - cell * 0.62 - bob);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#0f766e';
  ctx.strokeStyle = '#063f34';
  ctx.beginPath(); ctx.ellipse(cx, cy - cell * 0.605 - bob, cell * 0.33, cell * 0.085, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = C.gold; ctx.lineWidth = cell * 0.07;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.20, cy - cell * 0.66 - bob);
  ctx.quadraticCurveTo(cx, cy - cell * 0.59 - bob, cx + cell * 0.20, cy - cell * 0.66 - bob);
  ctx.stroke();
  text(ctx, '★', cx + p.facing * cell * 0.30, cy - cell * 1.03 - bob,
    { font: `900 ${Math.max(14, cell * 0.22)}px ${SANS}`, color: C.gold, align: 'center' });
  // Arm and big lantern, held high in the leading hand.
  const lx = cx + p.facing * cell * 0.52, ly = cy - cell * 0.16 - bob + Math.sin(t * 3.2) * cell * 0.03;
  ctx.strokeStyle = '#d9481c'; ctx.lineWidth = cell * 0.13;
  ctx.beginPath();
  ctx.moveTo(cx + p.facing * cell * 0.20, cy - cell * 0.22 - bob);
  ctx.quadraticCurveTo(cx + p.facing * cell * 0.42, cy - cell * 0.30 - bob, lx, ly - cell * 0.26);
  ctx.stroke();
  glowDot(ctx, lx, ly, cell * 1.40, '#ffb703', 0.95);
  ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = Math.max(2.4, cell * 0.055);
  ctx.beginPath(); ctx.arc(lx, ly - cell * 0.27, cell * 0.09, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#4a2f04';
  rr(ctx, lx - cell * 0.17, ly - cell * 0.26, cell * 0.34, cell * 0.47, cell * 0.07); ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  rr(ctx, lx - cell * 0.11, ly - cell * 0.175, cell * 0.22, cell * 0.30, cell * 0.05); ctx.fill();
  ctx.strokeStyle = '#6b4a08'; ctx.lineWidth = Math.max(2, cell * 0.04);
  ctx.beginPath(); ctx.moveTo(lx, ly - cell * 0.175); ctx.lineTo(lx, ly + cell * 0.125); ctx.stroke();
  drawFlame(ctx, lx, ly + cell * 0.10, cell * 0.17, t * 1.7, '#fb8500');
  ctx.globalAlpha = 1;
}

// v4 wraith: a tattered violet cloak with a peaked hood, huge eyes,
// long claws and a toothy grin. Its label always sits on the far side
// from the keeper, so it never covers the hero.
function drawWraith(ctx, world, w, X, Y, cell0) {
  const cell = cell0 * 1.82;
  const cx = X(w.x), cy = Y(w.y) + Math.sin(w.wobble) * cell * 0.06;
  const labelBelow = world.player.y < w.y - 0.4; // keeper above -> label below
  glowDot(ctx, cx, cy, cell * 1.15, '#9d4edd', w.hunting ? 0.65 : 0.42);
  ctx.fillStyle = 'rgba(43,29,63,0.38)';
  ctx.beginPath(); ctx.ellipse(cx + cell * 0.05, cy + cell * 0.52, cell * 0.40, cell * 0.13, 0, 0, Math.PI * 2); ctx.fill();
  const body = ctx.createLinearGradient(cx, cy - cell * 0.62, cx, cy + cell * 0.52);
  body.addColorStop(0, '#c77dff');
  body.addColorStop(0.55, '#9d4edd');
  body.addColorStop(1, 'rgba(72,16,128,0.88)');
  ctx.fillStyle = body;
  ctx.strokeStyle = '#3c096c'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  // Peaked hood, flowing sides, then a deeply tattered hem.
  ctx.moveTo(cx - cell * 0.38, cy + cell * 0.40);
  ctx.quadraticCurveTo(cx - cell * 0.48, cy - cell * 0.28, cx - cell * 0.16, cy - cell * 0.52);
  ctx.quadraticCurveTo(cx - cell * 0.02, cy - cell * 0.72, cx + cell * 0.10, cy - cell * 0.56);
  ctx.quadraticCurveTo(cx + cell * 0.44, cy - cell * 0.34, cx + cell * 0.38, cy + cell * 0.40);
  const tatters = [0.62, 0.34, 0.58, 0.30, 0.60, 0.36];
  for (let i = 0; i < tatters.length; i++) {
    const fx = cx + cell * 0.38 - (i + 0.5) * (cell * 0.76 / tatters.length);
    const dip = tatters[i] + Math.sin(w.wobble * 2.2 + i * 1.4) * 0.045;
    ctx.lineTo(fx, cy + cell * dip);
    ctx.lineTo(fx - cell * 0.76 / tatters.length / 2, cy + cell * 0.38);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // Hood shadow framing the face.
  ctx.fillStyle = 'rgba(42,10,68,0.55)';
  ctx.beginPath(); ctx.ellipse(cx, cy - cell * 0.20, cell * 0.30, cell * 0.34, 0, 0, Math.PI * 2); ctx.fill();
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
    // Circling stars sell the stun; the pill sits clear of the keeper.
    for (let i = 0; i < 3; i++) {
      const a = world.time * 3.4 + i * (Math.PI * 2 / 3);
      text(ctx, '✦', cx + Math.cos(a) * cell * 0.34, cy - cell * 0.62 + Math.sin(a) * cell * 0.10,
        { font: `900 ${Math.max(13, cell * 0.26)}px ${SANS}`, color: '#ffe97a', align: 'center' });
    }
    pill(ctx, cx, cy + (labelBelow ? cell * 0.86 : -cell * 0.92), '💫 STUNNED',
      { font: `900 ${Math.max(13, cell * 0.27)}px ${SANS}`, bg: 'rgba(7,89,133,0.96)', fg: '#d8f4ff', edge: '#7fd4ff', clamp: mazeXRange(world) });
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
    pill(ctx, cx, cy + (labelBelow ? cell * 0.84 : -cell * 0.90), '!',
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

// v4 side panel, decluttered again: map, objective, three fat tool tiles,
// dash bar, combo + firefly count, cost of being caught. No small print
// anywhere — the title screen teaches controls, the panel just plays.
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
  cy += 112;

  // Ember dash bar: two big words and the bar. The trail stuns wraiths —
  // the cover frame shows that better than small print ever did.
  text(ctx, '🔥 DASH', px, cy + 2, { font: `900 16px ${SANS}`, color: '#ffc59e' });
  text(ctx, 'trail stuns 👻', px + pw, cy + 2,
    { font: `800 14px ${SANS}`, color: '#ffc59e', align: 'right' });
  cy += 16;
  rr(ctx, px, cy, pw, 16, 8); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
  rr(ctx, px, cy, pw * world.player.stamina, 16, 8);
  const dg = ctx.createLinearGradient(px, 0, px + pw, 0);
  dg.addColorStop(0, '#fb8500'); dg.addColorStop(1, '#ffb703');
  ctx.fillStyle = dg; ctx.fill();
  cy += 46;

  // Combo + fireflies: the chain, its points, and how big the swarm is.
  // On the title backdrop everything reads zero — no phantom score.
  const comboLive = world.combo.count >= 2 && world.time < world.combo.until;
  rr(ctx, px, cy, pw, 72, 14);
  ctx.fillStyle = comboLive ? 'rgba(122,58,4,0.88)' : 'rgba(69,42,104,0.85)'; ctx.fill();
  ctx.strokeStyle = comboLive ? C.gold : C.panelEdge; ctx.lineWidth = comboLive ? 2.6 : 1.8; ctx.stroke();
  text(ctx, comboLive ? `🔥 ×${world.combo.mult} COMBO` : '🔥 COMBO',
    px + 14, cy + 22, { font: `900 19px ${SANS}`, color: comboLive ? '#ffe9a3' : C.dim });
  text(ctx, `${world.combo.score} pts`, px + pw - 14, cy + 22,
    { font: `900 19px ${SANS}`, color: '#fff', align: 'right' });
  const guide = world.fireflies && world.time < world.fireflies.guideUntil
    ? (world.fireflies.guideKind === 'exit' ? ' → EXIT' : ' → seed') : '';
  text(ctx, `✨ ${world.fireflies ? world.fireflies.count : 0} fireflies${guide}`,
    px + 14, cy + 53, { font: `800 15.5px ${SANS}`, color: '#ffe97a' });
  cy += 90;

  // The cost of a wrong turn, one line, nobody can miss it.
  rr(ctx, px, cy, pw, 56, 14);
  ctx.fillStyle = 'rgba(90,24,154,0.55)'; ctx.fill();
  ctx.strokeStyle = '#c77dff'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, '👻 caught:  −1 ❤️  +8s', px + pw / 2, cy + 29,
    { font: `900 18px ${SANS}`, color: '#fff', align: 'center' });
}

// One fat tool tile: big icon, count, key pill. No subtitle, no overlap.
function toolTile(ctx, world, input, x, y, w, id, icon, count, key, hot) {
  const h = 104;
  const hover = input && input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
  rr(ctx, x, y, w, h, 14);
  ctx.fillStyle = hot ? '#8a5a12' : hover ? '#5b3a86' : '#452a68';
  ctx.fill();
  ctx.strokeStyle = hot ? C.gold : C.panelEdge; ctx.lineWidth = hot ? 2.8 : 1.8; ctx.stroke();
  text(ctx, icon, x + w / 2, y + 30, { font: '36px ' + SANS, align: 'center' });
  text(ctx, count, x + w / 2, y + 62, { font: `900 18px ${SANS}`, color: hot ? '#ffe9a3' : '#fff', align: 'center' });
  rr(ctx, x + w / 2 - 18, y + 74, 36, 18, 9);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  text(ctx, key, x + w / 2, y + 84, { font: `900 13px ${SANS}`, color: '#ffe9a3', align: 'center' });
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

  // v4: four lines, not five. Turning hedges and the moon-bloom share a
  // line; the firefly swarm joins the seeds-and-combo line it belongs to.
  const how = [
    ['⚙', 'Turning hedges & moon-blooms', 'Doors swing on a timer — or stand on a moon-bloom, press Q, turn them NOW.'],
    ['🔥', 'Burn thorns, dash in fire', 'Embers (E) burn vine shortcuts. Dashing leaves an ember trail that stuns wraiths.'],
    ['✨', 'Sun-seeds, fireflies & combo', 'Chain seed·burn·stun for combo points — fireflies gather and light the way on.'],
    ['👻', 'Mind the wraiths', 'Caught means −1 ❤️, +8 seconds, and waking at the last lit brazier.'],
  ];
  let cy = y + 178;
  for (const [icon, head, body] of how) {
    text(ctx, icon, x + 56, cy + 13, { font: '30px ' + SANS, align: 'center' });
    text(ctx, head, x + 98, cy, { font: `900 18.5px ${SANS}`, color: '#fff' });
    text(ctx, body, x + 98, cy + 26, { font: `600 14.5px ${SANS}`, color: C.dim });
    cy += 58;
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
