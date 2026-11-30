// Stage 2: procedural sound. No audio files are needed (assets/sounds stays empty): a V8-like engine note,
// wind, tyre squeal, exhaust pops and wall impacts are all synthesised with the Web Audio API.
import { CONFIG } from './config.js';

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export class CarAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = CONFIG.audio.volume;
    this._lastThrottle = 0;
    this._popCooldown = 0;
  }

  /** Must be called from a user gesture (the Start / Resume button). Safe to call repeatedly. */
  start() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this._applyVolume();

    // Engine: three oscillators (firing frequency of a V8 = rpm / 60 * 4) -> distortion -> low-pass filter.
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 2.2; this.filter.frequency.value = 500;
    this.shaper = ctx.createWaveShaper(); this.shaper.curve = this._distortionCurve(2.6); this.shaper.oversample = '2x';
    this.osc = [
      this._osc('sawtooth', 0.5), this._osc('square', 0.28), this._osc('sawtooth', 0.22)
    ];
    this.osc.forEach((o) => o.gain.connect(this.shaper));
    this.shaper.connect(this.filter); this.filter.connect(this.engineGain); this.engineGain.connect(this.master);

    // Lumpy idle: a slow tremolo on the engine gain.
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 9;
    this.lfoDepth = ctx.createGain(); this.lfoDepth.gain.value = 0.05;
    this.lfo.connect(this.lfoDepth); this.lfoDepth.connect(this.engineGain.gain); this.lfo.start();

    // Noise based sounds.
    this.noiseBuffer = this._noiseBuffer(2);
    this.wind = this._noiseLoop('bandpass', 700, 0.7);
    this.tyre = this._noiseLoop('bandpass', 1900, 3.5);
    this.rumble = this._noiseLoop('lowpass', 160, 0.8);          // road / gravel rumble
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }

  setVolume(v) { this.volume = v; this._applyVolume(); }
  toggleMute() { this.muted = !this.muted; this._applyVolume(); return this.muted; }
  _applyVolume() { if (this.master) this.master.gain.value = this.muted ? 0 : this.volume; }

  /** Per-frame update from the physics state. */
  update(p, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, tc = 0.06;
    const rpm = p.rpm, f = (rpm / 60) * 4;
    const thr = p.throttle;

    this.osc[0].osc.frequency.setTargetAtTime(f, t, 0.03);
    this.osc[1].osc.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.osc[2].osc.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    this.filter.frequency.setTargetAtTime(380 + rpm * 0.42 + thr * 1500, t, tc);
    const load = 0.16 + thr * 0.3 + clamp(rpm / 7000, 0, 1) * 0.12;
    this.engineGain.gain.setTargetAtTime(p.shifting ? load * 0.4 : load, t, 0.05);
    this.lfo.frequency.setTargetAtTime(clamp(rpm / 90, 7, 30), t, 0.1);
    this.lfoDepth.gain.setTargetAtTime(rpm < 1500 ? 0.05 : 0.012, t, 0.2);

    const spd = clamp(p.speed / 70, 0, 1.2);
    this.wind.gain.gain.setTargetAtTime(spd * spd * 0.35 * CONFIG.audio.wind, t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(500 + spd * 1800, t, 0.1);
    this.rumble.gain.gain.setTargetAtTime(clamp(p.speed / 40, 0, 1) * (p.surface === 'gravel' ? 0.5 : 0.12), t, 0.1);
    this.tyre.gain.gain.setTargetAtTime(p.slip * p.slip * 0.28 * CONFIG.audio.tyre * (p.speed > 2 ? 1 : 0), t, 0.05);
    this.tyre.filter.frequency.setTargetAtTime(1500 + p.slip * 900, t, 0.1);

    // Exhaust pops when lifting off at high revs (AMG overrun crackle).
    this._popCooldown = Math.max(0, this._popCooldown - dt);
    if (this._lastThrottle > 0.6 && thr < 0.1 && rpm > 3500 && this._popCooldown === 0) {
      this._pop(); this._popCooldown = 0.25;
    }
    this._lastThrottle = thr;
  }

  /** Dull thud of the car hitting a guard rail. strength = impact speed in m/s. */
  crash(strength) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, a = clamp(strength / 15, 0.2, 1);
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.7 * a, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + 0.55);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.8 * a, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.4);
  }

  _pop() {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400 + Math.random() * 500; f.Q.value = 1.2;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + 0.1);
  }

  _osc(type, level) {
    const osc = this.ctx.createOscillator(); osc.type = type; osc.frequency.value = 50;
    const gain = this.ctx.createGain(); gain.gain.value = level;
    osc.connect(gain); osc.start();
    return { osc, gain };
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _noiseLoop(type, freq, q) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(this.master); src.start();
    return { src, filter, gain };
  }

  _distortionCurve(amount) {
    const n = 512, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * amount); }
    return curve;
  }

  dispose() {
    if (this.ctx) { this.ctx.close(); this.ctx = null; }
  }
}
