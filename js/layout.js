// The city plan: roads, blocks, collision shapes and ground height. No rendering here.
import { rng, clamp, smooth } from './util.js';

export const X = [-840, -690, -540, -395, -260, -130, 0, 120, 240, 360, 490, 650, 840];
export const Z = [-840, -680, -530, -385, -250, -125, 0, 125, 250, 385, 530, 680, 840];
export const N = X.length, LAST = N - 1;
export const half = i => (i % 3 === 1 ? 10.5 : 7.5);          // half road width
export const LANES = [1.75, 5.25];                            // lane centres, right of the middle
export const RING = 980, RING_R = 140, RING_HALF = 14, RING_LANES = [3, 7, 11];
export const CURB = 0.15, LIGHTMAP_SIZE = 2080;

// Districts: high-rise business by the lake, downtown around it, suburbs beyond.
export function district(x, z) {
  const d = Math.hypot(x - 400, z * 1.05);
  return x > 850 ? 'Lakeside' : d < 290 ? 'Business district' : d < 590 ? 'Downtown' : 'Suburbs';
}
// Blocks between the grid roads, plus a strip between the outer roads and the ring road.
export const blocks = [];
{
  const inner = RING - RING_HALF, R = rng(2026);
  const parks = new Set(['7,5', '3,2', '2,8', '6,9']), plazas = new Set(['5,4', '6,8', '1,5']);
  for (let i = -1; i < N; i++) for (let j = -1; j < N; j++) {
    const b = {
      i, j,
      x0: i < 0 ? -inner : X[i] + half(i), x1: i >= LAST ? inner : X[i + 1] - half(i + 1),
      z0: j < 0 ? -inner : Z[j] + half(j), z1: j >= LAST ? inner : Z[j + 1] - half(j + 1),
      r: [7, 7, 7, 7],                                         // corners: (x0,z0) (x1,z0) (x1,z1) (x0,z1)
    };
    b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2;
    const ex = i < 0 || i >= LAST, ez = j < 0 || j >= LAST, k = i + ',' + j, zone = district(b.cx, b.cz);
    if (ex && ez) { b.r[i < 0 ? (j < 0 ? 0 : 3) : (j < 0 ? 1 : 2)] = 116; b.kind = 'green'; }
    else if (i >= LAST) b.kind = 'shore';
    else if (ex || ez) b.kind = R() < .45 ? 'green' : 'suburb';
    else if (k === '10,6') b.kind = 'needle';
    else if (parks.has(k)) b.kind = 'park';
    else if (plazas.has(k)) b.kind = 'plaza';
    else b.kind = zone === 'Business district' ? 'tower' : zone === 'Downtown' ? 'mid' : 'suburb';
    blocks.push(b);
  }
}
export const blockAt = (x, z) => {
  let i = -1, j = -1;
  while (i < LAST && x > X[i + 1]) i++;
  while (j < LAST && z > Z[j + 1]) j++;
  return blocks[(i + 1) * (N + 1) + j + 1];
};
// Signed distance to a block's kerb line: negative inside.
export function kerbDistance(b, x, z) {
  const right = x > b.cx, far = z > b.cz, r = b.r[right ? (far ? 2 : 1) : (far ? 3 : 0)];
  const qx = Math.abs(x - b.cx) - (b.x1 - b.x0) / 2 + r, qz = Math.abs(z - b.cz) - (b.z1 - b.z0) / 2 + r;
  return Math.min(Math.max(qx, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - r;
}
// Signed distance to the centre line of the ring road (rounded square).
export function ringDistance(x, z) {
  const a = RING - RING_R, qx = Math.abs(x) - a, qz = Math.abs(z) - a;
  return Math.min(Math.max(qx, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - RING_R;
}
const S = 2 * (RING - RING_R), Q = Math.PI / 2 * RING_R;
export const RING_LENGTH = 4 * (S + Q);
// Point on the ring road at distance s. h is the heading when travelling with increasing s.
export function ringPoint(s) {
  s = ((s % RING_LENGTH) + RING_LENGTH) % RING_LENGTH;
  const side = Math.floor(s / (S + Q)), t = s - side * (S + Q), a = RING - RING_R;
  let x, z, h;
  if (t < S) { x = RING; z = -a + t; h = 0; }
  else { const k = (t - S) / RING_R; x = a + Math.cos(k) * RING_R; z = a + Math.sin(k) * RING_R; h = -k; }
  for (let i = 0; i < side; i++) { [x, z] = [-z, x]; h -= Math.PI / 2; }
  return { x, z, h };
}

// ---- Ramps ----
export const ramps = [];
export function addRamp(x, z, h, len = 13, width = 7.5, height = 2.3) {
  ramps.push({ x, z, s: Math.sin(h), c: Math.cos(h), h, len, width, height });
}
export function rampHeight(x, z) {
  for (const r of ramps) {
    const dx = x - r.x, dz = z - r.z, f = dx * r.s + dz * r.c, l = dx * r.c - dz * r.s;
    if (f > 0 && f < r.len && Math.abs(l) < r.width / 2) { const t = f / r.len; return r.height * t * t * (1.6 - 0.6 * t); }
  }
  return 0;
}
export const slabHeight = (x, z) => CURB * smooth(0.7, -0.5, kerbDistance(blockAt(x, z), x, z));
export function surface(x, z) {
  if (ringDistance(x, z) > RING_HALF) return 'grass';
  const b = blockAt(x, z), d = kerbDistance(b, x, z);
  return d < -5 && (b.kind === 'park' || b.kind === 'green' || b.kind === 'suburb') ? 'grass' : 'road';
}

// ---- Collision shapes in a coarse grid ----
const CELL = 24, cells = new Map();
const put = (o, x0, x1, z0, z1) => {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
    const k = i * 4096 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o);
  }
};
export const solids = [], posts = [];
export function addSolid(x0, x1, z0, z1, top = 100, base = 0) {
  const o = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, c: 1, s: 0, top, base };
  solids.push(o); put(o, x0, x1, z0, z1); return o;
}
export function addPost(o) { posts.push(o); put(o, o.x - o.r, o.x + o.r, o.z - o.r, o.z + o.r); return o; }
const seen = new Set();
export function near(x, z, r, visit) {
  seen.clear();
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
    const list = cells.get(i * 4096 + j); if (!list) continue;
    for (const o of list) if (!seen.has(o)) { seen.add(o); visit(o); }
  }
}
// Distance along a ray to the first building, for the camera.
export function rayBlocked(x, z, dx, dz, dist) {
  let best = dist;
  near(x + dx * dist / 2, z + dz * dist / 2, dist / 2 + 1, o => {
    if (o.r || o.top < 4) return;
    let t0 = 0, t1 = best;
    for (const [p, d, c, h] of [[x, dx, o.x, o.hx + 0.4], [z, dz, o.z, o.hz + 0.4]]) {
      if (Math.abs(d) < 1e-6) { if (Math.abs(p - c) > h) return; continue; }
      const a = (c - h - p) / d, b = (c + h - p) / d; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 < t1 && t0 > 0) best = Math.min(best, t0);
  });
  return best;
}

// ---- Traffic lights: 0 green, 1 amber, 2 red ----
export function signal(i, j, axis, time) {
  const p = (time + ((i + j) & 1) * 9 + (axis === 'z' ? 9 : 0)) % 18;
  return p < 7 ? 0 : p < 8.4 ? 1 : 2;
}
