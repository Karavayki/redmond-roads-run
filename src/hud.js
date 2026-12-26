import { store } from './store.js';
const $ = (s) => document.querySelector(s);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

export class Hud {
  constructor() {
    this.el = { score: $('#score'), mult: $('#mult'), timer: $('#timer'), order: $('#order'), speed: $('#speed'), unit: $('#unit'), nitro: $('#nitrow i'), street: $('#street'), hood: $('#hood'), toasts: $('#toasts'), pops: $('#pops'), arrow: $('#arrow'), dist: $('#dist'), map: $('#minimap'), hud: $('#hud'), cond: $('#cond') };
    this.mctx = this.el.map.getContext('2d'); this.shakeAmt = 0; this.units = store.get('rrr.units', 'mph');
  }
  // the map is drawn once at load into three pictures, 5 m to a pixel, north up: the ground (land cover, water,
  // roads) and the buildings twice (their walls and their roofs), so a tilted view can lift the buildings up
  prerenderMap(world, landImg) {
    const [x0, z0, x1, z1] = world.ext; const S = 5; const W = Math.ceil((x1 - x0) / S), H = Math.ceil((z1 - z0) / S);
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; };
    const [c, x] = mk();
    x.fillStyle = '#1b2620'; x.fillRect(0, 0, W, H);
    // parks, playing fields and woods from the land cover picture (the same one the ground is painted from)
    if (landImg && landImg.width) try {
      const lw = Math.ceil(W / 2), lh = Math.ceil(H / 2), lc = document.createElement('canvas'); lc.width = lw; lc.height = lh; const lx = lc.getContext('2d');
      lx.imageSmoothingEnabled = false; lx.drawImage(landImg, 0, 0, lw, lh); const id = lx.getImageData(0, 0, lw, lh), d = id.data;
      const key = (r, g, b) => (r << 16) | (g << 8) | b;
      const park = new Set([[104, 160, 72], [114, 166, 80], [92, 164, 76], [98, 172, 78], [112, 196, 92], [110, 150, 90], [110, 158, 84], [150, 166, 84], [184, 150, 112]].map((v) => key(...v)));
      const wood = new Set([[58, 98, 52], [102, 124, 64], [88, 124, 92]].map((v) => key(...v)));
      for (let k = 0; k < d.length; k += 4) { const q = key(d[k], d[k + 1], d[k + 2]); if (park.has(q)) { d[k] = 0x2a; d[k + 1] = 0x4a; d[k + 2] = 0x30; d[k + 3] = 255; } else if (wood.has(q)) { d[k] = 0x22; d[k + 1] = 0x3c; d[k + 2] = 0x28; d[k + 3] = 255; } else d[k + 3] = 0; }
      lx.putImageData(id, 0, 0); x.imageSmoothingEnabled = true; x.drawImage(lc, 0, 0, W, H); this._park = lc;
    } catch (e) { /* a picture the browser will not read back: the map simply has no parks */ }
    x.fillStyle = '#2c5a78';
    for (const w of world.D.water) { if (w.kind === 1) continue;   // pools are too small to show; lakes (2) and rivers (0) are drawn
      x.beginPath(); for (let k = 0; k < w.ext.length; k += 2) { const px = (w.ext[k] - x0) / S, pz = (w.ext[k + 1] - z0) / S; k ? x.lineTo(px, pz) : x.moveTo(px, pz); } x.closePath(); x.fill(); }
    this.mapRoads(x, world.R.edges, x0, z0, S);
    const [wc, wx] = mk(), [rc, rx] = mk();
    this.mapBuildings(wx, rx, world.B.list, x0, z0, S);
    // sharper tiles for the close view, drawn a piece at a time as they come into view; what each tile holds is
    // sorted out here, once
    const TM = 409.6, tiles = new Map(), put = (k, kind, item) => { let t = tiles.get(k); if (!t) tiles.set(k, t = { roads: [], bld: [], water: [] }); t[kind].push(item); };
    const spread = (kind, item, ax, az, bx, bz) => { for (let tz = Math.floor((az - z0) / TM); tz <= Math.floor((bz - z0) / TM); tz++) for (let tx = Math.floor((ax - x0) / TM); tx <= Math.floor((bx - x0) / TM); tx++) put(tz * 1000 + tx, kind, item); };
    const bbox = (p, pad) => { let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity; for (let k = 0; k < p.length; k += 2) { ax = Math.min(ax, p[k]); bx = Math.max(bx, p[k]); az = Math.min(az, p[k + 1]); bz = Math.max(bz, p[k + 1]); } return [ax - pad, az - pad, bx + pad, bz + pad]; };
    for (const e of world.R.edges) spread('roads', e, ...bbox(e.pts, e.w));
    for (const b of world.B.list) if (b.area >= 25) spread('bld', b, ...bbox(b.rings[0], 0));
    for (const w of world.D.water) if (w.kind !== 1) spread('water', w, ...bbox(w.ext, 0));
    this.map = { c, walls: wc, roofs: rc, x0, z0, S, TM, tiles, cache: new Map(), park: this._park };
    this.mapZoom = store.get('rrr.mapzoom', 0) | 0; this._mapN = 0;
    this.el.map.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.toggleMapZoom(); });
  }
  // roads, minor first so the big ones sit on top; motorways a pale gold, distinct from the bright route line
  mapRoads(x, edges, x0, z0, S) {
    const cols = ['#e9d8a0', '#e9d8a0', '#e3dcc4', '#dcd6c4', '#cfcabb', '#b2b0a8', '#a2a09a', '#787874', '#686864'];
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (let pass = 8; pass >= 0; pass--) {
      x.strokeStyle = cols[pass];
      for (const e of edges) {
        if (e.code !== pass) continue; x.lineWidth = Math.max(1, e.w / S * (pass <= 2 ? 1.25 : 1.05));
        x.beginPath(); const p = e.pts; for (let k = 0; k < p.length; k += 2) { const px = (p[k] - x0) / S, pz = (p[k + 1] - z0) / S; k ? x.lineTo(px, pz) : x.moveTo(px, pz); } x.stroke();
      }
    }
  }
  mapBuildings(wx, rx, list, x0, z0, S) {
    if (wx) wx.fillStyle = '#2b3236'; if (rx) rx.fillStyle = '#56626a'; const ts = [wx, rx].filter(Boolean);
    for (const b of list) { if (b.area < (S > 3 ? 60 : 25)) continue; const r = b.rings[0]; for (const t of ts) { t.beginPath(); for (let k = 0; k < r.length; k += 2) { const px = (r[k] - x0) / S, pz = (r[k + 1] - z0) / S; k ? t.lineTo(px, pz) : t.moveTo(px, pz); } t.closePath(); t.fill(); } }
  }
  // one close-view tile, built in three short steps on three frames (ground, water and roads; walls; roofs)
  tileStep(key) {
    const m = this.map; let t = m.cache.get(key);
    const tx = key % 1000, tz = Math.floor(key / 1000), PX = 256, S = m.TM / PX, ox = m.x0 + tx * m.TM, oz = m.z0 + tz * m.TM, it = m.tiles.get(key) || { roads: [], bld: [], water: [] };
    if (!t) { t = { step: 0, used: 0 }; m.cache.set(key, t); }
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = PX; return c; };
    if (t.step === 0) {
      t.base = mk(); const x = t.base.getContext('2d'); x.fillStyle = '#1b2620'; x.fillRect(0, 0, PX, PX);
      if (m.park) { const sc = m.park.width / (m.c.width * m.S); x.imageSmoothingEnabled = true; x.drawImage(m.park, (ox - m.x0) * sc, (oz - m.z0) * sc, m.TM * sc, m.TM * sc, 0, 0, PX, PX); }
      x.fillStyle = '#2c5a78';
      for (const w of it.water) { x.beginPath(); for (let k = 0; k < w.ext.length; k += 2) { const px = (w.ext[k] - ox) / S, pz = (w.ext[k + 1] - oz) / S; k ? x.lineTo(px, pz) : x.moveTo(px, pz); } x.closePath(); x.fill(); }
      this.mapRoads(x, it.roads, ox, oz, S);
    } else if (t.step === 1) { t.walls = mk(); this.mapBuildings(t.walls.getContext('2d'), null, it.bld, ox, oz, S); }
    else if (t.step === 2) { t.roofs = mk(); this.mapBuildings(null, t.roofs.getContext('2d'), it.bld, ox, oz, S); }
    t.step++;
    if (m.cache.size > 30) { let old = null; for (const [k, v] of m.cache) if (!old || v.used < old[1].used) old = [k, v]; m.cache.delete(old[0]); }   // keep the 30 most recently seen
  }
  toggleMapZoom() { this.mapZoom = this.mapZoom ? 0 : 1; store.set('rrr.mapzoom', this.mapZoom); this._mapForce = true; }
  // neighbourhood names placed at the middle of each one's largest piece (two or three show on the map)
  mapLabels(hoods) { this.labels = hoods.map((h) => { let best = null, ba = 0; for (const poly of h.polys) { let a = 0, cx = 0, cz = 0; for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) { const f = poly[j][0] * poly[k][1] - poly[k][0] * poly[j][1]; a += f; cx += (poly[j][0] + poly[k][0]) * f; cz += (poly[j][1] + poly[k][1]) * f; } if (Math.abs(a) > ba) { ba = Math.abs(a); best = [cx / (3 * a), cz / (3 * a)]; } } return best && { name: h.name, x: best[0], z: best[1] }; }).filter(Boolean); }
  // a tilted view of Redmond that turns with the car (the car points up), with beacons for the places to go
  drawMap(car, camYaw, game, night = 0) {
    const cv = this.el.map, m = this.map; if (!m) return; this._lastYaw = camYaw;
    if (!this._mapForce && (this._mapN++ & 1)) return;             // half the frames are enough for a map
    this._mapForce = false;
    const dpr = Math.min(2, devicePixelRatio || 1), cw = Math.round(cv.clientWidth * dpr), ch = Math.round(cv.clientHeight * dpr);
    if (!cw || !ch) return;
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const ctx = this.mctx, W = cw, H = ch, TILT = 0.58, cx = W / 2, cy = H * 0.64;
    const zoom = (this.mapZoom ? 0.3 : 1.05) * dpr * (W / 360) * (1 - Math.min(0.3, car.speed / 110));   // px per metre
    const c = Math.cos(camYaw), s = Math.sin(camYaw);
    const toS = (x, z) => { const dx = (x - car.x) * zoom, dz = (z - car.z) * zoom; return [cx + dx * c - dz * s, cy + (dx * s + dz * c) * TILT]; };
    const R = 12 * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, R); ctx.clip();
    ctx.fillStyle = '#141c18'; ctx.fillRect(0, 0, W, H);
    const layer = (img, lift) => { ctx.setTransform(1, 0, 0, TILT, cx, cy - lift); ctx.rotate(camYaw); ctx.scale(zoom * m.S, zoom * m.S); ctx.drawImage(img, -(car.x - m.x0) / m.S, -(car.z - m.z0) / m.S); };
    const lift = (this.mapZoom ? 2 : 5) * dpr;                     // buildings stand up off the ground a little
    if (this.mapZoom) { layer(m.c, 0); layer(m.walls, lift * 0.6); layer(m.roofs, lift * 1.4); }
    else {
      // the close view: the whole-map picture underneath, sharp tiles over it where they are ready (one step a frame)
      layer(m.c, 0);
      const r = Math.hypot(W, H / TILT) / zoom * 0.62, keys = [];
      for (let tz = Math.floor((car.z - r - m.z0) / m.TM); tz <= Math.floor((car.z + r - m.z0) / m.TM); tz++) for (let tx = Math.floor((car.x - r - m.x0) / m.TM); tx <= Math.floor((car.x + r - m.x0) / m.TM); tx++) keys.push(tz * 1000 + tx);
      let todo = null, tdist = Infinity;
      for (const k of keys) { const t = m.cache.get(k); if (!t || t.step < 3) { const d = Math.hypot(m.x0 + (k % 1000 + 0.5) * m.TM - car.x, m.z0 + (Math.floor(k / 1000) + 0.5) * m.TM - car.z); if (d < tdist) { tdist = d; todo = k; } } }
      if (todo !== null) this.tileStep(todo);
      const tile = (k, img, up) => { ctx.setTransform(1, 0, 0, TILT, cx, cy - up); ctx.rotate(camYaw); ctx.scale(zoom, zoom); ctx.drawImage(img, m.x0 + (k % 1000) * m.TM - car.x, m.z0 + Math.floor(k / 1000) * m.TM - car.z, m.TM, m.TM); };
      const n = (this._mapT = (this._mapT || 0) + 1);
      for (const k of keys) { const t = m.cache.get(k); if (t && t.step >= 1) { t.used = n; tile(k, t.base, 0); } }
      for (const k of keys) { const t = m.cache.get(k); if (t && t.step >= 3) tile(k, t.walls, lift * 0.6); }
      for (const k of keys) { const t = m.cache.get(k); if (t && t.step >= 3) tile(k, t.roofs, lift * 1.4); }
      for (const k of keys) { const t = m.cache.get(k); if (!t || t.step < 3) { layer(m.walls, lift * 0.6); layer(m.roofs, lift * 1.4); break; } }   // a tile not ready yet: its buildings from the whole-map picture
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (night > 0.05) { ctx.fillStyle = `rgba(4,8,26,${(0.42 * night).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
    this._placed = []; this.mapMarks = [];
    if (game && game.state === 'playing') {
      if (game.route) {
        ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
        const P = game.route.pts; for (let k = 0; k < P.length; k += 2) { const [a, b] = toS(P[k], P[k + 1]); k ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }
        ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.lineWidth = 7 * dpr; ctx.stroke(); ctx.strokeStyle = game.phase === 'deliver' ? '#40ff90' : '#ff8c1a'; ctx.lineWidth = 4 * dpr; ctx.stroke();
      }
      const marks = game.phase === 'choose' ? game.offers.map((p) => [p, '#ff8a2a']) : game.order ? [[game.order.dest, '#2ee87a']] : [];
      for (const [p, col] of marks) this.beacon(ctx, toS(p.x, p.z), col, Math.hypot(p.x - car.x, p.z - car.z), W, H, cx, cy, dpr);
    }
    // two or three neighbourhood names nearby
    if (this.labels) {
      const near = this.labels.map((l) => [l, Math.hypot(l.x - car.x, l.z - car.z)]).sort((a, b) => a[1] - b[1]).slice(0, 6);
      ctx.font = `600 ${Math.round(10.5 * dpr)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; let shown = 0;
      for (const [l] of near) { const [a, b] = toS(l.x, l.z); if (a < 30 * dpr || a > W - 30 * dpr || b < 14 * dpr || b > H - 14 * dpr) continue; const hw = ctx.measureText(l.name).width / 2 + 4 * dpr; if ((this._placed || []).some(([x, y]) => Math.abs(x - a) < hw + 22 * dpr && Math.abs(y - b) < 14 * dpr) || (this.mapMarks || []).some((k) => Math.abs(k.x - a) < hw + 8 * dpr && b - k.y < 14 * dpr && k.y - b < 40 * dpr) || Math.hypot(a - cx, b - cy) < 18 * dpr) continue; ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(l.name, a + dpr, b + dpr); ctx.fillStyle = 'rgba(235,240,230,0.9)'; ctx.fillText(l.name, a, b); if (++shown >= 3) break; }
    }
    // north: a small N on the frame, in the direction of north
    { const nx = s, nz = -c * TILT, L = Math.hypot(nx, nz) || 1; const [a, b] = this.edgePoint(cx, cy, nx / L, nz / L, W, H, 11 * dpr);
      ctx.font = `800 ${Math.round(11 * dpr)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.beginPath(); ctx.arc(a, b, 8 * dpr, 0, 7); ctx.fill(); ctx.fillStyle = '#ff6a5a'; ctx.fillText('N', a, b + 0.5 * dpr); }
    // the car, a little below the middle, pointing up the screen
    ctx.save(); ctx.translate(cx, cy); ctx.scale(dpr, dpr); ctx.rotate(camYaw - car.yaw);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(7, 7); ctx.lineTo(0, 3); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, R); ctx.stroke();
  }
  // where a ray from (cx, cy) along (dx, dy) leaves the map, kept m pixels inside the frame
  edgePoint(cx, cy, dx, dy, W, H, m) { const tx = dx > 0 ? (W - m - cx) / dx : dx < 0 ? (m - cx) / dx : Infinity, ty = dy > 0 ? (H - m - cy) / dy : dy < 0 ? (m - cy) / dy : Infinity; const t = Math.min(tx, ty); return [cx + dx * t, cy + dy * t]; }
  // a place to go: a glowing pillar standing on the map, or, when it is off the map, a pointer on the frame with the distance
  beacon(ctx, [a, b], col, dist, W, H, cx, cy, dpr) {
    const m = 14 * dpr, inside = a > m && a < W - m && b > m + 28 * dpr && b < H - m;
    if (inside) {
      const top = b - 30 * dpr, g = ctx.createLinearGradient(0, b, 0, top); g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(a - 2.5 * dpr, top, 5 * dpr, b - top);
      ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5 * dpr; ctx.beginPath(); ctx.ellipse(a, b, 6 * dpr, 6 * dpr * 0.58, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(a, top, 4 * dpr, 0, 7); ctx.fill(); ctx.stroke();
      (this.mapMarks || (this.mapMarks = [])).push({ inside: true, x: a, y: b, W, H }); return;
    }
    const dx = a - cx, dy = b - cy, L = Math.hypot(dx, dy) || 1, [ex, ey] = this.edgePoint(cx, cy, dx / L, dy / L, W, H, m), ang = Math.atan2(dy, dx);
    (this.mapMarks || (this.mapMarks = [])).push({ inside: false, x: ex, y: ey, W, H, m });
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(ang); ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.moveTo(9 * dpr, 0); ctx.lineTo(-5 * dpr, -7 * dpr); ctx.lineTo(-2 * dpr, 0); ctx.lineTo(-5 * dpr, 7 * dpr); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    const txt = this.units === 'mph' ? (dist > 400 ? `${(dist / 1609).toFixed(1)} mi` : `${Math.round(dist * 3.281 / 10) * 10} ft`) : (dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist / 10) * 10} m`);
    ctx.font = `700 ${Math.round(10 * dpr)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // the distance sits beside its pointer along the frame, clear of the car in the middle
    const onTB = ey <= m + 1 || ey >= H - m - 1;
    let tx = onTB ? ex + (ex < W / 2 ? 30 : -30) * dpr : ex + (ex < W / 2 ? 28 : -28) * dpr, ty = onTB ? ey : ey + (ey < H / 2 ? 12 : -12) * dpr;
    tx = Math.max(24 * dpr, Math.min(W - 24 * dpr, tx)); ty = Math.max(10 * dpr, Math.min(H - 10 * dpr, ty));
    // two pointers close together: the later distance moves aside so the two never overlap
    for (let k = 0; k < 4 && (this._placed || []).some(([a, b]) => Math.abs(a - tx) < 40 * dpr && Math.abs(b - ty) < 12 * dpr); k++) { if (onTB) tx += (tx > W / 2 ? -46 : 46) * dpr; else ty += (ty > H / 2 ? -13 : 13) * dpr; }
    (this._placed || (this._placed = [])).push([tx, ty]);
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(txt, tx + dpr, ty + dpr); ctx.fillStyle = col; ctx.fillText(txt, tx, ty);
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
    o.querySelector('.ostats').innerHTML = [['Deliveries', r.deliveries], ['Near misses', r.stats.near], ['Things smashed', r.stats.smash], ['Longest air', `${r.air.toFixed(1)} s`], ['Best combo', `x${r.combo}`], ['Top speed', this.units === 'mph' ? `${Math.round(r.speed)} mph` : `${Math.round(r.speed * 1.609)} km/h`]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    o.querySelector('.ou').innerHTML = r.unlocked.length ? `Unlocked: ${r.unlocked.map((c) => esc(c.name)).join(', ')}!` : '';
    o.classList.add('show'); this.el.hud.classList.add('hidden');
  }
}
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
