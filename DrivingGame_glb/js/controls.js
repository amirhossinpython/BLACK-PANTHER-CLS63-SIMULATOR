// Stage 2: keyboard driving input. Camera, pause and reset keys are handled in main.js.
const BLOCKED = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class DriveControls {
  constructor() {
    this.keys = new Set();
    this.enabled = false;
    this._down = (e) => {
      if (!this.enabled) return;
      if (BLOCKED.has(e.code)) e.preventDefault();   // stop the page from scrolling
      this.keys.add(e.code);
    };
    this._up = (e) => this.keys.delete(e.code);
    this._blur = () => this.keys.clear();
    window.addEventListener('keydown', this._down);
    window.addEventListener('keyup', this._up);
    window.addEventListener('blur', this._blur);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.keys.clear();
  }

  /** Current input in the format the physics expects. */
  read() {
    const k = this.keys;
    const has = (...codes) => codes.some((c) => k.has(c));
    return {
      throttle: has('KeyW', 'ArrowUp') ? 1 : 0,
      brake: has('KeyS', 'ArrowDown') ? 1 : 0,
      steer: (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0),
      handbrake: has('Space')
    };
  }

  dispose() {
    window.removeEventListener('keydown', this._down);
    window.removeEventListener('keyup', this._up);
    window.removeEventListener('blur', this._blur);
  }
}
