// world.js — the living simulation: keeper, wraiths, turning gates, tools.
// One job: advance the game state; drawing lives in render.js.

import { LEVELS, TUNING } from './config.js';
import { growMaze, bfsPath, bfsDistances, edgeBetween, parseEdge, DIRS } from './maze.js';
import { sfx } from './audio.js';

export class World {
  constructor() {
    this.screen = 'title'; // title | playing | paused | complete | gameover | victory
    this.levelIndex = 0;
    this.time = 0;         // global animation clock
    this.toast = null;
    this.particles = [];
    this.rings = [];
    this.shake = 0;
    this.flash = 0;
    this.unlocked = 1;
    this.best = {};        // levelIndex -> best seconds
    this.loadProgress();
    this.setupLevel(0, 20261212);
    this.screen = 'title';
  }

  loadProgress() {
    try {
      const raw = localStorage.getItem('emberroot-progress');
      if (raw) { const p = JSON.parse(raw); this.unlocked = p.unlocked || 1; this.best = p.best || {}; }
    } catch { /* private mode: play without saving */ }
  }

  saveProgress() {
    try { localStorage.setItem('emberroot-progress', JSON.stringify({ unlocked: this.unlocked, best: this.best })); } catch { /* ignore */ }
  }

  setupLevel(index, seed) {
    this.levelIndex = index;
    this.level = LEVELS[index];
    this.maze = growMaze(this.level, seed ?? (20261212 + index * 7919));
    const m = this.maze;
    this.player = {
      x: m.start.x + 0.5, y: m.start.y + 0.5, vx: 0, vy: 0,
      facing: 1, moving: false, bob: 0, invuln: 0, stamina: 1, trail: [],
    };
    this.respawn = { ...m.start };
    this.wraiths = m.wraithSpawns.map((s, i) => ({
      x: s.x + 0.5, y: s.y + 0.5, path: [], repath: i * 0.23, stun: 0,
      wanderTarget: null, wobble: i * 2.1, hunting: false,
    }));
    this.explored = Array.from({ length: m.rows }, () => new Array(m.cols).fill(false));
    this.visitedPath = [{ ...m.start }]; // golden footprints: progress you can see
    this.emberTrail = [];                // burning dash trail {x, y, until}
    this.exitHintUntil = 0;              // flare wind-leaves point to the exit
    this.exitHintPath = [];
    // NEW in v3: combo chain. Events inside the window raise the multiplier;
    // combo.score is real points, added into the level score.
    this.combo = { count: 0, mult: 1, until: 0, score: 0, best: 0, lastPoints: 0, lastKind: '' };
    this.floaters = [];                  // rising "+300" score text {x,y,text,color,born,until}
    // NEW in v4: the firefly swarm. count = how many orbit the keeper;
    // guidePath/guideUntil = the glowing stream toward the next objective.
    this.fireflies = { count: TUNING.fireflyBase, guidePath: [], guideUntil: 0, guideKind: '' };
    this.elapsed = 0;
    this.steps = 0;
    this.lastCell = { ...m.start };
    this.hearts = TUNING.hearts;
    this.embers = TUNING.startEmbers;
    this.flares = TUNING.startFlares;
    this.seedsHeld = 0;
    this.penalty = 0;
    this.gateClock = this.level.gatePeriod;
    this.gateWarned = false;
    this.intro = 2.6;
    this.finishedAt = null;
    this.particles = [];
    this.rings = [];
    this.exploreAround(m.start.x, m.start.y, TUNING.exploreRadius + 1);
  }

  startLevel(index) {
    this.setupLevel(index);
    this.screen = 'playing';
    this.say(`${this.level.name} — gather ${this.level.seeds} sun-seeds, then reach the portal`, 3.4);
  }

  say(text, dur = 2.6) { this.toast = { text, until: this.time + dur }; }

  get portalOpen() { return this.seedsHeld >= this.level.seeds; }
  get exploredPct() {
    let n = 0;
    for (const row of this.explored) for (const v of row) if (v) n++;
    return Math.round((100 * n) / (this.maze.cols * this.maze.rows));
  }
  get score() {
    const parBonus = Math.max(0, Math.round((this.level.par - this.elapsed) * 10));
    return Math.max(0, 1000 + parBonus + this.seedsHeld * 150 + this.hearts * 200
      + this.exploredPct * 2 + this.combo.score - this.penalty * 10);
  }
  get stars() {
    if (this.elapsed <= this.level.par && this.hearts === TUNING.hearts) return 3;
    if (this.elapsed <= this.level.par * 1.45) return 2;
    return 1;
  }

  // ---- geometry helpers -------------------------------------------------
  cellOf(p) { return { x: Math.floor(p.x), y: Math.floor(p.y) }; }

  gateAt(edge) { return this.maze.gates.find((g) => g.edge === edge); }
  vineAt(edge) { return this.maze.vines.find((v) => v.edge === edge && !v.burned); }

  // Can a walker cross from cell a to adjacent cell b right now?
  passable(a, b, ghost = false) {
    const edge = edgeBetween(a.x, a.y, b.x, b.y);
    const gate = this.gateAt(edge);
    if (gate && !gate.open) return false;
    if (!ghost && this.vineAt(edge)) return false;
    return true;
  }

  // Solid wall boxes (in cell units) near a point, for circle collision.
  solidsNear(px, py) {
    const m = this.maze, boxes = [];
    const t = 0.16; // half thickness of a hedge
    const cx = Math.floor(px), cy = Math.floor(py);
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (x < 0 || y < 0 || x >= m.cols || y >= m.rows) {
        boxes.push({ x0: x, y0: y, x1: x + 1, y1: y + 1 });
        continue;
      }
      const c = m.cells[y][x];
      if (c.n) boxes.push({ x0: x - t, y0: y - t, x1: x + 1 + t, y1: y + t });
      if (c.s) boxes.push({ x0: x - t, y0: y + 1 - t, x1: x + 1 + t, y1: y + 1 + t });
      if (c.w) boxes.push({ x0: x - t, y0: y - t, x1: x + t, y1: y + 1 + t });
      if (c.e) boxes.push({ x0: x + 1 - t, y0: y - t, x1: x + 1 + t, y1: y + 1 + t });
    }
    const addEdgeBox = (edge) => {
      const { x, y, side } = parseEdge(edge);
      if (Math.abs(x + 0.5 - px) > 2 || Math.abs(y + 0.5 - py) > 2) return;
      if (side === 'e') boxes.push({ x0: x + 1 - t, y0: y - t, x1: x + 1 + t, y1: y + 1 + t });
      else boxes.push({ x0: x - t, y0: y + 1 - t, x1: x + 1 + t, y1: y + 1 + t });
    };
    for (const g of this.maze.gates) if (!g.open) addEdgeBox(g.edge);
    for (const v of this.maze.vines) if (!v.burned) addEdgeBox(v.edge);
    return boxes;
  }

  collide(p, r) {
    for (const b of this.solidsNear(p.x, p.y)) {
      const nx = Math.max(b.x0, Math.min(p.x, b.x1));
      const ny = Math.max(b.y0, Math.min(p.y, b.y1));
      const dx = p.x - nx, dy = p.y - ny;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        p.x = nx + (dx / d) * r;
        p.y = ny + (dy / d) * r;
      } else {
        // Centre inside the box: push out along the smallest escape.
        const escapes = [
          { d: p.x - b.x0, x: b.x0 - r, y: p.y }, { d: b.x1 - p.x, x: b.x1 + r, y: p.y },
          { d: p.y - b.y0, x: p.x, y: b.y0 - r }, { d: b.y1 - p.y, x: p.x, y: b.y1 + r },
        ].sort((a, b2) => a.d - b2.d);
        p.x = escapes[0].x; p.y = escapes[0].y;
      }
    }
  }

  exploreAround(cx, cy, radius) {
    const m = this.maze;
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (x < 0 || y < 0 || x >= m.cols || y >= m.rows) continue;
        if (Math.hypot(x - cx, y - cy) <= radius + 0.4) this.explored[y][x] = true;
      }
    }
  }

  burst(x, y, color, count = 16, speed = 2.2, life = 0.7, size = 0.06) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.9);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.6,
        life: life * (0.5 + Math.random() * 0.8), maxLife: life, color, size: size * (0.6 + Math.random()),
      });
    }
  }

  // ---- tools -------------------------------------------------------------
  nearestVine() {
    let best = null, bestD = 1.35;
    for (const v of this.maze.vines) {
      if (v.burned) continue;
      const { x, y, side } = parseEdge(v.edge);
      const ex = side === 'e' ? x + 1 : x + 0.5;
      const ey = side === 's' ? y + 1 : y + 0.5;
      const d = Math.hypot(ex - this.player.x, ey - this.player.y);
      if (d < bestD) { bestD = d; best = { vine: v, ex, ey }; }
    }
    return best;
  }

  burnVine() {
    const near = this.nearestVine();
    if (!near) { this.say('No thorn vine within reach — stand beside one and press E', 2); return false; }
    if (this.embers <= 0) { this.say('No embers left — find an ember flame in a dead end', 2.2); sfx.bump(); return false; }
    this.embers--;
    near.vine.burned = true;
    near.vine.burnAnim = 1;
    this.burst(near.ex, near.ey, '#ff8a3d', 42, 2.6, 1.0, 0.075);
    this.burst(near.ex, near.ey, '#ffc94d', 22, 1.6, 0.8, 0.06);
    this.rings.push({ x: near.ex, y: near.ey, r: 0.2, maxR: 1.5, color: '#ff8a3d', life: 0.5 });
    sfx.burn();
    this.addCombo('burn', near.ex, near.ey - 0.5, TUNING.comboPoints.burn);
    this.say('Thorn vine burned — the shortcut is open', 2.2);
    return true;
  }

  // NEW in v2: dashing drops a burning ember trail behind the keeper.
  leaveEmberTrail() {
    const p = this.player;
    const last = this.emberTrail[this.emberTrail.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 0.34) return;
    this.emberTrail.push({ x: p.x, y: p.y, until: this.time + TUNING.emberTrailLifeSec });
    if (this.emberTrail.length > 60) this.emberTrail.shift();
  }

  // NEW in v2: a wraith that steps into the ember trail is stunned cold.
  stunWraithOnTrail(w) {
    if (w.stun > 0) return false;
    for (const t of this.emberTrail) {
      if (t.until > this.time && Math.hypot(w.x - t.x, w.y - t.y) < 0.55) {
        w.stun = TUNING.emberTrailStunSec;
        w.hunting = false;
        this.burst(w.x, w.y, '#fb8500', 30, 2.4, 0.9, 0.08);
        this.rings.push({ x: w.x, y: w.y, r: 0.25, maxR: 1.1, color: '#fb8500', life: 0.6 });
        sfx.trailStun();
        this.addCombo('trailStun', w.x, w.y - 0.7, TUNING.comboPoints.trailStun);
        this.say('Ember trail! The wraith stepped in your fire — STUNNED', 2.4);
        return true;
      }
    }
    return false;
  }

  // NEW in v2: after a flare, wind-leaves stream along the true route to
  // the exit for a few seconds — a hint you earn, not a permanent arrow.
  showExitHintLeaves() {
    let path = this.routeTo(this.maze.exit);
    if (!path) { // a shut gate blocks the direct route: hint along the true route
      const here = this.cellOf(this.player);
      let best = 0, bestD = 1e9;
      this.maze.route.forEach((c, i) => {
        const d = Math.abs(c.x - here.x) + Math.abs(c.y - here.y);
        if (d < bestD) { bestD = d; best = i; }
      });
      path = [here, ...this.maze.route.slice(best)];
    }
    this.exitHintPath = path;
    this.exitHintUntil = this.time + TUNING.exitHintSec;
  }

  castFlare(cx, cy) {
    if (this.flares <= 0) { this.say('No flares left — find a blue flare crystal', 2.2); sfx.bump(); return false; }
    this.flares--;
    this.exploreAround(Math.floor(cx), Math.floor(cy), Math.round(TUNING.flareRadius));
    this.rings.push({ x: cx, y: cy, r: 0.3, maxR: TUNING.flareRadius, color: '#7fd4ff', life: 0.9 });
    this.burst(cx, cy, '#7fd4ff', 30, 3.2, 0.8, 0.06);
    let stunned = 0;
    for (const w of this.wraiths) {
      if (Math.hypot(w.x - cx, w.y - cy) <= TUNING.flareRadius) { w.stun = TUNING.flareStunSec; stunned++; }
    }
    sfx.flare();
    if (stunned) this.addCombo('flareStun', cx, cy - 0.6, TUNING.comboPoints.flareStun * stunned);
    this.showExitHintLeaves();
    this.say(stunned ? `Flare burst — ${stunned} wraith${stunned > 1 ? 's' : ''} stunned, leaves point to EXIT` : 'Flare burst — wind-leaves point to the EXIT', 2.4);
    return true;
  }

  // NEW in v3: combo chain scoring. A seed, a burned vine, a trail stun, a
  // flare stun or a moon-bloom turn inside the window raises the multiplier
  // (x1, x2, x3...); base points x multiplier land in combo.score, which the
  // level score includes. Let the window lapse and the chain resets.
  addCombo(kind, x, y, basePoints) {
    const c = this.combo;
    c.count = this.time < c.until ? c.count + 1 : 1;
    c.mult = Math.min(5, c.count);
    c.best = Math.max(c.best, c.mult);
    c.until = this.time + TUNING.comboWindowSec;
    const points = basePoints * c.mult;
    c.score += points;
    c.lastPoints = points;
    c.lastKind = kind;
    this.floaters.push({
      x, y,
      text: c.mult >= 2 ? `×${c.mult} COMBO +${points}` : `+${points}`,
      color: c.mult >= 3 ? '#ffd166' : c.mult === 2 ? '#ffb703' : '#fff3c4',
      born: this.time, until: this.time + 1.5,
    });
    if (c.mult >= 2) sfx.combo(c.mult);
    this.wakeFireflies(); // v4: every chain event gathers the swarm + guide
    return points;
  }

  // NEW in v4: wake the fireflies. Called on every combo event: the swarm
  // grows with the multiplier, and a stream of them flows along the true
  // BFS route to the nearest un-gathered sun-seed — or, once the portal is
  // unsealed, straight to the EXIT. Guidance you earn by playing boldly.
  wakeFireflies() {
    const f = this.fireflies;
    f.count = Math.min(TUNING.fireflyMax,
      TUNING.fireflyBase + (this.combo.mult - 1) * TUNING.fireflyPerCombo + this.seedsHeld * 2);
    let target = null, kind = 'exit';
    if (!this.portalOpen) {
      let bestD = 1e9;
      for (const s of this.maze.seeds) {
        if (s.taken) continue;
        const d = Math.abs(s.x - this.player.x) + Math.abs(s.y - this.player.y);
        if (d < bestD) { bestD = d; target = s; kind = 'seed'; }
      }
    }
    if (!target) { target = this.maze.exit; kind = 'exit'; }
    // Prefer a route that is walkable right now; if a shut gate blocks it,
    // still stream along the maze's true corridor route (walls respected).
    let path = this.routeTo(target);
    if (!path || path.length < 2) {
      path = bfsPath(this.maze.cells, this.maze.cols, this.maze.rows,
        this.cellOf(this.player), target, () => true);
    }
    f.guidePath = path || [];
    f.guideKind = kind;
    f.guideUntil = this.time + TUNING.fireflyGuideSec;
    sfx.fireflies(f.count);
    return f;
  }

  // NEW in v3: the moon-bloom under the keeper's feet, if any.
  standingBloom() {
    const cell = this.cellOf(this.player);
    return this.maze.moonBlooms.find((b) => b.x === cell.x && b.y === cell.y) || null;
  }

  // Every brass gate flips at once and the shared timer restarts — used by
  // the timer itself and by the moon-bloom switch.
  flipAllGates() {
    this.gateClock = this.level.gatePeriod;
    this.gateWarned = false;
    for (const g of this.maze.gates) { g.open = !g.open; g.anim = 1; }
    if (this.maze.gates.length) { sfx.gateTurn(); this.shake = Math.max(this.shake, 0.25); }
    this.collide(this.player, TUNING.playerRadius); // never inside a hedge
    for (const w of this.wraiths) w.repath = 0;
  }

  // NEW in v3: moon-bloom switch. Stand on the flower, press Q: every hedge
  // turns NOW, on your timing instead of the timer's — then the bloom needs
  // a few seconds to reopen. Manual rerouting: open your shortcut, shut the
  // wraith's corridor, reset the countdown before it traps you.
  activateMoonBloom() {
    const bloom = this.standingBloom();
    if (!bloom) {
      this.say('🌸 Stand on a moon-bloom, then press Q to turn every hedge', 2.2);
      return false;
    }
    if (this.time < bloom.readyAt) {
      this.say(`🌸 The moon-bloom is reopening… ${(bloom.readyAt - this.time).toFixed(1)}s`, 1.6);
      sfx.bump();
      return false;
    }
    bloom.readyAt = this.time + TUNING.moonBloomCooldownSec;
    this.flipAllGates();
    const bx = bloom.x + 0.5, by = bloom.y + 0.5;
    this.burst(bx, by, '#e0aaff', 46, 2.8, 1.1, 0.08);
    this.burst(bx, by, '#fff3c4', 24, 1.8, 0.9, 0.06);
    this.rings.push({ x: bx, y: by, r: 0.3, maxR: 2.6, color: '#c77dff', life: 0.8 });
    for (const g of this.maze.gates) { // petals burst at every turning gate
      const { x, y, side } = parseEdge(g.edge);
      this.burst(side === 'e' ? x + 1 : x + 0.5, side === 's' ? y + 1 : y + 0.5, '#e0aaff', 8, 1.6, 0.7, 0.055);
    }
    sfx.moonBloom();
    this.addCombo('bloom', bx, by - 0.6, TUNING.comboPoints.bloom);
    this.say('🌸 MOON-BLOOM! Every hedge turns — new routes open', 2.6);
    return true;
  }

  // ---- update ------------------------------------------------------------
  update(dt, input, mouseCell) {
    this.time += dt;
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 1.4 * dt; p.vx *= 0.96;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const r of this.rings) { r.r += (r.maxR - r.r) * dt * 5; r.life -= dt; }
    this.rings = this.rings.filter((r) => r.life > 0);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    for (const g of this.maze.gates) g.anim = Math.max(0, g.anim - dt * 1.6);
    for (const v of this.maze.vines) v.burnAnim = Math.max(0, v.burnAnim - dt * 0.8);

    this.emberTrail = this.emberTrail.filter((t) => t.until > this.time);
    if (this.screen !== 'playing') return;
    this.elapsed += dt;
    this.intro = Math.max(0, this.intro - dt);
    const p = this.player;
    p.invuln = Math.max(0, p.invuln - dt);

    // Turning hedges: one shared breath, two phases.
    this.gateClock -= dt;
    if (this.gateClock <= 1.0 && !this.gateWarned && this.maze.gates.length) {
      this.gateWarned = true;
      sfx.gateWarn();
      this.say('The hedges are about to turn…', 1.4);
    }
    if (this.gateClock <= 0) this.flipAllGates();

    // Combo chain lapses when its window runs out (points already banked).
    if (this.combo.count > 0 && this.time >= this.combo.until) {
      this.combo.count = 0;
      this.combo.mult = 1;
      this.fireflies.count = TUNING.fireflyBase + this.seedsHeld * 2; // swarm settles
    }
    this.floaters = this.floaters.filter((f) => f.until > this.time);

    // Movement with a dash that drains and refills.
    const mv = input.moveVector();
    const wantDash = input.dashing && p.stamina > 0.05 && (mv.x || mv.y);
    const speed = wantDash ? TUNING.dashSpeed : TUNING.playerSpeed;
    p.stamina = Math.max(0, Math.min(1, p.stamina + (wantDash ? -dt * 0.55 : dt * 0.4)));
    p.moving = !!(mv.x || mv.y);
    if (p.moving) {
      p.facing = mv.x < -0.1 ? -1 : mv.x > 0.1 ? 1 : p.facing;
      p.bob += dt * (wantDash ? 15 : 10);
      p.x += mv.x * speed * dt;
      this.collide(p, TUNING.playerRadius);
      p.y += mv.y * speed * dt;
      this.collide(p, TUNING.playerRadius);
      if (wantDash) {
        this.leaveEmberTrail();
        if (Math.random() < 0.6) {
          this.particles.push({ x: p.x, y: p.y + 0.2, vx: -mv.x, vy: -mv.y, life: 0.35, maxLife: 0.35, color: '#fb8500', size: 0.07 });
        }
      }
      p.trail.push({ x: p.x, y: p.y, t: this.time });
      if (p.trail.length > 90) p.trail.shift();
    }

    const cell = this.cellOf(p);
    if (cell.x !== this.lastCell.x || cell.y !== this.lastCell.y) {
      this.steps++;
      this.lastCell = cell;
      this.visitedPath.push({ ...cell });
      sfx.step();
      this.exploreAround(cell.x, cell.y, TUNING.exploreRadius);
    }

    // Tools.
    if (input.consumePress('e')) this.burnVine();
    if (input.consumePress('f')) this.castFlare(p.x, p.y);
    if (input.consumePress('q')) this.activateMoonBloom(); // moon-bloom switch

    this.collect(cell);
    this.updateWraiths(dt);

    // The portal.
    const m = this.maze;
    if (cell.x === m.exit.x && cell.y === m.exit.y && Math.hypot(p.x - (m.exit.x + 0.5), p.y - (m.exit.y + 0.5)) < 0.55) {
      if (this.portalOpen) this.finishLevel();
      else if (!this.lockedToastAt || this.time - this.lockedToastAt > 3) {
        this.lockedToastAt = this.time;
        this.say(`The portal is sealed — it needs ${this.level.seeds - this.seedsHeld} more sun-seed${this.level.seeds - this.seedsHeld > 1 ? 's' : ''}`, 2.4);
        sfx.bump();
      }
    }
  }

  collect(cell) {
    const m = this.maze, p = this.player;
    const near = (item) => !item.taken && Math.hypot(p.x - (item.x + 0.5), p.y - (item.y + 0.5)) < 0.52;
    for (const s of m.seeds) if (near(s)) {
      s.taken = true; this.seedsHeld++;
      this.burst(s.x + 0.5, s.y + 0.5, '#ffc94d', 26, 2.0, 0.9, 0.07);
      this.addCombo('seed', s.x + 0.5, s.y - 0.1, TUNING.comboPoints.seed);
      if (this.portalOpen) { sfx.unlock(); this.say('All sun-seeds gathered — the exit portal is OPEN', 3); }
      else { sfx.seed(); this.say(`Sun-seed ${this.seedsHeld}/${this.level.seeds} — the portal stirs`, 2.2); }
    }
    for (const e of m.embers) if (near(e)) {
      e.taken = true; this.embers++;
      this.burst(e.x + 0.5, e.y + 0.5, '#ff8a3d', 20, 1.8, 0.8, 0.07);
      sfx.ember(); this.say(`Ember gathered (${this.embers}) — press E beside thorn vines`, 2.2);
    }
    for (const f of m.flares) if (near(f)) {
      f.taken = true; this.flares++;
      this.burst(f.x + 0.5, f.y + 0.5, '#7fd4ff', 20, 1.8, 0.8, 0.07);
      sfx.flarePickup(); this.say(`Flare crystal (${this.flares}) — click anywhere to burst it`, 2.2);
    }
    for (const b of m.braziers) {
      if (!b.lit && cell.x === b.x && cell.y === b.y) {
        b.lit = true;
        this.respawn = { x: b.x, y: b.y };
        this.burst(b.x + 0.5, b.y + 0.5, '#ff8a3d', 30, 2.2, 1.0, 0.07);
        sfx.brazier();
        this.say('Brazier lit — you will wake here if a wraith catches you', 2.6);
      }
    }
  }

  updateWraiths(dt) {
    const m = this.maze, p = this.player;
    const playerCell = this.cellOf(p);
    for (const w of this.wraiths) {
      w.wobble += dt * 3;
      this.stunWraithOnTrail(w);
      if (w.stun > 0) { w.stun -= dt; continue; }
      w.repath -= dt;
      const wCell = this.cellOf(w);
      if (w.repath <= 0) {
        w.repath = 0.45;
        const dist = bfsDistances(m.cells, m.cols, m.rows, wCell, (a, b) => this.passable(a, b, true));
        const dPlayer = dist[playerCell.y]?.[playerCell.x] ?? -1;
        w.hunting = dPlayer >= 0 && dPlayer <= TUNING.wraithSense;
        let target = playerCell;
        if (!w.hunting) {
          if (!w.wanderTarget || (wCell.x === w.wanderTarget.x && wCell.y === w.wanderTarget.y)) {
            const far = [];
            for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
              if (dist[y][x] >= 6 && dist[y][x] <= 14) far.push({ x, y });
            }
            w.wanderTarget = far.length ? far[Math.floor(Math.random() * far.length)] : playerCell;
          }
          target = w.wanderTarget;
        }
        w.path = bfsPath(m.cells, m.cols, m.rows, wCell, target, (a, b) => this.passable(a, b, true)) || [];
        if (w.path.length) w.path.shift();
      }
      const speed = w.hunting ? TUNING.wraithChaseSpeed : TUNING.wraithSpeed;
      let budget = speed * dt;
      while (budget > 0 && w.path.length) {
        const next = w.path[0];
        const tx = next.x + 0.5, ty = next.y + 0.5;
        const dx = tx - w.x, dy = ty - w.y, d = Math.hypot(dx, dy);
        if (d < 0.03) { w.path.shift(); continue; }
        const step = Math.min(budget, d);
        w.x += (dx / d) * step; w.y += (dy / d) * step;
        budget -= step;
        if (step >= d - 1e-6) w.path.shift();
      }
      // Caught: a wrong turn costs a heart, eight seconds and the walk back.
      if (p.invuln <= 0 && Math.hypot(w.x - p.x, w.y - p.y) < 0.52) {
        this.hearts--;
        this.penalty += TUNING.catchPenaltySec;
        this.elapsed += TUNING.catchPenaltySec;
        this.flash = 1; this.shake = 1;
        sfx.caught();
        this.burst(p.x, p.y, '#9a7bff', 34, 2.6, 0.9, 0.07);
        if (this.hearts <= 0) {
          this.screen = 'gameover';
          sfx.lose();
        } else {
          p.x = this.respawn.x + 0.5; p.y = this.respawn.y + 0.5;
          this.emberTrail = [];
          this.visitedPath.push({ ...this.respawn });
          p.invuln = 2.5;
          this.lastCell = { ...this.respawn };
          this.exploreAround(this.respawn.x, this.respawn.y, TUNING.exploreRadius);
          this.say(`Caught! −1 heart, +${TUNING.catchPenaltySec}s — you wake at the brazier`, 3);
        }
      }
    }
  }

  finishLevel() {
    this.finishedAt = this.elapsed;
    const idx = this.levelIndex;
    if (!this.best[idx] || this.elapsed < this.best[idx]) this.best[idx] = Math.round(this.elapsed);
    this.unlocked = Math.max(this.unlocked, Math.min(LEVELS.length, idx + 2));
    this.saveProgress();
    this.burst(this.maze.exit.x + 0.5, this.maze.exit.y + 0.5, '#ffc94d', 70, 3.4, 1.4, 0.08);
    this.rings.push({ x: this.maze.exit.x + 0.5, y: this.maze.exit.y + 0.5, r: 0.3, maxR: 3.2, color: '#ffc94d', life: 1.1 });
    sfx.win();
    this.screen = idx >= LEVELS.length - 1 ? 'victory' : 'complete';
  }

  // Shortest true route from the keeper to a cell (used by tests and staging).
  routeTo(cell) {
    return bfsPath(this.maze.cells, this.maze.cols, this.maze.rows,
      this.cellOf(this.player), cell, (a, b) => this.passable(a, b));
  }

  neighbours(cell) {
    return DIRS
      .filter((d) => !this.maze.cells[cell.y][cell.x][d.wall])
      .map((d) => ({ x: cell.x + d.dx, y: cell.y + d.dy }))
      .filter((c) => c.x >= 0 && c.y >= 0 && c.x < this.maze.cols && c.y < this.maze.rows);
  }
}
