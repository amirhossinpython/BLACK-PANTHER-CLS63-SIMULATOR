// DOM user interface: loading bar, start/pause/error screens and FPS indicator.
const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.screens = { loading: $('loading'), start: $('start'), pause: $('pause'), error: $('error') };
    this.hud = $('hud');
    this.fps = $('fps');
    this.barFill = $('barFill');
    this.loadText = $('loadText');
    this.errorText = $('errorText');
    this.sens = $('sens');
    this.sensValue = $('sensValue');
    this.res = $('res');
    // Stage 2: driving dashboard and volume.
    this.dash = $('dash');
    this.dashSpeed = $('dashSpeed');
    this.dashGear = $('dashGear');
    this.dashRpm = $('dashRpmFill');
    this.dashMode = $('dashMode');
    this.flags = { brake: $('flagBrake'), hand: $('flagHand'), limit: $('flagLimit'), muted: $('flagMuted') };
    this.vol = $('vol');
    this.volValue = $('volValue');
    this.dashEnabled = true;
    this._screen = 'loading';
    this._dashLast = {};
    $('reloadBtn').addEventListener('click', () => location.reload());
  }

  /** Wire up buttons and settings. Handlers: onStart, onResume, onSensitivity, onResolution. */
  bind({ onStart, onResume, onSensitivity, onResolution, onVolume }) {
    $('startBtn').addEventListener('click', onStart);
    $('resumeBtn').addEventListener('click', onResume);
    this.sens.addEventListener('input', () => {
      const v = parseFloat(this.sens.value);
      this.sensValue.textContent = v.toFixed(1);
      onSensitivity(v);
    });
    this.res.addEventListener('change', () => onResolution(this.res.value));
    if (this.vol && onVolume) {
      this.vol.addEventListener('input', () => {
        const v = parseFloat(this.vol.value);
        this.volValue.textContent = Math.round(v * 100) + '%';
        onVolume(v);
      });
    }
  }

  setProgress(fraction, text) {
    this.barFill.style.width = Math.round(fraction * 100) + '%';
    if (text) this.loadText.textContent = text;
  }

  /** Show one screen ('loading' | 'start' | 'pause' | 'error') or none (null) and toggle the HUD. */
  showScreen(name) {
    Object.entries(this.screens).forEach(([key, el]) => el.classList.toggle('hidden', key !== name));
    this.hud.classList.toggle('hidden', name === 'loading' || name === 'error');
    this._screen = name;
    this._syncDash();
  }

  /** Show the speed / gear / rpm dashboard only while driving (hidden in the free camera and in menus). */
  setDashVisible(visible) {
    this.dashEnabled = visible;
    this._syncDash();
  }

  _syncDash() {
    if (this.dash) this.dash.classList.toggle('hidden', !(this.dashEnabled && this._screen === null));
  }

  /** Update the dashboard. data: { speedKmh, gear, rpm, redline, brake, handbrake, limiter, muted, mode }. DOM is touched only on change. */
  updateDash(d) {
    if (!this.dash) return;
    const last = this._dashLast;
    const speed = String(Math.round(d.speedKmh));
    if (last.speed !== speed) { this.dashSpeed.textContent = speed; last.speed = speed; }
    if (last.gear !== d.gear) { this.dashGear.textContent = d.gear; last.gear = d.gear; }
    const rpmPct = Math.round(Math.min(1, d.rpm / d.redline) * 100);
    if (last.rpm !== rpmPct) {
      this.dashRpm.style.width = rpmPct + '%';
      this.dashRpm.classList.toggle('red', rpmPct >= 88);
      last.rpm = rpmPct;
    }
    if (last.mode !== d.mode) { this.dashMode.textContent = d.mode; last.mode = d.mode; }
    [['brake', d.brake], ['hand', d.handbrake], ['limit', d.limiter], ['muted', d.muted]].forEach(([key, on]) => {
      if (last[key] !== on) { this.flags[key].classList.toggle('on', on); last[key] = on; }
    });
  }

  showError(message) {
    this.errorText.textContent = message;
    this.showScreen('error');
  }

  updateFps(value) {
    this.fps.textContent = Math.round(value) + ' FPS';
    this.fps.className = value >= 28 ? 'good' : value >= 20 ? 'ok' : 'bad';
  }
}
