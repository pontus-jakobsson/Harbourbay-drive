// Builds the visible city from the plan in layout.js.
import * as THREE from 'three';
import { attribute, hash, floor, step, reflector, screenUV, screenCoordinate, interleavedGradientNoise, positionViewDirection, texture, uv, vec2, vec3, vec4, float, mix, smoothstep, positionWorld, positionLocal, positionGeometry, normalMap, normalWorld, cameraPosition, uniform, time, sin, cameraViewMatrix, exp, max, pow, dot, normalize, vertexColor, instancedBufferAttribute } from 'three/tsl';
import { Geo, rng, xf, clamp, lerp, smooth } from './util.js';
import * as T from './textures.js';
import * as L from './layout.js';
import { night, day, wet, rain, lampLight, paintLights } from './env.js';
import { X, Z, N, LAST, half, blocks, CURB, RING, RING_HALF, RING_LENGTH, ringPoint } from './layout.js';

const std = o => new THREE.MeshStandardNodeMaterial(o);

// One material for everything with painted vertices (props, clutter).
// Glow above zero comes on after dark; below zero it is always on.
export function propMaterial(noise) {
  const m = std({ vertexColors: false }), a = attribute('aMat', 'vec4'), c = attribute('color', 'vec3').mul(mix(float(0.84), float(1.1), texture(noise, positionWorld.xz.add(positionWorld.y).mul(0.21)).g));
  m.colorNode = c.mul(mix(float(1), float(0.72), wet.mul(a.y.oneMinus()))); m.roughnessNode = a.x.mul(mix(float(1), float(0.6), wet)); m.metalnessNode = a.y;
  m.emissiveNode = c.mul(a.w.max(0).mul(night).add(a.w.negate().max(0))).add(lampLight(c)); return m;
}

export function buildWorld(scene, noise) {
  const R = rng(4411), fac = T.facades(), shop = T.shopfronts(), asp = T.asphalt(), pav = T.paving(), gr = T.grass();
  const props = propMaterial(noise), lamps = [], glows = [];
  const world = { props, chunks: [], signalLenses: [], loose: [], noise };
  const add = (g, m, cast = true, receive = true, parent = scene) => {
    const k = new THREE.Mesh(g, m); k.castShadow = cast; k.receiveShadow = receive; parent.add(k); return k;
  };
  const wuv = positionWorld.xz, macro = texture(noise, wuv.mul(1 / 90)).r, mid = texture(noise, wuv.mul(1 / 23)).g;

  // Static geometry is split into regions, so what is out of view is skipped.
  const regions = new Map(), CELL = 330;
  const at = (name, x, z) => { const k = name + '|' + Math.floor(x / CELL) + '|' + Math.floor(z / CELL); if (!regions.has(k)) regions.set(k, { name, geo: new Geo() }); return regions.get(k).geo; };

  // ---- Road surface ----
  {
    const make = mirror => {
      const m = std({}), a = texture(asp.map, wuv.mul(1 / 7)).rgb, b = texture(asp.map, wuv.yx.mul(1 / 19)).rgb;
      const dry = mix(a, b, 0.42).mul(mix(float(0.72), float(1.22), smoothstep(0.3, 0.7, macro))).mul(mix(float(0.86), float(1.08), mid)).mul(0.92);
      const puddle = smoothstep(0.5, 0.62, texture(noise, wuv.mul(1 / 37)).b.mul(0.6).add(mid.mul(0.4))), c = dry.mul(mix(float(1), float(0.42), wet));
      m.colorNode = c; m.roughnessNode = mix(mix(float(0.7), float(0.95), smoothstep(0.35, 0.62, mid.mul(0.6).add(macro.mul(0.4)))), mix(float(0.42), float(0.12), puddle), wet);
      m.normalNode = normalMap(texture(asp.normal, wuv.mul(1 / 7)), vec2(mix(float(0.28), float(0.05), wet.mul(puddle))));
      let glow = lampLight(c.mul(mix(float(1), float(1.8), wet)));
      if (mirror) { // wet road: a true reflection of the street, smeared downwards by the rough surface
        const ripple = texture(wn, wuv.mul(1 / 2.3).add(time.mul(0.35))).xy.add(texture(wn, wuv.mul(1 / 1.7).sub(time.mul(0.29))).xy).sub(1), n = interleavedGradientNoise(screenCoordinate), smear = mix(float(0.075), float(0.012), puddle);
        let sum = vec3(0); for (let k = 0; k < 6; k++) sum = sum.add(mirror.sample(vec2(screenUV.x.oneMinus(), screenUV.y).add(ripple.mul(0.012)).add(vec2(0, float(k).add(n).div(6).sub(0.35).mul(smear)))).rgb.min(6));
        const f = pow(positionViewDirection.dot(normalViewUp).clamp(0, 1).oneMinus(), 4).mul(0.72).add(0.06); glow = glow.add(sum.div(6).mul(f).mul(mix(float(0.55), float(1), puddle)).mul(wet));
      }
      m.emissiveNode = glow; return m;
    };
    const wn = T.waterNormal(); world.wn = wn; const normalViewUp = cameraViewMatrix.transformDirection(vec3(0, 1, 0));
    const mirror = reflector({ resolutionScale: 0.5, bounces: false }); mirror.target.rotateX(-Math.PI / 2); scene.add(mirror.target);
    const m = make(null);
    const e = RING + RING_HALF + 3, r = L.RING_R + RING_HALF + 3, sh = new THREE.Shape();
    sh.moveTo(-e + r, -e); sh.lineTo(e - r, -e); sh.absarc(e - r, -e + r, r, -Math.PI / 2, 0); sh.absarc(e - r, e - r, r, 0, Math.PI / 2); sh.absarc(-e + r, e - r, r, Math.PI / 2, Math.PI); sh.absarc(-e + r, -e + r, r, Math.PI, Math.PI * 1.5);
    const g = new THREE.ShapeGeometry(sh, 40).rotateX(-Math.PI / 2); world.dryRoad = add(g, m, false); world.wetRoad = add(g, make(mirror), false); world.wetRoad.visible = false;
  }

  // ---- Kerbs, pavements, grass ----
  const pave = new Geo(), lawn = new Geo(), kerb = new Geo();
  const outline = (b, inset, n = 9) => {
    const pts = [], c = [[b.x0, b.z0, 1, 1, Math.PI], [b.x1, b.z0, -1, 1, Math.PI * 1.5], [b.x1, b.z1, -1, -1, 0], [b.x0, b.z1, 1, -1, Math.PI / 2]];
    c.forEach(([x, z, sx, sz, a], k) => {
      const r = b.r[k], steps = r > 20 ? 24 : n, q = Math.max(r - inset, 0.05);
      for (let i = 0; i <= steps; i++) { const t = a + i / steps * Math.PI / 2; pts.push([x + sx * r + Math.cos(t) * q, z + sz * r + Math.sin(t) * q]); }
    });
    return pts;
  };
  const cap = (g, pts, y, cx, cz) => {
    const c = g.vert([cx, y, cz], [0, 1, 0]), f = pts.map(p => g.vert([p[0], y, p[1]], [0, 1, 0]));
    f.forEach((a, i) => g.i.push(c, f[(i + 1) % f.length], a));
  };
  for (const b of blocks) {
    const o = outline(b, 0), q = outline(b, 0.22), lawnish = ['park', 'green', 'shore', 'suburb'].includes(b.kind);
    kerb.set(0xb3aea4, [0.8, 0, 0, 0]);
    o.forEach((p, i) => {
      const n = (i + 1) % o.length;
      kerb.quad([o[n][0], -0.02, o[n][1]], [p[0], -0.02, p[1]], [q[i][0] * 0.5 + p[0] * 0.5, CURB, q[i][1] * 0.5 + p[1] * 0.5], [q[n][0] * 0.5 + o[n][0] * 0.5, CURB, q[n][1] * 0.5 + o[n][1] * 0.5]);
      kerb.quad([o[n][0] * 0.5 + q[n][0] * 0.5, CURB, o[n][1] * 0.5 + q[n][1] * 0.5], [p[0] * 0.5 + q[i][0] * 0.5, CURB, p[1] * 0.5 + q[i][1] * 0.5], [q[i][0], CURB, q[i][1]], [q[n][0], CURB, q[n][1]]);
    });
    cap(pave, q, CURB, b.cx, b.cz);
    if (lawnish) cap(lawn, outline(b, b.kind === 'suburb' ? 3.4 : 5), CURB + 0.04, b.cx, b.cz);
  }
  add(kerb.build(), props, false);
  {
    const m = std({}); m.colorNode = texture(pav.map, wuv.mul(1 / 6)).rgb.mul(mix(float(0.72), float(1.12), macro)).mul(mix(float(0.88), float(1.06), mid));
    m.colorNode = m.colorNode.mul(mix(float(1), float(0.55), wet)); m.emissiveNode = lampLight(m.colorNode); m.roughnessNode = mix(float(0.86), float(0.3), wet); m.normalNode = normalMap(texture(pav.normal, wuv.mul(1 / 6)), vec2(0.45));
    add(pave.build(), m, false);
  }
  const grassMat = std({ roughness: 1 });
  grassMat.colorNode = mix(texture(gr, wuv.mul(1 / 3.1)).rgb, texture(gr, wuv.yx.mul(1 / 11)).rgb, 0.4).mul(mix(vec3(0.75, 0.8, 0.7), vec3(1.35, 1.2, 0.95), macro)).mul(mix(float(1), float(0.7), wet)); grassMat.emissiveNode = lampLight(grassMat.colorNode);
  add(lawn.build(), grassMat, false);

  // ---- Mountains, foothills and the lake ----
  {
    const h2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (h2(i, j) * (1 - a) + h2(i + 1, j) * a) * (1 - b) + (h2(i, j + 1) * (1 - a) + h2(i + 1, j + 1) * a) * b; };
    const ridge = (x, z) => { let s = 0, amp = 0.5, f = 1, w = 1; for (let o = 0; o < 7; o++) { let n = 1 - Math.abs(vn(x * f + o * 17, z * f - o * 9) * 2 - 1); n *= n * w; w = clamp(n * 1.9, 0, 1); s += n * amp; f *= 2.07; amp *= 0.5; } return s; };
    const A = 720, D = 120, p = [], idx = [];
    for (let i = 0; i <= A; i++) {
      const a = i / A * Math.PI * 2, c = Math.cos(a), n = Math.sin(a); let lo = 900, hi = 1500; for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; L.ringDistance(c * m, n * m) < RING_HALF + 2.4 ? lo = m : hi = m; }
      for (let j = 0; j <= D; j++) {
        const d = 9000 * (j / D) ** 2.1, x = c * (lo + d), z = n * (lo + d), lake = smooth(0.25, 0.62, c + (vn(x / 900, z / 900) - 0.5) * 0.35) * (1 - smooth(2300, 3700, d));
        const rise = smooth(250, 3600, d), r = ridge(x / 2600 + 3.1, z / 2600 + 7.7), hill = vn(x / 340, z / 340) * 60 * smooth(60, 900, d), h = hill + r * 2350 * rise * (0.55 + 0.45 * vn(x / 3100, z / 3100));
        p.push(x, j ? lerp(-0.3 + h, -14, lake * smooth(4, 70, d)) : -0.35, z); if (i < A && j < D) { const k = i * (D + 1) + j; idx.push(k, k + D + 2, k + 1, k, k + D + 1, k + D + 2); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = std({ roughness: 1 }), y = positionWorld.y, rough = texture(noise, wuv.mul(1 / 610)).r, fine = texture(noise, wuv.mul(1 / 97)).g, slope = normalWorld.y.add(fine.sub(0.5).mul(0.22));
    const meadow = mix(texture(gr, wuv.mul(1 / 13)).rgb.mul(vec3(1.2, 1.12, 0.85)), vec3(0.035, 0.055, 0.03).mul(fine.add(0.5)), smoothstep(0.44, 0.56, rough).mul(smoothstep(6, 45, y)).max(smoothstep(60, 190, y)));
    const rock = mix(vec3(0.17, 0.16, 0.155), vec3(0.30, 0.285, 0.27), fine).mul(rough.add(0.55)), line = y.add(rough.sub(0.5).mul(420)).add(fine.sub(0.5).mul(160));
    let c = mix(meadow, rock, smoothstep(0.86, 0.66, slope).max(smoothstep(430, 640, line))); c = mix(c, vec3(0.82, 0.86, 0.92), smoothstep(560, 760, line).mul(smoothstep(0.5, 0.72, slope)));
    m.colorNode = c; const far = add(g, m, false, false); world.land = far;
    const w = std({ roughness: 0.13, metalness: 0 }); w.colorNode = vec3(0.018, 0.05, 0.062);
    const a = texture(world.wn, wuv.mul(1 / 31).add(time.mul(0.012))).xyz, b = texture(world.wn, wuv.mul(1 / 83).sub(time.mul(vec2(0.006, -0.004)))).xyz;
    w.normalNode = normalMap(vec4(a.add(b).mul(0.5), 1), vec2(0.32));
    add(new THREE.CircleGeometry(9500, 64).rotateX(-Math.PI / 2), w, false, false).position.y = -1.6;
  }

  // ---- Road markings ----
  {
    const g = new Geo(), W = 0xd9d6cc, Y = 0xd8a632, y = 0.015;
    const strip = (x0, x1, z0, z1) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]);
    const axis = (alongX, a0, a1, c, w) => alongX ? strip(a0, a1, c - w / 2, c + w / 2) : strip(c - w / 2, c + w / 2, a0, a1);
    const road = (alongX, c, h, a0, a1) => {
      g.set(Y); axis(alongX, a0, a1, c - 0.16, 0.12); axis(alongX, a0, a1, c + 0.16, 0.12);
      g.set(W); for (let s = a0 + 1; s < a1 - 3; s += 8) for (const k of [-3.5, 3.5]) axis(alongX, s, s + 3, c + k, 0.13);
      if (h > 9) for (const k of [-7.15, 7.15]) axis(alongX, a0, a1, c + k, 0.11);
    };
    const ends = RING - RING_HALF;
    const lines = (arr, other, alongX) => arr.forEach((c, i) => {
      const h = half(i); let from = -ends;
      other.forEach((o, j) => {
        const cut = half(j) + 7.6; road(alongX, c, h, from + (j ? 0 : 1), o - cut);
        g.set(W);
        for (const s of [-1, 1]) {
          for (let k = -h + 0.6; k < h - 0.4; k += 1.15) { const p = o + s * (half(j) + 2.6); alongX ? strip(p - 1.5, p + 1.5, c + k, c + k + 0.55) : strip(c + k, c + k + 0.55, p - 1.5, p + 1.5); }
          const p = o + s * (half(j) + 6.2), r = alongX ? s : -s; // stop line on the approaching side
          const lo = r > 0 ? -h + 0.4 : 0.2, hi = r > 0 ? -0.2 : h - 0.4;
          alongX ? strip(p - 0.22, p + 0.22, c + lo, c + hi) : strip(c + lo, c + hi, p - 0.22, p + 0.22);
        }
        from = o + cut;
      });
      road(alongX, c, h, from, ends - 1);
    });
    lines(Z, X, true); lines(X, Z, false);
    const ringStrip = (off, w, s0, s1) => {
      const a = ringPoint(s0), b = ringPoint(s1), e = (p, k) => [p.x + Math.cos(p.h) * k, y, p.z - Math.sin(p.h) * k];
      g.quad(e(a, off - w / 2), e(b, off - w / 2), e(b, off + w / 2), e(a, off + w / 2));
    };
    const step = 7; for (let s = 0; s < RING_LENGTH - 0.1; s += step) {
      const e = Math.min(s + step, RING_LENGTH);
      g.set(Y); ringStrip(-0.4, 0.14, s, e); ringStrip(0.4, 0.14, s, e);
      g.set(W); ringStrip(13.2, 0.16, s, e); if (Math.round(s / step) % 2) for (const k of [5, 9]) { ringStrip(k, 0.15, s, s + 4); ringStrip(-k, 0.15, s, s + 4); }
      const p = ringPoint(s), clear = [...X, ...Z].every((c, i) => Math.abs((i < N ? p.x : p.z) - c) > 14 || Math.abs(i < N ? p.z : p.x) < 900);
      if (clear) ringStrip(-13.2, 0.16, s, e);
    }
    const m = std({ vertexColors: true, roughness: 0.6, transparent: true, depthWrite: false });
    m.positionNode = positionLocal.add(vec3(0, positionLocal.xz.sub(cameraPosition.xz).length().mul(0.0009), 0));
    m.opacityNode = smoothstep(0.24, 0.5, texture(noise, wuv.mul(1 / 3)).g).mul(0.85); m.emissiveNode = lampLight(vertexColor().rgb);
    add(g.build(), m, false).renderOrder = 1;
  }

  // ---- Buildings ----
  let ox = 0, oz = 0; // where the current building stands, for region lookup
  const bits = new Proxy({}, { get: (_, k) => { const g = at('bits', ox, oz), v = g[k]; return typeof v === 'function' ? v.bind(g) : v; } });
  const tints = [0xffffff, 0xf3e9da, 0xe2e6e8, 0xd8cdbd, 0xeadfd0, 0xcfd6d8];
  // A tower wall around any outline, with whole window bays.
  const prism = (g, pts, y0, y1, W, H, bay, round) => {
    const n = pts.length, len = pts.map((p, i) => Math.hypot(pts[(i + 1) % n][0] - p[0], pts[(i + 1) % n][1] - p[1])), sum = len.reduce((a, b) => a + b), k = Math.round(sum / bay) * bay / sum / W; let u = 0;
    const nor = i => { const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n], x = -(b[1] - a[1]), z = b[0] - a[0], l = Math.hypot(x, z); return [x / l, 0, z / l]; };
    pts.forEach((p, i) => { const q = pts[(i + 1) % n], v = u + len[i] * k; if (round) { const a = nor(i), b = nor((i + 1) % n), s = g.vert([p[0], y0, p[1]], a, u, 0); g.vert([q[0], y0, q[1]], b, v, 0); g.vert([q[0], y1, q[1]], b, v, (y1 - y0) / H); g.vert([p[0], y1, p[1]], a, u, (y1 - y0) / H); g.i.push(s, s + 1, s + 2, s, s + 2, s + 3); } else g.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [u, 0, v, (y1 - y0) / H]); u = v; });
  };
  const faces = (g, x0, x1, y0, y1, z0, z1, W, H, off = 0, snap = 1.5) => {
    const u = w => Math.max(1, Math.round(w / snap)) * snap / W, a = u(x1 - x0), b = u(z1 - z0), v0 = 0, v1 = (y1 - y0) / H;
    g.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [off, v0, off + a, v1]);
    g.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [off + a, v0, off + a + b, v1]);
    g.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [off, v0, off + a, v1]);
    g.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [off + a, v0, off + a + b, v1]);
  };
  const FLOOR = [3.5, 3.5, 3.3, 3.3, 3.3, 3.5, 3.2, 3.5], BAY = [1.5, 1.5, 3.3, 3, 3, 1.5, 3, 1.5];
  const lid = (g, pts, y) => { const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length, c = g.vert([cx, y, cz], [0, 1, 0], cx / 6, cz / 6), f = pts.map(p => g.vert([p[0], y, p[1]], [0, 1, 0], p[0] / 6, p[1] / 6)); f.forEach((a, i) => g.i.push(c, a, f[(i + 1) % f.length])); };
  const flat = (g, x0, x1, z0, z1, y) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [x0 / 6, z1 / 6, x1 / 6, z0 / 6]);
  const parapet = (x0, x1, z0, z1, y, color) => {
    bits.set(new THREE.Color(color).multiplyScalar(0.55), [0.85, 0, 0, 0]); const h = 0.9, t = 0.35, o = 0.12;
    bits.box(x0 - o, x1 + o, y, y + h, z1 - t, z1 + o); bits.box(x0 - o, x1 + o, y, y + h, z0 - o, z0 + t); bits.box(x0 - o, x0 + t, y, y + h, z0 + t, z1 - t); bits.box(x1 - t, x1 + o, y, y + h, z0 + t, z1 - t);
  };
  const clutter = (x0, x1, z0, z1, y) => {
    const n = clamp((x1 - x0) * (z1 - z0) / 110, 1, 7) | 0;
    for (let k = 0; k < n; k++) {
      const w = R.range(1.4, 4), d = R.range(1.4, 3.4), h = R.range(1, 2.6), x = R.range(x0 + 2, x1 - 2 - w), z = R.range(z0 + 2, z1 - 2 - d);
      if (x1 - x0 < w + 5 || z1 - z0 < d + 5) continue;
      bits.set(R.pick([0x8d9091, 0x77726a, 0xa8a49a]), [0.6, 0.3, 0, 0]); bits.box(x, x + w, y, y + h, z, z + d);
    }
    if (R() < 0.3) { bits.set(0x5a4636, [0.9, 0, 0, 0]); bits.add(new THREE.CylinderGeometry(1.7, 1.7, 3.2, 14), xf((x0 + x1) / 2, y + 3.6, (z0 + z1) / 2)); bits.add(new THREE.ConeGeometry(1.95, 1.1, 14), xf((x0 + x1) / 2, y + 5.7, (z0 + z1) / 2)); bits.set(0x3a3a3a); for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) bits.box((x0 + x1) / 2 + a * 1.1 - 0.1, (x0 + x1) / 2 + a * 1.1 + 0.1, y, y + 2, (z0 + z1) / 2 + b * 1.1 - 0.1, (z0 + z1) / 2 + b * 1.1 + 0.1); }
  };
  const building = (x0, x1, z0, z1, kind) => {
    const w = x1 - x0, d = z1 - z0, dist = Math.hypot((x0 + x1) / 2 - 400, (z0 + z1) / 2);
    let style, h; ox = (x0 + x1) / 2; oz = (z0 + z1) / 2; const roof = at('roof', ox, oz), ads = at('ads', ox, oz);
    if (kind === 'tower') { h = R.range(48, 105) + Math.max(0, 230 - dist) * R.range(0.05, 0.55); style = R.pick([0, 0, 1, 2, 5, 7, 7]); }
    else if (kind === 'mid') { h = R.range(11, 27); style = R.pick([2, 3, 3, 4, 5, 6]); }
    else { h = R.range(7.5, 17); style = R.pick([3, 4, 6, 6, 2]); }
    const fl = FLOOR[style], f = fac[style], ground = 4.5, tint = R.pick(tints), y0 = CURB;
    L.addSolid(x0, x1, z0, z1);
    if (kind === 'mid' || R() < 0.4) glows.push([x0, x1, z0, z1]); const shopG = at('shop', ox, oz).set(tint); faces(shopG, x0, x1, y0, y0 + ground, z0, z1, 48, 4.5, Math.floor(R() * 12) / 12, 4);
    bits.set(new THREE.Color(tint).multiplyScalar(0.62), [0.8, 0, 0, 0]); bits.box(x0 - 0.25, x1 + 0.25, y0 + ground, y0 + ground + 0.4, z0 - 0.25, z1 + 0.25, true);
    let a0 = x0, a1 = x1, b0 = z0, b1 = z1, y = y0 + ground + 0.4;
    const g = at('wall' + style, ox, oz).set(tint), off = Math.floor(R() * 6) * BAY[style] / f.W;
    const tier = (h2) => {
      const top = y + Math.max(1, Math.round(h2 / fl)) * fl;
      faces(g, a0, a1, y, top, b0, b1, f.W, f.H, off, BAY[style]);
      roof.set(0xffffff); flat(roof, a0, a1, b0, b1, top); parapet(a0, a1, b0, b1, top, tint); y = top;
    };
    if (kind === 'mid') { // awnings over some of the shops and restaurants
      const cloth = R.pick([0x9c2f25, 0x24513f, 0xc9a24a, 0x27405f, 0xb8b0a0]);
      for (const [ax, az, len, dx, dz] of [[x0, z1, w, 1, 0], [x1, z1, d, 0, -1], [x1, z0, w, -1, 0], [x0, z0, d, 0, 1]]) for (let s = 1; s < len - 4; s += 4.1) if (R() < 0.42) {
        const nx = -dz, nz = dx, q = (u, o, h) => [ax + dx * u + nx * o, h, az + dz * u + nz * o];
        for (let k = 0; k < 6; k++) { const a = s + k * 0.58, b2 = a + 0.58; bits.set(k % 2 ? 0xe4ddcf : cloth, [0.9, 0, 0, 0]); bits.quad(q(a, 1.5, 2.75), q(b2, 1.5, 2.75), q(b2, 0.05, 3.45), q(a, 0.05, 3.45)); bits.quad(q(a, 1.5, 2.5), q(b2, 1.5, 2.5), q(b2, 1.5, 2.75), q(a, 1.5, 2.75)); bits.quad(q(b2, 1.48, 2.74), q(a, 1.48, 2.74), q(a, 0.05, 3.42), q(b2, 0.05, 3.42)); }
      }
    }
    if (kind === 'tower' && w > 24 && d > 24 && R() < 0.45) { // rounded or cut-corner tower on a podium
      tier(R.range(7, 14)); clutter(a0, a1, b0, b1, y); const cx = ox, cz = oz, m = R.range(4, 7), rx = w / 2 - m, rz = d / 2 - m, curved = R() < 0.55, pts = [], cutc = Math.min(rx, rz) * R.range(0.25, 0.45);
      if (curved) for (let k = 0; k < 32; k++) { const t = -k / 32 * 6.2832, e = 0.62, c = Math.cos(t), s = Math.sin(t); pts.push([cx + Math.sign(c) * Math.abs(c) ** e * rx, cz + Math.sign(s) * Math.abs(s) ** e * rz]); }
      else pts.push([cx - rx + cutc, cz + rz], [cx + rx - cutc, cz + rz], [cx + rx, cz + rz - cutc], [cx + rx, cz - rz + cutc], [cx + rx - cutc, cz - rz], [cx - rx + cutc, cz - rz], [cx - rx, cz - rz + cutc], [cx - rx, cz + rz - cutc]);
      const top = y + Math.round(h / fl) * fl, ring = (s, y0, y1, c) => { const q = pts.map(p => [cx + (p[0] - cx) * s, cz + (p[1] - cz) * s]); bits.set(c, [0.5, 0.4, 0, 0]); prism({ quad: bits.quad, vert: bits.vert, i: bits.i }, q, y0, y1, 1, 1, 1, curved); lid(bits, q, y1); };
      prism(g, pts, y, top, f.W, f.H, BAY[style], curved); ring(1.012, top, top + 1.2, 0x7c8084); ring(0.72, top + 1.2, top + 6, 0x5c6165); y = top + 6;
      if (h > 100) bits.box(cx - 0.3, cx + 0.3, y, y + 24, cz - 0.3, cz + 0.3);
    } else if (kind === 'tower' && w > 24 && d > 24) {
      if (R() < 0.6) { tier(R.range(7, 16)); const s = R.range(3, 6); a0 += s; a1 -= s; b0 += s; b1 -= s; }
      tier(h * 0.7); const s = R.range(1.5, 4); clutter(a0, a1, b0, b1, y); a0 += s; a1 -= s; b0 += s; b1 -= s; tier(h * 0.3);
      if (h > 90) { bits.set(0x9a9c9e, [0.4, 0.7, 0, 0]); bits.box((a0 + a1) / 2 - 0.25, (a0 + a1) / 2 + 0.25, y, y + 22, (b0 + b1) / 2 - 0.25, (b0 + b1) / 2 + 0.25); }
    } else tier(h - ground);
    clutter(a0, a1, b0, b1, y);
    if (kind !== 'tower' && R() < 0.12) {
      const k = Math.floor(R() * 4) / 4, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      bits.set(0x333333, [0.6, 0.5, 0, 0]); bits.box(cx - 5.2, cx + 5.2, y + 1.6, y + 7, cz - 0.2, cz + 0.2, true); bits.box(cx - 3, cx - 2.7, y, y + 2, cz - 0.15, cz + 0.15); bits.box(cx + 2.7, cx + 3, y, y + 2, cz - 0.15, cz + 0.15);
      ads.quad([cx - 5, y + 1.8, cz + 0.24], [cx + 5, y + 1.8, cz + 0.24], [cx + 5, y + 6.8, cz + 0.24], [cx - 5, y + 6.8, cz + 0.24], [k, 0, k + 0.25, 1]);
      ads.quad([cx + 5, y + 1.8, cz - 0.24], [cx - 5, y + 1.8, cz - 0.24], [cx - 5, y + 6.8, cz - 0.24], [cx + 5, y + 6.8, cz - 0.24], [k, 0, k + 0.25, 1]);
    }
  };
  const split = (x0, x1, z0, z1, max, kind) => {
    const w = x1 - x0, d = z1 - z0;
    if (w > max && w >= d) { const m = x0 + w * R.range(0.38, 0.62); split(x0, m, z0, z1, max, kind); split(m, x1, z0, z1, max, kind); }
    else if (d > max) { const m = z0 + d * R.range(0.38, 0.62); split(x0, x1, z0, m, max, kind); split(x0, x1, m, z1, max, kind); }
    else if (R() > (kind === 'low' ? 0.12 : 0.03)) building(x0 + 0.06, x1 - 0.06, z0 + 0.06, z1 - 0.06, kind);
  };

  // Detached houses with gable roofs, gardens and driveways. The front faces +z before turning.
  const house = (x, z, ry) => {
    ox = x; oz = z; const g = new Geo(), w = R.range(10.5, 13.5), d = R.range(8, 9.6), two = R() < 0.55, h = two ? 5.7 : 3.1, ov = 0.55, rise = d * R.range(0.32, 0.46), side = R() < 0.5 ? 1 : -1;
    const wall = R.pick([0xd9d2c3, 0xb9c2c4, 0x8f4b39, 0xe3dccd, 0x9aa58f, 0xc7a77c, 0x6f7d88, 0xa85f47]), tile = R.pick([0x3c3f43, 0x5a3b30, 0x494038, 0x2f3a40]), W = w / 2, D = d / 2, trim = 0xe9e5da;
    g.set(0x77736b, [0.9, 0, 0, 0]); g.box(-W - 0.08, W + 0.08, 0, 0.4, -D - 0.08, D + 0.08); g.set(wall, [0.85, 0, 0, 0]); g.box(-W, W, 0.4, h, -D, D);
    const roofOver = (x0, x1, z0, z1, y, up) => { const zm = (z0 + z1) / 2, s = up / (zm - z0), e = ov * s; g.set(tile, [0.88, 0, 0, 0]);
      for (const [o, c] of [[0.2, tile], [0, trim]]) { g.set(c, [0.88, 0, 0, 0]); const q = o ? 1 : -1, A = [[x0 - ov, y - e + o, z1 + ov], [x1 + ov, y - e + o, z1 + ov], [x1 + ov, y + up + o, zm], [x0 - ov, y + up + o, zm]], B = [[x1 + ov, y - e + o, z0 - ov], [x0 - ov, y - e + o, z0 - ov], [x0 - ov, y + up + o, zm], [x1 + ov, y + up + o, zm]]; for (const p of [A, B]) q > 0 ? g.quad(...p) : g.quad(p[1], p[0], p[3], p[2]); }
      g.set(trim, [0.7, 0, 0, 0]); g.quad([x0 - ov, y - e, z1 + ov], [x1 + ov, y - e, z1 + ov], [x1 + ov, y - e + 0.2, z1 + ov], [x0 - ov, y - e + 0.2, z1 + ov]); g.quad([x1 + ov, y - e, z0 - ov], [x0 - ov, y - e, z0 - ov], [x0 - ov, y - e + 0.2, z0 - ov], [x1 + ov, y - e + 0.2, z0 - ov]);
      for (const [xx, k] of [[x1 + ov, 1], [x0 - ov, -1]]) for (const [za, zb] of [[z1 + ov, zm], [zm, z0 - ov]]) { const ya = za === zm ? y + up : y - e, yb = zb === zm ? y + up : y - e, p = [[xx, ya, za], [xx, yb, zb], [xx, yb + 0.2, zb], [xx, ya + 0.2, za]]; k > 0 ? g.quad(...p) : g.quad(p[1], p[0], p[3], p[2]); }
      g.set(wall, [0.85, 0, 0, 0]); for (const [xx, k] of [[x1, 1], [x0, -1]]) { const a = g.vert([xx, y, z1], [k, 0, 0]), b = g.vert([xx, y, z0], [k, 0, 0]), c = g.vert([xx, y + up, zm], [k, 0, 0]); k > 0 ? g.i.push(a, b, c) : g.i.push(b, a, c); } };
    roofOver(-W, W, -D, D, h, rise);
    const win = (cx, cy, ww, hh, z0, k) => { const lit = R() < 0.6; g.set(trim, [0.6, 0, 0, 0]); g.box(cx - ww / 2 - 0.12, cx + ww / 2 + 0.12, cy - 0.12, cy + hh + 0.12, Math.min(z0, z0 + k * 0.07), Math.max(z0, z0 + k * 0.07), true); g.set(lit ? 0x6e5a3e : 0x2b3439, [0.08, 0.3, 0, lit ? R.range(1.6, 3.6) : 0]); for (const s of [-1, 1]) g.box(cx + s * ww / 4 - ww / 4 + 0.03, cx + s * ww / 4 + ww / 4 - 0.03, cy, cy + hh, Math.min(z0, z0 + k * 0.09), Math.max(z0, z0 + k * 0.09)); };
    for (let f = 0; f < (two ? 2 : 1); f++) for (const [z0, k] of [[D, 1], [-D, -1]]) for (const u of [-0.32, 0.02, 0.33]) if (!(f === 0 && k > 0 && u === 0.02)) win(u * w, 1.15 + f * 2.75, R.pick([1.3, 1.7]), 1.3, z0, k);
    g.set(R.pick([0x7d2b22, 0x23402f, 0x26364c, 0x4a3324]), [0.5, 0, 0, 0]); g.box(0.02 * w - 0.5, 0.02 * w + 0.5, 0.4, 2.55, D, D + 0.08); // door and porch
    g.set(0x8b867c, [0.9, 0, 0, 0]); g.box(-1.6, 2, 0, 0.38, D, D + 1.9); g.set(trim, [0.7, 0, 0, 0]); for (const px of [-1.5, 1.8]) g.box(px, px + 0.14, 0.38, 2.8, D + 1.7, D + 1.84); g.set(tile, [0.88, 0, 0, 0]); g.box(-1.8, 2.2, 2.8, 2.95, D - 0.1, D + 2.1, true);
    g.set(0xffd9a0, [0.4, 0, 0, 3]); g.box(0.9, 1.05, 2.1, 2.35, D + 0.08, D + 0.2, true);
    if (R() < 0.6) { g.set(0x7d4a3a, [0.9, 0, 0, 0]); g.box(-side * W * 0.5 - 0.4, -side * W * 0.5 + 0.4, h, h + rise + 1.1, -0.9, -0.1); }
    const gx = side * (W + 2.3); g.set(wall, [0.85, 0, 0, 0]); g.box(gx - 2.3, gx + 2.3, 0, 2.7, -D + 0.5, D - 1); roofOver(gx - 2.1, gx + 2.1, -D + 0.5, D - 1, 2.7, 1.3); g.set(0xd8d4c8, [0.6, 0, 0, 0]); for (let k = 0; k < 4; k++) g.box(gx - 1.7, gx + 1.7, 0.08 + k * 0.56, 0.6 + k * 0.56, D - 1, D - 0.94);
    const front = D + 10.4; g.set(0x8a867d, [0.9, 0, 0, 0]); g.quad([gx - 1.9, 0.055, front], [gx + 1.9, 0.055, front], [gx + 1.9, 0.055, D - 1], [gx - 1.9, 0.055, D - 1]); g.quad([-0.5, 0.055, front], [0.9, 0.055, front], [0.9, 0.055, D + 1.9], [-0.5, 0.055, D + 1.9]);
    at('bits', x, z).merge(g, xf(x, CURB, z, 0, ry, 0)); const flip = Math.abs(Math.sin(ry)) > 0.5, a = -W - (side < 0 ? 4.6 : 0), b = W + (side > 0 ? 4.6 : 0), s = Math.round(Math.sin(ry)), c = Math.round(Math.cos(ry));
    const px = [a * c - D * s, b * c + D * s, a * c + D * s, b * c - D * s], pz = [-a * s - D * c, -b * s + D * c, -a * s + D * c, -b * s - D * c]; L.addSolid(x + Math.min(...px), x + Math.max(...px), z + Math.min(...pz), z + Math.max(...pz), h + rise);
    const spot = (u, v) => [x + u * c + v * s, z - u * s + v * c];
    if (R() < 0.75) { const [tx, tz] = spot(-side * R.range(3, 6), D + R.range(4.5, 7)); tree(tx, tz, R.range(0.6, 1)); } if (R() < 0.7) { const [tx, tz] = spot(R.range(-6, 6), -D - R.range(4, 8)); tree(tx, tz, R.range(0.7, 1.25)); }
    for (let k = 0; k < 3; k++) for (const u of [-W * 0.85 + k * 1.3]) { const [tx, tz] = spot(u, D + 0.9); post('bush', tx, tz, R() * 6, 0.5, 12, R.range(0.6, 0.95)); }
    if (R() < 0.4) world.parking.push((() => { const [tx, tz] = spot(gx, D + 4.4); return { x: tx, z: tz, h: ry + (R() < 0.5 ? Math.PI : 0) }; })());
    if (R() < 0.5) { const [tx, tz] = spot(1.6, D + 9.4); post('mailbox', tx, tz, ry, 0.15, 15); }
    if (R() < 0.5) for (let u = -w / 2 - 5; u < w / 2 + 5; u += 1.15) { const [tx, tz] = spot(u, -D - 11); post('bush', tx, tz, R() * 6, 0.55, 14, 1.05); }
  };

  // ---- Street furniture, placed per chunk so far chunks can be skipped ----
  const kinds = propGeometry(), CH = 280, placed = new Map();
  const place = (type, x, z, ry = 0, s = 1, post) => {
    const key = Math.floor((x + 1000) / CH) + ',' + Math.floor((z + 1000) / CH);
    if (!placed.has(key)) placed.set(key, {}); const c = placed.get(key); (c[type] ||= []).push({ x, z, ry, s, post, y: L.slabHeight(x, z) });
  };
  const post = (type, x, z, ry, r, mass, s = 1) => place(type, x, z, ry, s, L.addPost({ x, z, r, mass, type }));
  const TREES = ['maple', 'maple', 'gold', 'rust', 'spruce'], tree = (x, z, s = R.range(0.8, 1.25), type = R.pick(TREES)) => post(type, x, z, R() * 6.3, 0.32 * s, Infinity, s);
  const lamp = (x, z, ry, s = 1) => { post('lamp', x, z, ry, 0.14, 130, s); lamps.push([x + Math.sin(ry) * 2.2 * s, z + Math.cos(ry) * 2.2 * s, 21 * s]); };
  world.parking = [];

  for (const b of blocks) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, walk = b.kind === 'mid' ? 6.6 : 5, x0 = b.x0 + walk, x1 = b.x1 - walk, z0 = b.z0 + walk, z1 = b.z1 - walk;
    if (b.kind === 'tower' || b.kind === 'mid') split(x0, x1, z0, z1, b.kind === 'tower' ? 54 : 32, b.kind);
    if (b.kind === 'suburb') {
      const alongX = w >= d, n = Math.floor(((alongX ? w : d) - 12) / 24.5), gap = ((alongX ? w : d) - 12) / n, deep = (alongX ? d : w) > 62;
      for (let k = 0; k < n; k++) for (const s of deep ? [-1, 1] : [b.i < 0 || b.j < 0 ? 1 : -1]) { const u = (alongX ? b.x0 : b.z0) + 6 + gap * (k + 0.5) + R.range(-1, 1), v = 18.6 + R.range(-0.4, 0.4); alongX ? house(u, s > 0 ? b.z1 - v : b.z0 + v, s > 0 ? 0 : Math.PI) : house(s > 0 ? b.x1 - v : b.x0 + v, u, s > 0 ? Math.PI / 2 : -Math.PI / 2); }
    }
    if (b.kind === 'needle') { // the city's landmark tower
      ox = b.cx; oz = b.cz; const cyl = (r0, r1, h, y, c, m = [0.75, 0, 0, 0], n = 24) => { bits.set(c, m); bits.add(new THREE.CylinderGeometry(r1, r0, h, n), xf(ox, y + h / 2, oz)); };
      for (let k = 0; k < 3; k++) { const a = k * 2.094; bits.set(0xb9b5ac, [0.8, 0, 0, 0]); const leg = new THREE.CylinderGeometry(1.2, 4.6, 190, 6); bits.add(leg, xf(ox + Math.cos(a) * 6, 95, oz + Math.sin(a) * 6, Math.sin(a) * -0.028, 0, Math.cos(a) * 0.028)); }
      cyl(6.5, 4.6, 215, 0, 0xc4c0b6); cyl(5, 15, 5, 205, 0x8f9396, [0.4, 0.6, 0, 0], 40); cyl(15, 15.6, 5, 210, 0x5d564a, [0.08, 0.6, 0, 1.6], 40); cyl(15.6, 13, 2.4, 215, 0xd2d0c9, undefined, 40); cyl(12, 11, 4, 217.4, 0x5d564a, [0.08, 0.6, 0, 1.4], 40); cyl(11, 4, 4, 221.4, 0xc4c0b6, undefined, 40); cyl(2.4, 1.5, 34, 225, 0xc4c0b6); cyl(0.9, 0.25, 48, 259, 0xc9cccd, [0.4, 0.5, 0, 0], 12); cyl(0.7, 0.7, 0.9, 306.5, 0xff2a18, [0.5, 0, 0, 6], 12);
      cyl(17, 16, 5.5, CURB, 0x5b646a, [0.12, 0.6, 0, 0.5], 36); cyl(18, 18, 0.7, CURB + 5.5, 0xb7b3a9, undefined, 36); L.addSolid(ox - 13, ox + 13, oz - 17, oz + 17); L.addSolid(ox - 17, ox + 17, oz - 12, oz + 12); glows.push([ox - 16, ox + 16, oz - 16, oz + 16]);
      for (let k = 0; k < 30; k++) { const a = k / 30 * 6.283; k % 3 === 2 ? post('bench', ox + Math.cos(a) * 27, oz + Math.sin(a) * 27, -a - Math.PI / 2, 0.8, 60) : tree(ox + Math.cos(a) * 34, oz + Math.sin(a) * 34, 0.9, 'maple'); }
    }
    if (b.kind === 'park' || b.kind === 'green') {
      for (let k = 0; k < w * d / (b.kind === 'park' ? 170 : 330); k++) {
        const x = R.range(x0 + 2, x1 - 2), z = R.range(z0 + 2, z1 - 2);
        if (L.kerbDistance(b, x, z) > -7 || (b.kind === 'park' && Math.abs(z - b.cz) < 11)) continue;
        tree(x, z, R.range(0.9, 1.6));
      }
      if (b.kind === 'park') { L.addRamp(b.cx - 14, b.cz, -Math.PI / 2, 13, 7.5, 2.4); L.addRamp(b.cx + 14, b.cz, Math.PI / 2, 13, 7.5, 2.4); }
    }
    if (b.kind === 'plaza') {
      L.addRamp(b.cx, b.cz + 4, 0, 14, 8, 3); L.addRamp(b.cx - 24, b.cz - 6, Math.PI / 2, 12, 7, 2);
      for (let k = 0; k < 26; k++) { const a = k / 26 * 6.283; const x = b.cx + Math.cos(a) * (w / 2 - 9), z = b.cz + Math.sin(a) * (d / 2 - 9); k % 2 ? tree(x, z, 0.9) : post('bench', x, z, -a - Math.PI / 2, 0.8, 60); }
      for (let k = 0; k < 12; k++) post('cone', b.cx + 5.4 * (k % 2 ? 1 : -1), b.cz - 22 + k * 2.2, 0, 0.25, 4);
    }
    if (b.kind === 'shore') {
      for (let z = z0; z < z1; z += 13) { tree(b.x0 + 9, z, R.range(0.8, 1.15), 'maple'); tree(b.x1 - 8, z + 6, R.range(0.8, 1.2), R.pick(['gold', 'rust', 'maple'])); if (R() < 0.4) post('bench', b.x1 - 4, z, Math.PI / 2, 0.8, 60); }
      if (b.j % 2) L.addRamp(b.cx, b.cz, 0, 14, 9, 3);
    }
    // Along the kerb: lamps, trees, bins.
    const side = (n, at, ry) => { for (let s = 13; s < n - 12; s += 9.5) { const k = Math.round((s - 13) / 9.5), [x, z] = at(s); if (k % 4 === 0) lamp(x, z, ry); else if (b.kind === 'mid' && k % 4 === 3) post('terrace', x + Math.sin(ry) * -2.1, z + Math.cos(ry) * -2.1, ry, 0.9, 45); else if (b.kind !== 'tower' ? k % 2 === 1 : k % 4 === 2) tree(x, z, R.range(0.62, 0.9), b.kind === 'suburb' ? R.pick(['gold', 'rust', 'maple']) : R.pick(['maple', 'maple', 'gold'])); else if (R() < 0.45) post(R.pick(['bin', 'hydrant', 'meter']), x, z, ry, 0.25, 25); } };
    if (b.i >= 0 && b.i < LAST && b.j >= 0 && b.j < LAST) {
      side(w, s => [b.x0 + s, b.z0 + 1.1], Math.PI); side(w, s => [b.x0 + s, b.z1 - 1.1], 0);
      side(d, s => [b.x0 + 1.1, b.z0 + s], -Math.PI / 2); side(d, s => [b.x1 - 1.1, b.z0 + s], Math.PI / 2);
    }
    if (b.kind === 'mid' && R() < 0.12) for (let k = 0; k < 5; k++) post('cone', b.x0 + 14 + k * 2, b.z1 + 1 + k * 0.35, 0, 0.25, 4);
  }
  // Parked cars on the wide roads.
  X.forEach((c, i) => { if (half(i) > 9) for (let j = 0; j < LAST; j++) for (let z = Z[j] + half(j) + 14; z < Z[j + 1] - half(j + 1) - 14; z += 6.4) for (const s of [-1, 1]) if (R() < (Math.abs(z) < 450 && c > -300 ? 0.42 : 0.1)) world.parking.push({ x: c + s * 8.95, z: z + R.range(-0.3, 0.3), h: s > 0 ? Math.PI : 0 }); });
  Z.forEach((c, j) => { if (half(j) > 9) for (let i = 0; i < LAST; i++) for (let x = X[i] + half(i) + 14; x < X[i + 1] - half(i + 1) - 14; x += 6.4) for (const s of [-1, 1]) if (R() < (Math.abs(c) < 450 && x > -200 ? 0.42 : 0.1)) world.parking.push({ x: x + R.range(-0.3, 0.3), z: c + s * 8.95, h: s > 0 ? Math.PI / 2 : -Math.PI / 2 }); });
  // Signals at every crossing: the pole stands past the crossing, right of the traffic it faces.
  X.forEach((x, i) => Z.forEach((z, j) => {
    const a = half(i) + 1.2, b = half(j) + 1.2;
    for (const [px, pz, ry, axis] of [[-a - 0.9, b + 0.9, Math.PI, 'z'], [a + 0.9, -b - 0.9, 0, 'z'], [a + 0.9, b + 0.9, -Math.PI / 2, 'x'], [-a - 0.9, -b - 0.9, Math.PI / 2, 'x']]) {
      post('signal', x + px, z + pz, ry, 0.15, 160); world.signalLenses.push({ x: x + px, z: z + pz, ry, i, j, axis });
    }
  }));
  // Ring road: lamps, barriers and gantries.
  for (let s = 20; s < RING_LENGTH; s += 38) { const p = ringPoint(s), k = RING_HALF + 1.3; lamp(p.x + Math.cos(p.h) * k, p.z - Math.sin(p.h) * k, p.h - Math.PI / 2, 1.4); }
  const signG = new Geo();
  for (let k = 0; k < 8; k++) {
    const p = ringPoint(k * RING_LENGTH / 8 + 330), m = xf(p.x, 0, p.z, 0, p.h, 0), g = new Geo(); ox = p.x; oz = p.z;
    g.set(0x8b8f92, [0.45, 0.8, 0, 0]);
    g.box(-15.2, -14.8, 0, 7.6, -0.2, 0.2); g.box(14.8, 15.2, 0, 7.6, -0.2, 0.2); g.box(-15.2, 15.2, 7.1, 7.6, -0.2, 0.2, true); g.box(-15.2, 15.2, 6.2, 6.5, -0.2, 0.2, true);
    bits.set(0x8b8f92, [0.45, 0.8, 0, 0]); bits.add(g.build(), m); const q = new Geo();
    q.quad([-2.5, 5.4, -0.3], [-10.5, 5.4, -0.3], [-10.5, 7.9, -0.3], [-2.5, 7.9, -0.3], [0.5, 0, 1, 1]); q.quad([2.5, 5.4, 0.3], [10.5, 5.4, 0.3], [10.5, 7.9, 0.3], [2.5, 7.9, 0.3], [0, 0, 0.5, 1]);
    signG.add(q.build(), m);
  }
  const rail = new Geo();
  for (let s = 0; s < RING_LENGTH - 0.1; s += 4) {
    const a = ringPoint(s), b = ringPoint(Math.min(s + 4, RING_LENGTH)), k = RING_HALF + 0.7, e = (p, y, o = 0) => [p.x + Math.cos(p.h) * (k + o), y, p.z - Math.sin(p.h) * (k + o)];
    rail.set(0xaaa59b, [0.9, 0, 0, 0]); rail.quad(e(a, 0, -0.32), e(b, 0, -0.32), e(b, 0.3, -0.12), e(a, 0.3, -0.12)); rail.quad(e(a, 0.3, -0.12), e(b, 0.3, -0.12), e(b, 0.95, 0), e(a, 0.95, 0)); rail.quad(e(a, 0.95, 0), e(b, 0.95, 0), e(b, 0.95, 0.24), e(a, 0.95, 0.24)); rail.quad(e(b, 0, 0.4), e(a, 0, 0.4), e(a, 0.95, 0.24), e(b, 0.95, 0.24));
  }
  add(rail.build(), props);

  // ---- Ramps ----
  {
    const g = new Geo();
    for (const r of L.ramps) {
      const base = L.slabHeight(r.x, r.z), at = (f, l, y) => [r.x + r.s * f + r.c * l, y, r.z + r.c * f - r.s * l], N = 8, w = r.width / 2;
      for (let k = 0; k < N; k++) {
        const f0 = r.len * k / N, f1 = r.len * (k + 1) / N, h = f => { const t = f / r.len; return base + r.height * t * t * (1.6 - 0.6 * t) + 0.01; };
        g.set(k % 2 ? 0xc9c4b8 : 0xc2502e, [0.7, 0, 0, 0]); g.quad(at(f0, w, h(f0)), at(f0, -w, h(f0)), at(f1, -w, h(f1)), at(f1, w, h(f1)));
        g.set(0x55524d); g.quad(at(f0, w, 0), at(f0, w, h(f0)), at(f1, w, h(f1)), at(f1, w, 0)); g.quad(at(f0, -w, h(f0)), at(f0, -w, 0), at(f1, -w, 0), at(f1, -w, h(f1)));
      }
      g.set(0x55524d); g.quad(at(r.len, w, 0), at(r.len, w, base + r.height), at(r.len, -w, base + r.height), at(r.len, -w, 0));
      const c = at(r.len - 0.2, 0, 0), hx = Math.abs(r.c) * w + 0.2, hz = Math.abs(r.s) * w + 0.2;
      L.addSolid(c[0] - hx, c[0] + hx, c[2] - hz, c[2] + hz, r.height + base, 0).ramp = true;
    }
    g.i.forEach((_, k) => { if (k % 3 === 0) { const i = g.i; g.i.push(i[k], i[k + 2], i[k + 1]); } }); // both sides
    add(g.build(), props);
  }

  // ---- Building meshes ----
  fac.forEach((f, i) => { f.bays = Math.round(f.W / BAY[i]); });
  const wallMat = (f, strength, always) => {
    const m = std({ vertexColors: true, map: f.map, roughnessMap: f.orm, metalnessMap: f.orm, roughness: 1, metalness: 1 });
    if (f.normal) { m.normalMap = f.normal; m.normalScale = new THREE.Vector2(0.9, 0.9); }
    const ground = mix(float(0.5), float(1), smoothstep(-0.5, 9, positionWorld.y));
    const c = texture(f.map).rgb; m.colorNode = c.mul(ground); // lit rooms: a few by day, many at night
    const pane = floor(uv().mul(vec2(f.bays || 4, 4))), room = hash(pane.x.add(pane.y.mul(211)).add(floor(positionWorld.x.add(1100).div(75)).mul(7919)).add(500)), glassy = texture(f.orm).b.mul(step(0.74, room)).mul(room.mul(2).sub(0.8)).mul(always < 0.3 ? 1 : 0);
    m.emissiveNode = c.mul(texture(f.orm).r).mul(night.mul(strength).add(always)).add(vec3(0.5, 0.36, 0.2).mul(glassy).mul(night).mul(0.5)).add(lampLight(c)); return m;
  };
  const mats = { bits: props, shop: wallMat(shop, 1.7, 0.55), roof: std({ map: pav.map, roughness: 0.95, color: 0x8a857c }), ads: std({ map: T.billboards(), roughness: 0.5 }) };
  mats.ads.emissiveNode = texture(mats.ads.map).rgb.mul(night.mul(0.8)); fac.forEach((f, i) => { mats['wall' + i] = wallMat(f, 2.6, 0.1); });
  for (const { name, geo } of regions.values()) if (geo.i.length) add(geo.build(), mats[name], name !== 'ads');
  { const m = std({ map: T.signs(), roughness: 0.4 }); m.emissiveNode = texture(m.map).rgb.mul(night.mul(0.5)); add(signG.build(), m, false); }
  paintLights(lamps, glows);

  // ---- Instances ----
  const leafTex = T.foliage(), leaf = std({ map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 1, vertexColors: true });
  {
    const sway = sin(time.mul(1.3).add(positionGeometry.x.mul(0.7)).add(positionWorld.x.mul(0.05))).mul(max(positionGeometry.y.sub(2), 0)).mul(0.012);
    leaf.positionNode = positionLocal.add(vec3(sway, 0, sway.mul(0.6)));
    const c = texture(leafTex).rgb.mul(vertexColor().rgb); leaf.emissiveNode = c.mul(day.mul(rain.oneMinus()).mul(0.13)).add(lampLight(c)); // light through the leaves
  }
  const mat4 = new THREE.Matrix4(), foliage = new Set(['maple', 'gold', 'rust', 'spruce', 'bush']);
  for (const [key, group] of placed) {
    const [i, j] = key.split(',').map(Number), holder = new THREE.Group(), far = new THREE.Group(), pairs = []; scene.add(holder, far);
    for (const type in group) {
      const list = group[type], m = new THREE.InstancedMesh(kinds[type], foliage.has(type) ? leaf : props, list.length);
      m.castShadow = true; m.receiveShadow = true;
      list.forEach((o, k) => {
        m.setMatrixAt(k, mat4.copy(xf(o.x, o.y, o.z, 0, o.ry, 0, o.s, o.s, o.s)));
        if (o.post) Object.assign(o.post, { mesh: m, index: k, y: o.y, ry: o.ry, s: o.s });
      });
      m.computeBoundingSphere(); const low = kinds[type + '-low'];
      if (low) { // the same trees with fewer, larger leaf cards for the distance
        const d = new THREE.InstancedMesh(low, leaf, list.length); d.instanceMatrix = m.instanceMatrix; d.boundingSphere = m.boundingSphere; d.receiveShadow = true; d.visible = false; far.add(d); pairs.push([m, d]);
      }
      ((foliage.has(type) && type !== 'bush') || type === 'lamp' || type === 'signal' ? far : holder).add(m);
    }
    world.chunks.push({ x: (i + 0.5) * CH - 1000, z: (j + 0.5) * CH - 1000, holder, far, pairs });
  }
  // Signal lenses, recoloured when a light changes.
  {
    const n = world.signalLenses.length, g = new THREE.CircleGeometry(0.13, 14), m = new THREE.MeshBasicNodeMaterial();
    const im = new THREE.InstancedMesh(g, m, n * 6); let k = 0;
    for (const s of world.signalLenses) { s.index = k; const base = xf(s.x, CURB, s.z, 0, s.ry, 0); for (const [x, y] of [[0, 2.9], [-4.6, 5.65]]) for (let c = 0; c < 3; c++) im.setMatrixAt(k++, mat4.copy(base).multiply(xf(x, y + (2 - c) * 0.34, 0.21))); s.state = -1; }
    for (let q = 0; q < k; q++) im.setColorAt(q, new THREE.Color(0, 0, 0)); im.frustumCulled = false; scene.add(im);
    const on = [new THREE.Color(5, 0.35, 0.2), new THREE.Color(5, 2.2, 0.2), new THREE.Color(0.25, 4, 1.4)], off = [new THREE.Color(0.06, 0.01, 0.01), new THREE.Color(0.06, 0.035, 0.005), new THREE.Color(0.005, 0.045, 0.02)];
    world.updateSignals = t => {
      let changed = false;
      for (const s of world.signalLenses) { const st = L.signal(s.i, s.j, s.axis, t); if (st === s.state) continue; s.state = st; changed = true; for (let h = 0; h < 2; h++) for (let c = 0; c < 3; c++) im.setColorAt(s.index + h * 3 + c, 2 - c === st ? on[c] : off[c]); }
      if (changed) im.instanceColor.needsUpdate = true;
    };
    world.hideSignal = p => { for (const s of world.signalLenses) if (s.x === p.x && s.z === p.z) { mat4.makeScale(0, 0, 0); for (let q = 0; q < 6; q++) im.setMatrixAt(s.index + q, mat4); im.instanceMatrix.needsUpdate = true; } };
  }
  world.cull = (x, z, scale) => { for (const c of world.chunks) { const d = Math.max(Math.abs(c.x - x), Math.abs(c.z - z)) - CH / 2; c.holder.visible = d < 170 * scale; c.far.visible = d < 620 * scale; const close = d < 90 * Math.min(scale, 1.2); for (const [a, b] of c.pairs) { a.visible = close; b.visible = !close; } } };
  return world;
}

function propGeometry() {
  const out = {}, make = (n, f) => { const g = new Geo(); f(g); out[n] = g.build(); };
  const cyl = (a, b, h, s = 10) => new THREE.CylinderGeometry(a, b, h, s);
  make('lamp', g => {
    g.set(0x3b4245, [0.45, 0.7, 0, 0]); g.add(cyl(0.07, 0.11, 7.4, 6), xf(0, 3.7, 0)); g.add(cyl(0.17, 0.2, 0.7, 7), xf(0, 0.35, 0));
    g.add(cyl(0.05, 0.06, 2.3, 5), xf(0, 7.5, 1.05, Math.PI / 2 - 0.12)); g.add(new THREE.BoxGeometry(0.32, 0.12, 0.8), xf(0, 7.62, 2.2));
    g.set(0xffdca8, [0.4, 0, 0, 2.2]); g.add(new THREE.BoxGeometry(0.24, 0.03, 0.6), xf(0, 7.545, 2.2));
  });
  make('signal', g => {
    g.set(0x2f3436, [0.5, 0.6, 0, 0]); g.add(cyl(0.08, 0.12, 6.2), xf(0, 3.1, 0)); g.add(cyl(0.05, 0.07, 4.8), xf(-2.4, 6.05, 0, 0, 0, Math.PI / 2));
    g.set(0x161819, [0.6, 0.1, 0, 0]); for (const [x, y] of [[0, 3.24], [-4.6, 5.99]]) { g.box(x - 0.21, x + 0.21, y - 0.56, y + 0.56, -0.02, 0.2, true); for (let k = 0; k < 3; k++) g.box(x - 0.16, x + 0.16, y - 0.18 + k * 0.34, y - 0.15 + k * 0.34, 0.2, 0.38, true); }
  });
  make('bin', g => { g.set(0x2e4a3d, [0.55, 0.2, 0, 0]); g.add(cyl(0.28, 0.24, 0.95, 14), xf(0, 0.48, 0)); g.set(0x1b1d1d); g.add(cyl(0.3, 0.3, 0.1, 14), xf(0, 1, 0)); });
  make('hydrant', g => { g.set(0xb8321f, [0.45, 0.2, 0, 0]); g.add(cyl(0.12, 0.15, 0.6), xf(0, 0.3, 0)); g.add(new THREE.SphereGeometry(0.14, 12, 8), xf(0, 0.62, 0)); g.add(cyl(0.06, 0.06, 0.42), xf(0, 0.45, 0, 0, 0, Math.PI / 2)); });
  make('meter', g => { g.set(0x565c60, [0.4, 0.7, 0, 0]); g.add(cyl(0.035, 0.035, 1.1, 8), xf(0, 0.55, 0)); g.add(new THREE.BoxGeometry(0.2, 0.34, 0.14), xf(0, 1.25, 0)); });
  make('bench', g => { g.set(0x7a5232, [0.75, 0, 0, 0]); for (let k = 0; k < 4; k++) g.box(-0.9, 0.9, 0.44, 0.48, -0.24 + k * 0.13, -0.14 + k * 0.13, true); for (let k = 0; k < 3; k++) g.box(-0.9, 0.9, 0.58 + k * 0.14, 0.68 + k * 0.14, -0.3, -0.26); g.set(0x2a2c2d, [0.5, 0.6, 0, 0]); for (const x of [-0.75, 0.7]) { g.box(x, x + 0.06, 0, 0.44, -0.26, 0.28); g.box(x, x + 0.06, 0.4, 1, -0.33, -0.29); } });
  make('mailbox', g => { g.set(0x6d4d33, [0.9, 0, 0, 0]); g.box(-0.05, 0.05, 0, 1.05, -0.05, 0.05); g.set(0x2d4a66, [0.4, 0.4, 0, 0]); g.box(-0.13, 0.13, 1.05, 1.32, -0.24, 0.24, true); });
  make('terrace', g => { // a restaurant table with a parasol
    g.set(0xb9ad98, [0.6, 0, 0, 0]); g.add(cyl(0.45, 0.45, 0.04, 18), xf(0, 0.74, 0)); g.set(0x33302c, [0.5, 0.5, 0, 0]); g.add(cyl(0.03, 0.03, 2.5, 8), xf(0, 1.25, 0)); g.add(cyl(0.26, 0.3, 0.06, 14), xf(0, 0.03, 0));
    for (let k = 0; k < 8; k++) { const a = k * 0.7854, b = a + 0.7854, p = [Math.cos(a) * 1.45, 2.2, Math.sin(a) * 1.45], q = [Math.cos(b) * 1.45, 2.2, Math.sin(b) * 1.45], t = [0, 2.72, 0]; g.set(k % 2 ? 0xe9e1d0 : 0xb2402c, [0.9, 0, 0, 0]); g.quad(q, p, t, t); g.quad(p, q, t, t); }
    for (const a of [0.4, 2.5, 4.6]) { const x = Math.cos(a) * 0.85, z = Math.sin(a) * 0.85; g.set(0x8a5a34, [0.7, 0, 0, 0]); g.box(x - 0.21, x + 0.21, 0.43, 0.47, z - 0.21, z + 0.21, true); g.set(0x2d2a27, [0.5, 0.5, 0, 0]); for (const u of [-0.18, 0.15]) for (const v of [-0.18, 0.15]) g.box(x + u, x + u + 0.03, 0, 0.43, z + v, z + v + 0.03); const bx = x + Math.cos(a) * 0.2, bz = z + Math.sin(a) * 0.2; g.set(0x8a5a34, [0.7, 0, 0, 0]); g.box(bx - 0.17, bx + 0.17, 0.62, 0.92, bz - 0.03, bz + 0.03, true); }
  });
  make('cone', g => { g.set(0xe4571b, [0.6, 0, 0, 0]); g.box(-0.2, 0.2, 0, 0.04, -0.2, 0.2); g.add(cyl(0.03, 0.15, 0.62, 14), xf(0, 0.34, 0)); g.set(0xf1eee6); g.add(cyl(0.078, 0.104, 0.13, 14), xf(0, 0.4, 0)); });
  // Trees: a bark trunk and leaf cards that share one shading sphere, so crowns look soft.
  const cards = (g, R, cx, cy, cz, rx, ry, count, size, col) => {
    for (let k = 0; k < count; k++) {
      const a = R() * 6.283, u = R.range(-1, 1), r = Math.cbrt(R.range(0.25, 1)), s = Math.sqrt(1 - u * u), x = cx + Math.cos(a) * s * r * rx, y = cy + u * r * ry, z = cz + Math.sin(a) * s * r * rx;
      const m = xf(x, y, z, R.range(-1.2, 1.2), R() * 6.3, R() * 6.3), h = size * R.range(0.7, 1.15), i0 = g.p.length / 3, shade = 0.62 + 0.5 * clamp((y - cy) / ry * 0.5 + 0.5, 0, 1) * r;
      g.color = col.map(c => c * shade);
      for (const [px, py, tu, tv] of [[-1, -1, 0, 0.5], [1, -1, 0.5, 0.5], [1, 1, 0.5, 1], [-1, 1, 0, 1]]) {
        const p = new THREE.Vector3(px * h, py * h, 0).applyMatrix4(m), n = new THREE.Vector3((p.x - cx) / rx, (p.y - cy) / ry + 0.35, (p.z - cz) / rx).normalize();
        g.vert([p.x, p.y, p.z], [n.x, n.y, n.z], tu, tv);
      }
      g.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
  };
  const bark = geo => { const u = geo.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, 0.52 + u.getX(i) * 0.46, 0.02 + u.getY(i) * 0.46); return geo; };
  for (const [name, a, b] of [['maple', [0.42, 0.56, 0.17], [0.58, 0.68, 0.2]], ['gold', [1.1, 0.66, 0.08], [1.3, 0.86, 0.12]], ['rust', [1.0, 0.27, 0.05], [1.2, 0.44, 0.07]]]) for (const low of [false, true]) make(name + (low ? '-low' : ''), g => {
    const R = rng(5 + name.length); g.set(0xffffff); g.add(bark(new THREE.CylinderGeometry(0.13, 0.24, 3.4, 9)), xf(0, 1.7, 0));
    for (let k = 0; k < 5; k++) { const a = k * 1.257; g.add(bark(new THREE.CylinderGeometry(0.04, 0.1, 2.6, 6)), xf(Math.cos(a) * 0.75, 4.2, Math.sin(a) * 0.75, Math.sin(a) * 0.62, 0, -Math.cos(a) * 0.62)); }
    if (low) { cards(g, R, 0, 5.6, 0, 2.2, 1.9, 20, 1.35, a); cards(g, R, 0.2, 6.6, 0.1, 1.7, 1.1, 8, 1.15, b); return; }
    cards(g, R, 0, 5.5, 0, 2.3, 1.9, 84, 0.74, a); cards(g, R, 0.9, 6.8, 0.5, 1.4, 1.2, 30, 0.64, b); cards(g, R, -1.2, 5.9, -0.7, 1.4, 1.2, 28, 0.64, b);
  });
  make('bush', g => cards(g, rng(31), 0, 0.5, 0, 0.55, 0.5, 26, 0.36, [0.3, 0.42, 0.14]));
  for (const low of [false, true]) make('spruce' + (low ? '-low' : ''), g => {
    const R = rng(9); g.set(0xcdbfa8); g.add(bark(new THREE.CylinderGeometry(0.05, 0.2, 9, 8)), xf(0, 4.5, 0));
    for (let t = 0; t < 15; t += low ? 2 : 1) { const y = 1.5 + t * 0.56, r = 2.05 * (1 - t / 15.5) + 0.12, n = low ? 5 : Math.max(5, 11 - (t >> 1)); for (let k = 0; k < n; k++) {
      const a = k / n * 6.283 + t * 0.9 + R() * 0.3, c = Math.cos(a), q = Math.sin(a), w = r * (low ? 0.75 : 0.42) + 0.1, s = 0.5 + 0.4 * t / 15 + R() * 0.15; g.color = [0.17 * s * 1.5, 0.3 * s * 1.5, 0.15 * s * 1.5];
      const i = g.vert([-q * w * 0.4, y + 0.28, c * w * 0.4], [c * 0.4, 0.8, q * 0.4], 0.1, 0.56); g.vert([q * w * 0.4, y + 0.28, -c * w * 0.4], [c * 0.4, 0.8, q * 0.4], 0.4, 0.56); g.vert([c * r + q * w, y - r * 0.34, q * r - c * w], [c * 0.8, 0.5, q * 0.8], 0.46, 0.95); g.vert([c * r - q * w, y - r * 0.34, q * r + c * w], [c * 0.8, 0.5, q * 0.8], 0.04, 0.95); g.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
    } }
  });
  return out;
}
