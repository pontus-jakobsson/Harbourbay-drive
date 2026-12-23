// Time of day and weather: shared shader values, and the sun, sky, haze and rain that follow them.
import * as THREE from 'three';
import { uniform, texture, positionWorld, positionGeometry, cameraPosition, vec2, vec3, vec4, float, mix, smoothstep, exp, pow, max, dot, fract, floor, sin, fog, time, instanceIndex, hash, normalize, cross, step, uv } from 'three/tsl';
import { SkyMesh } from '../lib/SkyMesh.js';
import { clamp, lerp, smooth, damp } from './util.js';
import { LIGHTMAP_SIZE } from './layout.js';

export const night = uniform(0), day = uniform(1), wet = uniform(0), rain = uniform(0);
const lightCanvas = document.createElement('canvas'); lightCanvas.width = lightCanvas.height = 2048;
const lightTex = new THREE.CanvasTexture(lightCanvas); lightTex.colorSpace = THREE.SRGBColorSpace; lightTex.flipY = false;

// Street lamps and shop windows are drawn into one city-wide light map, so hundreds of lamps cost one texture read.
export function paintLights(lamps, glows) {
  const x = lightCanvas.getContext('2d'), k = 2048 / LIGHTMAP_SIZE; x.fillStyle = '#000'; x.fillRect(0, 0, 2048, 2048); x.globalCompositeOperation = 'lighter';
  for (const [px, pz, r = 19] of lamps) { const u = 1024 + px * k, v = 1024 + pz * k, g = x.createRadialGradient(u, v, 0, u, v, r * k); g.addColorStop(0, 'rgba(255,196,128,.95)'); g.addColorStop(.35, 'rgba(226,150,84,.5)'); g.addColorStop(1, 'rgba(120,60,20,0)'); x.fillStyle = g; x.fillRect(u - r * k, v - r * k, 2 * r * k, 2 * r * k); }
  const soft = document.createElement('canvas'); soft.width = soft.height = 512; const q = soft.getContext('2d'), m = k / 4; q.fillStyle = 'rgb(105,70,40)'; // drawn small, so scaling up softens it
  for (const [x0, x1, z0, z1] of glows) q.fillRect(256 + (x0 - 3) * m, 256 + (z0 - 3) * m, (x1 - x0 + 6) * m, (z1 - z0 + 6) * m); x.drawImage(soft, 0, 0, 2048, 2048);
  x.globalCompositeOperation = 'source-over'; lightTex.needsUpdate = true;
}
export const lampLight = albedo => albedo.mul(texture(lightTex, positionWorld.xz.div(LIGHTMAP_SIZE).add(.5)).rgb).mul(exp(positionWorld.y.max(0).mul(-.16))).mul(night.mul(3.4));

export class Environment {
  constructor(scene, renderer, noise) {
    this.scene = scene; this.renderer = renderer; this.hour = 15.5; this.rainGoal = 0; this.rainNow = 0; this.stale = 0; this.flow = false;
    const sky = this.sky = new SkyMesh(); sky.scale.setScalar(9000); sky.mieCoefficient.value = .0035; sky.mieDirectionalG.value = .84; sky.cloudElevation.value = .5; sky.frustumCulled = false;
    const sunU = this.sunU = uniform(new THREE.Vector3(0, 1, 0)), moonU = this.moonU = uniform(new THREE.Vector3(0, -1, 0)), dir = normalize(positionWorld.sub(cameraPosition)), up = dir.y.max(.02), plane = dir.xz.div(up);
    const cloud = texture(noise, plane.mul(.05).add(time.mul(.004))).r.mul(.62).add(texture(noise, plane.mul(.13).sub(time.mul(.006))).g.mul(.38));
    const storm = mix(vec3(.17, .19, .22), vec3(.52, .55, .59), smoothstep(.34, .68, cloud)).mul(mix(float(1.15), float(.8), smoothstep(0, .5, dir.y)));
    const stormy = mix(vec3(.62, .66, .7), storm, smoothstep(.015, .16, dir.y)).mul(day.mul(.62).add(.022));
    const cell = dir.mul(150).add(200), star = step(.9972, hash(floor(cell).dot(vec3(1, 401, 160801)))).mul(smoothstep(.45, .1, fract(cell).sub(.5).length())).mul(smoothstep(.02, .3, dir.y));
    const moon = smoothstep(.99955, .99972, dot(dir, moonU)).mul(3).add(pow(max(dot(dir, moonU), 0), 220).mul(.12));
    const dark = vec3(.012, .02, .042).add(vec3(.05, .03, .016).mul(exp(up.mul(-7)))).add(star.mul(vec3(1.1, 1.15, 1.3))).add(moon.mul(vec3(.9, .95, 1)));
    sky.material.colorNode = vec4(mix(sky.material.colorNode.rgb.add(dark.mul(night)), stormy, rain), 1); scene.add(sky);
    const base = this.fogBase = uniform(new THREE.Color()), warm = this.fogWarm = uniform(new THREE.Color()), thick = this.fogThick = uniform(.0002);
    { const v = positionWorld.sub(cameraPosition), d = v.length(), s = pow(max(dot(v.div(d), sunU), 0), 6); scene.fogNode = fog(mix(base, warm, s.mul(.7)), float(1).sub(exp(d.mul(thick).negate())).mul(.96)); }
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 6); sun.castShadow = true; Object.assign(sun.shadow.camera, { near: 1, far: 1100 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.00012; sun.shadow.normalBias = .06; sun.shadow.radius = 1.6;
    this.fill = new THREE.HemisphereLight(0xffffff, 0x8f7658, .8); scene.add(sun, sun.target, this.fill);
    this.pmrem = new THREE.PMREMGenerator(renderer); this.dome = new THREE.Scene(); const k = sky.clone(); k.material = sky.material; k.position.set(0, 0, 0); this.dome.add(k);
    this.floor = new THREE.MeshBasicNodeMaterial(); const g = new THREE.Mesh(new THREE.CircleGeometry(4000, 32).rotateX(-Math.PI / 2), this.floor); g.position.y = -12; this.dome.add(g);
    // Rain: streaks that wrap around the camera, stretched along their motion relative to it.
    const wind = this.wind = uniform(new THREE.Vector3(1.5, -13, .8)), box = float(26), id = instanceIndex.toFloat(), seed = vec3(hash(id), hash(id.add(9000)), hash(id.add(18000))).mul(box);
    this.fall = uniform(new THREE.Vector3()); const centre = fract(seed.add(this.fall).sub(cameraPosition).div(box)).mul(box).sub(box.mul(.5)), along = normalize(wind), side = normalize(cross(along, normalize(centre)));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    m.positionNode = cameraPosition.add(centre).add(along.mul(positionGeometry.y.mul(wind.length().mul(.045)))).add(side.mul(positionGeometry.x.mul(.007)));
    m.colorNode = vec3(.62, .68, .75).mul(day.mul(.75).add(.12)); m.opacityNode = rain.mul(.34).mul(smoothstep(.6, 2, centre.length())).mul(smoothstep(13, 8, centre.length()));
    const streaks = this.streaks = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); streaks.count = 5200; streaks.frustumCulled = false; streaks.renderOrder = 9; streaks.visible = false; scene.add(streaks);
  }
  setTime(h) { this.hour = ((h % 24) + 24) % 24; this.stale = 1; }
  setRain(on) { this.rainGoal = on ? 1 : 0; }
  // Moves everything to the current hour and weather. Returns true when reflections need refreshing.
  update(dt, camera, camVel) {
    if (this.flow) { this.hour = (this.hour + dt / 40) % 24; this.stale = Math.max(this.stale, .02); }
    if (this.rainNow !== this.rainGoal) { const d = this.rainGoal - this.rainNow; this.rainNow += Math.sign(d) * Math.min(Math.abs(d), dt / 3.5); this.stale = 1; }
    const a = (this.hour - 6) / 12 * Math.PI, s = this.sunDir = new THREE.Vector3(Math.cos(a), Math.sin(a) * .85, .28 + Math.sin(a) * .5).normalize(), r = this.rainNow;
    if (this.stale || !this.ready) {
      const up = s.y, light = smooth(-.1, .22, up), low = 1 - smooth(.03, .5, up), n = 1 - smooth(-.13, .09, up); day.value = light; rain.value = r; wet.value = r; night.value = Math.max(n, r * .55 * (1 - light * .45));
      this.sunU.value.copy(s); this.moonU.value.set(-s.x, Math.max(.35, -s.y), -s.z * .7).normalize(); const sky = this.sky; sky.sunPosition.value.copy(s); sky.rayleigh.value = lerp(1.0, 2.1, low); sky.turbidity.value = lerp(3.2, 6, low); sky.cloudCoverage.value = .42; sky.cloudDensity.value = .45;
      const isMoon = up < -.03, dir = isMoon ? this.moonU.value : s; this.sun.position.copy(dir).multiplyScalar(300);
      this.sun.color.setRGB(1, isMoon ? .85 : lerp(.95, .52, low ** 1.6), isMoon ? .95 : lerp(.87, .2, low ** 1.6)); if (isMoon) this.sun.color.setRGB(.55, .7, 1);
      this.sun.intensity = isMoon ? .6 * smooth(-.03, -.2, up) * (1 - r) : 7 * smooth(-.02, .24, up) * (1 - r * .95);
      this.fill.color.setRGB(...(isMoon ? [.35, .45, .75] : [1, lerp(.95, .8, low), lerp(.88, .7, low)])); this.fill.intensity = lerp(.55, lerp(.85, .75, r), light);
      const mixTo = (c, x, y, t) => c.setRGB(...x.map((v, i) => lerp(v, y[i], t))), d0 = [.009, .013, .024], day0 = [lerp(.40, .52, low), lerp(.50, .43, low), lerp(.64, .43, low)], w = this.fogBase.value; mixTo(w, d0, day0, light); const g = [.30 * light + .014, .325 * light + .016, .355 * light + .02]; w.setRGB(lerp(w.r, g[0], r), lerp(w.g, g[1], r), lerp(w.b, g[2], r));
      this.fogWarm.value.setRGB(1.0 * light, lerp(.82, .50, low) * light, lerp(.64, .24, low) * light).lerp(w, Math.max(r, 1 - light)); this.fogThick.value = lerp(.00017, .0011, r);
      this.renderer.toneMappingExposure = lerp(lerp(1.0, .6, light), .74, r * light); this.floor.color.setRGB(.045, .04, .036).multiplyScalar(light * (1 - r * .6) + .05); this.scene.environmentIntensity = lerp(.7, .55, light);
      this.stale = Math.max(0, this.stale - 1); this.ready = true; this.dirty = true;
    }
    this.streaks.visible = r > .02;
    if (r > .02) { const v = this.wind.value.set(1.5, -13, .8); this.fall.value.addScaledVector(v, dt); for (const k of ['x', 'y', 'z']) this.fall.value[k] %= 26; v.sub(camVel); }
  }
  bake() { // light and reflections from the sky
    const sky = this.sky, keep = [sky.showSunDisc.value, sky.rayleigh.value, sky.cloudCoverage.value]; sky.showSunDisc.value = 0; sky.rayleigh.value = keep[1] * .45; sky.cloudCoverage.value = .6;
    this.target = this.pmrem.fromScene(this.dome, 0, .1, 12000, { renderTarget: this.target || null }); this.scene.environment = this.target.texture; [sky.showSunDisc.value, sky.rayleigh.value, sky.cloudCoverage.value] = keep; this.dirty = false;
  }
  label() { const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60 / 5) * 5; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
}
