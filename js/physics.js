// Vehicle dynamics and collisions. Headings: 0 faces +z, positive turns left.
import { clamp, damp, lerp, smooth, wrapAngle } from './util.js';
import * as L from './layout.js';

// Overlap of two boxes on the ground. Returns the push-out direction for a, the depth and a contact point.
const corners = b => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [b.x + b.c * b.hx * u + b.s * b.hz * v, b.z - b.s * b.hx * u + b.c * b.hz * v]);
export function boxHit(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z, ra = Math.hypot(a.hx, a.hz) + Math.hypot(b.hx, b.hz);
  if (dx * dx + dz * dz > ra * ra) return null;
  let depth = Infinity, nx = 0, nz = 0;
  for (const [ux, uz] of [[a.c, -a.s], [a.s, a.c], [b.c, -b.s], [b.s, b.c]]) {
    const pa = a.hx * Math.abs(a.c * ux - a.s * uz) + a.hz * Math.abs(a.s * ux + a.c * uz), pb = b.hx * Math.abs(b.c * ux - b.s * uz) + b.hz * Math.abs(b.s * ux + b.c * uz);
    const d = dx * ux + dz * uz, o = pa + pb - Math.abs(d); if (o <= 0) return null;
    if (o < depth) { depth = o; const k = d < 0 ? -1 : 1; nx = ux * k; nz = uz * k; }
  }
  let px = 0, pz = 0, n = 0;
  const inside = (p, q) => { const u = p[0] - q.x, v = p[1] - q.z; return Math.abs(u * q.c - v * q.s) <= q.hx + .05 && Math.abs(u * q.s + v * q.c) <= q.hz + .05; };
  for (const p of corners(a)) if (inside(p, b)) { px += p[0]; pz += p[1]; n++; }
  for (const p of corners(b)) if (inside(p, a)) { px += p[0]; pz += p[1]; n++; }
  if (!n) { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; n = 1; }
  return { nx, nz, depth, px: px / n, pz: pz / n };
}
export function postHit(a, o, r = o.r) {
  const dx = o.x - a.x, dz = o.z - a.z, u = dx * a.c - dz * a.s, v = dx * a.s + dz * a.c, cu = clamp(u, -a.hx, a.hx), cv = clamp(v, -a.hz, a.hz);
  let eu = u - cu, ev = v - cv, d = Math.hypot(eu, ev); if (d > r) return null;
  if (d < 1e-5) { eu = 0; ev = Math.sign(v) || 1; d = 1e-5; } else { eu /= d; ev /= d; }
  return { nx: -(eu * a.c + ev * a.s), nz: -(-eu * a.s + ev * a.c), depth: r - d, px: a.x + cu * a.c + cv * a.s, pz: a.z - cu * a.s + cv * a.c };
}
// Applies a collision impulse between body a and body b (b may be fixed). Returns the closing speed.
export function resolve(a, b, hit, bounce = 0.22, grip = 0.25) {
  const share = b ? a.mass / (a.mass + b.mass) : 0;
  a.x += hit.nx * hit.depth * (1 - share); a.z += hit.nz * hit.depth * (1 - share);
  if (b) { b.x -= hit.nx * hit.depth * share; b.z -= hit.nz * hit.depth * share; }
  const rx = hit.px - a.x, rz = hit.pz - a.z, qx = b ? hit.px - b.x : 0, qz = b ? hit.pz - b.z : 0;
  const vx = a.vx + a.w * rz - (b ? b.vx + b.w * qz : 0), vz = a.vz - a.w * rx - (b ? b.vz - b.w * qx : 0);
  const vn = vx * hit.nx + vz * hit.nz; if (vn >= 0) return 0;
  const push = (nx, nz, target, limit) => {
    const ta = rz * nx - rx * nz, tb = qz * nx - qx * nz;
    const k = 1 / a.mass + ta * ta / a.inertia + (b ? 1 / b.mass + tb * tb / b.inertia : 0); let j = target / k; if (limit !== undefined) j = clamp(j, -limit, limit);
    a.vx += nx * j / a.mass; a.vz += nz * j / a.mass; a.w += ta * j / a.inertia;
    if (b) { b.vx -= nx * j / b.mass; b.vz -= nz * j / b.mass; b.w -= tb * j / b.inertia; }
    return j;
  };
  const j = push(hit.nx, hit.nz, -vn * (1 + bounce)), tx = -hit.nz, tz = hit.nx;
  push(tx, tz, -(vx * tx + vz * tz), Math.abs(j) * grip);
  return -vn;
}
// Keeps a body inside the guard rail of the ring road.
export function railHit(a) {
  let worst = null;
  for (const [x, z] of corners(a)) {
    const d = L.ringDistance(x, z) - (L.RING_HALF + 0.55); if (d <= 0 || (worst && d < worst.depth)) continue;
    const e = .1, gx = L.ringDistance(x + e, z) - L.ringDistance(x - e, z), gz = L.ringDistance(x, z + e) - L.ringDistance(x, z - e), l = Math.hypot(gx, gz) || 1;
    worst = { nx: -gx / l, nz: -gz / l, depth: d, px: x, pz: z };
  }
  return worst;
}

const G = 9.81, FALL = 13;
export class PlayerCar {
  constructor() {
    Object.assign(this, { mass: 1820, inertia: 3500, hx: .98, hz: 2.28, a: 1.32, b: 1.37, cg: .50, wet: 0 });
    this.place(120 + 5.25, 85, Math.PI);
    this.nitro = 1;
  }
  place(x, z, h) {
    Object.assign(this, { x, z, h, vx: 0, vz: 0, w: 0, y: L.slabHeight(x, z), vy: 0, pitch: 0, roll: 0, vp: 0, vr: 0, steer: 0, spin: [0, 0], air: 0, grounded: true, slip: 0, slide: 0, ax: 0, ay: 0, speed: 0, gear: 1, rpm: 900, throttle: 0, boosting: false, shift: 0, landed: 0, wheelspin: 0 });
    this.turn(); 
  }
  turn() { this.s = Math.sin(this.h); this.c = Math.cos(this.h); }
  step(dt, input) {
    this.turn();
    const { s, c } = this, vl0 = this.vx * s + this.vz * c, vs0 = this.vx * c - this.vz * s; // forward, leftward speed
    const speed = Math.hypot(this.vx, this.vz), v = Math.abs(vl0), grass = L.surface(this.x, this.z) === 'grass';
    // Steering: the angle that just reaches the grip limit shrinks with speed.
    const mu = (grass ? .72 : 1.18) * (1 - .24 * this.wet), limit = Math.min(.56, 2.69 * mu * G / Math.max(v * v, 1) + .05);
    const drift = v > 6 && vl0 > 0 ? Math.atan2(vs0, v) : 0;
    const want = input.steer * limit + clamp(drift * .8, -.42, .42);
    const rate = (Math.abs(input.steer) > .05 ? 4.6 : 6.5) - Math.min(v * .025, 1.4);
    this.steer = damp(this.steer, want, rate, dt);
    this.throttle = damp(this.throttle, input.gas, input.gas > this.throttle ? 4.4 : 9, dt);
    // Engine, brakes, reverse
    let drive = 0, brake = 0; const reverse = input.brake > 0 && vl0 < 1.2;
    this.boosting = input.nitro && this.nitro > 0 && input.gas > 0 && this.grounded;
    this.nitro = clamp(this.nitro + (this.boosting ? -dt / 4.5 : dt / 30), 0, 1);
    if (input.gas > 0) { if (vl0 < -1) brake = input.gas; else { // torque through the gears: strong in the middle of the rev range, soft at both ends
      const torque = .74 + .26 * Math.sin(Math.PI * clamp((this.rpm - 1200) / 6300, 0, 1)), pull = Math.min(12200, 330000 / Math.max(v, 8));
      drive = pull * torque * this.throttle * (this.shift > 0 ? .06 : 1) * (this.boosting ? 1.4 : 1); } }
    if (input.brake > 0) { if (reverse) drive = vl0 > -13 ? -5200 * input.brake : 0; else brake = input.brake; }
    this.braking = brake > 0; this.reversing = reverse;
    const n = this.mass * G, down = 1 + v * v * .00009, wheelbase = this.a + this.b;
    const move = clamp(this.ax * this.cg / G / wheelbase, -.22, .22);
    const nf = n * (this.b / wheelbase - move) * down, nr = n * (this.a / wheelbase + move) * down;
    let fx = 0, fyf = 0, fyr = 0;
    if (this.grounded) {
      const vx = Math.max(v, 2.5), dir = vl0 < -.5 ? -1 : 1;
      const af = Math.atan2(vs0 + this.a * this.w, vx) - this.steer * dir, ar = Math.atan2(vs0 - this.b * this.w, vx);
      const tyre = (x, k) => Math.sin(1.4 * Math.atan(k * x));
      const lock = input.hand ? .42 : 1, powered = drive > 0 ? clamp(drive / (mu * nr), 0, .97) : 0;
      const rear = Math.sqrt(1 - powered * powered * .42) * lock;
      fyf = -mu * nf * tyre(af, 9); fyr = -mu * 1.07 * nr * rear * tyre(ar, 10.5);
      fx = clamp(drive, -mu * nr, mu * nr) - Math.sign(vl0) * (brake * mu * .92 * n * down + (input.hand ? .5 * nr : 0) + (v > .3 ? 260 : 0)) - vl0 * (grass ? 420 : 22) - vl0 * v * .80;
      if (!input.gas && !brake && !reverse) fx -= clamp(vl0 * 900, -1700, 1700);
      const stop = this.mass * v / dt; if ((brake || input.hand) && Math.abs(fx) > stop && !drive) fx = -Math.sign(vl0) * stop;
      const fade = smooth(0, 3, speed); fyf *= lerp(.35, 1, fade); fyr *= lerp(.35, 1, fade);
      const cs = Math.cos(this.steer), fl = fyf * cs + fyr;
      this.vx += (s * fx + c * fl) / this.mass * dt; this.vz += (c * fx - s * fl) / this.mass * dt;
      this.w += (this.a * fyf * cs - this.b * fyr) / this.inertia * dt;
      this.w *= Math.exp(-dt * (speed < 3 ? 6 : .75));
      if (speed < .25 && !input.gas && !input.brake) { this.vx *= .9; this.vz *= .9; this.w *= .8; }
      this.ay = damp(this.ay, fl / this.mass, 10, dt); this.ax = damp(this.ax, fx / this.mass, 10, dt);
      this.slip = Math.abs(ar); this.slide = speed > 5 ? clamp((Math.max(Math.abs(ar) - .1, (Math.abs(af) - .16) * .8)) * 5, 0, 1) : 0;
      if (brake && speed > 8) this.slide = Math.max(this.slide, .25 * brake); if (input.hand && speed > 4) this.slide = Math.max(this.slide, .7);
      this.wheelspin = drive > mu * nr * .85 && v < 14 ? 1 - v / 14 : 0; this.grass = grass;
    } else { this.w *= Math.exp(-dt * .4); this.slide = 0; this.wheelspin = 0; this.ax = damp(this.ax, 0, 6, dt); this.ay = damp(this.ay, 0, 6, dt); this.vx *= 1 - dt * .02; this.vz *= 1 - dt * .02; }
    const ox = this.x, oz = this.z; this.x += this.vx * dt; this.z += this.vz * dt; this.h += this.w * dt; this.turn(); this.speed = Math.hypot(this.vx, this.vz); this.forward = this.vx * this.s + this.vz * this.c;
    // Height: suspension over kerbs and ramps, free flight off the end of them.
    const at = (u, f) => { const x = this.x + this.c * u + this.s * f, z = this.z - this.s * u + this.c * f; return Math.max(L.slabHeight(x, z) + L.rampHeight(x, z), 0); };
    const wh = [at(.8, this.a), at(-.8, this.a), at(.8, -this.b), at(-.8, -this.b)], front = (wh[0] + wh[1]) / 2, back = (wh[2] + wh[3]) / 2;
    let g = (front + back) / 2; const mid = at(0, 0); if (mid - g > .2 && this.y > mid - .5) g = mid;
    const rise = (L.rampHeight(this.x, this.z) - L.rampHeight(ox, oz)) / dt, climb = this.grounded && rise > 0 && rise < 40 ? rise : 0;
    const rest = FALL / 260; let up = 260 * (g + rest - this.y) + 27 * (climb - this.vy); if (this.y > g + rest + .1 || up < 0) up = 0;
    this.vy += (up - FALL) * dt; this.y += this.vy * dt;
    if (this.y < g - .1) { this.y = g - .1; this.vy = Math.max(this.vy, climb); }
    const was = this.grounded; this.grounded = this.y < g + .14;
    if (this.grounded) { if (!was && this.air > .25) this.landed = this.air; this.air = 0; } else this.air += dt;
    const tp = this.grounded ? -Math.atan2(front - back, wheelbase) - clamp(this.ax * .0072, -.075, .05) : this.pitch + .1 * dt * 4, tr = this.grounded ? Math.atan2((wh[0] + wh[2] - wh[1] - wh[3]) / 2, 1.6) + clamp(this.ay * .0085, -.1, .1) : this.roll * .98;
    this.vp += ((tp - this.pitch) * (climb ? 190 : 85) - this.vp * (climb ? 17 : 9)) * dt; this.vr += ((tr - this.roll) * 80 - this.vr * 8.5) * dt; this.pitch += this.vp * dt; this.roll += this.vr * dt;
    const r = .345; this.spin[0] += (brake && speed < 2 ? 0 : this.forward / r) * dt; this.spin[1] += (input.hand && speed > 1 ? 0 : this.forward / r + this.wheelspin * 60) * dt;
    // Gearbox, for sound and the rev counter
    const top = [0, 14, 23, 34, 46, 58, 78]; if (this.shift > 0) this.shift -= dt;
    const f = Math.max(0, this.forward); if (this.gear < 6 && f > top[this.gear] * .97 && this.shift <= 0) { this.gear++; this.shift = .26; } else if (this.gear > 1 && f < top[this.gear - 1] * .72) this.gear--;
    this.rpm = damp(this.rpm, clamp(1000 + 7000 * f / top[this.gear] + (this.wheelspin + (this.grounded ? 0 : .3)) * 2500 * this.throttle, 900, 8200), 14, dt);
  }
}
