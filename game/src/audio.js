// audio.js — every sound is synthesized with WebAudio: no audio files.
// One job: lantern chimes, gate creaks, thorn fire and a quiet night pad.

let ctx = null;
let master = null;
let muted = false;
let padTimer = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    startPad();
  } catch { ctx = null; }
}

export function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; return muted; }
export const isMuted = () => muted;

function tone(freq, dur, { type = 'sine', gain = 0.16, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}

function noise(dur, { gain = 0.14, freq = 900, q = 0.8, delay = 0, slideTo = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = q;
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
}

// A slow two-chord pad under everything, quiet enough to forget.
function startPad() {
  const chords = [[110, 164.8, 220], [98, 146.8, 196], [87.3, 130.8, 174.6], [110, 164.8, 261.6]];
  let i = 0;
  const play = () => {
    if (!ctx) return;
    if (!muted) for (const f of chords[i % chords.length]) tone(f, 7.5, { type: 'triangle', gain: 0.028 });
    i++;
    padTimer = setTimeout(play, 7000);
  };
  play();
}

export const sfx = {
  step() { noise(0.05, { gain: 0.025, freq: 420, q: 1.4 }); },
  bump() { tone(90, 0.09, { type: 'triangle', gain: 0.07, slide: -30 }); },
  seed() { tone(880, 0.22, { gain: 0.14 }); tone(1318, 0.34, { gain: 0.12, delay: 0.09 }); },
  ember() { tone(523, 0.18, { type: 'triangle', gain: 0.13 }); tone(784, 0.26, { type: 'triangle', gain: 0.11, delay: 0.07 }); },
  flarePickup() { tone(1174, 0.2, { gain: 0.11 }); tone(1568, 0.3, { gain: 0.09, delay: 0.08 }); },
  burn() { noise(0.55, { gain: 0.2, freq: 1600, slideTo: 300 }); tone(196, 0.4, { type: 'sawtooth', gain: 0.04, slide: -90 }); },
  flare() { noise(0.4, { gain: 0.13, freq: 2400, slideTo: 5000 }); tone(2093, 0.35, { gain: 0.07, slide: 600 }); },
  gateWarn() { tone(392, 0.14, { type: 'triangle', gain: 0.08 }); tone(392, 0.14, { type: 'triangle', gain: 0.08, delay: 0.2 }); },
  gateTurn() { noise(0.7, { gain: 0.1, freq: 260, q: 2.2, slideTo: 140 }); tone(73, 0.7, { type: 'sawtooth', gain: 0.05, slide: 24 }); },
  brazier() { noise(0.35, { gain: 0.09, freq: 1100, slideTo: 500 }); tone(659, 0.3, { gain: 0.09, delay: 0.05 }); },
  caught() { tone(466, 0.5, { type: 'sawtooth', gain: 0.12, slide: -300 }); noise(0.4, { gain: 0.12, freq: 700, slideTo: 180 }); },
  unlock() { [659, 880, 1108, 1318].forEach((f, i) => tone(f, 0.4, { gain: 0.12, delay: i * 0.1 })); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.55, { type: 'triangle', gain: 0.14, delay: i * 0.13 })); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.5, { type: 'triangle', gain: 0.12, delay: i * 0.16 })); },
  click() { tone(740, 0.06, { type: 'triangle', gain: 0.07 }); },
  trailStun() { noise(0.3, { gain: 0.16, freq: 1800, slideTo: 400 }); tone(988, 0.3, { type: 'triangle', gain: 0.1, slide: -500 }); },
  dash() { noise(0.16, { gain: 0.05, freq: 900, slideTo: 1800 }); },
  // NEW in v3: the moon-bloom opens — a rising chime over the gate creak.
  moonBloom() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.42, { type: 'sine', gain: 0.11, delay: i * 0.07 }));
    noise(0.8, { gain: 0.09, freq: 320, q: 2.0, slideTo: 150 });
  },
  // NEW in v3: combo blip, pitch climbs with the multiplier.
  combo(mult) { tone(660 + Math.min(5, mult) * 140, 0.16, { type: 'triangle', gain: 0.10 }); },
  // NEW in v4: fireflies wake — a soft glassy sparkle as the swarm gathers.
  fireflies(count) {
    const notes = [1568, 1760, 2093, 2349, 2637];
    notes.slice(0, Math.min(notes.length, 2 + Math.floor(count / 5)))
      .forEach((f, i) => tone(f, 0.30, { type: 'sine', gain: 0.055, delay: i * 0.06 }));
  },
};
