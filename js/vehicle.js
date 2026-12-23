// Car bodies, built by sweeping cross-sections along the length of the car.
import * as THREE from 'three';
import { attribute, float, vec3, mix, smoothstep, texture, positionGeometry, vertexColor, uniform } from 'three/tsl';
import { night, wet, lampLight } from './env.js';
import { Geo, curve, clamp, lerp, smooth, xf } from './util.js';

const PAINT = [0.32, 0.35, 1, 0], GLASS = [0.05, 0.55, 0, 0], TRIM = [0.55, 0.1, 0, 0], CHROME = [0.18, 1, 0, 0];

// z runs from tail (-) to nose (+). w half width, s shoulder height, t height on the centre line, b lower edge.
export const SPECS = {
  coupe: {
    w: [[-2.24, .80], [-2.05, .92], [-1.33, .975], [-.7, .925], [0, .905], [.7, .92], [1.34, .955], [1.9, .89], [2.16, .74], [2.24, .62]],
    s: [[-2.24, .84], [-1.9, .90], [-1.33, .91], [-.7, .83], [0, .79], [.7, .795], [1.34, .81], [1.9, .70], [2.24, .54]],
    t: [[-2.24, .88], [-1.9, .95], [-1.33, .95], [0, .9], [.9, .87], [1.34, .81], [1.9, .69], [2.24, .53]],
    b: [[-2.24, .36], [-1.95, .24], [-1.33, .19], [0, .16], [1.34, .17], [2, .18], [2.24, .22]],
    top: [[-2.0, .93], [-1.5, 1.05], [-.95, 1.17], [-.4, 1.235], [.1, 1.215], [.55, 1.07], [1.05, .85]],
    base: [[-2.0, .56], [-1.4, .72], [-.7, .795], [0, .79], [.6, .75], [1.05, .62]],
    side: [-1.2, .66], front: [.24, .99], rear: [-1.78, -.62], pillar: [-.5, -.4], roofW: .56, axles: [-1.33, 1.36], wheel: .345, tyre: .27, sport: true,
  },
  sedan: {
    w: [[-2.34, .76], [-2.15, .87], [-1.4, .92], [0, .91], [1.4, .92], [2.0, .86], [2.3, .70]],
    s: [[-2.34, .90], [-1.4, .95], [0, .90], [1.4, .84], [2.0, .76], [2.3, .62]],
    t: [[-2.34, .97], [-1.4, 1.04], [0, 1], [1.0, .97], [1.4, .92], [2.0, .80], [2.3, .64]],
    b: [[-2.34, .34], [-1.9, .24], [0, .2], [1.9, .2], [2.3, .26]],
    top: [[-1.9, 1.02], [-1.35, 1.24], [-.8, 1.42], [-.2, 1.47], [.2, 1.44], [.7, 1.24], [1.2, .95]],
    base: [[-1.9, .6], [-1.2, .74], [0, .78], [.7, .76], [1.2, .64]],
    side: [-1.3, .8], front: [.34, 1.12], rear: [-1.74, -.92], pillar: [-.28, -.18], roofW: .58, axles: [-1.4, 1.42], wheel: .33, tyre: .22,
  },
  hatch: {
    w: [[-1.98, .74], [-1.85, .85], [-1.2, .89], [0, .88], [1.2, .89], [1.75, .82], [2.0, .68]],
    s: [[-1.98, .92], [-1.2, .98], [0, .93], [1.2, .87], [1.75, .78], [2.0, .64]],
    t: [[-1.98, .98], [-1.2, 1.02], [0, 1.02], [1.2, .95], [1.75, .83], [2.0, .66]],
    b: [[-1.98, .32], [-1.6, .24], [0, .2], [1.6, .2], [2.0, .27]],
    top: [[-1.93, 1.02], [-1.7, 1.28], [-1.3, 1.46], [-.4, 1.52], [.1, 1.48], [.6, 1.27], [1.1, .97]],
    base: [[-1.93, .7], [-1.2, .75], [0, .75], [.6, .73], [1.1, .62]],
    side: [-1.35, .7], front: [.24, 1.02], rear: [-1.86, -1.45], pillar: [-.32, -.22], roofW: .6, axles: [-1.24, 1.26], wheel: .31, tyre: .2,
  },
  suv: {
    w: [[-2.3, .84], [-2.15, .94], [-1.4, .97], [0, .96], [1.4, .97], [2.0, .92], [2.28, .78]],
    s: [[-2.3, 1.08], [-1.4, 1.13], [0, 1.1], [1.4, 1.05], [2.0, .98], [2.28, .82]],
    t: [[-2.3, 1.12], [-1.4, 1.16], [0, 1.16], [1.4, 1.14], [2.0, 1.05], [2.28, .84]],
    b: [[-2.3, .42], [-1.9, .34], [0, .3], [1.9, .3], [2.28, .38]],
    top: [[-2.25, 1.14], [-2.05, 1.45], [-1.6, 1.7], [-.4, 1.76], [.1, 1.71], [.6, 1.48], [1.05, 1.15]],
    base: [[-2.25, .78], [-1.4, .82], [0, .82], [.6, .8], [1.05, .7]],
    side: [-1.75, .7], front: [.24, .99], rear: [-2.2, -1.76], pillar: [-.35, -.23], roofW: .66, axles: [-1.4, 1.42], wheel: .38, tyre: .25,
  },
  van: {
    w: [[-2.6, .9], [-2.5, .97], [0, .98], [1.6, .97], [2.3, .9], [2.55, .78]],
    s: [[-2.6, 1.3], [0, 1.3], [1.6, 1.2], [2.2, 1.05], [2.55, .82]],
    t: [[-2.6, 1.34], [0, 1.34], [1.7, 1.24], [2.2, 1.1], [2.55, .85]],
    b: [[-2.6, .36], [0, .28], [2, .28], [2.55, .34]],
    top: [[-2.58, 1.34], [-2.52, 2.05], [-2.3, 2.16], [0, 2.18], [.9, 2.12], [1.4, 1.72], [2.0, 1.16]],
    base: [[-2.58, .9], [-2, .93], [0, .93], [1.3, .9], [2.0, .76]],
    side: [.35, 1.35], front: [.98, 1.92], rear: [-9, -8], pillar: [9, 9.1], roofW: .82, axles: [-1.7, 1.6], wheel: .35, tyre: .23,
  },
};

const spline = (pts, n) => {
  const xs = pts.map((p, i) => [i, p[0]]), ys = pts.map((p, i) => [i, p[1]]), a = curve(xs), b = curve(ys);
  return v => { const k = v * (pts.length - 1); return [a(k), b(k)]; };
};
const range = (a, b, step) => { const n = Math.max(1, Math.round((b - a) / step)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };
const uniq = a => [...new Set(a.map(v => Math.round(v * 1e4) / 1e4))].sort((p, q) => p - q);

export function buildBody(name, detail = 1) {
  const S = SPECS[name], F = {}, g = new Geo();
  for (const k of ['w', 's', 't', 'b', 'top', 'base']) F[k] = curve(S[k]);
  const z0 = S.w[0][0], z1 = S.w.at(-1)[0], R = S.wheel * 1.17;
  const lower = z => { let b = F.b(z); for (const a of S.axles) { const d = Math.abs(z - a); if (d < R) b = Math.max(b, S.wheel + Math.sqrt(R * R - d * d)); } return b; };
  // One half of the body section, v 0 (sill) .. 1 (centre line)
  const body = (z, u, raw) => {
    const w = F.w(z), s = F.s(z), t = F.t(z), b = F.b(z), k = lower(z);
    const p = spline([[w * 0.94, b], [w * 0.985, lerp(b, s, .28)], [w, lerp(b, s, .6)], [w * 0.975, lerp(b, s, .9)], [w * 0.84, lerp(s, t, .55) + .012], [w * .45, t - .004], [0, t]]);
    let v = u; // over a wheel the section starts at the arch instead of the sill
    if (k > b && !raw) { let lo = 0, hi = .7; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; p(m)[1] < k ? lo = m : hi = m; } v = lerp(lo, 1, u); }
    const q = p(v); if (S.sport) { // sculpted flanks, scoops and bonnet
      const bump = (x, c, w) => { const t = clamp(1 - ((x - c) / w) ** 2, 0, 1); return t * t; };
      q[0] -= .085 * bump(z, -.42, .62) * bump(v, .44, .25); q[0] += .03 * bump(z, -1.45, .8) * bump(v, .55, .3); q[0] -= .03 * bump(v, .2, .16) * bump(z, .15, .9);
      q[1] += .032 * bump(v, .7, .1) * smooth(.75, 1.35, z) * smooth(2.2, 1.7, z) - .03 * bump(v, 1, .22) * smooth(.9, 1.4, z) * smooth(2.25, 1.9, z);
    }
    return [q[0], q[1], z, v];
  };
  const cab0 = S.top[0][0], cab1 = S.top.at(-1)[0];
  const cabin = (z, v) => {
    const h = F.top(z), w = F.base(z), y = Math.min(F.s(z), h) - .05, d = h - y;
    const p = spline([[w * 1.03, y], [w, y + d * .3], [lerp(w, S.roofW, .55), y + d * .72], [S.roofW * .9, y + d * .95], [S.roofW * .45, h - .006], [0, h]])(v);
    return [Math.min(p[0], w * 1.03), p[1], z];
  };
  const normalAt = (f, z, v) => {
    v = f(z, v)[3] ?? v; // shade from the uncut surface, so wheel arches stay smooth
    const e = .004, a = f(z + e, v, 1), b = f(z - e, v, 1), v0 = Math.max(0, v - e), v1 = Math.min(1, v + e), c = f(z, v1, 1), d = f(z, v0, 1);
    const p = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], q = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
    let n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; const l = Math.hypot(...n) || 1; n = n.map(k => k / l);
    if (n[0] * .6 + n[1] < -.2 && v < .99) n = n.map(k => -k);
    if (v > .995) { n[0] = 0; if (n[1] < 0) n = n.map(k => -k); }
    return n;
  };
  // Emits a surface over the given z and v lines, both sides of the car. pick(z, v) chooses the look.
  const sheet = (f, zs, vs, pick, off = 0) => {
    for (const side of [1, -1]) for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < vs.length - 1; j++) {
      const look = pick((zs[i] + zs[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2); if (!look) continue;
      g.set(look[0], look[1]);
      const q = [[zs[i], vs[j]], [zs[i + 1], vs[j]], [zs[i + 1], vs[j + 1]], [zs[i], vs[j + 1]]].map(([z, v]) => { const p = f(z, v), n = normalAt(f, z, v); return g.vert([(p[0] + n[0] * off) * side, p[1] + n[1] * off, p[2] + n[2] * off], [n[0] * side, n[1], n[2]]); });
      side > 0 ? g.i.push(q[0], q[2], q[1], q[0], q[3], q[2]) : g.i.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  };
  const paint = [0xffffff, PAINT], black = [0x0b0c0d, TRIM], glass = [0x0a0d10, GLASS];
  const zs = uniq([...range(z0, z1, .16 / detail), ...S.axles.flatMap(a => [...range(a - R, a + R, .075 / detail), a - R - .002, a + R + .002])]);
  sheet(body, zs, range(0, 1, .07 / detail), (z, v) => v < .07 && Math.abs(z) < S.axles[1] - R ? black : paint);
  // End caps close the nose and the tail.
  for (const [z, dir] of [[z0, -1], [z1, 1]]) {
    g.set(0xffffff, PAINT); const pts = [...range(0, 1, .07).map(v => body(z, v)), ...range(0, 1, .07).reverse().map(v => { const p = body(z, v); return [-p[0], p[1], p[2]]; })];
    const c = g.vert([0, (F.t(z) + F.b(z)) / 2, z + dir * .035], [0, 0, dir]), q = pts.map(p => g.vert(p, [p[0] * .3, .1, dir]));
    q.forEach((a, i) => { const b = q[(i + 1) % q.length]; dir > 0 ? g.i.push(c, a, b) : g.i.push(c, b, a); });
  }
  // Cabin: glass, pillars and roof share one surface.
  const [fa, fb] = S.front, [ra, rb] = S.rear, [sa, sb] = S.side;
  // Only lines inside the cabin count: one outside it would stretch the roof into a spike.
  sheet(cabin, uniq([...range(cab0, cab1, .13 / detail), fa, fb, ra, rb, sa, sb, ...S.pillar].filter(z => z >= cab0 && z <= cab1)), uniq([...range(0, 1, .08 / detail), .1, .56, .66]), (z, v) => {
    if (v > .66 && ((z > fa && z < fb) || (z > ra && z < rb))) return glass;
    if (v > .1 && v < .56 && z > sa && z < sb) return z > S.pillar[0] && z < S.pillar[1] ? black : glass;
    if (S.sport && v > .66 && z > rb && z < fa) return [0x0c0d0f, [0.15, .1, 0, 0]];
    return paint;
  });
  // Conforming details: patches laid on the body surface.
  const patch = (a, b, v0, v1, look, off = .004, f = body) => sheet(f, range(a, b, .06 / Math.min(detail, 1)), range(v0, v1, .05 / Math.min(detail, 1)), () => look, off);
  const line = (z, v0 = .1, v1 = .66) => patch(z, z + .009, v0, v1, [0x050505, TRIM], .0015);
  const H = [0xfff4e2, [.1, .1, 0, 3.2]], LR = [0xff1a10, [.15, .1, 0, -1.1]], am = [0xff8a1e, [.2, 0, 0, .25]];
  if (S.sport) { line(.78); line(-.52); patch(-.52, .78, .115, .123, [0x050505, TRIM], .0015); } else { line(sb + .12); line((S.pillar[0] + .02) > 5 ? .3 : S.pillar[0] + .02); if (name !== 'van') line(sa + .12); }
  patch(z1 - .52, z1 - .05, .53, .68, [0x0c0f12, GLASS], .004);
  patch(z1 - .48, z1 - .07, .645, .672, H, .009); patch(z1 - .26, z1 - .11, .56, .625, H, .009);
  patch(z1 - .5, z1 - .42, .36, .42, am, .004);
  const zn = z1 + .036, zt = z0 - .036, wn = F.w(z1), wt = F.w(z0), yn = F.b(z1), yt = F.b(z0), hn = F.t(z1) - yn, ht = F.t(z0) - yt;
  const plate = (x0, x1, y0, y1, z, dir, look, d = .02) => { g.set(look[0], look[1]); g.box(x0, x1, y0, y1, dir > 0 ? z - .06 : z - d, dir > 0 ? z + d : z + .06, true); };
  plate(-wn * .84, wn * .84, yn + hn * .04, yn + hn * (S.sport ? .56 : .42), zn, 1, black);
  if (S.sport) { for (let k = 0; k < 4; k++) plate(-wn * .8, wn * .8, yn + hn * (.12 + k * .11), yn + hn * (.13 + k * .11), zn + .004, 1, [0x24282b, [.4, .5, 0, 0]]); }
  if (!S.sport) { plate(-wn * .55, wn * .55, yn + hn * .56, yn + hn * .84, zn, 1, black); plate(-wn * .55, wn * .55, yn + hn * .69, yn + hn * .72, zn, 1, [0xffffff, CHROME], .03); }
  if (!S.sport) for (const s of [-1, 1]) plate(s * wn * .84 - .15, s * wn * .84 + .15, yn + hn * .6, yn + hn * .84, zn - .03, 1, H, .02);
  plate(-.26, .26, yn + hn * .2, yn + hn * .2 + .11, zn + .01, 1, [0xe8e8e2, [.5, 0, 0, 0]], .02);
  // Tail
  const ty = yt + ht * .74;
  if (S.sport) { plate(-wt * .98, wt * .98, ty - .055, ty + .075, zt, -1, [0x08090a, GLASS]); plate(-wt * .94, wt * .94, ty - .008, ty + .034, zt - .01, -1, LR, .022); }
  else for (const s of [-1, 1]) plate(s * wt * .8 - .17, s * wt * .8 + .17, ty - .1, ty + .07, zt, -1, LR, .022);
  patch(z0 + .03, z0 + .24, .5, .62, LR, .005);
  plate(-.26, .26, yt + ht * .36, yt + ht * .36 + .11, zt, -1, [0xe8e8e2, [.5, 0, 0, 0]], .025);
  plate(-wt * .92, wt * .92, yt - .1, yt + ht * .2, zt + .02, -1, black, .03);
  g.set(0xffffff, CHROME); for (const x of S.sport ? [-.52, -.38, .38, .52] : [-.5]) g.add(new THREE.CylinderGeometry(.05, .05, .16, 14), xf(x, yt + .03, zt - .02, Math.PI / 2));
  // Underside and wheel wells
  g.set(0x060606, [.95, 0, 0, 0]); const ww = S.w[2][1]; g.box(-ww * .76, ww * .76, F.b(0) - .02, F.s(0) - .18, S.axles[0] + R, S.axles[1] - R, true);
  for (const a of S.axles) { g.box(-ww * .56, ww * .56, F.b(0), Math.min(F.t(a - R), F.t(a + R)) - .1, a - R - .02, a + R + .02, true); const c = new THREE.CylinderGeometry(R + .012, R + .012, ww * 1.56, 26, 1, true, -Math.PI / 2 - .55, Math.PI + 1.1); const n = c.index.array; for (let k = 0; k < n.length; k += 3) [n[k], n[k + 1]] = [n[k + 1], n[k]]; for (let k = 0; k < c.attributes.normal.count; k++) c.attributes.normal.setXYZ(k, 0, -1, 0); g.add(c, xf(0, S.wheel, a, 0, 0, Math.PI / 2)); }
  // Mirrors
  const mz = sb - .02, my = F.s(mz) + .1, mx = F.base(mz);
  for (const s of [-1, 1]) { g.set(0xffffff, PAINT); g.add(new THREE.SphereGeometry(1, 14, 10), xf(s * (mx + .19), my, mz, 0, s * .15, 0, .12, .075, .07)); g.set(0x0b0c0d, TRIM); g.box(Math.min(s * (mx - .02), s * (mx + .14)), Math.max(s * (mx - .02), s * (mx + .14)), my - .05, my - .02, mz - .03, mz + .03, true); }
  if (S.sport) {
    g.set(0x0d0e0f, [.7, 0, 0, 0]);
    g.box(-.8, .8, yn - .085, yn - .055, z1 - .4, z1 + .06, true); for (const s of [-1, 1]) g.box(s * .8 - .012, s * .8 + .012, yn - .085, yn + .06, z1 - .4, z1 + .02, true);                                       // splitter
    for (const s of [-1, 1]) { g.box(s * .915 - .03, s * .915 + .03, .13, .19, -.9, .92, true); g.box(s * .56 - .02, s * .56 + .02, .9, 1.12, -2.05, -1.93); }
    g.box(-.8, .8, 1.11, 1.135, -2.2, -1.88, true); for (const s of [-1, 1]) g.box(s * .8 - .012, s * .8 + .012, 1.06, 1.18, -2.22, -1.86);
    for (const x of [-.45, -.15, .15, .45]) g.box(x - .012, x + .012, yt - .12, yt + .06, zt - .02, zt + .3);
    const slant = (za, zb, v0, v1, look, off = .004) => { const f = (t, v, raw) => { const k = clamp((v - v0) / (v1 - v0), 0, 1); return body(lerp(za[0], za[1], k) + t * (lerp(zb[0], zb[1], k) - lerp(za[0], za[1], k)), v, raw); }; sheet(f, range(0, 1, .12), range(v0, v1, .04), () => look, off); };
    const dark = [0x060708, [.6, 0, 0, 0]], carbon = [0x111315, [.3, .2, 0, 0]];
    slant([-.88, -.86], [-.52, -.72], .32, .58, dark, .004);                 // side intake
    slant([1.3, 1.42], [1.62, 1.6], .74, .9, dark, .004);                  // bonnet outlet
    slant([z1 - .34, z1 - .2], [z1 - .04, z1 - .06], .07, .36, dark, .005); // front corner intake
    slant([z1 - .345, z1 - .205], [z1 - .32, z1 - .18], .07, .36, [0xfff4e2, [.1, .1, 0, 2]], .012); // running light
    patch(-.9, .93, .0, .075, carbon, .006); patch(z0 + .05, z0 + .34, .06, .3, dark, .004);
    for (let k = 0; k < 5; k++) patch(-1.62 - k * .075, -1.585 - k * .075, .82, 1, dark, .004); // engine cover slats
  }
  if (name === 'van') { g.set(0x2a2c2e, TRIM); for (const s of [-1, 1]) g.box(s * .985 - .01, s * .985 + .01, .62, .7, -2.3, 1.1, true); }
  return { geo: g, spec: S, length: z1 - z0 + .1, width: ww * 2, height: Math.max(...S.top.map(p => p[1])) };
}

// A wheel lying on the x axis, outer face towards +x.
export function buildWheel(r, w, sport) {
  const g = new Geo(), seg = sport ? 40 : 16, rot = (a = 0) => xf(0, 0, 0, a), L = (pts, n) => { const c = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), n); c.rotateZ(-Math.PI / 2); return c; };
  const h = w / 2, rr = r * (sport ? .74 : .68);
  g.set(0x121212, [.88, 0, 0, 0]); g.add(L([[rr, -h * .92], [r * .93, -h], [r * .985, -h * .82], [r, -h * .5], [r, h * .5], [r * .985, h * .82], [r * .93, h], [rr, h * .92]], seg), rot());
  g.set(sport ? 0x9a9da1 : 0xa5a8ab, [.28, .95, 0, 0]); g.add(L([[rr * .93, -h * .9], [rr * .9, h * .5], [rr * .95, h * .88], [rr * 1.02, h * .93]], seg), rot());
  g.set(0x1a1a1b, [.7, .5, 0, 0]); g.add(new THREE.CylinderGeometry(rr * .92, rr * .92, .01, seg), xf(-h * .3, 0, 0, 0, 0, Math.PI / 2));
  g.set(0x77797c, [.35, .9, 0, 0]); g.add(new THREE.CylinderGeometry(rr * .7, rr * .7, .03, seg), xf(h * .05, 0, 0, 0, 0, Math.PI / 2));
  g.set(0xb0b3b6, [.3, .9, 0, 0]); const n = 5;
  for (let k = 0; k < n; k++) for (const o of sport ? [-.17, .17] : [0]) {
    const a = k / n * 6.283 + o, t = sport ? .021 : .05, m = xf(0, 0, 0, a), q = new Geo();
    q.set(sport ? 0xa4a7ab : 0xb0b3b6, [.3, .9, 0, 0]);
    q.quad([h * .62, .02, t], [h * .62, .02, -t], [h * .9, rr * .97, -t * .8], [h * .9, rr * .97, t * .8]);
    q.quad([h * .3, .02, t * 1.2], [h * .62, .02, t], [h * .9, rr * .97, t * .8], [h * .55, rr * .97, t]); q.quad([h * .62, .02, -t], [h * .3, .02, -t * 1.2], [h * .55, rr * .97, -t], [h * .9, rr * .97, -t * .8]);
    g.add(q.build(), m);
  }
  g.add(new THREE.CylinderGeometry(rr * .16, rr * .2, .05, 8), xf(h * .62, 0, 0, 0, 0, -Math.PI / 2));
  return g;
}
export const caliper = () => { const g = new Geo(); g.set(0xd8401f, [.35, .2, 0, 0]); g.box(-.02, .07, -.09, .09, -.23, -.13, true); return g.build(); };

// Paint, glass and lights in one material. tint is the paint colour, brake lifts the tail lights.
export function carMaterial(tint, brake, { physical, noise }) {
  const M = physical ? THREE.MeshPhysicalNodeMaterial : THREE.MeshStandardNodeMaterial, m = new M({ vertexColors: false }), a = attribute('aMat', 'vec4'), c = attribute('color', 'vec3');
  m.colorNode = c.mul(mix(vec3(1), tint, a.z));
  m.roughnessNode = a.x; m.metalnessNode = a.y;
  m.emissiveNode = c.mul(a.w.max(0).mul(night.mul(1.6).add(1)).add(a.w.negate().max(0).mul(brake.mul(3.6).add(night.mul(0.9)).add(0.55)))).add(lampLight(m.colorNode));
  m.roughnessNode = a.x.mul(mix(float(1), float(0.75), wet));
  if (physical) { m.clearcoatNode = a.z; m.clearcoatRoughnessNode = float(0.04); }
  return m;
}
