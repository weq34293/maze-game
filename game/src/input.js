// input.js — keyboard and mouse, translated into game intents.
// One job: held keys for movement, one-shot presses for tools, mouse aim.

export class Input {
  constructor(canvas, view) {
    this.canvas = canvas;
    this.view = view;
    this.held = new Set();
    this.pressed = new Set();
    this.mouse = { x: view.w / 2, y: view.h / 2, down: false, clicked: false };
    this.anyKey = false;

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (!e.repeat) { this.pressed.add(k); this.anyKey = true; }
      this.held.add(k);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.held.clear());

    const toView = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * (view.w / r.width),
        y: (e.clientY - r.top) * (view.h / r.height),
      };
    };
    canvas.addEventListener('mousemove', (e) => { Object.assign(this.mouse, toView(e)); });
    canvas.addEventListener('mousedown', (e) => {
      Object.assign(this.mouse, toView(e));
      this.mouse.down = true; this.mouse.clicked = true; this.anyKey = true;
    });
    window.addEventListener('mouseup', () => { this.mouse.down = false; });
  }

  // Movement vector from WASD / arrows, normalised.
  moveVector() {
    let x = 0, y = 0;
    if (this.held.has('a') || this.held.has('arrowleft')) x -= 1;
    if (this.held.has('d') || this.held.has('arrowright')) x += 1;
    if (this.held.has('w') || this.held.has('arrowup')) y -= 1;
    if (this.held.has('s') || this.held.has('arrowdown')) y += 1;
    const len = Math.hypot(x, y);
    return len ? { x: x / len, y: y / len } : { x: 0, y: 0 };
  }

  get dashing() { return this.held.has('shift') || this.held.has(' '); }

  consumePress(key) {
    if (this.pressed.has(key)) { this.pressed.delete(key); return true; }
    return false;
  }

  consumeClick() {
    if (this.mouse.clicked) { this.mouse.clicked = false; return { x: this.mouse.x, y: this.mouse.y }; }
    return null;
  }

  endFrame() { this.pressed.clear(); this.mouse.clicked = false; this.anyKey = false; }
}
