// FINAL WHISTLE — input.
// One job: turn keyboard + mouse into the plain input object match.js
// consumes. Browser-only; Node tests never import this file.

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, down: false, downAt: 0, downX: 0, downY: 0 };
    this.shot = null;      // filled once on mouse release {angle, power}
    this.pressed = new Set(); // edge-triggered keys, drained by main.js
    this._onKeyDown = (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onMouseMove = (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * this.canvas.width;
      this.mouse.y = ((e.clientY - r.top) / r.height) * this.canvas.height;
    };
    this._onMouseDown = (e) => {
      if (e.button !== 0) return;
      this._onMouseMove(e);
      this.mouse.down = true;
      this.mouse.downAt = performance.now();
      this.mouse.downX = this.mouse.x;
      this.mouse.downY = this.mouse.y;
    };
    this._onMouseUp = (e) => {
      if (e.button !== 0 || !this.mouse.down) return;
      this._onMouseMove(e);
      const hold = Math.min(1, (performance.now() - this.mouse.downAt) / 900);
      this.mouse.down = false;
      // Shoot direction: from the controlled player toward the mouse.
      // Angle/power are resolved by main.js, which knows the player.
      this.shot = { hold, mx: this.mouse.x, my: this.mouse.y };
    };
    this._onBlur = () => {
      this.keys.clear();
      this.mouse.down = false;
    };
  }

  attach() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    this.canvas.addEventListener('mousemove', this._onMouseMove);
    this.canvas.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
  }

  detach() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.canvas.removeEventListener('mousemove', this._onMouseMove);
    this.canvas.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
  }

  // Edge-triggered key press (consumed once).
  wasPressed(code) {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  clearPressed() {
    this.pressed.clear();
  }

  // Build the per-frame input for match.js. `state` is needed only to
  // resolve the mouse shot into an angle from the controlled player.
  frameInput(state) {
    const k = this.keys;
    let mx = 0;
    let my = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    const len = Math.hypot(mx, my);
    if (len > 0) { mx /= len; my /= len; }
    const input = {
      move: { x: mx, y: my },
      dash: k.has('ShiftLeft') || k.has('ShiftRight'),
      pass: false,
      shoot: null,
      tackle: false,
      switchPlayer: false,
    };
    if (this.wasPressed('Space')) input.pass = true;
    if (this.wasPressed('KeyE')) input.tackle = true;
    if (this.wasPressed('KeyQ')) input.switchPlayer = true;
    if (this.shot && state && state.ball.owner === state.controlled) {
      const p = state.controlled;
      const ang = Math.atan2(this.shot.my - p.y, this.shot.mx - p.x);
      const power = 380 + this.shot.hold * 600;
      input.shoot = { angle: ang, power };
      this.shot = null;
    } else if (this.shot) {
      this.shot = null; // released while not in possession — discard
    }
    return input;
  }

  // Hold fraction 0..1 while the mouse is down (shoot power preview).
  shootHold() {
    if (!this.mouse.down) return 0;
    return Math.min(1, (performance.now() - this.mouse.downAt) / 900);
  }
}
