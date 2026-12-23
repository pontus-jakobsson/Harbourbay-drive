// Tyre marks, smoke, sparks and knocked-over street furniture.
import * as THREE from 'three';
import { attribute, texture, uv, float } from 'three/tsl';
import { puff } from './textures.js';
import * as L from './layout.js';
import { day, rain } from './env.js';

export class Effects {
  constructor(scene) {
    const N = this.N = 1400, g = new THREE.BufferGeometry(), idx = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(N * 12), 3).setUsage(THREE.DynamicDrawUsage); this.alpha = new THREE.BufferAttribute(new Float32Array(N * 4), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('aAlpha', this.alpha); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 12).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    for (let i = 0; i < N; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); g.setIndex(idx);
    const m = new THREE.MeshStandardNodeMaterial({ color: 0x060606, roughness: .75, transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.opacityNode = attribute('aAlpha', 'float');
    const marks = new THREE.Mesh(g, m); marks.frustumCulled = false; marks.renderOrder = 2; marks.receiveShadow = true; scene.add(marks); this.head = 0; this.last = [null, null];
    const pool = (n, additive) => {
      const q = new THREE.PlaneGeometry(1, 1), a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); q.setAttribute('aCol', a);
      const c = attribute('aCol', 'vec4'), mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide }); mat.colorNode = additive ? c.rgb : c.rgb.mul(day.mul(.93).add(.07)).mul(rain.mul(-.35).add(1)); mat.opacityNode = c.a.mul(texture(this.puffTex ||= puff(), uv()).a);
      const mesh = new THREE.InstancedMesh(q, mat, n); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(mesh);
      return { mesh, a, n, next: 0, list: Array.from({ length: n }, () => ({ life: 0 })) };
    };
    this.smoke = pool(170, false); this.spark = pool(120, true); this.debris = [];
  }
  mark(k, x, y, z, dx, dz, strength) {
    const l = this.last[k]; if (strength < .08) { this.last[k] = null; return; }
    const w = .12, cur = { x, y: y + .022, z, nx: -dz * w, nz: dx * w }; if (!l) { this.last[k] = cur; return; } if (Math.hypot(x - l.x, z - l.z) < .3) return;
    const i = this.head++ % this.N, p = this.pos.array, o = i * 12;
    p.set([l.x - l.nx, l.y, l.z - l.nz, l.x + l.nx, l.y, l.z + l.nz, cur.x + cur.nx, cur.y, cur.z + cur.nz, cur.x - cur.nx, cur.y, cur.z - cur.nz], o); this.alpha.array.fill(strength * .6, i * 4, i * 4 + 4);
    this.pos.needsUpdate = this.alpha.needsUpdate = true; this.last[k] = cur;
  }
  emit(pool, o) { const p = pool.list[pool.next++ % pool.n]; Object.assign(p, { vx: 0, vy: 0, vz: 0, g: 0, size: .5, grow: 1, max: 1, r: 1, gr: 1, b: 1, a: .3 }, o); p.life = p.max; }
  puff(x, y, z, vx, vz, dust, a = .22) { const r = Math.random, c = dust ? [.42, .35, .25] : [.78, .77, .76]; this.emit(this.smoke, { x: x + r() * .3 - .15, y: y + .15, z: z + r() * .3 - .15, vx: vx * .25 + r() - .5, vy: .7 + r() * .7, vz: vz * .25 + r() - .5, size: .5, grow: 2.6, max: .9 + r() * .7, r: c[0], gr: c[1], b: c[2], a }); }
  sparks(x, y, z, vx, vz, n) { for (let i = 0; i < n; i++) { const r = Math.random; this.emit(this.spark, { x, y: y + r() * .4, z, vx: vx * (.3 + r() * .5) + (r() - .5) * 7, vy: 1 + r() * 4, vz: vz * (.3 + r() * .5) + (r() - .5) * 7, g: 12, size: .07 + r() * .06, grow: 0, max: .25 + r() * .45, r: 9, gr: 4.5, b: 1.4, a: 1 }); } }
  knock(post, vx, vz, spin) { this.debris.push({ post, x: post.x, y: post.y, z: post.z, vx: vx * (post.mass > 80 ? .55 : .95), vy: post.mass > 80 ? 2.2 : 3.5 + Math.random() * 3, vz: vz * (post.mass > 80 ? .55 : .95), rx: 0, ry: post.ry, tilt: 0, dir: Math.atan2(vx, vz), vt: post.mass > 80 ? 2.6 : 5 + spin, life: 5 }); }
  update(dt, camera) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (const pool of [this.smoke, this.spark]) {
      let alive = false;
      pool.list.forEach((o, i) => {
        if (o.life <= 0) { if (!o.off) { o.off = true; m.makeScale(0, 0, 0); pool.mesh.setMatrixAt(i, m); alive = true; } return; }
        o.off = false; alive = true; o.life -= dt; o.vy -= o.g * dt; o.x += o.vx * dt; o.y = Math.max(.05, o.y + o.vy * dt); o.z += o.vz * dt; o.size += o.grow * dt; const k = Math.max(0, o.life / o.max);
        m.compose(p.set(o.x, o.y, o.z), camera.quaternion, s.set(o.size, o.size, o.size)); pool.mesh.setMatrixAt(i, m); pool.a.setXYZW(i, o.r, o.gr, o.b, o.a * k);
      });
      if (alive) { pool.mesh.instanceMatrix.needsUpdate = true; pool.a.needsUpdate = true; }
    }
    const axis = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0), q2 = new THREE.Quaternion();
    for (const d of this.debris) {
      d.life -= dt; const floor = L.slabHeight(d.x, d.z) + (d.post.mass > 80 ? .12 : .16); d.vy -= 13 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.tilt += d.vt * dt;
      if (d.y < floor) { d.y = floor; d.vy = Math.abs(d.vy) > 1.5 ? -d.vy * .3 : 0; d.vx *= .8; d.vz *= .8; d.vt *= .8; }
      if (d.post.mass > 80 && d.tilt > Math.PI / 2 - .02) { d.tilt = Math.PI / 2 - .02; d.vt = 0; }
      axis.set(Math.cos(d.dir), 0, -Math.sin(d.dir)); q.setFromAxisAngle(axis, d.tilt).multiply(q2.setFromAxisAngle(y, d.ry)); m.compose(p.set(d.x, d.y, d.z), q, s.set(d.post.s, d.post.s, d.post.s)); d.post.mesh.setMatrixAt(d.post.index, m); d.post.mesh.instanceMatrix.needsUpdate = true;
    }
    this.debris = this.debris.filter(d => d.life > 0);
  }
}
