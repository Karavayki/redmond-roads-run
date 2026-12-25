import * as THREE from 'three';

// Walkers on Overture's sidewalk lines near the player. They step back from the kerb when a car comes close.
const SHIRTS = [0x2b5fa8, 0xc23b3b, 0x2f8a57, 0xe0b23a, 0x6b4aa0, 0xeeeeee, 0x222222, 0xd96b2b, 0x3aa0b0, 0x8a8a8a];
const PANTS = [0x22324f, 0x2a2a2a, 0x4a4036, 0x6a6e74, 0x1c2a3c];
const SKIN = [0xf1c8a8, 0xd9a47c, 0xa86f48, 0x7a4a2c, 0xe8b894];

export class People {
  constructor(scene, sidewalks, terrain, max = 60) {
    this.S = sidewalks; this.T = terrain; this.max = max; this.list = [];
    const mat = new THREE.MeshLambertMaterial();
    const mk = (g) => { const m = new THREE.InstancedMesh(g, mat, max); m.count = 0; m.castShadow = true; m.frustumCulled = false; scene.add(m); return m; };
    this.torso = mk(new THREE.CylinderGeometry(0.2, 0.17, 0.62, 8).translate(0, 1.18, 0));
    this.legs = mk(new THREE.BoxGeometry(0.3, 0.84, 0.2).translate(0, 0.44, 0));
    this.head = mk(new THREE.SphereGeometry(0.13, 10, 8).translate(0, 1.64, 0));
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.c = new THREE.Color(); this.v = new THREE.Vector3(); this.sc = new THREE.Vector3(1, 1, 1);
    this.timer = 0;
    // sidewalk index by 64 m cell
    this.cells = new Map();
    this.S.list.forEach((p, i) => { for (let k = 0; k < p.length; k += 2) { const key = Math.floor(p[k] / 64) * 4096 + Math.floor(p[k + 1] / 64); let a = this.cells.get(key); if (!a) this.cells.set(key, a = []); if (a[a.length - 1] !== i) a.push(i); } });
  }
  clear() { this.list.length = 0; }
  spawn(px, pz) {
    const a = Math.random() * Math.PI * 2, d = 30 + Math.random() * 170;
    const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
    const ids = this.cells.get(Math.floor(x / 64) * 4096 + Math.floor(z / 64)); if (!ids) return;
    const id = ids[Math.floor(Math.random() * ids.length)], p = this.S.list[id]; const n = p.length / 2; if (n < 2) return;
    const k = Math.floor(Math.random() * (n - 1));
    this.list.push({ id, k, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, sp: 1.1 + Math.random() * 0.5, side: (Math.random() - 0.5) * 1.1, push: 0, ph: Math.random() * 6,
      shirt: SHIRTS[Math.floor(Math.random() * SHIRTS.length)], pants: PANTS[Math.floor(Math.random() * PANTS.length)], skin: SKIN[Math.floor(Math.random() * SKIN.length)], h: 0.92 + Math.random() * 0.16, x: 0, z: 0, yaw: 0 });
  }
  update(dt, car) {
    if (!this.S.list.length) return;
    this.timer -= dt;
    if (this.list.length < this.max && this.timer <= 0) { for (let i = 0; i < 4; i++) this.spawn(car.x, car.z); this.timer = 0.2; }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i], p = this.S.list[w.id], n = p.length / 2;
      const ax = p[2 * w.k], az = p[2 * w.k + 1], bx = p[2 * w.k + 2], bz = p[2 * w.k + 3];
      const L = Math.hypot(bx - ax, bz - az) || 1;
      w.t += w.dir * w.sp * dt / L;
      if (w.t > 1) { if (w.k < n - 2) { w.k++; w.t = 0; } else { w.t = 1; w.dir = -1; } }
      if (w.t < 0) { if (w.k > 0) { w.k--; w.t = 1; } else { w.t = 0; w.dir = 1; } }
      const dx = (bx - ax) / L, dz = (bz - az) / L;
      let x = ax + (bx - ax) * w.t - dz * w.side, z = az + (bz - az) * w.t + dx * w.side;
      // step away from a car that comes close
      const cx = x - car.x, cz = z - car.z, cd = Math.hypot(cx, cz);
      if (cd < 7) w.push = Math.min(2.2, w.push + dt * 6); else w.push = Math.max(0, w.push - dt * 0.8);
      if (w.push > 0 && cd > 0.01) { x += cx / cd * w.push; z += cz / cd * w.push; }
      w.x = x; w.z = z; w.yaw = Math.atan2(-dx * w.dir, -dz * w.dir); w.ph += dt * w.sp * 6.5;
      if (cd > 260) this.list.splice(i, 1);
    }
    const n = this.list.length; this.torso.count = this.legs.count = this.head.count = n;
    for (let i = 0; i < n; i++) {
      const w = this.list[i]; const bob = Math.abs(Math.sin(w.ph)) * 0.05;
      this.v.set(w.x, this.T.H(w.x, w.z) + 0.3 + bob, w.z); this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, w.yaw + Math.sin(w.ph) * 0.08); this.sc.set(1, w.h, 1);
      this.m4.compose(this.v, this.q, this.sc);
      this.torso.setMatrixAt(i, this.m4); this.legs.setMatrixAt(i, this.m4); this.head.setMatrixAt(i, this.m4);
      this.torso.setColorAt(i, this.c.setHex(w.shirt)); this.legs.setColorAt(i, this.c.setHex(w.pants)); this.head.setColorAt(i, this.c.setHex(w.skin));
    }
    for (const m of [this.torso, this.legs, this.head]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
}
