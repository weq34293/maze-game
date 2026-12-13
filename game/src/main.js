// main.js — boot, the frame loop, and turning clicks and keys into actions.
// One job: wire input, world and render together; rules live in world.js.

import { VIEW, LEVELS, fmtTime } from './config.js';
import { World } from './world.js';
import { Input } from './input.js';
import { render, cellFromPoint } from './render.js';
import { stageShot } from './shots.js';
import { initAudio, toggleMute, sfx } from './audio.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
canvas.width = VIEW.w;
canvas.height = VIEW.h;
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW.w, window.innerHeight / VIEW.h);
  canvas.style.width = `${Math.floor(VIEW.w * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW.h * scale)}px`;
  canvas.style.left = `${Math.floor((window.innerWidth - VIEW.w * scale) / 2)}px`;
  canvas.style.top = `${Math.floor((window.innerHeight - VIEW.h * scale) / 2)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

const world = new World();
const input = new Input(canvas, VIEW);
input.mouse.x = -100; input.mouse.y = -100;

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = shot ? stageShot(world, shot) : false;

function announce() {
  status.textContent = world.screen === 'playing'
    ? `Level ${world.levelIndex + 1}, ${world.level.name}. Time ${fmtTime(world.elapsed)}, seeds ${world.seedsHeld} of ${world.level.seeds}, map ${world.exploredPct}% explored.`
    : `EMBERROOT, ${world.screen}.`;
}

function act(id) {
  initAudio();
  sfx.click();
  if (id === 'start') world.startLevel(world.levelIndex);
  else if (id.startsWith('level:')) { world.levelIndex = +id.slice(6); world.setupLevel(world.levelIndex); world.screen = 'title'; }
  else if (id === 'next') world.startLevel(Math.min(LEVELS.length - 1, world.levelIndex + 1));
  else if (id === 'again') world.startLevel(0);
  else if (id === 'replay' || id === 'retry' || id === 'restart') world.startLevel(world.levelIndex);
  else if (id === 'resume') world.screen = 'playing';
  else if (id === 'title') { world.setupLevel(world.levelIndex); world.screen = 'title'; }
  else if (id === 'burn') world.burnVine();
  else if (id === 'flare') world.castFlare(world.player.x, world.player.y);
  else if (id === 'bloom') world.activateMoonBloom();
}

let last = performance.now();
let announceAt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (!frozen) {
    if (input.anyKey) initAudio();

    if (input.consumePress('m')) world.say(toggleMute() ? 'Sound off' : 'Sound on', 1.4);
    if (world.screen === 'playing') {
      if (input.consumePress('p') || input.consumePress('escape')) world.screen = 'paused';
      else if (input.consumePress('r')) world.startLevel(world.levelIndex);
    } else if (world.screen === 'paused') {
      if (input.consumePress('p') || input.consumePress('escape') || input.consumePress('enter')) world.screen = 'playing';
      else if (input.consumePress('r')) world.startLevel(world.levelIndex);
    } else if (world.screen === 'title') {
      if (input.consumePress('enter') || input.consumePress(' ')) act('start');
    } else if (world.screen === 'complete') {
      if (input.consumePress('enter')) act('next');
    } else if (world.screen === 'victory' || world.screen === 'gameover') {
      if (input.consumePress('enter')) act(world.screen === 'victory' ? 'again' : 'retry');
    }

    const click = input.consumeClick();
    if (click) {
      const button = [...(world.buttons || [])].reverse()
        .find((b) => click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h);
      if (button) act(button.id);
      else if (world.screen === 'playing') {
        const cell = cellFromPoint(world, click.x, click.y);
        if (cell.inside) { initAudio(); world.castFlare(cell.x, cell.y); }
      }
    }

    world.update(dt, input);
    if (now > announceAt) { announce(); announceAt = now + 4000; }
  }
  render(ctx, world, input);
  input.endFrame();
}
requestAnimationFrame(frame);

// A small handle for automated play-tests: state in, actions out.
window.EMBERROOT = {
  world,
  startLevel: (i) => world.startLevel(i),
  stageShot: (name) => stageShot(world, name),
};
