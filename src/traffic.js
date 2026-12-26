import * as THREE from 'three';
import { PROFILES, profileGeo } from './car.js';

function carGeo() {
  const parts = [];
  const add = (g, hex) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count; const c = new THREE.Color(hex); const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[3 * i] = c.r; a[3 * i + 1] = c.g; a[3 * i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(g); };
  const P = PROFILES.hatch, lift = 0.14, sx = 2.15 / 1.95;     // stretch the hatch to a 4.3 m sedan
  const body = profileGeo(P.body.map(([z, y]) => [z * sx, y]), 1.8, 0.1, 0.22).translate(0, lift, 0);
  const cab = profileGeo(P.cab.map(([z, y]) => [z * sx * 0.95, y]), 1.52, 0.08, 0.2).translate(0, lift, 0);
  add(body, 0xffffff); add(cab, 0x10161c);
  add(new THREE.BoxGeometry(1.84, 0.2, 2.6).translate(0, lift + 0.42, 0), 0x18191c);            // sills
  for (const [x, z] of [[-0.8, -1.4], [0.8, -1.4], [-0.8, 1.4], [0.8, 1.4]]) {
    add(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).rotateZ(Math.PI / 2).translate(x, 0.33, z), 0x0c0c0d);
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.25, 8).rotateZ(Math.PI / 2).translate(x * 1.01, 0.33, z), 0x9a9ea4);
  }
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.42, 0.12, 0.06).translate(s * 0.55, lift + 0.66, -2.28), 0xfff6e0);
    add(new THREE.BoxGeometry(0.44, 0.12, 0.06).translate(s * 0.55, lift + 0.7, 2.28), 0xb01010);
  }
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const COLS = [0xd8d8d8, 0x1c1c20, 0x8a9098, 0x6a1a1a, 0x1e3a6a, 0xf0f0f0, 0x405040, 0xb0a080, 0x2a2a2a, 0xc0c4c8];

export class Traffic {
  constructor(scene, roads, terrain, max) {
    this.R = roads; this.T = terrain; this.scene = scene; this.max = max; this.cars = [];
    this.mesh = new THREE.InstancedMesh(carGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15 }), 80);
    this.mesh.count = 0; this.mesh.castShadow = true; this.mesh.frustumCulled = false; scene.add(this.mesh);
    const lg = new THREE.BufferGeometry(); this.lpos = new Float32Array(80 * 4 * 3); this.lcol = new Float32Array(80 * 4 * 3);
    lg.setAttribute('position', new THREE.BufferAttribute(this.lpos, 3)); lg.setAttribute('color', new THREE.BufferAttribute(this.lcol, 3));
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const cx = cv.getContext('2d'); const gr = cx.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 32, 32);
    this.lights = new THREE.Points(lg, new THREE.PointsMaterial({ size: 1.3, map: new THREE.CanvasTexture(cv), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.lights.frustumCulled = false; scene.add(this.lights);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.c = new THREE.Color();
    this.spawnTimer = 0;
  }
  clear() { this.cars.length = 0; this.mesh.count = 0; }
  sy(x, z, hint, above = 0.6, noDecks = false) { const g = this.T.H(x, z), r = this.R.drawnY(x, z, hint, above, noDecks); return r !== null && r > g - 0.5 ? Math.max(r, g) : g; }
  fill(px, pz) { for (let i = 0; i < this.max * 3 && this.cars.length < this.max * 0.8; i++) this.trySpawn(px, pz, i % 3 !== 0); }
  trySpawn(px, pz, near = false) {
    const a = Math.random() * Math.PI * 2, d = near ? 40 + Math.random() * 120 : 180 + Math.random() * 380;
    const n = this.R.nearest(px + Math.cos(a) * d, pz + Math.sin(a) * d, 45, (e) => e.code <= 5 && e.len > 25);
    if (!n) return;
    for (const c of this.cars) if (Math.hypot(c.x - n.px, c.z - n.pz) < 18) return;
    const dir = n.e.oneway || Math.random() < 0.5 ? 1 : -1;
    const car = { lane: Math.random(), tall: Math.random() < 0.3 ? 1.16 : 1, ei: n.ei, dir, s: dir > 0 ? n.s : n.e.len - n.s, v: 0, vt: 0, x: n.px, z: n.pz, y: 0, yaw: 0, color: COLS[Math.floor(Math.random() * COLS.length)], knock: 0, kvx: 0, kvz: 0, kw: 0, prevD: 999, near: false, hitCool: 0 };
    car.vt = Math.max(9, n.e.mph * 0.447 * (0.85 + Math.random() * 0.25)); car.v = car.vt * 0.8;
    this.place(car, true); this.cars.push(car);
  }
  // the car's height, pitch and roll from its four wheels on the drawn surface (hint: about where it is now)
  // floor: on a bridge deck, the lowest a wheel may sit (where two decks meet at an angle a wheel can be over the gap
  // between their ends, and must not drop to the ground far below)
  sit(c, hint, floor = -Infinity) {
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw), h = c.h || (c.h = [0, 0, 0, 0]);
    let q = 0; for (const f of [1.4, -1.4]) for (const r of [-0.8, 0.8]) {
      const x = c.x + fx * f + rx * r, z = c.z + fz * f + rz * r; let y = this.sy(x, z, hint);
      // as for the player's car: a road surface above a wheel that is not a bridge deck lifts the wheel onto it
      const up = this.R.drawnY(x, z, hint + 6, 0, true, true); if (up !== null && up > y) y = up;
      h[q++] = Math.max(y, floor);
    }
    c.y = (h[0] + h[1] + h[2] + h[3]) / 4 + Math.abs(h[0] - h[1] - h[2] + h[3]) / 4 + 0.01; c.pitch = Math.asin(Math.max(-0.9, Math.min(0.9, (h[0] + h[1] - h[2] - h[3]) / (4 * 1.4)))); c.roll = Math.asin(Math.max(-0.9, Math.min(0.9, (h[1] + h[3] - h[0] - h[2]) / (4 * 0.8 * Math.cos(c.pitch)))));   // no tyre below the road, even on a twisted surface
  }
  place(c, snap = false) {
    const e = this.R.edges[c.ei]; const s = c.dir > 0 ? c.s : e.len - c.s;
    const p = e.pts, cum = e.cum; let k = 0; while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const L = cum[k + 1] - cum[k] || 1, t = Math.min(1, Math.max(0, (s - cum[k]) / L));
    let dx = p[2 * k + 2] - p[2 * k], dz = p[2 * k + 3] - p[2 * k + 1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (c.dir < 0) { dx = -dx; dz = -dz; }
    // lane centre, to the right of the centre line on two-way roads; any lane of a one-way carriageway
    const sd = this.R.sideAt(e, k, t, this._sd || (this._sd = [0, 0, 0, 0]));
    let off;
    const lane = c.lane === undefined ? 0.5 : c.lane;
    if (e.oneway) { const n = Math.max(1, e.lanes), lw = (sd[1] + sd[3]) / n; off = -sd[1] + lw * (Math.floor(lane * n) + 0.5); }
    else { const half = c.dir > 0 ? sd[3] : sd[1], n = e.mode === 1 && e.lanes >= 4 ? 2 : 1; off = Math.min(half * (Math.floor(lane * n) + 0.5) / n, 2.6 + (n - 1) * 3.2); }
    c.x = p[2 * k] + (p[2 * k + 2] - p[2 * k]) * t - dz * off; c.z = p[2 * k + 1] + (p[2 * k + 3] - p[2 * k + 1]) * t + dx * off;
    const ty = Math.atan2(-dx, -dz);
    let dy = ty - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw = snap ? ty : c.yaw + dy * Math.min(1, 0.25 + c.v * 0.02);
    // all four tyres on the drawn surface (on a bridge, its deck; under one, the road below)
    // the deck, or the road itself (it can stand on a low embankment), never a deck high overhead; like the player's car,
    // a tyre steps at most about a metre up
    // the car's own road where it is (a deck, an embankment or a road cut), never another surface above or below
    const base = (e.fl & 2) ? this.R.edgeY(e, s) : Math.max(this.T.H(c.x, c.z), this.R.ribbonY(e, s)), hint = base + 0.6;
    this.sit(c, hint, (e.fl & 2) ? base - 0.3 : -Infinity);
  }
  update(dt, player, events) {
    const px = player.x, pz = player.z;
    this.spawnTimer -= dt;
    if (this.cars.length < this.max && this.spawnTimer <= 0) { this.trySpawn(px, pz, this.cars.length < this.max * 0.4); this.spawnTimer = 0.15; }
    const pfx = -Math.sin(player.yaw), pfz = -Math.cos(player.yaw);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const dP = Math.hypot(c.x - px, c.z - pz);
      if (dP > 750 || (c.knock > 0 && c.knock < 0.05)) { this.cars.splice(i, 1); continue; }
      c.hitCool -= dt;
      if (c.knock > 0) {
        c.knock -= dt; c.x += c.kvx * dt; c.z += c.kvz * dt; c.kvx *= Math.exp(-dt * 1.6); c.kvz *= Math.exp(-dt * 1.6); c.yaw += c.kw * dt; c.kw *= Math.exp(-dt * 2); this.sit(c, c.y + 1.0);   // a knocked car sits on its four wheels too
      } else {
        // slow down behind the player or another car
        let vt = c.vt;
        const e = this.R.edges[c.ei];
        const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
        const ax = px - c.x, az = pz - c.z, ahead = ax * fx + az * fz, side = Math.abs(ax * fz - az * fx);
        if (ahead > 0 && ahead < 22 && side < 2.6) vt = Math.min(vt, Math.max(0, (ahead - 6) * 0.8));
        for (const o of this.cars) { if (o === c) continue; const bx = o.x - c.x, bz = o.z - c.z, ah = bx * fx + bz * fz, sd = Math.abs(bx * fz - bz * fx); if (ah > 0 && ah < 16 && sd < 2.2) vt = Math.min(vt, Math.max(0, (ah - 6) * 0.9)); }
        c.v += Math.max(-8, Math.min(3, vt - c.v)) * dt;
        c.s += c.v * dt;
        if (c.s > e.len) {
          const node = c.dir > 0 ? e.b : e.a;
          const opts = this.R.adj[node].filter((ei) => ei !== c.ei && this.R.edges[ei].code <= 6 && this.R.allowed(this.R.edges[ei], node));
          if (!opts.length) { if (e.oneway) { this.cars.splice(i, 1); continue; } c.dir = -c.dir; c.s = 0; }
          else {
            const pick = opts.filter((ei) => Math.abs(this.R.edges[ei].code - e.code) <= 1);
            const pool = pick.length && Math.random() < 0.75 ? pick : opts;
            const ne = pool[Math.floor(Math.random() * pool.length)];
            const E = this.R.edges[ne]; c.s -= e.len; c.ei = ne; c.dir = E.a === node ? 1 : -1;
            c.vt = Math.max(9, E.mph * 0.447 * (0.85 + Math.random() * 0.25));
            if (c.s > E.len) c.s = 0;
          }
        }
        this.place(c);
      }
      // player interaction
      const dx = c.x - px, dz = c.z - pz, d = Math.hypot(dx, dz);
      if (Math.abs(c.y - player.y) < 2.5) {
        if (d < 2.6 && c.hitCool <= 0) {
          const nx = dx / (d || 1), nz = dz / (d || 1);
          const cvx = c.knock > 0 ? c.kvx : -Math.sin(c.yaw) * c.v, cvz = c.knock > 0 ? c.kvz : -Math.cos(c.yaw) * c.v;
          const rel = (player.vx - cvx) * nx + (player.vz - cvz) * nz;
          if (rel > 0) {
            const m = player.spec.mass, J = rel * 1.3 / (1 / m + 1);
            player.vx -= J / m * nx; player.vz -= J / m * nz;
            c.knock = 3.2; c.kvx = cvx + J * nx; c.kvz = cvz + J * nz; c.kw = (Math.random() - 0.5) * rel * 0.5; c.hitCool = 0.6;
            events.push({ type: 'hitcar', speed: rel });
          }
          player.x -= nx * (2.6 - d) * 0.6; player.z -= nz * (2.6 - d) * 0.6;
        } else if (c.knock <= 0) {
          const relSp = Math.hypot(player.vx + Math.sin(c.yaw) * c.v, player.vz + Math.cos(c.yaw) * c.v);
          if (d > 4.6) c.nearScored = false;                        // clear of the car again: the next pass can score
          if (d < 4.6 && relSp > 13 && !c.nearScored) c.near = true;
          if (c.near && d > c.prevD && d > 2.6) { c.near = false; if (c.prevD < 4.6) { c.nearScored = true; events.push({ type: 'near', d: c.prevD, speed: relSp }); } }   // one pass, one near miss
        }
      }
      c.prevD = d;
    }
    // draw
    const n = this.cars.length; this.mesh.count = n;
    for (let i = 0; i < n; i++) {
      const c = this.cars[i]; this.e.set(c.pitch || 0, c.yaw, (c.roll || 0) + (c.knock > 0 ? Math.sin(c.knock * 9) * 0.05 : 0)); this.q.setFromEuler(this.e);
      this.m4.compose(new THREE.Vector3(c.x, c.y, c.z), this.q, new THREE.Vector3(1, c.tall, c.tall > 1 ? 1.05 : 1)); this.mesh.setMatrixAt(i, this.m4);
      this.c.setHex(c.color); this.mesh.setColorAt(i, this.c);
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
      for (let k = 0; k < 4; k++) {
        const front = k < 2, s = (k % 2 ? 1 : -1) * 0.62, f = front ? 2.2 : -2.2;
        const j = (i * 4 + k) * 3; this.lpos[j] = c.x + fx * f + rx * s; this.lpos[j + 1] = c.y + 0.8; this.lpos[j + 2] = c.z + fz * f + rz * s;
        if (front) { this.lcol[j] = 1; this.lcol[j + 1] = 0.95; this.lcol[j + 2] = 0.8; } else { this.lcol[j] = 1; this.lcol[j + 1] = 0.08; this.lcol[j + 2] = 0.05; }
      }
    }
    for (let j = n * 12; j < this.lpos.length; j++) this.lpos[j] = 0;
    for (let j = n * 4; j < 320; j++) this.lpos[j * 3 + 1] = -999;
    this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.lights.geometry.attributes.position.needsUpdate = true; this.lights.geometry.attributes.color.needsUpdate = true;
  }
}
