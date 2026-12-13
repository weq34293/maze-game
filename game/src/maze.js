// maze.js — grows the living maze: a braided hedge maze plus turning gates,
// thorn vines and pickups, all placed so the exit is always reachable.
// One job: level geometry and graph questions (BFS paths, distances).

import { makeRng, randInt, shuffle } from './rng.js';

export const DIRS = [
  { dx: 0, dy: -1, wall: 'n', opp: 's' },
  { dx: 1, dy: 0, wall: 'e', opp: 'w' },
  { dx: 0, dy: 1, wall: 's', opp: 'n' },
  { dx: -1, dy: 0, wall: 'w', opp: 'e' },
];

const key = (x, y) => `${x},${y}`;

// An edge is named by the cell on its north/west side plus 'e' or 's'.
export const edgeKey = (x, y, side) => `${x},${y},${side}`;

export function edgeBetween(ax, ay, bx, by) {
  if (bx === ax + 1) return edgeKey(ax, ay, 'e');
  if (bx === ax - 1) return edgeKey(bx, by, 'e');
  if (by === ay + 1) return edgeKey(ax, ay, 's');
  return edgeKey(bx, by, 's');
}

export function parseEdge(k) {
  const [x, y, side] = k.split(',');
  return { x: +x, y: +y, side };
}

// Grow one level. `blocked` edges (gates when shut, unburned vines) are only
// ever placed on cycle edges, so removing every one of them still leaves the
// maze connected: the turning hedges change routes, they never seal them.
export function growMaze(level, seed) {
  const rng = makeRng(seed);
  const { cols, rows } = level;
  const cells = [];
  for (let y = 0; y < rows; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) row.push({ x, y, n: true, e: true, s: true, w: true, seen: false });
    cells.push(row);
  }
  const at = (x, y) => (x >= 0 && y >= 0 && x < cols && y < rows ? cells[y][x] : null);

  // Recursive backtracker: a perfect maze first.
  const stack = [cells[rows - 1][0]];
  stack[0].seen = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter((d) => { const n = at(cur.x + d.dx, cur.y + d.dy); return n && !n.seen; });
    if (!options.length) { stack.pop(); continue; }
    const d = options[randInt(rng, options.length)];
    const nxt = at(cur.x + d.dx, cur.y + d.dy);
    cur[d.wall] = false; nxt[d.opp] = false; nxt.seen = true;
    stack.push(nxt);
  }

  // Braid: knock extra holes so there are loops to reroute through.
  const braidCount = Math.floor(cols * rows * 0.10);
  for (let i = 0; i < braidCount * 3; i++) {
    const x = randInt(rng, cols), y = randInt(rng, rows);
    const d = DIRS[randInt(rng, 4)];
    const n = at(x + d.dx, y + d.dy);
    if (n && cells[y][x][d.wall]) { cells[y][x][d.wall] = false; n[d.opp] = false; }
  }

  const start = { x: 0, y: rows - 1 };
  const distFromStart = bfsDistances(cells, cols, rows, start, () => true);
  let exit = start, best = -1;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (distFromStart[y][x] > best) { best = distFromStart[y][x]; exit = { x, y }; }
  }

  // Candidate shortcut edges: open edges whose removal keeps the maze whole.
  const removed = new Set();
  const cycleEdges = () => {
    const out = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      for (const side of ['e', 's']) {
        const nx = side === 'e' ? x + 1 : x, ny = side === 's' ? y + 1 : y;
        if (nx >= cols || ny >= rows) continue;
        if (cells[y][x][side]) continue;
        const k = edgeKey(x, y, side);
        if (removed.has(k)) continue;
        const d = bfsDistances(cells, cols, rows, { x, y }, (a, b) => edgeBetween(a.x, a.y, b.x, b.y) !== k && !removed.has(edgeBetween(a.x, a.y, b.x, b.y)));
        if (d[ny][nx] > 1) out.push(k); // a longer way round exists
      }
    }
    return shuffle(rng, out);
  };

  const gates = [];
  for (const k of cycleEdges()) {
    if (gates.length >= level.gates) break;
    const { x, y } = parseEdge(k);
    if (Math.abs(x - start.x) + Math.abs(y - start.y) < 4) continue;
    gates.push({ edge: k, phase: gates.length % 2, open: gates.length % 2 === 0, anim: 0 });
    removed.add(k);
  }
  const vines = [];
  for (const k of cycleEdges()) {
    if (vines.length >= level.vines) break;
    const { x, y } = parseEdge(k);
    if (Math.abs(x - start.x) + Math.abs(y - start.y) < 3) continue;
    vines.push({ edge: k, burned: false, burnAnim: 0 });
    removed.add(k);
  }

  // Pickups live in dead ends, far from the start, spread apart.
  const deadEnds = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const c = cells[y][x];
    const open = DIRS.filter((d) => !c[d.wall]).length;
    if (open === 1 && !(x === start.x && y === start.y) && !(x === exit.x && y === exit.y)) {
      deadEnds.push({ x, y, d: distFromStart[y][x] });
    }
  }
  deadEnds.sort((a, b) => b.d - a.d);
  const taken = new Set([key(start.x, start.y), key(exit.x, exit.y)]);
  const pickSpread = (count, minGap) => {
    const picks = [];
    for (const c of deadEnds) {
      if (picks.length >= count) break;
      if (taken.has(key(c.x, c.y))) continue;
      if (picks.some((p) => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) < minGap)) continue;
      picks.push({ x: c.x, y: c.y }); taken.add(key(c.x, c.y));
    }
    return picks;
  };
  const seeds = pickSpread(level.seeds, 5).map((p) => ({ ...p, taken: false }));
  const embers = pickSpread(2, 6).map((p) => ({ ...p, taken: false }));
  const flares = pickSpread(1, 6).map((p) => ({ ...p, taken: false }));

  // Braziers: checkpoints a third and two thirds along the true route.
  const route = bfsPath(cells, cols, rows, start, exit, () => true) || [];
  const braziers = [0.34, 0.67].map((f) => {
    const c = route[Math.min(route.length - 1, Math.floor(route.length * f))] || start;
    return { x: c.x, y: c.y, lit: false };
  });

  // Wraiths wake in far corners.
  const farCells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (distFromStart[y][x] > best * 0.55) farCells.push({ x, y });
  }
  shuffle(rng, farCells);
  const wraithSpawns = farCells.slice(0, level.wraiths);

  // NEW in v3: moon-blooms — big flowers on junction cells. Standing on one
  // and pressing Q turns every gate at once. They sit on open floor (never
  // on a pickup, brazier, start or exit), so they block nothing and are
  // reachable in both gate phases with every vine still unburned.
  const bloomTaken = new Set(taken);
  for (const b of braziers) bloomTaken.add(key(b.x, b.y));
  const junctions = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (bloomTaken.has(key(x, y))) continue;
    const open = DIRS.filter((d) => !cells[y][x][d.wall]).length;
    const d = distFromStart[y][x];
    if (open >= 3 && d > best * 0.22 && d < best * 0.9) junctions.push({ x, y });
  }
  shuffle(rng, junctions);
  const moonBlooms = [];
  for (const c of junctions) {
    if (moonBlooms.length >= (level.blooms || 1)) break;
    if (moonBlooms.some((b) => Math.abs(b.x - c.x) + Math.abs(b.y - c.y) < 7)) continue;
    moonBlooms.push({ x: c.x, y: c.y, readyAt: 0 });
  }
  // Fallback: any free mid-maze cell, so every level always has its switch.
  if (!moonBlooms.length) {
    const mid = route[Math.floor(route.length / 2)] || start;
    moonBlooms.push({ x: mid.x, y: mid.y, readyAt: 0 });
  }

  return { cols, rows, cells, start, exit, gates, vines, seeds, embers, flares, braziers, wraithSpawns, moonBlooms, route, seed };
}

// passable(a, b) decides whether the edge between adjacent cells may be crossed.
export function bfsDistances(cells, cols, rows, from, passable) {
  const dist = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  const queue = [from];
  dist[from.y][from.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const d of DIRS) {
      if (cells[cur.y][cur.x][d.wall]) continue;
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || dist[ny][nx] !== -1) continue;
      if (!passable(cur, { x: nx, y: ny })) continue;
      dist[ny][nx] = dist[cur.y][cur.x] + 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

export function bfsPath(cells, cols, rows, from, to, passable) {
  if (from.x === to.x && from.y === to.y) return [{ ...from }];
  const prev = new Map([[key(from.x, from.y), null]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const d of DIRS) {
      if (cells[cur.y][cur.x][d.wall]) continue;
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const k = key(nx, ny);
      if (prev.has(k) || !passable(cur, { x: nx, y: ny })) continue;
      prev.set(k, cur);
      if (nx === to.x && ny === to.y) {
        const path = [{ x: nx, y: ny }];
        let p = cur;
        while (p) { path.push({ ...p }); p = prev.get(key(p.x, p.y)); }
        return path.reverse();
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}
