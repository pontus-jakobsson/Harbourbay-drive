// Small shared helpers: seeded random, maths, and a geometry builder.
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  return f;
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

// Interpolates a table of [x, y] rows with a smooth (Hermite) curve.
export function curve(rows) {
  const n = rows.length;
  const m = rows.map((r, i) => {
    const a = rows[Math.max(0, i - 1)], b = rows[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return x => {
    if (x <= rows[0][0]) return rows[0][1];
    if (x >= rows[n - 1][0]) return rows[n - 1][1];
    let i = 0;
    while (x > rows[i + 1][0]) i++;
    const h = rows[i + 1][0] - rows[i][0], t = (x - rows[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * rows[i][1] + (t3 - 2 * t2 + t) * h * m[i]
      + (3 * t2 - 2 * t3) * rows[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

// Collects triangles. mat = [roughness, metalness, paint mask, glow].
export class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.m = []; this.i = []; this.color = [1, 1, 1]; this.mat = [0.8, 0, 0, 0]; }
  set(color, mat) {
    if (color !== undefined) { const k = new THREE.Color(color); this.color = [k.r, k.g, k.b]; }
    if (mat) this.mat = mat;
    return this;
  }
  vert(p, n, u = 0, v = 0) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.u.push(u, v);
    this.c.push(...this.color); this.m.push(...this.mat);
    return this.p.length / 3 - 1;
  }
  quad(a, b, c, d, uv = [0, 0, 1, 1]) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const l = Math.hypot(...n) || 1; n = n.map(v => v / l);
    const i = this.vert(a, n, uv[0], uv[1]);
    this.vert(b, n, uv[2], uv[1]); this.vert(c, n, uv[2], uv[3]); this.vert(d, n, uv[0], uv[3]);
    this.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  box(x0, x1, y0, y1, z0, z1, bottom = false) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }
  // Adds a three.js geometry, transformed by a matrix.
  add(geometry, matrix) {
    const g = geometry.index ? geometry : geometry.clone();
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, base = this.p.length / 3;
    const v = new THREE.Vector3(), nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k); if (matrix) v.applyMatrix4(matrix); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, k); if (nm) v.applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      this.u.push(uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0);
      this.c.push(...this.color); this.m.push(...this.mat);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(base + g.index.getX(k));
    else for (let k = 0; k < pos.count; k++) this.i.push(base + k);
    return this;
  }
  // Adds another builder's triangles, keeping their own colours.
  merge(o, matrix) {
    const base = this.p.length / 3, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(matrix);
    for (let k = 0; k < o.p.length; k += 3) {
      v.set(o.p[k], o.p[k + 1], o.p[k + 2]).applyMatrix4(matrix); this.p.push(v.x, v.y, v.z);
      v.set(o.n[k], o.n[k + 1], o.n[k + 2]).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
    }
    for (const [to, from] of [[this.u, o.u], [this.c, o.c], [this.m, o.m]]) for (const k of from) to.push(k);
    for (const i of o.i) this.i.push(base + i);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 4));
    g.setIndex(this.i);
    return g;
  }
}
export const xf = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
