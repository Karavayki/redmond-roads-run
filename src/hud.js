import { CLASS_NAMES } from './roads.js';
import { store } from './store.js';
const $ = (s) => document.querySelector(s);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

export class Hud {
  constructor() {
    this.el = { score: $('#score'), mult: $('#mult'), timer: $('#timer'), order: $('#order'), speed: $('#speed'), unit: $('#unit'), nitro: $('#nitrow i'), street: $('#street'), hood: $('#hood'), toasts: $('#toasts'), pops: $('#pops'), arrow: $('#arrow'), dist: $('#dist'), map: $('#minimap'), hud: $('#hud'), cond: $('#cond'), shake: $('#shake') };
    this.mctx = this.el.map.getContext('2d'); this.shakeAmt = 0; this.units = store.get('rrr.units', 'mph');
  }
  prerenderMap(world) {
    const [x0, z0, x1, z1] = world.ext; const S = 5; const W = Math.ceil((x1 - x0) / S), H = Math.ceil((z1 - z0) / S);
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#1d2a22'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#2c5a78';
    for (const w of world.D.water) { if (w.kind === 1) continue;   // pools are too small to show; lakes (2) and rivers (0) are drawn
      x.beginPath(); for (let k = 0; k < w.ext.length; k += 2) { const px = (w.ext[k] - x0) / S, pz = (w.ext[k + 1] - z0) / S; k ? x.lineTo(px, pz) : x.moveTo(px, pz); } x.closePath(); x.fill(); }
    x.fillStyle = '#3a4448';
    for (const b of world.B.list) { if (b.area < 60) continue; const r = b.rings[0]; x.beginPath(); for (let k = 0; k < r.length; k += 2) { const px = (r[k] - x0) / S, pz = (r[k + 1] - z0) / S; k ? x.lineTo(px, pz) : x.moveTo(px, pz); } x.closePath(); x.fill(); }
    const cols = ['#ffd27a', '#ffd27a', '#f6e7b8', '#eadcb4', '#d8d2c0', '#b8b6ae', '#a8a6a0', '#7c7c78', '#6c6c68'];
    for (let pass = 8; pass >= 0; pass--) {
      x.strokeStyle = cols[pass]; x.lineCap = 'round';
      for (const e of world.R.edges) {
        if (e.code !== pass) continue; x.lineWidth = Math.max(1, e.w / S * (pass <= 2 ? 1.5 : 1.1));
        x.beginPath(); const p = e.pts; for (let k = 0; k < p.length; k += 2) { const px = (p[k] - x0) / S, pz = (p[k + 1] - z0) / S; k ? x.lineTo(px, pz) : x.moveTo(px, pz); } x.stroke();
      }
    }
    this.map = { c, x0, z0, S };
  }
  drawMap(car, camYaw, game) {
    const ctx = this.mctx, cv = this.el.map, W = cv.width, H = cv.height, m = this.map; if (!m) return;
    const zoom = 0.9 - Math.min(0.45, car.speed / 120); // px per metre
    ctx.save(); ctx.clearRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, 7); ctx.clip();
    ctx.translate(W / 2, H / 2 + H * 0.12); ctx.rotate(camYaw); ctx.scale(zoom * m.S, zoom * m.S);
    ctx.drawImage(m.c, -(car.x - m.x0) / m.S, -(car.z - m.z0) / m.S);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const toS = (x, z) => { const dx = (x - car.x) * zoom, dz = (z - car.z) * zoom; const c = Math.cos(camYaw), s = Math.sin(camYaw); return [W / 2 + dx * c - dz * s, H / 2 + H * 0.12 + dx * s + dz * c]; };
    if (game && game.state === 'playing') {
      if (game.route) {
        ctx.strokeStyle = game.phase === 'deliver' ? '#40ff90' : '#ffa040'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.beginPath();
        const P = game.route.pts; for (let k = 0; k < P.length; k += 2) { const [a, b] = toS(P[k], P[k + 1]); k ? ctx.lineTo(a, b) : ctx.moveTo(a, b); } ctx.stroke();
      }
      const mark = (p, col) => { let [a, b] = toS(p.x, p.z); const dx = a - W / 2, dy = b - H / 2, d = Math.hypot(dx, dy), R = W / 2 - 10; if (d > R) { a = W / 2 + dx / d * R; b = H / 2 + dy / d * R; } ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(a, b, 7, 0, 7); ctx.fill(); ctx.stroke(); };
      if (game.phase === 'choose') for (const p of game.offers) mark(p, '#ff8a2a'); else if (game.order) mark(game.order.dest, '#2ee87a');
    }
    ctx.restore();
    // player arrow
    ctx.save(); ctx.translate(W / 2, H / 2 + H * 0.12); ctx.rotate(camYaw - car.yaw);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(7, 7); ctx.lineTo(0, 3); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, 7); ctx.stroke();
  }
  frame(game, car, roadName, camYaw, target) {
    const e = this.el;
    e.score.textContent = fmt(game.score);
    e.mult.textContent = game.mult > 1 ? `x${game.mult}` : ''; e.mult.style.setProperty('--p', `${Math.max(0, game.chainT / 4.5) * 100}%`);
    if (game.mode === 'free') e.timer.textContent = ''; else { e.timer.textContent = game.time >= 60 ? `${Math.floor(game.time / 60)}:${String(Math.floor(game.time % 60)).padStart(2, '0')}` : game.time.toFixed(1); e.timer.classList.toggle('low', game.time < 10); }
    const v = car.speed * (this.units === 'mph' ? 2.237 : 3.6); e.speed.textContent = Math.round(v); e.unit.textContent = this.units;
    e.nitro.style.width = `${car.nitro}%`; e.nitro.parentNode.classList.toggle('on', car.boosting);
    e.street.textContent = roadName || '';
    if (game.phase === 'deliver' && game.order) {
      const o = game.order, d = Math.hypot(o.dest.x - car.x, o.dest.z - car.z);
      e.order.innerHTML = `<b>Deliver to</b> ${esc(o.dest.name)}<span class="ot ${o.left < 0 ? 'late' : o.left < 10 ? 'warn' : ''}">${o.left < 0 ? 'late' : Math.ceil(o.left) + 's'}</span>`;
      e.cond.style.width = `${game.condition}%`; e.cond.parentNode.style.display = 'block';
      e.order.style.display = 'block';
    } else if (game.phase === 'choose' && game.offers.length) {
      e.order.innerHTML = `<b>Pick up</b> ${game.offers.map((p) => esc(p.name)).slice(0, 3).join(' · ')}`; e.order.style.display = 'block'; e.cond.parentNode.style.display = 'none';
    } else { e.order.style.display = 'none'; e.cond.parentNode.style.display = 'none'; }
    if (target) {
      const dx = target.x - car.x, dz = target.z - car.z, c = Math.cos(camYaw), s = Math.sin(camYaw);
      const rel = Math.atan2(dx * c - dz * s, -dx * s - dz * c); e.arrow.style.transform = `rotate(${rel}rad)`; e.arrow.style.display = 'block';
      const d = Math.hypot(target.x - car.x, target.z - car.z); e.dist.textContent = this.units === 'mph' ? (d > 400 ? `${(d / 1609).toFixed(1)} mi` : `${Math.round(d * 3.281 / 10) * 10} ft`) : (d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`);
    } else { e.arrow.style.display = 'none'; e.dist.textContent = ''; }
    if (this.shakeAmt > 0.01) { this.shakeAmt *= 0.88; }
  }
  setHood(h) { this.el.hood.textContent = h; }
  toast(msg, cls = '') {
    const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = msg; this.el.toasts.appendChild(d);
    setTimeout(() => d.classList.add('out'), cls === 'big' ? 3800 : 2400); setTimeout(() => d.remove(), cls === 'big' ? 4400 : 3000);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }
  popup(msg, cls = '') {
    const d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = msg; d.style.setProperty('--x', `${(Math.random() - 0.5) * 60}px`); this.el.pops.appendChild(d);
    setTimeout(() => d.remove(), 1500); while (this.el.pops.children.length > 6) this.el.pops.firstChild.remove();
  }
  delivered(r) {
    const d = document.createElement('div'); d.className = 'delivered';
    d.innerHTML = `<div class="g">${esc(r.grade)}</div><div>Delivered to ${esc(r.name)}</div><div class="row"><span>Fare</span><b>${r.base}</b></div><div class="row"><span>Tip (${r.condition}% condition)</span><b>${r.tip}</b></div>${r.time ? `<div class="row t"><span>Time bonus</span><b>+${r.time}s</b></div>` : ''}`;
    document.body.appendChild(d); setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3200);
  }
  shake(a) { this.shakeAmt = Math.max(this.shakeAmt, a); }
  over(r) {
    const o = $('#over'); o.querySelector('.os').textContent = fmt(r.score);
    o.querySelector('.ob').textContent = r.best ? (r.daily ? 'New best for today!' : 'New personal best!') : `Best: ${fmt(r.bestScore || 0)}`;
    o.querySelector('.or').textContent = r.rank;
    o.querySelector('.ostats').innerHTML = [['Deliveries', r.deliveries], ['Near misses', r.stats.near], ['Things smashed', r.stats.smash], ['Longest air', `${r.air.toFixed(1)} s`], ['Best combo', `x${r.combo}`], ['Top speed', `${Math.round(r.speed)} mph`]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    o.querySelector('.ou').innerHTML = r.unlocked.length ? `Unlocked: ${r.unlocked.map((c) => esc(c.name)).join(', ')}!` : '';
    o.classList.add('show'); this.el.hud.classList.add('hidden');
  }
}
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
