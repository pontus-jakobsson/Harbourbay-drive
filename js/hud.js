// Speedometer, map and messages.
import { X, Z, half, blocks, RING, RING_HALF, RING_R, RING_LENGTH, ringPoint } from './layout.js';
import { clamp } from './util.js';
const $ = id => document.getElementById(id);
export class Hud {
  constructor() {
    this.map = $('map').getContext('2d'); this.dial = $('dial').getContext('2d');
    const S = 2100, c = this.city = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.translate(S / 2, S / 2);
    x.fillStyle = '#2b3a2a'; x.fillRect(-1050, -1050, 2100, 2100); x.fillStyle = '#1d4152'; x.fillRect(996, -1050, 60, 2100);
    x.fillStyle = '#c9cbc7'; x.beginPath(); x.roundRect(-RING - RING_HALF, -RING - RING_HALF, 2 * (RING + RING_HALF), 2 * (RING + RING_HALF), RING_R + RING_HALF); x.fill();
    for (const b of blocks) { x.fillStyle = ({ park: '#4e6b46', green: '#4e6b46', shore: '#4e6b46', plaza: '#6d675d', needle: '#6d675d', suburb: '#47573f', mid: '#4d423a' })[b.kind] || '#2f3a44'; x.beginPath(); x.roundRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0, b.r); x.fill(); }
  }
  draw(car, traffic, goal) {
    const x = this.map, W = x.canvas.width, z = W / (260 + car.speed * 3.2);
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, W); x.save(); x.beginPath(); x.arc(W / 2, W / 2, W / 2 - 2, 0, 7); x.clip(); x.fillStyle = '#1b2a26'; x.fillRect(0, 0, W, W);
    x.translate(W / 2, W * .62); x.rotate(car.h + Math.PI); x.scale(z, z); x.translate(-car.x, -car.z); x.drawImage(this.city, -1050, -1050);
    x.fillStyle = '#f4f1e8'; for (const o of traffic) if (o.mode !== 'parked') { x.fillStyle = o.mode === 'free' ? '#ff5a3c' : '#6b7072'; x.beginPath(); x.arc(o.x, o.z, 3.4, 0, 7); x.fill(); }
    if (goal) { x.strokeStyle = '#ff5a3c'; x.lineWidth = 4 / z; x.setLineDash([9 / z, 7 / z]); x.beginPath(); x.moveTo(car.x, car.z); x.lineTo(goal.x, goal.z); x.stroke(); x.setLineDash([]); x.fillStyle = '#ff5a3c'; x.beginPath(); x.arc(goal.x, goal.z, 9 / z, 0, 7); x.fill(); }
    x.restore(); x.save(); x.translate(W / 2, W * .62); x.fillStyle = '#fff'; x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, -15); x.lineTo(11, 12); x.lineTo(0, 6); x.lineTo(-11, 12); x.closePath(); x.stroke(); x.fill(); x.restore();
    if (goal) { const a = Math.atan2(goal.x - car.x, goal.z - car.z) - car.h, d = Math.hypot(goal.x - car.x, goal.z - car.z); if (d * z > W * .4) { x.fillStyle = '#ff5a3c'; x.beginPath(); x.arc(W / 2 - Math.sin(a) * W * .46, W / 2 - Math.cos(a) * W * .46, 8, 0, 7); x.fill(); } }
    const d = this.dial, D = d.canvas.width, r = D * .42, a0 = Math.PI * .75, span = Math.PI * 1.5, t = clamp(car.rpm / 8500, 0, 1); d.clearRect(0, 0, D, D); d.lineCap = 'butt';
    const arc = (R, w, from, to, col) => { d.lineWidth = w; d.strokeStyle = col; d.beginPath(); d.arc(D / 2, D / 2, R, a0 + span * from, a0 + span * to); d.stroke(); };
    arc(r, D * .05, 0, 1, 'rgba(12,14,15,.55)'); arc(r, D * .05, .87, 1, 'rgba(255,90,60,.5)'); arc(r, D * .05, 0, t, t > .87 ? '#ff5a3c' : '#fff'); arc(r * 1.13, D * .022, 0, 1, 'rgba(12,14,15,.5)'); arc(r * 1.13, D * .022, 0, car.nitro, '#ff5a3c');
    const kmh = String(Math.round(car.speed * 3.6)); if (kmh !== this.kmh) $('speed').textContent = this.kmh = kmh; const g = car.reversing && car.forward < -.3 ? 'R' : String(car.gear); if (g !== this.g) $('gear').textContent = this.g = g;
  }
  pop(text, points) { const e = document.createElement('div'); e.className = 'pop'; e.textContent = text + (points ? '  +' + points : ''); $('pops').prepend(e); while ($('pops').children.length > 3) $('pops').lastChild.remove(); setTimeout(() => e.remove(), 1900); }
  district(name) { const e = $('district'); e.textContent = name; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }
  score(v) { $('score').textContent = v.toLocaleString('en'); }
}
