import * as THREE from 'three';
import { pass, uniform, texture, uv, vec2, vec3, vec4, float, Fn, Loop, smoothstep, mix, interleavedGradientNoise, screenCoordinate, positionGeometry, output } from 'three/tsl';
import { bloom } from './../lib/BloomNode.js';
import { CSMShadowNode } from './../lib/CSMShadowNode.js';
import { clamp, damp, lerp, smooth, wrapAngle, Geo } from './util.js';
import * as L from './layout.js';
import { buildWorld } from './world.js';
import { noiseTexture } from './textures.js';
import { Environment, night, wet } from './env.js';
import { buildBody, buildWheel, caliper, carMaterial, SPECS } from './vehicle.js';
import { PlayerCar, boxHit, postHit, railHit, resolve } from './physics.js';
import { Traffic } from './traffic.js';
import { Effects } from './effects.js';
import { Sound } from './audio.js';
import { Hud } from './hud.js';

const $ = id => document.getElementById(id), store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
const pause = () => new Promise(r => setTimeout(r, 0)), stage = async (t, k) => { $('load').textContent = t; $('bar').style.width = k + '%'; await pause(); await pause(); };
const saved = window.claude?.hot?.data;

async function boot() {
  const TEST = window.__TEST;
  await stage('Starting graphics', 6);
  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance' });
  await renderer.init();
  const webgpu = !!renderer.backend.isWebGPUBackend; $('backend').textContent = webgpu ? 'WebGPU' : 'WebGL (this browser has no WebGPU)';
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  $('view').append(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(88, 1, .25, 14000);

  await stage('Painting the city', 18);
  const noise = noiseTexture(), env = new Environment(scene, renderer, noise), world = buildWorld(scene, noise), sun = env.sun;
  const csm = new CSMShadowNode(sun, { cascades: 3, maxFar: 300, mode: 'custom', lightMargin: 320, customSplitsCallback: (n, near, far, out) => out.push(.07, .28, 1) }); sun.shadow.shadowNode = csm;
  if (saved?.hour !== undefined) { env.setTime(saved.hour); env.rainGoal = env.rainNow = saved.rain ? 1 : 0; }

  await stage('Building the cars', 50);
  const traffic = new Traffic(scene, world.parking), fx = new Effects(scene), sound = new Sound(), hud = new Hud(), car = new PlayerCar();
  const rig = new THREE.Group(), body = new THREE.Group(); rig.add(body); scene.add(rig);
  const tint = uniform(new THREE.Color(0xb3150f)), brakeGlow = uniform(0), paint = carMaterial(tint, brakeGlow, { physical: true });
  const shell = new THREE.Mesh(buildBody('coupe', 1.7).geo.build(), paint); shell.castShadow = shell.receiveShadow = true; body.add(shell);
  const wheels = [], wheelGeo = buildWheel(SPECS.coupe.wheel, SPECS.coupe.tyre, true).build();
  for (const [k, z] of [[0, SPECS.coupe.axles[1]], [1, SPECS.coupe.axles[0]]]) for (const s of [1, -1]) {
    const hub = new THREE.Group(), spin = new THREE.Mesh(wheelGeo, world.props), cal = new THREE.Mesh(caliper(), world.props); spin.castShadow = true; spin.receiveShadow = true;
    hub.position.set(s * .835, SPECS.coupe.wheel, z); if (s < 0) { spin.rotation.order = 'YXZ'; spin.rotation.y = Math.PI; cal.rotation.y = Math.PI; } hub.add(spin, cal); rig.add(hub); wheels.push({ hub, spin, k, s, z });
  }
  { // soft contact shadow under the car
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, color: 0x000000 }), d = uv().sub(.5).mul(2).abs(); m.opacityNode = smoothstep(1, .35, d.x).mul(smoothstep(1, .6, d.y)).mul(.72);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 5.1).rotateX(-Math.PI / 2), m); q.position.y = .03; q.renderOrder = 3; rig.add(q); rig.userData.blob = q;
  }
  const flameMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); { const k = positionGeometry.y.add(.5); flameMat.colorNode = mix(vec3(1.2, 2.2, 7), vec3(7, 2.4, .7), k); flameMat.opacityNode = float(1).sub(k).mul(.8); }
  const flames = [-.45, .45].map(x => { const f = new THREE.Mesh(new THREE.ConeGeometry(.075, 1, 12, 1, true).rotateX(Math.PI), flameMat); const h = new THREE.Group(); f.position.y = .5; h.add(f); h.position.set(x, .4, -2.3); h.rotation.x = -Math.PI / 2; body.add(h); return h; });

  const beam = new THREE.SpotLight(0xfff0d8, 0, 85, .62, .85, 1.4); beam.position.set(0, .8, 1.9); beam.target.position.set(0, -.9, 22); body.add(beam, beam.target);

  // ---- Sprint checkpoints ----
  const gate = new THREE.Group(); {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); m.colorNode = vec3(3.2, .75, .35); m.opacityNode = float(1).sub(uv().y).pow(2).mul(.55);
    gate.add(new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 11, 40, 1, true).translate(0, 5.5, 0), m)); gate.visible = false; scene.add(gate);
  }
  const route = [[6, 6], [6, 9], [9, 9], [9, 6], [11, 6], [11, 2], [6, 2], [6, 5], [2, 5], [2, 9], [6, 9], [6, 6]].map(([i, j]) => ({ x: L.X[i], z: L.Z[j] }));
  let sprint = null; let best = store.get('harbour-run-best');
  const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  const endSprint = () => { sprint = null; gate.visible = false; $('sprint').hidden = true; };
  const startSprint = () => { if (sprint) { endSprint(); hud.pop('Sprint cancelled'); return; } car.place(-5.25, -232, 0); snap = true; sprint = { at: 0, time: 0, wait: 3 }; $('sprint').hidden = false; score = 0; };

  // ---- Image: scene, glow, speed blur, grade ----
  await stage('Setting the light', 68);
  const post = new THREE.RenderPipeline(renderer), scenePass = pass(scene, camera, { samples: 4 }), beauty = scenePass.getTextureNode(), blur = uniform(0), focus = uniform(new THREE.Vector2(.5, .55)), boostU = uniform(0);
  const streak = Fn(() => {
    const p = uv(), d = p.sub(focus), away = smoothstep(.13, .62, d.mul(vec2(1.25, 1)).length()), n = interleavedGradientNoise(screenCoordinate), sum = vec3(0).toVar(), step = d.mul(blur.mul(away)).div(12);
    Loop(12, ({ i }) => { sum.addAssign(beauty.sample(p.sub(step.mul(float(i).add(n)))).rgb); });
    return vec4(sum.div(12), 1);
  })();
  const glow = bloom(beauty.min(9), .17, .55, 1.25), vig = smoothstep(1.05, .35, uv().sub(.5).length()).mul(.3).add(.7);
  const grade = streak.rgb.add(glow.rgb).mul(vig).mul(mix(vec3(1.03, 1, .95), vec3(1, 1, 1.03), boostU)), luma = grade.dot(vec3(.2126, .7152, .0722));
  post.outputNode = vec4(mix(vec3(luma), grade, mix(float(1.16), float(1.04), wet)).max(0).pow(1.07), 1);

  // A street reflection for the car, refreshed when the light has changed and settled.
  const pmrem = new THREE.PMREMGenerator(renderer); let street = null, skyAge = 9, streetAge = 0, streetStale = true;
  const bakeStreet = () => {
    const w = world.wetRoad.visible, st = env.streaks.visible, at = new THREE.Vector3(L.X[7], 1.5, 40); rig.visible = world.wetRoad.visible = env.streaks.visible = false; world.dryRoad.visible = true; fx.smoke.mesh.visible = traffic.beams.visible = false; const near = world.chunks.map(c => c.holder.visible); world.cull(at.x, at.z, 1); for (const c of world.chunks) c.holder.visible = false;
    street = pmrem.fromScene(scene, 0, .3, 14000, { size: 256, position: at, renderTarget: street }); paint.envMap = street.texture; paint.envMapIntensity = 1; world.chunks.forEach((c, i) => { c.holder.visible = near[i]; }); fx.smoke.mesh.visible = rig.visible = true; world.wetRoad.visible = w; world.dryRoad.visible = !w; env.streaks.visible = st; streetStale = false; streetAge = 0;
  };
  const light = (dt, camVel) => { env.update(dt, camera, camVel); skyAge += dt; streetAge += dt; if (env.dirty && skyAge > (env.flow ? .4 : .12)) { env.bake(); skyAge = 0; streetStale = true; if (!env.flow) streetAge = 0; } if (streetStale && street && streetAge > (env.flow ? 9 : .5)) bakeStreet(); const w = env.rainNow > .02 && scale > .7; world.wetRoad.visible = w; world.dryRoad.visible = !w; beam.intensity = night.value * 1500; car.wet = env.rainNow; if (!sliding) $('hour').value = env.hour; const t = env.label(); if (t !== shown) { shown = t; $('clocktext').textContent = t; } };
  let sliding = false, shown = '';

  let scale = 1, quality = TEST ? 1 : Math.min(devicePixelRatio, 1.5);
  world.sky = env.sky; const resize = () => { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(quality * (TEST?.ratio || 1)); renderer.setSize(w, h); camera.aspect = w / h; const f = camera.fov; camera.fov = 90; camera.updateProjectionMatrix(); if (csm.camera) csm.updateFrustums(); camera.fov = f; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize();

  // ---- Input ----
  const keys = new Set(), touch = new Set(); let mode = 'menu', view = 0, snap = true, padWas = [];
  const map = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hand', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyB: 'back', KeyQ: 'down', KeyE: 'up' };
  const start = () => { if (mode === 'drive') return; mode = 'drive'; document.body.dataset.mode = mode; sound.start(); $('go').blur(); window.focus(); clockLast = performance.now(); };
  const halt = () => { if (mode !== 'drive') return; mode = 'pause'; document.body.dataset.mode = mode; $('go').textContent = 'Keep driving'; keys.clear(); touch.clear(); };
  const press = code => {
    if (code === 'KeyG') toggleFree(); else if (code === 'KeyT') panel(); else if (code === 'KeyV') weather(!env.rainGoal); else if (code === 'KeyC' && !free) { view = (view + 1) % 3; snap = true; } else if (code === 'KeyR' && !free) reset(); else if (code === 'KeyM') hud.pop(sound.toggle() ? 'Sound on' : 'Sound off'); else if (code === 'KeyH') sound.horn();
    else if (code === 'KeyF' && !free) startSprint(); else if (code === 'KeyP' || code === 'Escape') halt();
  };
  addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey || e.altKey || e.target.type === 'range') return; if (mode !== 'drive') { if (e.code === 'Enter' && !e.target.closest?.('button')) start(); return; } if (map[e.code]) { keys.add(map[e.code]); e.preventDefault(); } else if (!e.repeat) press(e.code); });
  addEventListener('keyup', e => map[e.code] && keys.delete(map[e.code])); addEventListener('blur', halt); document.addEventListener('visibilitychange', () => document.hidden && halt());
  $('go').addEventListener('click', start); $('pause').addEventListener('click', halt);
  for (const b of document.querySelectorAll('[data-touch]')) { const k = b.dataset.touch; b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); touch.add(k); }); for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => touch.delete(k)); }
  for (const b of document.querySelectorAll('[data-paint]')) b.addEventListener('click', () => { tint.value.set(b.dataset.paint); store.set('harbour-run-paint', b.dataset.paint); for (const q of document.querySelectorAll('[data-paint]')) q.setAttribute('aria-pressed', q === b); });
  { const p = store.get('harbour-run-paint'), b = [...document.querySelectorAll('[data-paint]')].find(q => q.dataset.paint === p) || document.querySelector('[data-paint]'); b.click(); }
  // ---- World panel: time of day and weather ----
  const panel = open => { const w = $('world'); w.hidden = open === undefined ? !w.hidden : !open; $('worldbtn').setAttribute('aria-expanded', !w.hidden); };
  const weather = on => { env.setRain(on); $('dry').setAttribute('aria-pressed', !on); $('rainy').setAttribute('aria-pressed', !!on); };
  $('hour').addEventListener('input', e => { sliding = true; env.setTime(+e.target.value); }); $('hour').addEventListener('change', e => { sliding = false; e.target.blur(); });
  $('dry').addEventListener('click', e => { weather(false); e.currentTarget.blur(); }); $('rainy').addEventListener('click', e => { weather(true); e.currentTarget.blur(); }); $('worldbtn').addEventListener('click', e => { panel(); e.currentTarget.blur(); });
  $('flow').addEventListener('click', e => { env.flow = !env.flow; e.currentTarget.setAttribute('aria-pressed', env.flow); e.currentTarget.blur(); }); weather(env.rainGoal === 1);
  for (const b of document.querySelectorAll('[data-hour]')) b.addEventListener('click', () => { env.setTime(+b.dataset.hour); b.blur(); });

  // ---- God mode: the car brakes to a stop and the camera flies on its own ----
  let free = null; const vel = new THREE.Vector3();
  const toggleFree = () => {
    if (mode !== 'drive') return; if (sprint) endSprint();
    if (free) { free = null; snap = true; camera.near = .25; } else { const d = camera.getWorldDirection(new THREE.Vector3()); free = { yaw: Math.atan2(d.x, d.z), pitch: Math.asin(d.y), pace: 22 }; vel.set(0, 0, 0); blur.value = 0; }
    document.body.dataset.free = free ? 'on' : 'off'; $('god').setAttribute('aria-pressed', !!free);
  };
  $('god').addEventListener('click', e => { toggleFree(); e.currentTarget.blur(); });
  { const v = renderer.domElement; let drag = null; v.addEventListener('pointerdown', e => { if (free) { drag = [e.clientX, e.clientY]; v.setPointerCapture(e.pointerId); } }); v.addEventListener('pointermove', e => { if (!drag || !free) return; free.yaw -= (e.clientX - drag[0]) * .0032; free.pitch = clamp(free.pitch - (e.clientY - drag[1]) * .0032, -1.5, 1.5); drag = [e.clientX, e.clientY]; }); for (const t of ['pointerup', 'pointercancel']) v.addEventListener(t, () => { drag = null; });
    v.addEventListener('wheel', e => { if (free) free.pace = clamp(free.pace * Math.exp(-e.deltaY * .0012), 3, 260); }, { passive: true }); }
  const fly = dt => {
    const on = k => keys.has(k) || touch.has(k) ? 1 : 0, cp = Math.cos(free.pitch), f = new THREE.Vector3(Math.sin(free.yaw) * cp, Math.sin(free.pitch), Math.cos(free.yaw) * cp), side = new THREE.Vector3(-Math.cos(free.yaw), 0, Math.sin(free.yaw)), want = new THREE.Vector3().addScaledVector(f, on('gas') - on('brake')).addScaledVector(side, on('right') - on('left')); want.y += on('up') + on('hand') - on('down');
    if (want.lengthSq() > 1) want.normalize(); want.multiplyScalar(free.pace * (on('nitro') ? 4 : 1)); vel.lerp(want, 1 - Math.exp(-dt * 5)); const p = camera.position.addScaledVector(vel, dt), far = Math.hypot(p.x, p.z); if (far > 4200) { p.x *= 4200 / far; p.z *= 4200 / far; }
    p.y = clamp(p.y, .4, 1800); camera.near = clamp(p.y * .03, .25, 6); camera.up.set(0, 1, 0); camera.fov = damp(camera.fov, 60, 5, dt); camera.lookAt(look.copy(p).add(f)); camera.updateProjectionMatrix();
  };

  const input = { steer: 0, gas: 0, brake: 0, hand: false, nitro: false };
  const read = () => {
    if (free) { const roll = Math.abs(car.forward) > .25; Object.assign(input, { steer: 0, gas: 0, brake: car.forward > .25 ? 1 : 0, hand: roll || car.speed > .05, nitro: false, back: false }); return; }
    const on = k => keys.has(k) || touch.has(k) ? 1 : 0; input.steer = on('left') - on('right'); input.gas = on('gas'); input.brake = on('brake'); input.hand = !!on('hand'); input.nitro = !!on('nitro'); input.back = !!on('back');
    let p = null; try { p = navigator.getGamepads?.().find?.(g => g?.mapping === 'standard') || null; } catch { /* not allowed here */ } if (!p) return;
    const s = -p.axes[0]; if (Math.abs(s) > .12) input.steer = Math.sign(s) * ((Math.abs(s) - .12) / .88) ** 1.4; input.gas = Math.max(input.gas, p.buttons[7].value); input.brake = Math.max(input.brake, p.buttons[6].value); input.hand ||= p.buttons[0].pressed || p.buttons[5].pressed; input.nitro ||= p.buttons[1].pressed || p.buttons[2].pressed;
    const now = p.buttons.map(b => b.pressed); if (now[3] && !padWas[3]) press('KeyC'); if (now[9] && !padWas[9]) mode === 'drive' ? halt() : start(); padWas = now;
  };
  function reset() { // nearest lane, facing along the road
    if (Math.abs(L.ringDistance(car.x, car.z)) < 40 || Math.max(Math.abs(car.x), Math.abs(car.z)) > 860) { let b = 0, bd = 1e9; for (let s = 0; s < L.RING_LENGTH; s += 10) { const p = L.ringPoint(s), d = Math.hypot(p.x - car.x, p.z - car.z); if (d < bd) { bd = d; b = s; } } const p = L.ringPoint(b), h = Math.cos(car.h - p.h) >= 0 ? p.h : p.h + Math.PI, k = -7; car.place(p.x + Math.cos(h) * k, p.z - Math.sin(h) * k, h); }
    else { const n = (a, v) => a.reduce((p, q) => Math.abs(q - v) < Math.abs(p - v) ? q : p), i = n(L.X, car.x), j = n(L.Z, car.z); if (Math.abs(i - car.x) < Math.abs(j - car.z)) { const up = Math.cos(car.h) > 0; car.place(i + (up ? -5.25 : 5.25), car.z, up ? 0 : Math.PI); } else { const r = Math.sin(car.h) > 0; car.place(car.x, j + (r ? 5.25 : -5.25), r ? Math.PI / 2 : -Math.PI / 2); } }
    for (const o of traffic.cars) if (o.mode !== 'parked' && Math.hypot(o.x - car.x, o.z - car.z) < 12) traffic.spawn(o, car.x, car.z, 150, 500); snap = true;
  }

  // ---- One physics step ----
  let score = 0, shake = 0, driftScore = 0, driftTime = 0, lastCrash = 9, passed = new Map(), airBest = 0;
  const award = (text, n) => { n = Math.round(n); score += n; car.nitro = Math.min(1, car.nitro + n / 1600); hud.pop(text, n); hud.score(score); };
  const onHit = (v, hit) => { if (v < 1.2) return; sound.crash(v); shake = Math.max(shake, clamp(v / 20, .08, 1)); if (v > 4) fx.sparks(hit.px, car.y + .3, hit.pz, car.vx, car.vz, Math.min(26, v * 1.4 | 0)); if (v > 7) { lastCrash = 0; if (driftScore > 60) hud.pop('Drift lost'); driftScore = 0; } };
  function step(dt) {
    if (sprint?.wait > 0) { car.step(dt, { steer: 0, gas: 0, brake: 0, hand: true, nitro: false }); return; }
    car.step(dt, input);
    L.near(car.x, car.z, 4, o => {
      if (o.gone || car.y > (o.top ?? 4) - .5) return;
      if (o.r) {
        const hit = postHit(car, o); if (!hit) return;
        if (o.mass < 1e5 && car.speed > 3.5) { o.gone = true; const k = o.mass / (o.mass + car.mass); fx.knock(o, car.vx, car.vz, Math.random() * 3); if (o.type === 'signal') world.hideSignal(o); onHit(Math.min(car.speed * (.12 + k * 3), 16), hit); car.vx *= 1 - k * 1.3; car.vz *= 1 - k * 1.3; }
        else onHit(resolve(car, null, hit), hit);
      } else { if (o.ramp && (L.rampHeight(car.x, car.z) > .2)) return; const hit = boxHit(car, o); if (hit) onHit(resolve(car, null, hit), hit); }
    });
    const r = railHit(car); if (r) onHit(resolve(car, null, r, .12, .12), r);
    if (car.y < 1.3) for (const o of traffic.cars) if (Math.abs(o.x - car.x) < 6 && Math.abs(o.z - car.z) < 6) { const hit = boxHit(car, o); if (hit) { const v = resolve(car, o, hit); if (v > .4) { traffic.loosen(o); if (v > 3) traffic.time += 0; } onHit(v, hit); passed.set(o, 3); } }
  }
  function style(dt) {
    lastCrash += dt; if (car.landed > .5) { award(car.landed > 1 ? 'Huge jump' : 'Jump', car.landed * 260); shake = Math.max(shake, .35); sound.crash(5); } else if (car.landed) shake = Math.max(shake, .15); car.landed = 0;
    if (car.grounded && car.slip > .22 && car.speed > 11 && car.forward > 4) { driftScore += dt * car.speed * 9; driftTime = .6; } else if (driftScore) { driftTime -= dt; if (driftTime <= 0) { if (driftScore > 60) award('Drift', driftScore); driftScore = 0; } }
    for (const [o, t] of passed) t - dt <= 0 ? passed.delete(o) : passed.set(o, t - dt);
    if (car.speed > 18) for (const o of traffic.cars) { if (o.mode !== 'lane' || passed.has(o)) continue; const dx = o.x - car.x, dz = o.z - car.z; if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue; const a = dx * car.s + dz * car.c, b = Math.abs(dx * car.c - dz * car.s) - car.hx - o.hx; if (Math.abs(a) < 2 && b < 1.25 && b > 0 && Math.hypot(car.vx - o.vx, car.vz - o.vz) > 13) { passed.set(o, 4); if (lastCrash > .8) { award('Near miss', 60 + car.speed * 2); sound.burst(900, .22, .3, 'bandpass'); } } }
    if (sprint) {
      if (sprint.wait > 0) { const n = Math.ceil(sprint.wait); sprint.wait -= dt; if (n !== sprint.shown) { sprint.shown = n; hud.pop(String(n)); sound.tone(440, .15); } if (sprint.wait <= 0) { hud.pop('Go'); sound.tone(880, .4); } }
      else sprint.time += dt;
      const g = route[sprint.at]; gate.position.set(g.x, 0, g.z); gate.visible = true; $('time').textContent = clock(sprint.time); $('gates').textContent = `${sprint.at} / ${route.length}` + (best ? `, best ${clock(best)}` : '');
      if (Math.hypot(g.x - car.x, g.z - car.z) < 11) { sprint.at++; sound.chime(); car.nitro = Math.min(1, car.nitro + .3); if (sprint.at === route.length) { const t = sprint.time, record = !best || t < best; if (record) store.set('harbour-run-best', best = t); hud.pop(`${record ? 'New best' : 'Finished'} ${clock(t)}`); endSprint(); } }
    }
  }

  // ---- Camera ----
  const cam = { yaw: car.h, x: 0, y: 2, z: 0, dist: 5.6, fov: 66, bob: 0 }, look = new THREE.Vector3();
  function moveCamera(dt, t) {
    const v = car.speed, k = clamp(v / 68, 0, 1);
    if (mode === 'menu') { const a = car.h + 2.55 + Math.sin(t * .1) * .5; camera.fov = 46; camera.position.set(car.x + Math.sin(a) * 6.4 * -1, 1.15, car.z + Math.cos(a) * 6.4 * -1); const side = innerWidth > 800 ? 1.25 : 0, q = Math.atan2(car.x - camera.position.x, car.z - camera.position.z); look.set(car.x + Math.cos(q) * side, .85, car.z - Math.sin(q) * side); camera.lookAt(look); camera.updateProjectionMatrix(); snap = true; return; }
    const travel = v > 4 && car.forward > 0 ? Math.atan2(car.vx, car.vz) : car.h, aim = car.h + clamp(wrapAngle(travel - car.h), -.7, .7) * .55; if (snap) cam.yaw = aim;
    cam.yaw += wrapAngle(aim - cam.yaw) * (1 - Math.exp(-dt * lerp(4, 7.5, k)));
    const goalFov = 60 + 30 * k ** .8 + (car.boosting ? 7 : 0); cam.fov = snap ? goalFov : damp(cam.fov, goalFov, 3.5, dt);
    shake = damp(shake, 0, 5, dt); const j = shake * .32 + k * k * .018 + (car.boosting ? .016 : 0) + (car.grass && car.grounded ? .012 * Math.min(1, v / 15) : 0), n = f => Math.sin(t * f) * .6 + Math.sin(t * f * 1.73 + 2) * .4, jx = n(41) * j, jy = n(53) * j;
    if (view === 2) { const f = .32, y = car.y + 1.12, h = input.back ? car.h + Math.PI : car.h; camera.position.set(car.x + car.s * f + jx * .5, y + jy * .5, car.z + car.c * f); look.set(camera.position.x + Math.sin(h) * 10, y - .35 - car.pitch * 8, camera.position.z + Math.cos(h) * 10); body.visible = true; }
    else {
      const far = view === 1, yaw = input.back ? car.h + Math.PI : cam.yaw, want = (far ? 8.6 : 5.7) - clamp(car.ax * .05, -.4, .35) + k * .5, s = Math.sin(yaw), c = Math.cos(yaw), free = L.rayBlocked(car.x, car.z, -s, -c, want + .5) - .5; cam.dist = snap || free < cam.dist ? Math.max(2.2, Math.min(want, free)) : damp(cam.dist, Math.min(want, free), 4, dt);
      const hy = car.y + (far ? 3.1 : 1.85) - k * .35; cam.y = snap ? hy : damp(cam.y, hy, 9, dt);
      camera.position.set(car.x - s * cam.dist + c * jx, cam.y + jy, car.z - c * cam.dist - s * jx); look.set(car.x + s * 5, car.y + 1.0 - k * .1, car.z + c * 5);
    }
    camera.fov = cam.fov; camera.up.set(0, 1, 0); camera.lookAt(look); camera.rotateZ(clamp(-car.w * v * .00055, -.035, .035)); camera.updateProjectionMatrix(); snap = false;
  }

  function pose(dt) {
    rig.position.set(car.x, car.y, car.z); rig.rotation.set(0, car.h, 0); body.rotation.set(car.pitch, 0, car.roll, 'YXZ');
    if (!car.grounded) for (const w of wheels) w.hub.position.y = SPECS.coupe.wheel - .07 - Math.sin(car.pitch) * w.z; else for (const w of wheels) w.hub.position.y = SPECS.coupe.wheel - Math.sin(car.pitch) * w.z * .75;
    for (const w of wheels) { w.hub.rotation.y = w.k ? 0 : car.steer; w.spin.rotation.x = car.spin[w.k] * w.s; }
    brakeGlow.value = car.braking ? 1 : 0; const f = car.boosting ? .4 + Math.random() * .3 : 0; for (const h of flames) { h.visible = f > 0; h.scale.set(1, f, 1); }
    const g = L.slabHeight(car.x, car.z) + L.rampHeight(car.x, car.z); rig.userData.blob.position.y = .03 + g - car.y; rig.userData.blob.visible = car.y - g < 1.2; rig.userData.blob.rotation.x = car.grounded ? car.pitch : 0;
    for (const [i, s] of [[0, .8], [1, -.8]]) { const x = car.x + car.c * s - car.s * car.b, z = car.z - car.s * s - car.c * car.b, l = car.speed || 1, m = car.grounded ? Math.max(car.slide, car.wheelspin) : 0; fx.mark(i, x, Math.max(car.y - .01, 0), z, car.vx / l, car.vz / l, car.grass ? m * .5 + (car.speed > 5 ? .12 : 0) : (m > .15 ? m : 0) * (1 - env.rainNow * .8)); if (dt && env.rainNow > .3 && car.speed > 9 && !car.grass) { if (Math.random() < dt * car.speed * 1.6) fx.puff(x, car.y, z, car.vx * 2.4, car.vz * 2.4, false, .1 + car.speed * .002); } else if (dt && m > .35 && Math.random() < m * dt * 48) fx.puff(x, car.y, z, car.vx, car.vz, car.grass, .1 + m * .16); else if (dt && car.grass && car.speed > 8 && Math.random() < dt * 24) fx.puff(x, car.y, z, car.vx, car.vz, true, .16); }
  }

  const lastCam = new THREE.Vector3(), camVel = new THREE.Vector3(), hub = { x: 0, z: 0 }; let place = '', time = 0, acc = 0, clockLast = performance.now(), slow = 0, frames = 0, spent = 0;
  function advance(dt) {
    time += dt; read();
    if (mode === 'drive') { acc = Math.min(acc + dt, .1); while (acc >= 1 / 120) { step(1 / 120); acc -= 1 / 120; } style(dt); traffic.update(dt, car, hub); }
    else if (mode === 'menu') traffic.update(dt, car);
    hub.x = free ? camera.position.x : car.x; hub.z = free ? camera.position.z : car.z;
    world.updateSignals(traffic.time); pose(mode === 'drive' ? dt : 0); if (mode !== 'pause') { free ? fly(dt) : moveCamera(dt, time); fx.update(dt, camera); }
    if (dt) { camVel.subVectors(camera.position, lastCam).divideScalar(dt); if (camVel.length() > 300) camVel.set(0, 0, 0); } lastCam.copy(camera.position); light(dt, camVel); sound.weather(mode === 'drive' ? env.rainNow : 0, view === 2 && !free); sound.update(car, mode === 'drive');
    const k = clamp(car.speed / 68, 0, 1); blur.value = mode === 'drive' && !free ? damp(blur.value, k * k * .13 + (car.boosting ? .07 : 0), 6, dt) : 0; boostU.value = damp(boostU.value, car.boosting ? 1 : 0, 5, dt);
    env.sky.position.set(camera.position.x, 0, camera.position.z); const high = Math.max(0, camera.position.y - 12); world.cull(hub.x, hub.z, scale * (1 + high / 160)); traffic.clear = mode === 'menu'; traffic.draw(camera, 360 * scale + high * 3);
    const here = L.district(hub.x, hub.z); if (mode === 'drive' && here !== place) { place = here; hud.district(here); } if (mode === 'drive') hud.draw(car, traffic.cars, sprint && route[sprint.at]);
  }
  // Drops resolution, then view distance, when a computer cannot keep up.
  function tune(ms) { if (mode !== 'drive') return; frames++; spent += ms; if (frames < 90) return; const mean = spent / frames; frames = spent = 0; if (mean > 21) { slow++; if (slow === 2) scale = Math.min(scale, .69); if (quality > .62) { quality = Math.max(.6, quality * .84); resize(); } else if (scale > .55) scale *= .8; } else if (mean < 13 && slow && slow < 3 && quality < 1) { quality = Math.min(1, quality * 1.08); resize(); } }
  const frame = now => { const ms = Math.min(now - clockLast, 250); clockLast = now; advance(clamp(ms / 1000, 0, .1)); post.render(); tune(ms); };

  await stage('Warming up', 82);
  if (saved?.car) Object.assign(car, saved.car), car.turn();
  env.update(0, camera, camVel); env.bake();
  camera.fov = 90; camera.updateProjectionMatrix(); advance(0); post.render(); await pause();
  if (csm.camera !== camera) { csm.camera = camera; resize(); } // built by the first frame
  world.wetRoad.visible = true; world.dryRoad.visible = false; env.streaks.visible = true; post.render(); world.wetRoad.visible = false; world.dryRoad.visible = true; env.streaks.visible = false; // compile the rain ahead of time
  bakeStreet();
  window.claude?.hot?.snapshot?.(() => ({ car: { x: car.x, z: car.z, h: car.h }, hour: env.hour, rain: env.rainGoal }));
  await stage('Ready', 100); document.body.dataset.mode = 'menu'; $('go').disabled = false; $('go').textContent = 'Drive'; $('go').focus({ preventScroll: true });
  window.game = { env, toggleFree, get free() { return free; }, bakeStreet, car, traffic, world, camera, renderer, scene, post, input, keys, press, start, halt, advance, get mode() { return mode; }, get score() { return score; }, get sprint() { return sprint; }, set snap(v) { snap = v; }, set view(v) { view = v; }, layout: L, info: () => ({ quality, scale, webgpu, draws: renderer.info.render.drawCalls, tris: renderer.info.render.triangles }) };
  if (!TEST) { clockLast = performance.now(); renderer.setAnimationLoop(frame); }
}
const run = () => boot().catch(e => { console.error(e); document.body.dataset.mode = 'error'; $('load').textContent = 'The game could not start here: ' + e.message + '. Try the latest Chrome or Edge on a computer.'; });
run();
