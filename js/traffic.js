// Other cars: they follow lanes, obey signals and queue. When hit they become loose bodies.
import * as THREE from 'three';
import { attribute, uv, vec3, smoothstep } from 'three/tsl';
import { night } from './env.js';
import { rng, clamp, damp, wrapAngle, xf } from './util.js';
import * as L from './layout.js';
import { X, Z, half, LANES } from './layout.js';
import { boxHit, postHit, railHit, resolve } from './physics.js';
import { buildBody, buildWheel, carMaterial } from './vehicle.js';

const COLORS = [0xe9e9e6, 0x16181a, 0x8b8f93, 0x4b5157, 0x22344e, 0x7d1f1c, 0xb9b4a8, 0x31493d, 0xa7a9ac, 0x5c2a20, 0x1d5f8f];
const R = rng(90210);
export class Traffic {
  constructor(scene, parking, count = 110) {
    this.cars = []; this.types = []; this.time = 0;
    const tint = attribute('aTint', 'vec4');
    for (const name of ['sedan', 'hatch', 'suv', 'van']) {
      const b = buildBody(name, .5), wheel = buildWheel(b.spec.wheel, b.spec.tyre, false);
      for (const z of b.spec.axles) for (const s of [-1, 1]) b.geo.merge(wheel, xf(s * (b.width / 2 - b.spec.tyre / 2 - .02), b.spec.wheel, z, 0, s > 0 ? 0 : Math.PI, 0));
      const g = b.geo.build(), max = 340, buf = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); buf.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTint', buf);
      const mesh = new THREE.InstancedMesh(g, null, max); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.count = 0; scene.add(mesh);
      // A lighter body for cars further off.
      const f = buildBody(name, .2); for (const z of b.spec.axles) { f.geo.set(0x121212, [.9, 0, 0, 0]); f.geo.add(new THREE.CylinderGeometry(b.spec.wheel, b.spec.wheel, b.width - .04, 10), xf(0, b.spec.wheel, z, 0, 0, Math.PI / 2)); }
      const fg = f.geo.build(), fbuf = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); fbuf.setUsage(THREE.DynamicDrawUsage); fg.setAttribute('aTint', fbuf);
      const far = new THREE.InstancedMesh(fg, null, max); far.instanceMatrix.setUsage(THREE.DynamicDrawUsage); far.frustumCulled = false; far.receiveShadow = true; far.count = 0; scene.add(far);
      this.types.push({ ...b, name, max, lods: [{ mesh, buf }, { mesh: far, buf: fbuf }] });
    }
    this.material = carMaterial(tint.xyz, tint.w, { physical: false }); for (const t of this.types) for (const l of t.lods) l.mesh.material = this.material;
    // Pools of headlight on the road ahead of each moving car, after dark.
    const pool = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), v = uv(), wide = v.y.mul(.7).add(.2), side = v.x.sub(.5).abs().div(wide);
    pool.colorNode = vec3(.30, .27, .22); pool.opacityNode = night.mul(smoothstep(.5, .12, side)).mul(smoothstep(0, .1, v.y)).mul(smoothstep(1, .15, v.y));
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 17).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, .06, 10.6), pool, 200); this.beams.frustumCulled = false; this.beams.renderOrder = 4; scene.add(this.beams);
    const make = (x, z, h, mode) => { const k = R() < .4 ? 0 : R() < .5 ? 1 : R() < .7 ? 2 : 3, t = this.types[k], c = new THREE.Color(R.pick(COLORS)); const o = { type: k, x, z, h, y: 0, vx: 0, vz: 0, w: 0, mass: [1400, 1150, 1900, 2200][k], hx: t.width / 2, hz: t.length / 2, inertia: [2300, 1700, 3200, 4200][k], color: c, mode, v: 0, brake: 0, tilt: 0, rest: 0, wait: 0 }; this.set(o); this.cars.push(o); return o; };
    for (const p of parking) make(p.x, p.z, p.h, 'parked');
    this.parked = this.cars.length;
    for (let i = 0; i < count; i++) { const o = make(0, 0, 0, 'lane'); o.ring = i % 10 < 3; this.spawn(o, 125, 85, 25, o.ring ? 1e9 : 420); }
  }
  set(o) { o.s = Math.sin(o.h); o.c = Math.cos(o.h); }
  // Puts a car on a random lane, between near and far metres from the player.
  spawn(o, px, pz, nearest, farthest = 1e9) {
    for (let tries = 0; tries < 60; tries++) {
      if (o.ring) { o.dir = R() < .5 ? 1 : -1; o.lane = Math.floor(R() * 3); o.at = R() * L.RING_LENGTH; this.onRing(o); }
      else {
        o.axis = R() < .5 ? 'x' : 'z'; o.dir = R() < .5 ? 1 : -1; o.lane = R() < .5 ? 0 : 1; o.road = Math.floor(R() * L.N); const from = Math.floor(R() * L.LAST), cross = o.axis === 'x' ? X : Z;
        o.node = o.dir > 0 ? from + 1 : from; o.at = cross[from] + 22 + R() * (cross[from + 1] - cross[from] - 44); o.turn = null; o.next = this.choose(o); this.onLane(o);
      }
      const d = Math.hypot(o.x - px, o.z - pz); if (d < nearest || d > farthest) continue;
      if (this.cars.some(q => q !== o && Math.abs(q.x - o.x) < 9 && Math.abs(q.z - o.z) < 9)) continue;
      break;
    }
    o.mode = 'lane'; o.v = o.ring ? 20 : 9; o.w = o.tilt = o.rest = o.wait = 0; o.cruise = o.ring ? [31, 26, 22][o.lane] * R.range(.9, 1.08) : R.range(11, 15.5); this.velocity(o); this.set(o);
  }
  onRing(o) { const p = L.ringPoint(o.at), k = -o.dir * L.RING_LANES[o.lane]; o.x = p.x + Math.cos(p.h) * k; o.z = p.z - Math.sin(p.h) * k; o.h = p.h + (o.dir < 0 ? Math.PI : 0); }
  onLane(o) { const k = o.dir * LANES[o.lane]; if (o.axis === 'x') { o.x = o.at; o.z = Z[o.road] + k; o.h = o.dir * Math.PI / 2; } else { o.z = o.at; o.x = X[o.road] - k; o.h = o.dir > 0 ? 0 : Math.PI; } }
  velocity(o) { o.vx = Math.sin(o.h) * o.v; o.vz = Math.cos(o.h) * o.v; }
  choose(o) {
    const out = [], n = o.node + o.dir; if (n >= 0 && n <= L.LAST) out.push('straight', 'straight', 'straight');
    const f = o.axis === 'x' ? [o.dir, 0] : [0, o.dir];
    for (const [name, d] of [['right', [-f[1], f[0]]], ['left', [f[1], -f[0]]]]) { const nx = d[0] + d[1], m = o.road + nx; if (m >= 0 && m <= L.LAST && (o.lane === (name === 'right' ? 1 : 0) || out.length === 0)) out.push(name); }
    return R.pick(out.length ? out : ['back']);
  }
  update(dt, player, focus = player) {
    this.time += dt; const near = this.cars.filter(o => o.mode !== 'parked');
    for (const o of near) {
      const d = Math.hypot(o.x - focus.x, o.z - focus.z);
      if (o.mode === 'free') { this.slide(o, dt); if (o.rest > 9 && d > 90) this.spawn(o, focus.x, focus.z, 200, 430); continue; }
      if (d > 440 && !o.ring) { this.spawn(o, focus.x, focus.z, 230, 430); continue; }
      let goal = o.cruise; const fx = o.s, fz = o.c, look = 7 + o.v * 1.25;
      const check = (q, len) => { const dx = q.x - o.x, dz = q.z - o.z, a = dx * fx + dz * fz; if (a <= 0 || a > look + len) return; const side = Math.abs(dx * fz - dz * fx); if (side > 1.75 + (q.mode === 'free' ? .5 : 0)) return; const gap = a - o.hz - len - 1.6, qv = Math.max(0, q.vx * fx + q.vz * fz); goal = Math.min(goal, Math.max(0, qv + gap * .75)); if (gap < .3) goal = 0; };
      for (const q of near) if (q !== o && Math.abs(q.x - o.x) < 50 && Math.abs(q.z - o.z) < 50) { const facing = q.s * fx + q.c * fz; if (facing > -.4 || q.mode === 'free') check(q, q.hz); }
      if (Math.abs(o.x - player.x) < 50 && Math.abs(o.z - player.z) < 50) check(player, player.hz);
      if (!o.ring && !o.turn) {
        const cross = o.axis === 'x' ? X : Z, stop = cross[o.node] - o.dir * (half(o.node) + 6.6), left = (stop - o.at) * o.dir - o.hz; const [i, j] = o.axis === 'x' ? [o.node, o.road] : [o.road, o.node], light = L.signal(i, j, o.axis, this.time);
        if (light && left > -1 && left < o.v * o.v / 9 + 4 && !(light === 1 && left < o.v * .8)) goal = Math.min(goal, Math.max(0, left * .9 - .3));
        if (o.next !== 'straight' && left < 20) goal = Math.min(goal, Math.max(6.5, left * .5 + 4));
        if ((cross[o.node] - o.at) * o.dir < half(o.node) + 1) this.enter(o, cross);
      }
      if (o.turn) goal = Math.min(goal, 7);
      if (goal < .5 && o.v < .5) { o.wait += dt; if (o.wait > 14 && d > 120) { this.spawn(o, focus.x, focus.z, 220, 430); continue; } } else o.wait = 0;
      const acc = clamp((goal - o.v) * 2.4, -9.5, 3.2); o.v = Math.max(0, o.v + acc * dt); o.brake = damp(o.brake, acc < -.6 || o.v < .2 ? 1 : 0, 12, dt);
      if (o.ring) { o.at += o.dir * o.v * dt; this.onRing(o); }
      else if (o.turn) { const t = o.turn; t.t += o.v * dt / t.len; const k = Math.min(t.t, 1), m = 1 - k; o.x = m * m * t.a[0] + 2 * m * k * t.b[0] + k * k * t.c[0]; o.z = m * m * t.a[1] + 2 * m * k * t.b[1] + k * k * t.c[1]; o.h = Math.atan2(m * (t.b[0] - t.a[0]) + k * (t.c[0] - t.b[0]), m * (t.b[1] - t.a[1]) + k * (t.c[1] - t.b[1])); if (k >= 1) { Object.assign(o, t.exit); o.turn = null; o.next = this.choose(o); this.onLane(o); } }
      else { o.at += o.dir * o.v * dt; this.onLane(o); }
      this.velocity(o); this.set(o); o.y = 0; o.w = 0;
    }
  }
  enter(o, cross) {
    if (o.next === 'straight') { o.node += o.dir; o.next = this.choose(o); return; }
    const f = o.axis === 'x' ? [o.dir, 0] : [0, o.dir], d = o.next === 'right' ? [-f[1], f[0]] : o.next === 'left' ? [f[1], -f[0]] : [-f[0], -f[1]], dir = d[0] + d[1];
    if (o.next === 'back') { o.dir = -o.dir; o.node += o.dir; o.next = this.choose(o); this.onLane(o); return; }
    const own = o.axis === 'x' ? Z : X, at = own[o.road] + dir * (half(o.road) + 1.5), exit = { axis: o.axis === 'x' ? 'z' : 'x', road: o.node, node: o.road + dir, dir, at, lane: o.lane };
    const p = { ...o, ...exit, turn: null }; this.onLane(p); const b = o.axis === 'x' ? [p.x, o.z] : [o.x, p.z], a = [o.x, o.z], c = [p.x, p.z];
    o.turn = { a, b, c, t: 0, exit, len: (Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1])) * .83 };
  }
  loosen(o) { if (o.mode !== 'free') { o.mode = 'free'; o.rest = 0; o.turn = null; } o.rest = 0; }
  slide(o, dt) {
    this.set(o); const f = o.vx * o.s + o.vz * o.c, l = o.vx * o.c - o.vz * o.s, df = Math.sign(f) * Math.min(Math.abs(f), 4.5 * dt), dl = Math.sign(l) * Math.min(Math.abs(l), 9 * dt);
    o.vx -= o.s * df + o.c * dl; o.vz -= o.c * df - o.s * dl; o.w *= Math.exp(-dt * 1.6); o.w -= Math.sign(o.w) * Math.min(Math.abs(o.w), 1.2 * dt);
    o.x += o.vx * dt; o.z += o.vz * dt; o.h += o.w * dt; o.y = L.slabHeight(o.x, o.z); o.tilt = damp(o.tilt, clamp(l * .02, -.12, .12), 8, dt); o.brake = 1; this.set(o);
    if (Math.hypot(o.vx, o.vz) < .4) o.rest += dt; else o.rest = 0;
    if (o.rest > 1) return;
    L.near(o.x, o.z, 4, q => { if (q.gone) return; const hit = q.r ? postHit(o, q) : boxHit(o, q); if (hit) resolve(o, null, hit); });
    const r = railHit(o); if (r) resolve(o, null, r);
    for (const q of this.cars) if (q !== o && Math.abs(q.x - o.x) < 6 && Math.abs(q.z - o.z) < 6) { const hit = boxHit(o, q); if (hit) { const v = resolve(o, q, hit); if (v > 1 || q.mode === 'free') this.loosen(q); } }
  }
  draw(camera, reach) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), n = this.types.map(() => [0, 0]), cp = camera.position, dir = camera.getWorldDirection(new THREE.Vector3());
    this.visible = []; let lights = 0;
    for (const o of this.cars) {
      const dx = o.x - cp.x, dz = o.z - cp.z, d = Math.hypot(dx, dz); if (d > reach || (d > 40 && dx * dir.x + dz * dir.z < -10)) continue;
      if (this.clear && d < 10) continue; const lod = d < 65 ? 0 : 1, T = this.types[o.type], t = T.lods[lod], k = n[o.type][lod]; if (k >= T.max) continue; n[o.type][lod]++; this.visible.push(o);
      e.set(0, o.h, o.tilt); q.setFromEuler(e); t.mesh.setMatrixAt(k, m.compose(p.set(o.x, o.y, o.z), q, one)); t.buf.setXYZW(k, o.color.r, o.color.g, o.color.b, o.mode === 'parked' ? -.12 : o.brake); if (o.mode === 'lane' && lights < 200 && d < 220) this.beams.setMatrixAt(lights++, m);
    }
    this.beams.count = lights; this.beams.visible = night.value > .02; this.beams.instanceMatrix.needsUpdate = true;
    this.types.forEach((T, k) => T.lods.forEach((t, i) => { t.mesh.count = n[k][i]; t.mesh.instanceMatrix.needsUpdate = true; t.buf.needsUpdate = true; }));
  }
}
