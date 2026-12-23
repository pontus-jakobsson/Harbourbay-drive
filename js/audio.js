// All sound is synthesised: engine, wind, tyres, impacts, horn.
import { clamp } from './util.js';
export class Sound {
  constructor() { this.on = true; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const x = this.ctx = new C(), out = this.out = x.createGain(), comp = x.createDynamicsCompressor(); out.gain.value = this.on ? .55 : 0; out.connect(comp).connect(x.destination);
    const buf = this.noise = x.createBuffer(1, x.sampleRate * 2, x.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const shape = x.createWaveShaper(), k = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const v = i / 512 - 1; k[i] = Math.tanh(v * 2.6); } shape.curve = k;
    this.filter = x.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 1.1; this.engine = x.createGain(); this.engine.gain.value = 0;
    this.osc = [['sawtooth', .5, .5], ['sawtooth', 1, .34], ['square', 1.5, .13], ['triangle', .25, .5]].map(([type, ratio, gain]) => { const o = x.createOscillator(), g = x.createGain(); o.type = type; g.gain.value = gain; o.connect(g).connect(shape); o.start(); return { o, ratio }; });
    shape.connect(this.filter).connect(this.engine).connect(out);
    const layer = (type, f, q) => { const s = x.createBufferSource(), b = x.createBiquadFilter(), g = x.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(out); s.start(); return { b, g }; };
    this.wind = layer('bandpass', 500, .5); this.tyre = layer('bandpass', 1150, 5); this.road = layer('lowpass', 160, .4); this.boost = layer('highpass', 2200, .6); this.rain = layer('highpass', 3400, .3); this.drum = layer('bandpass', 700, .4);
  }
  update(car, active) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (p, v, k = .05) => p.setTargetAtTime(v, t, k), v = car.speed;
    const f = car.rpm / 60 * 1.25; for (const { o, ratio } of this.osc) set(o.frequency, f * ratio, .025);
    set(this.filter.frequency, 260 + car.throttle * 2100 + car.rpm * .16); set(this.engine.gain, active ? .1 + car.throttle * .13 : 0);
    set(this.wind.g.gain, active ? clamp(v / 85, 0, 1) ** 2 * .42 : 0); set(this.wind.b.frequency, 350 + v * 11);
    set(this.road.g.gain, active && car.grounded ? clamp(v / 50, 0, 1) * (car.grass ? .9 : .4) : 0);
    set(this.tyre.g.gain, active ? Math.max(car.slide, car.wheelspin * .8) * (car.grass ? .05 : .34) : 0, .04); set(this.tyre.b.frequency, 950 + car.slide * 420 + v * 4);
    set(this.boost.g.gain, active && car.boosting ? .2 : 0);
  }
  weather(r, inside) { if (!this.ctx) return; const t = this.ctx.currentTime; this.rain.g.gain.setTargetAtTime(r * .09, t, .3); this.drum.g.gain.setTargetAtTime(r * (inside ? .16 : .05), t, .3); }
  burst(f, len, gain, type = 'lowpass') { if (!this.ctx) return; const x = this.ctx, t = x.currentTime, s = x.createBufferSource(), b = x.createBiquadFilter(), g = x.createGain(); s.buffer = this.noise; b.type = type; b.frequency.value = f; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(b).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + len); }
  crash(v) { const k = clamp(v / 22, .08, 1); this.burst(420, .22 + k * .4, k * 1.3); if (v > 6) this.burst(2600, .35 * k + .1, k * .4, 'bandpass'); }
  tone(f, len, gain = .12, type = 'sine', delay = 0) { if (!this.ctx) return; const x = this.ctx, t = x.currentTime + delay, o = x.createOscillator(), g = x.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(this.out); o.start(t); o.stop(t + len); }
  horn() { this.tone(392, .45, .14, 'sawtooth'); this.tone(494, .45, .12, 'sawtooth'); }
  chime() { this.tone(660, .18, .16); this.tone(990, .35, .16, 'sine', .09); }
  toggle() { this.on = !this.on; if (this.ctx) this.out.gain.setTargetAtTime(this.on ? .55 : 0, this.ctx.currentTime, .05); return this.on; }
}
