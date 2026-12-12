// shots.js — deterministic screenshot staging (?shot=cover|title|deep|win).
// One job: put the real game into its most legible states — mid-run with the
// hedges turning, an ember-trail stun, the settlement — using only the
// game's own state, so every screenshot is a true render.

function walkRoute(world, fraction) {
  const route = world.maze.route;
  const idx = Math.min(route.length - 1, Math.floor(route.length * fraction));
  for (let i = 0; i <= idx; i++) {
    world.exploreAround(route[i].x, route[i].y, 2);
    world.player.trail.push({ x: route[i].x + 0.5, y: route[i].y + 0.5, t: world.time - (idx - i) * 0.12 });
  }
  world.visitedPath = route.slice(0, idx + 1).map((c) => ({ ...c }));
  const here = route[idx];
  world.player.x = here.x + 0.5;
  world.player.y = here.y + 0.5;
  world.player.moving = true;
  world.player.bob = 2.2;
  world.lastCell = { ...here };
  world.steps = idx;
  return here;
}

// Lay a fresh burning ember trail along the last cells walked, exactly as
// dashing there would have left it.
function layEmberTrail(world, cells = 7) {
  const path = world.visitedPath;
  world.emberTrail = [];
  for (let i = Math.max(0, path.length - cells); i < path.length; i++) {
    const c = path[i];
    world.emberTrail.push({
      x: c.x + 0.5, y: c.y + 0.5,
      until: world.time + 1.2 + (i - (path.length - cells)) * 0.45,
    });
  }
}

function placeWraithNear(world, dx, dy, hunting = true) {
  const w = world.wraiths[0];
  if (!w) return;
  const cx = Math.max(0, Math.min(world.maze.cols - 1, Math.floor(world.player.x) + dx));
  const cy = Math.max(0, Math.min(world.maze.rows - 1, Math.floor(world.player.y) + dy));
  w.x = cx + 0.5; w.y = cy + 0.5; w.hunting = hunting; w.wobble = 1.1;
  world.exploreAround(cx, cy, 1);
}

export function stageShot(world, name) {
  world.time = 12.34;
  if (name === 'title') {
    // Fresh level behind the title: timer 0, map barely filled — consistent.
    world.setupLevel(0);
    world.screen = 'title';
    world.unlocked = 4;
    world.best = { 0: 68, 1: 97, 2: 121 };
    world.elapsed = 0;
    return true;
  }
  if (name === 'cover') {
    // The strongest frame first: hedges turning NOW, a wraith hunting, the
    // ember trail burning behind the keeper, seeds 2/3, EXIT marked.
    world.setupLevel(2);
    world.screen = 'playing';
    world.intro = 0;
    walkRoute(world, 0.46);
    layEmberTrail(world, 6);
    world.maze.seeds[0].taken = true;
    world.maze.seeds[1].taken = true;
    world.seedsHeld = 2;
    world.embers = 2; world.flares = 2; world.hearts = 3;
    world.elapsed = 83;
    world.gateClock = 0.8;
    world.maze.braziers[0].lit = true;
    placeWraithNear(world, 3, -2, true);
    world.say('🌞 Sun-seed 2/3 — one more unseals the EXIT portal', 99);
    world.toast.until = world.time + 99;
    return true;
  }
  if (name === 'deep') {
    // Ember Deep: the dash's ember trail just stunned a wraith, flare
    // wind-leaves point to the exit, a vine is still burning open.
    world.setupLevel(4);
    world.screen = 'playing';
    world.intro = 0;
    walkRoute(world, 0.58);
    layEmberTrail(world, 8);
    world.maze.seeds[0].taken = true;
    world.maze.seeds[1].taken = true;
    world.seedsHeld = 2;
    world.embers = 1; world.flares = 1; world.hearts = 2;
    world.elapsed = 141;
    world.gateClock = 6.4;
    world.maze.braziers[0].lit = true;
    const vine = world.maze.vines[0];
    if (vine) {
      vine.burned = true; vine.burnAnim = 0.8;
      world.burst(world.player.x + 1.2, world.player.y - 0.4, '#fb8500', 56, 2.8, 1.1, 0.10);
      world.burst(world.player.x + 1.2, world.player.y - 0.4, '#ffb703', 20, 1.5, 0.8, 0.06);
      for (const p of world.particles) p.life = p.maxLife * 0.75;
    }
    world.rings.push({ x: world.player.x, y: world.player.y, r: 2.6, maxR: 4.2, color: '#219ebc', life: 0.8 });
    world.showExitHintLeaves();
    // The stunned wraith stands in the ember trail behind the keeper.
    const trailCell = world.visitedPath[Math.max(0, world.visitedPath.length - 4)];
    if (world.wraiths[0]) {
      world.wraiths[0].x = trailCell.x + 0.5;
      world.wraiths[0].y = trailCell.y + 0.5;
      world.wraiths[0].stun = 2.2;
      world.wraiths[0].hunting = false;
      world.exploreAround(trailCell.x, trailCell.y, 1);
    }
    if (world.wraiths[1]) {
      world.wraiths[1].x = world.player.x + 4.5;
      world.wraiths[1].y = world.player.y - 2.5;
      world.wraiths[1].hunting = true;
    }
    world.say('🔥 Ember trail STUNNED the wraith — leaves point to EXIT', 99);
    world.toast.until = world.time + 99;
    return true;
  }
  if (name === 'win') {
    // Wraith Hollow cleared: keeper at the open portal, right of the panel.
    world.setupLevel(3);
    walkRoute(world, 1);
    for (const s of world.maze.seeds) s.taken = true;
    world.seedsHeld = world.level.seeds;
    world.player.x = world.maze.exit.x + 0.5;
    world.player.y = world.maze.exit.y + 0.5;
    world.player.moving = false;
    world.elapsed = 142;
    world.hearts = 3;
    world.steps = 88;
    world.best[3] = 142;
    world.unlocked = 5;
    for (const w of world.wraiths) { w.x = 10.5; w.y = 7.5; w.hunting = false; }
    if (world.wraiths[1]) { world.wraiths[1].x = 12.5; world.wraiths[1].y = 9.5; }
    world.burst(world.maze.exit.x + 0.5, world.maze.exit.y + 0.5, '#ffb703', 60, 3.0, 1.4, 0.08);
    for (const p of world.particles) { p.x += p.vx * 0.22; p.y += p.vy * 0.22; p.life = p.maxLife * 0.8; }
    world.screen = 'complete';
    return true;
  }
  return false;
}
