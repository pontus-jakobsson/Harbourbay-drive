// Every surface in the game is painted here in code, so there are no image files.
import * as THREE from 'three';
import { rng, clamp } from './util.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hex = n => '#' + new THREE.Color(n).getHexString();

function tex(c, srgb, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Tiling value noise, several octaves, 0..1
export function noiseField(size, cells, octaves, seed) {
  const r = rng(seed), out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o, g = new Float32Array(n * n).map(() => r());
    for (let y = 0; y < size; y++) {
      const fy = y / size * n, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), a = y0 % n * n, b = (y0 + 1) % n * n;
      for (let x = 0; x < size; x++) {
        const fx = x / size * n, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), c = x0 % n, d = (x0 + 1) % n;
        const p = g[a + c] + (g[a + d] - g[a + c]) * sx, q = g[b + c] + (g[b + d] - g[b + c]) * sx;
        out[y * size + x] += (p + (q - p) * sy) * amp;
      }
    }
    total += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function normalFrom(height, size, strength, panes = [], scale = 1) {
  const c = canvas(size, size), x = c.getContext('2d'), img = x.createImageData(size, size), d = img.data;
  const tilt = new Float32Array(size * size * 2);
  for (const [px, py, pw, ph, tx, ty] of panes) {
    for (let j = Math.floor(py * scale); j < (py + ph) * scale; j++) for (let i = Math.floor(px * scale); i < (px + pw) * scale; i++) {
      const k = ((j + size) % size * size + (i + size) % size) * 2; tilt[k] = tx; tilt[k + 1] = ty;
    }
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i;
    const dx = (height[j * size + (i + 1) % size] - height[j * size + (i - 1 + size) % size]) * strength - tilt[k * 2];
    const dy = (height[((j + 1) % size) * size + i] - height[((j - 1 + size) % size) * size + i]) * strength - tilt[k * 2 + 1];
    const l = Math.hypot(dx, dy, 1);
    d[k * 4] = (-dx / l * 0.5 + 0.5) * 255; d[k * 4 + 1] = (dy / l * 0.5 + 0.5) * 255; d[k * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; d[k * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

function readRed(c, size) {
  const s = canvas(size, size), x = s.getContext('2d', { willReadFrequently: true });
  x.drawImage(c, 0, 0, size, size);
  const d = x.getImageData(0, 0, size, size).data, out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

// Paints colour, surface (glow, roughness, metal) and height together, in metres, y up.
class Painter {
  constructor(W, H, px = 1024) {
    this.W = W; this.H = H; this.px = px; this.sx = px / W; this.sy = px / H; this.panes = [];
    [this.c, this.o, this.h] = [0, 0, 0].map(() => { const k = canvas(px, px).getContext('2d'); return k; });
  }
  rect(x, y, w, h, { c, g = 0, r = 0.8, m = 0, z }) {
    const a = x * this.sx, b = this.px - (y + h) * this.sy, w2 = w * this.sx, h2 = h * this.sy;
    if (c) { this.c.fillStyle = c; this.c.fillRect(a, b, w2, h2); this.o.fillStyle = `rgb(${g * 255 | 0},${r * 255 | 0},${m * 255 | 0})`; this.o.fillRect(a, b, w2, h2); }
    if (z !== undefined) { const v = z * 255 | 0; this.h.fillStyle = `rgb(${v},${v},${v})`; this.h.fillRect(a, b, w2, h2); }
  }
  // A pane of glass with its own slight tilt, so reflections break from pane to pane.
  glass(R, x, y, w, h, tint, lit = 0.1) {
    const on = R() < lit, a = x * this.sx, b = this.px - (y + h) * this.sy, w2 = w * this.sx, h2 = h * this.sy;
    this.rect(x, y, w, h, { c: tint, r: 0.07, m: 0.75, z: 0.25 });
    const g = this.c.createLinearGradient(0, b, 0, b + h2);
    g.addColorStop(0, 'rgba(255,255,255,.10)'); g.addColorStop(1, 'rgba(0,0,0,.28)');
    this.c.fillStyle = g; this.c.fillRect(a, b, w2, h2);
    if (R() < 0.35) {
      const k = R.range(0.15, 0.7), s = R.range(0.35, 0.62) * 255 | 0;
      this.rect(x, y + h * (1 - k), w, h * k, { c: `rgb(${s},${s * 0.96 | 0},${s * 0.88 | 0})`, r: 0.22, m: 0.25 });
    }
    if (on) this.rect(x, y, w, h, { c: R.pick(['#e8b878', '#f0cf9a', '#d8a868']), g: R.range(0.25, 0.7), r: 0.15, m: 0.2 });
    this.panes.push([a, b, w2, h2, R.range(-0.022, 0.022), R.range(-0.022, 0.022)]);
  }
  grime(seed, amount) {
    const n = noiseField(256, 4, 5, seed), s = canvas(256, 256), x = s.getContext('2d'), im = x.createImageData(256, 256);
    for (let i = 0; i < n.length; i++) { im.data[i * 4 + 3] = clamp((n[i] - 0.42) * 3, 0, 1) * 255 * amount; }
    x.putImageData(im, 0, 0); this.c.drawImage(s, 0, 0, this.px, this.px);
  }
  done(strength = 3) {
    const n = 512, normal = normalFrom(readRed(this.h.canvas, n), n, strength, this.panes, n / this.px);
    const orm = canvas(512, 512); orm.getContext('2d').drawImage(this.o.canvas, 0, 0, 512, 512);
    return { map: tex(this.c.canvas, true), orm: tex(orm, false), normal: tex(normal, false), W: this.W, H: this.H };
  }
}

function brickwork(p, R, base, mortar) {
  p.rect(0, 0, p.W, p.H, { c: mortar, r: 0.95, z: 0.55 });
  const bw = 0.32, bh = 0.1, rows = Math.round(p.H / bh), cols = Math.round(p.W / bw);
  const k = new THREE.Color(), dx = p.W / cols, dy = p.H / rows;
  for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
    k.set(base).offsetHSL(R.range(-0.012, 0.012), R.range(-0.08, 0.05), R.range(-0.06, 0.05));
    p.rect((i + (j % 2) * 0.5) * dx + 0.01, j * dy + 0.008, dx - 0.02, dy - 0.016, { c: '#' + k.getHexString(), r: 0.88, z: 0.65 });
  }
}

export function facades() {
  const out = [];
  const make = (seed, W, H, fn, strength) => { const p = new Painter(W, H), R = rng(seed); fn(p, R); out.push(p.done(strength)); };
  // 0, 1: glass curtain walls
  for (const [seed, tint, frame, spandrel] of [[11, '#7c98ac', '#6d757b', '#4e6373'], [12, '#8b7d6b', '#2c2a28', '#3c3630']]) make(seed, 9, 14, (p, R) => {
    p.rect(0, 0, 9, 14, { c: frame, r: 0.35, m: 0.8, z: 0.75 });
    for (let f = 0; f < 4; f++) for (let b = 0; b < 6; b++) {
      p.rect(b * 1.5 + 0.05, f * 3.5 + 0.05, 1.4, 0.8, { c: spandrel, r: 0.18, m: 0.6, z: 0.3 });
      p.glass(R, b * 1.5 + 0.05, f * 3.5 + 0.92, 1.4, 2.5, tint, 0.05);
    }
  }, 2);
  // 2: pale stone with deep square windows
  make(13, 13.2, 13.2, (p, R) => {
    p.rect(0, 0, 13.2, 13.2, { c: '#c3b8a6', r: 0.85, z: 0.8 });
    for (let f = 0; f < 4; f++) { p.rect(0, f * 3.3, 13.2, 0.05, { c: '#958b7c', z: 0.6 }); p.rect(0, f * 3.3 + 1.65, 13.2, 0.025, { c: '#aa9f8f', z: 0.7 }); }
    p.grime(5, 0.2);
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * 3.3 + 0.65, y = f * 3.3 + 0.8;
      p.rect(x - 0.1, y - 0.16, 2.2, 0.16, { c: '#d9cfbe', r: 0.8, z: 1 });
      p.rect(x, y, 2, 2.05, { c: '#37342f', r: 0.5, z: 0.2 });
      p.glass(R, x + 0.08, y + 0.07, 0.88, 1.9, '#66757f', 0.12); p.glass(R, x + 1.04, y + 0.07, 0.88, 1.9, '#66757f', 0.12);
    }
  }, 4);
  // 3, 4: brick with sash windows
  for (const [seed, base, mortar] of [[14, '#8a4a38', '#8f8174'], [15, '#6f5a4c', '#5c534c']]) make(seed, 12, 13.2, (p, R) => {
    brickwork(p, R, base, mortar); p.grime(seed, 0.28);
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * 3 + 0.85, y = f * 3.3 + 0.85;
      p.rect(x - 0.14, y - 0.18, 1.58, 0.18, { c: '#b9ad9b', r: 0.8, z: 1 });
      p.rect(x - 0.1, y + 1.9, 1.5, 0.26, { c: '#a89c8b', r: 0.8, z: 0.9 });
      p.rect(x, y, 1.3, 1.9, { c: '#d6d0c4', r: 0.5, z: 0.45 });
      p.glass(R, x + 0.08, y + 0.08, 1.14, 0.84, '#5f6c74', 0.16); p.glass(R, x + 0.08, y + 0.98, 1.14, 0.84, '#5f6c74', 0.16);
    }
  }, 3);
  // 5: white panels with ribbon windows
  make(16, 12, 14, (p, R) => {
    p.rect(0, 0, 12, 14, { c: '#cfd0cc', r: 0.6, z: 0.8 });
    for (let b = 0; b < 4; b++) p.rect(b * 3, 0, 0.03, 14, { c: '#8d8f8c', z: 0.5 });
    p.grime(8, 0.16);
    for (let f = 0; f < 4; f++) {
      p.rect(0, f * 3.5 + 1.1, 12, 1.8, { c: '#24282b', r: 0.4, m: 0.4, z: 0.2 });
      for (let b = 0; b < 8; b++) p.glass(R, b * 1.5 + 0.04, f * 3.5 + 1.15, 1.42, 1.7, '#6b7f8c', 0.1);
    }
  }, 4);
  // 6: ochre render with balconies
  make(17, 12, 12.8, (p, R) => {
    p.rect(0, 0, 12, 12.8, { c: '#c79a68', r: 0.92, z: 0.75 }); p.grime(9, 0.25);
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * 3 + 0.7, y = f * 3.2 + 0.25;
      p.rect(x - 0.1, y, 1.8, 2.45, { c: '#eee3cf', r: 0.7, z: 0.85 });
      p.glass(R, x, y + 0.05, 0.77, 2.3, '#56656c', 0.16); p.glass(R, x + 0.83, y + 0.05, 0.77, 2.3, '#56656c', 0.16);
      p.rect(x - 0.35, y - 0.12, 2.3, 0.14, { c: '#8d7a62', z: 1 });
      p.rect(x - 0.35, y + 0.95, 2.3, 0.06, { c: '#22211f', r: 0.4, m: 0.6, z: 1 });
      for (let k = 0; k < 16; k++) p.rect(x - 0.35 + k * 0.15, y, 0.03, 0.95, { c: '#22211f', r: 0.4, m: 0.6, z: 1 });
    }
  }, 3);
  // 7: dark tower with vertical fins
  make(18, 9, 14, (p, R) => {
    p.rect(0, 0, 9, 14, { c: '#3d4043', r: 0.4, m: 0.6, z: 0.4 });
    for (let f = 0; f < 4; f++) for (let b = 0; b < 6; b++) p.glass(R, b * 1.5 + 0.3, f * 3.5 + 0.5, 1.0, 2.85, '#5e7280', 0.09);
    for (let b = 0; b < 6; b++) p.rect(b * 1.5, 0, 0.24, 14, { c: '#b7b2a8', r: 0.45, m: 0.3, z: 1 });
  }, 4);
  return out;
}

export function shopfronts() {
  const names = ['CORNER BREAD', 'Trattoria Lago', 'LUMEN', 'Sea & Salt', 'RAMEN YA', 'Hazel', 'NOODLE BAR', 'Atlas Books', 'Bistro Alp', 'Kiosk 9', 'TAQUERIA', 'Marlow'];
  const p = new Painter(48, 4.5, 2048), R = rng(77);
  p.c.canvas.height = p.o.canvas.height = p.h.canvas.height = 512; p.sy = 512 / 4.5;
  const rect = p.rect.bind(p);
  p.rect = (x, y, w, h, o) => { const keep = p.px; p.px = 512; rect(x, y, w, h, o); p.px = keep; };
  p.rect(0, 0, 48, 4.5, { c: '#4b4741', r: 0.7, z: 0.7 });
  names.forEach((name, i) => {
    const x = i * 4, tone = R.pick(['#23302e', '#5b1f22', '#1f2a3d', '#d8d2c4', '#2a2926', '#a2532c', '#ddd6c8', '#31463a']);
    p.rect(x + 0.1, 0, 3.8, 4.4, { c: tone, r: 0.55, z: 0.8 });
    for (const [a, w] of [[0.25, 1.3], [1.62, 1.3], [3.02, 0.75]]) {
      const lit = R() < 0.75, y = a > 3 ? 0.08 : 0.55;
      p.rect(x + a, y, w, 3.1 - y, { c: lit ? R.pick(['#caa06a', '#d9b987', '#b98d5c']) : '#3d464b', g: lit ? 0.45 : 0, r: 0.12, m: lit ? 0.25 : 0.6, z: 0.2 });
      const top = 3.1, px = (x + a) * p.sx, pw = w * p.sx, py = 512 - top * p.sy, ph = (top - y) * p.sy;
      const gr = p.c.createLinearGradient(0, py, 0, py + ph); gr.addColorStop(0, 'rgba(30,18,8,.55)'); gr.addColorStop(.3, 'rgba(60,34,14,.05)'); gr.addColorStop(1, 'rgba(18,12,8,.8)');
      for (let q = 0; q < 3 && a < 3; q++) { // shelves with goods, softly out of focus
        const sy = y + 0.35 + q * 0.62; for (let s = 0.06; s < w - 0.1; s += R.range(0.07, 0.17)) { const v = R.range(0.35, 0.8); p.c.fillStyle = `hsla(${R.pick([18, 28, 38, 200, 95])},${R.range(12, 38)}%,${v * 62}%,.72)`; const hh = R.range(0.1, 0.32); p.c.fillRect((x + a + s) * p.sx, 512 - (sy + hh) * p.sy, 0.07 * p.sx, hh * p.sy); }
        p.c.fillStyle = 'rgba(40,26,16,.8)'; p.c.fillRect(px, 512 - sy * p.sy, pw, 3);
      }
      p.c.fillStyle = gr; p.c.fillRect(px, py, pw, ph);
      if (lit) for (let q = 0; q < 3; q++) { p.c.fillStyle = '#fff3d8'; p.c.beginPath(); p.c.arc(px + pw * (q + 0.5) / 3, py + 26, 5, 0, 7); p.c.fill(); }
    }
    p.c.fillStyle = tone === '#d8d2c4' || tone === '#ddd6c8' ? '#2a2723' : '#f3ead8';
    p.c.font = `600 ${i % 2 ? 62 : 54}px ${i % 3 ? 'Georgia, serif' : 'Arial, sans-serif'}`; p.c.textAlign = 'center'; p.c.textBaseline = 'middle';
    p.c.fillText(name, (x + 2) * p.sx, 512 - 3.72 * p.sy, 3.5 * p.sx);
  });
  return { map: tex(p.c.canvas, true), orm: tex(p.o.canvas, false), W: 48, H: 4.5 };
}

export function asphalt() {
  const S = 1024, c = canvas(S, S), x = c.getContext('2d'), img = x.createImageData(S, S), R = rng(3);
  const big = noiseField(S, 4, 6, 21), h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const g = R(), stone = g > 0.93 ? 34 : g < 0.12 ? -20 : 0, v = 74 + (big[i] - 0.5) * 46 + (g - 0.5) * 22 + stone;
    img.data.set([v, v * 0.985, v * 0.96, 255], i * 4); h[i] = g * 0.6 + big[i];
  }
  x.putImageData(img, 0, 0);
  x.lineCap = 'round';
  for (let k = 0; k < 9; k++) {
    let a = R() * S, b = R() * S, t = R() * 6.3;
    x.strokeStyle = `rgba(22,21,20,${R.range(0.35, 0.7)})`; x.lineWidth = R.range(1.5, 5); x.beginPath(); x.moveTo(a, b);
    for (let s = 0; s < 26; s++) { t += R.range(-0.45, 0.45); a += Math.cos(t) * 13; b += Math.sin(t) * 13; x.lineTo(a, b); }
    x.stroke();
  }
  return { map: tex(c, true), normal: tex(normalFrom(h, S, 1.1), false) };
}

export function noiseTexture() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), im = x.createImageData(S, S);
  const a = noiseField(S, 4, 6, 41), b = noiseField(S, 8, 4, 42), d = noiseField(S, 2, 5, 43);
  for (let i = 0; i < S * S; i++) im.data.set([a[i] * 255, b[i] * 255, d[i] * 255, 255], i * 4);
  x.putImageData(im, 0, 0);
  return tex(c, false);
}
export function waterNormal() { return tex(normalFrom(noiseField(512, 6, 5, 99), 512, 14), false); }

export function paving() {
  const S = 1024, c = canvas(S, S), x = c.getContext('2d'), R = rng(8), n = noiseField(S, 8, 6, 31), h = new Float32Array(S * S), im = x.createImageData(S, S);
  const cell = S / 8, tone = Array.from({ length: 64 }, () => R.range(-9, 9));
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const k = j * S + i, gx = i % cell, gy = j % cell, joint = gx < 4 || gy < 4;
    const v = joint ? 92 : 148 + tone[(j / cell | 0) * 8 + (i / cell | 0)] + (n[k] - 0.5) * 70 + (R() - 0.5) * 14;
    im.data.set([v, v * 0.975, v * 0.93, 255], k * 4); h[k] = joint ? 0 : 0.8 + n[k] * 0.2;
  }
  x.putImageData(im, 0, 0);
  return { map: tex(c, true), normal: tex(normalFrom(h, S, 1.4), false) };
}

export function grass() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), R = rng(6);
  x.fillStyle = '#4d5e2c'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 26000; i++) {
    x.strokeStyle = `hsl(${R.range(62, 96)},${R.range(28, 46)}%,${R.range(16, 38)}%)`; x.lineWidth = 1.3;
    const a = R() * S, b = R() * S; x.beginPath(); x.moveTo(a, b); x.lineTo(a + R.range(-4, 4), b - R.range(3, 9)); x.stroke();
  }
  return tex(c, true);
}

// Left half: leaves. Bottom right: bark. Top right: palm frond.
export function foliage() {
  const S = 1024, c = canvas(S, S), x = c.getContext('2d'), R = rng(12);
  const leaf = (a, b, r, t, col) => { x.save(); x.translate(a, b); x.rotate(t); x.fillStyle = col; x.beginPath(); x.ellipse(0, 0, r, r * 0.45, 0, 0, 7); x.fill(); x.restore(); };
  for (let i = 0; i < 620; i++) {
    const t = R() * 6.283, d = Math.sqrt(R()) * 236 * (0.78 + 0.22 * Math.sin(t * 5)), k = i / 620;
    leaf(256 + Math.cos(t) * d, 256 + Math.sin(t) * d, R.range(12, 22), R() * 6.3, `hsl(${R.range(48, 78)},${R.range(12, 26)}%,${26 + k * 34 + R() * 12}%)`);
  }
  for (let i = 0; i < 512; i++) { const v = 26 + R() * 16; x.fillStyle = `hsl(28,16%,${v}%)`; x.fillRect(512 + i, 512, 1, 512); }
  for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(20,14,10,${R() * 0.5})`; x.fillRect(512 + R() * 512, 512 + R() * 512, 3, R() * 40); }
  x.lineWidth = 7; x.strokeStyle = '#6d6a35'; x.beginPath(); x.moveTo(520, 256); x.lineTo(1016, 256); x.stroke();
  for (let i = 0; i < 62; i++) for (const s of [-1, 1]) {
    const a = 535 + i * 7.6, len = 200 * Math.sin(Math.PI * clamp((i + 6) / 68, 0, 1)) ** 0.6;
    x.strokeStyle = `hsl(${R.range(70, 92)},38%,${R.range(18, 34)}%)`; x.lineWidth = 6; x.beginPath(); x.moveTo(a, 256); x.quadraticCurveTo(a + 24, 256 + s * len * 0.5, a + 50, 256 + s * len); x.stroke();
  }
  // Bleed colour under transparent pixels so mip levels do not get dark edges.
  const d = x.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) if (d.data[i * 4 + 3] < 8) { d.data[i * 4] = 120; d.data[i * 4 + 1] = 118; d.data[i * 4 + 2] = 98; d.data[i * 4 + 3] = 1; }
  x.putImageData(d, 0, 0);
  const t = tex(c, true, false); t.premultiplyAlpha = false; return t;
}

export function billboards() {
  const c = canvas(2048, 512), x = c.getContext('2d');
  const ads = [['#e4572e', '#fff3e2', 'SOLA', 'cold orange, all year'], ['#17324d', '#f4e9d4', 'Harbour FM', '98.4'], ['#e9dcc3', '#2c2a27', 'Lift 7', 'the summit in nine minutes'], ['#2f5d50', '#f3efe4', 'KAFFE KVARN', 'open from six']];
  ads.forEach(([bg, fg, a, b], i) => {
    x.fillStyle = bg; x.fillRect(i * 512, 0, 512, 512); x.fillStyle = fg; x.globalAlpha = 0.16;
    x.beginPath(); x.arc(i * 512 + 400, 130, 170, 0, 7); x.fill(); x.globalAlpha = 1;
    x.textAlign = 'left'; x.font = '700 92px Georgia, serif'; x.fillText(a, i * 512 + 36, 330, 440); x.font = '400 44px Arial'; x.fillText(b, i * 512 + 38, 400, 440);
  });
  return tex(c, true, false);
}

export function signs() {
  const c = canvas(1024, 256), x = c.getContext('2d');
  x.fillStyle = '#0f6b45'; x.fillRect(0, 0, 1024, 256); x.strokeStyle = x.fillStyle = '#fff'; x.lineWidth = 6;
  for (const [o, a, b] of [[0, 'City centre', 'Exit'], [512, 'Harbour ring', 'Ahead']]) {
    x.strokeRect(o + 12, 12, 488, 232); x.font = '600 64px Arial'; x.fillText(a, o + 40, 104, 430); x.font = '500 48px Arial'; x.fillText(b, o + 40, 192);
    x.font = '700 90px Arial'; x.fillText('↑', o + 400, 210);
  }
  return tex(c, true, false);
}

export function puff() {
  const c = canvas(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.5, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return tex(c, false, false);
}
