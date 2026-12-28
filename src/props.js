import * as THREE from 'three';
import { patch, hashInt } from './shared.js';

export const PROP_INFO = [
  { name: 'street lamp', pts: 30, smash: true, r: 0.35, heavy: 0.35 },
  { name: 'fire hydrant', pts: 60, smash: true, r: 0.4, heavy: 0.15 },
  { name: 'traffic signal', pts: 50, smash: true, r: 0.4, heavy: 0.45 },
  { name: 'bus stop', pts: 80, smash: true, r: 1.4, heavy: 0.3 },
  { name: 'power pole', pts: 0, smash: false, r: 0.4, heavy: 1 },
  { name: 'bench', pts: 25, smash: true, r: 0.9, heavy: 0.1 },
  { name: 'stop sign', pts: 25, smash: true, r: 0.3, heavy: 0.08 },
  { name: 'trash can', pts: 15, smash: true, r: 0.4, heavy: 0.05 },
  { name: 'bollard', pts: 10, smash: true, r: 0.25, heavy: 0.12 },
  { name: 'mailbox', pts: 40, smash: true, r: 0.5, heavy: 0.1 },
];
function col(g, hex, emis = 0) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count;
  const c = new THREE.Color(hex);
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    a[4 * i] = c.r;
    a[4 * i + 1] = c.g;
    a[4 * i + 2] = c.b;
    a[4 * i + 3] = emis;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  g.deleteAttribute('uv');
  return g;
}
function merge(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3),
    nor = new Float32Array(n * 3),
    c = new Float32Array(n * 4);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    c.set(g.attributes.color.array, o * 4);
    o += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 4));
  g.computeBoundingSphere();
  return g;
}
const B = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const Cy = (r1, r2, h, s, x, y, z) => new THREE.CylinderGeometry(r1, r2, h, s).translate(x, y, z);
export function propGeometries() {
  const grey = 0x6b7075,
    dark = 0x34383c;
  return [
    merge([
      col(Cy(0.08, 0.13, 7.6, 6, 0, 3.8, 0), grey),
      col(B(0.1, 0.1, 1.8, 0, 7.5, 0.8), grey),
      col(B(0.35, 0.18, 0.7, 0, 7.4, 1.6), dark),
      col(B(0.28, 0.04, 0.6, 0, 7.29, 1.6), 0xfff0c8, 1),
    ]),
    merge([
      col(Cy(0.17, 0.2, 0.62, 8, 0, 0.31, 0), 0xc8281e),
      col(Cy(0.2, 0.17, 0.12, 8, 0, 0.68, 0), 0xd8c020),
      col(B(0.52, 0.1, 0.1, 0, 0.42, 0), 0xc8281e),
    ]),
    merge([
      col(Cy(0.12, 0.15, 5.6, 6, 0, 2.8, 0), 0x8a8c80),
      col(B(0.12, 0.14, 5, 0, 5.4, 2.5), 0x8a8c80),
      col(B(0.36, 1.05, 0.32, 0, 4.9, 4.6), 0x30302a),
      col(B(0.2, 0.2, 0.05, 0, 5.25, 4.44), 0xff3020, 0.9),
      col(B(0.2, 0.2, 0.05, 0, 4.9, 4.44), 0xffb020, 0.3),
      col(B(0.2, 0.2, 0.05, 0, 4.55, 4.44), 0x30ff70, 0.9),
    ]),
    merge([
      col(B(0.1, 2.5, 0.1, -1.6, 1.25, -0.6), grey),
      col(B(0.1, 2.5, 0.1, 1.6, 1.25, -0.6), grey),
      col(B(3.6, 0.12, 1.6, 0, 2.55, 0), 0x3a4048),
      col(B(3.3, 1.9, 0.04, 0, 1.25, -0.65), 0x9cc0d0, 0.05),
      col(B(2.8, 0.1, 0.45, 0, 0.5, -0.4), 0x5a3a28),
      col(Cy(0.05, 0.05, 2.6, 5, 2.1, 1.3, 0.6), grey),
      col(B(0.05, 0.5, 0.5, 2.1, 2.5, 0.6), 0x2060b0, 0.2),
    ]),
    merge([
      col(Cy(0.13, 0.18, 10, 6, 0, 5, 0), 0x6a4c34),
      col(B(2.4, 0.12, 0.12, 0, 9.2, 0), 0x5a4030),
      col(Cy(0.1, 0.1, 0.25, 5, -1, 9.4, 0), 0x88a0a8),
      col(Cy(0.1, 0.1, 0.25, 5, 1, 9.4, 0), 0x88a0a8),
    ]),
    merge([
      col(B(1.6, 0.06, 0.45, 0, 0.45, 0), 0x7a5232),
      col(B(1.6, 0.4, 0.05, 0, 0.75, -0.22), 0x7a5232),
      col(B(0.08, 0.45, 0.4, -0.7, 0.22, 0), dark),
      col(B(0.08, 0.45, 0.4, 0.7, 0.22, 0), dark),
    ]),
    merge([
      col(Cy(0.04, 0.04, 2.3, 5, 0, 1.15, 0), grey),
      col(
        new THREE.CylinderGeometry(0.38, 0.38, 0.04, 8)
          .rotateX(Math.PI / 2)
          .rotateY(Math.PI / 8)
          .translate(0, 2.2, 0.03),
        0xc01818,
        0.15,
      ),
    ]),
    merge([col(Cy(0.28, 0.24, 0.95, 8, 0, 0.48, 0), 0x2a5a34)]),
    merge([col(Cy(0.11, 0.11, 0.95, 6, 0, 0.48, 0), 0xe0b020), col(Cy(0.115, 0.115, 0.12, 6, 0, 0.75, 0), 0xe8e8e0)]),
    merge([
      col(B(0.5, 1.0, 0.45, 0, 0.5, 0), 0x2050a0),
      col(
        Cy(0.25, 0.25, 0.45, 8, 0, 1.0, 0)
          .rotateX(Math.PI / 2)
          .translate(0, 0, 0),
        0x2050a0,
      ),
    ]),
  ];
}
export function propMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  return patch(m, {
    sky: 1,
    vert: 'varying float vEm;',
    vertMain: 'vEm = color.a;',
    frag: 'varying float vEm;',
    emissive:
      'totalEmissiveRadiance += diffuseColor.rgb * vEm * (0.25 + 1.6 * uNight) + lampLight(vWP) * diffuseColor.rgb * 1.5;',
  });
}

export class Props {
  constructor(D, terrain, roads, scene, buildings = null) {
    this.B = buildings;
    this.T = terrain;
    this.roads = roads;
    this.scene = scene;
    this.p = this.clearRoads(D.props, roads);
    this.n = this.p.length / 3;
    this.broken = new Uint8Array(this.n);
    this.grid = new Map();
    const C = 16;
    this.C = C;
    for (let i = 0; i < this.n; i++) {
      const key = Math.floor(this.p[3 * i] / C) * 100003 + Math.floor(this.p[3 * i + 1] / C);
      let l = this.grid.get(key);
      if (!l) this.grid.set(key, (l = []));
      l.push(i);
    }
    this.geos = propGeometries();
    this.mat = propMaterial();
    this.slot = new Map(); // prop index -> [mesh, instance]
    this.debris = [];
    this.geysers = [];
    this.yaw = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const x = this.p[3 * i],
        z = this.p[3 * i + 1],
        t = this.p[3 * i + 2];
      const nr = t === 2 || t === 3 || t === 5 || t === 0 || t === 6 ? roads.nearest(x, z, 30) : null;
      if (nr) {
        // face the road
        const tx = nr.px - x,
          tz = nr.pz - z;
        this.yaw[i] = Math.atan2(tx, tz);
        if (t === 6) this.yaw[i] = Math.atan2(-nr.dirx, -nr.dirz);
      } else this.yaw[i] = hashInt(i, 3) * 6.283;
    }
    this.initSpray();
  }
  // No post, hydrant, bench or sign stands on a road or in a junction. One that does is moved the short way to
  // just past the kerb (or onto a median wide enough to hold it); if that lands on another road or next to
  // another object, it is removed. Returns the cleaned list; the counts are kept for the play-test.
  clearRoads(src, roads) {
    const out = [];
    const placed = new Map();
    const C = 4;
    let moved = 0,
      removed = 0,
      before = 0;
    const key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
    const crowded = (x, z) => {
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const l = placed.get(key(x, z) + a * 100003 + b);
          if (l) for (const [px, pz] of l) if (Math.hypot(px - x, pz - z) < 0.9) return true;
        }
      return false;
    };
    for (let i = 0; i < src.length / 3; i++) {
      let x = src[3 * i],
        z = src[3 * i + 1];
      const t = src[3 * i + 2];
      const m = PROP_INFO[t].r + 0.35;
      let hit = roads.blocks(x, z, m),
        ok = !hit;
      if (hit) {
        before++;
        for (let it = 0; it < 4 && hit; it++) {
          if (hit.kind === 'road') {
            const d = hit.out - hit.across + Math.sign(hit.out) * 0.05;
            x += -hit.uz * d;
            z += hit.ux * d;
          } else {
            const dx = x - hit.nx,
              dz = z - hit.nz,
              l = Math.hypot(dx, dz) || 1;
            x = hit.nx + (dx / l) * (hit.r + 0.05);
            z = hit.nz + (dz / l) * (hit.r + 0.05);
          }
          hit = roads.blocks(x, z, m);
        }
        ok = !hit && !crowded(x, z) && Math.hypot(x - src[3 * i], z - src[3 * i + 1]) < 14;
        if (ok) moved++;
        else removed++;
      } else if (crowded(x, z)) {
        ok = false;
      }
      if (ok && this.B && this.B.insideAny(x, z, null)) {
        ok = false;
        removed++;
      } // never inside a building
      if (ok && this.B) {
        // nor standing against a wall (a clear metre at least): stepped out from it, or left out if that lands on a road
        let w = this.B.collide(x, z, PROP_INFO[t].r + 1.0, null);
        if (w) {
          for (let it = 0; it < 3 && w; it++) {
            x += w.nx * (w.depth + 0.05);
            z += w.nz * (w.depth + 0.05);
            w = this.B.collide(x, z, PROP_INFO[t].r + 1.0, null);
          }
          if (w || roads.blocks(x, z, m) || this.B.insideAny(x, z, null) || crowded(x, z)) {
            ok = false;
            removed++;
          } else {
            moved++;
            this.offWalls = (this.offWalls || 0) + 1;
          }
        }
      }
      if (!ok) continue;
      out.push(x, z, t);
      const k = key(x, z);
      let l = placed.get(k);
      if (!l) placed.set(k, (l = []));
      l.push([x, z]);
    }
    this.roadStats = { onRoadBefore: before, moved, removed };
    return Float32Array.from(out);
  }
  chunkMeshes(ids) {
    const by = Array.from({ length: 10 }, () => []);
    for (const i of ids) if (!this.broken[i]) by[this.p[3 * i + 2]].push(i);
    const out = [];
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3(1, 1, 1),
      v = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0);
    by.forEach((list, t) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(this.geos[t], this.mat, list.length);
      list.forEach((i, k) => {
        const x = this.p[3 * i],
          z = this.p[3 * i + 1];
        q.setFromAxisAngle(up, this.yaw[i]);
        v.set(x, this.T.H(x, z) - 0.05, z);
        m4.compose(v, q, s);
        im.setMatrixAt(k, m4);
        this.slot.set(i, [im, k]);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = t === 0 || t === 2 || t === 3 || t === 4;
      im.computeBoundingSphere();
      out.push(im);
    });
    return out;
  }
  forget(ids) {
    for (const i of ids) this.slot.delete(i);
  }
  near(x, z, r = 4) {
    const res = [];
    const C = this.C;
    for (let a = Math.floor((x - r) / C); a <= Math.floor((x + r) / C); a++)
      for (let b = Math.floor((z - r) / C); b <= Math.floor((z + r) / C); b++) {
        const l = this.grid.get(a * 100003 + b);
        if (!l) continue;
        for (const i of l) if (!this.broken[i]) res.push(i);
      }
    return res;
  }
  // a new run: everything smashed stands again. Returns the positions of what was broken, so the chunks
  // that hold them can be built again with it standing.
  restore() {
    const at = [];
    for (let i = 0; i < this.n; i++)
      if (this.broken[i]) {
        at.push([this.p[3 * i], this.p[3 * i + 1]]);
        this.broken[i] = 0;
      }
    for (const d of this.debris) this.scene.remove(d.mesh);
    this.debris.length = 0;
    this.geysers.length = 0;
    return at;
  }
  smash(i, vx, vz, vy = 3) {
    if (this.broken[i]) return;
    this.broken[i] = 1;
    const s = this.slot.get(i);
    if (s) {
      const [im, k] = s;
      const m4 = new THREE.Matrix4().makeScale(0, 0, 0);
      im.setMatrixAt(k, m4);
      im.instanceMatrix.needsUpdate = true;
    }
    const t = this.p[3 * i + 2],
      x = this.p[3 * i],
      z = this.p[3 * i + 1];
    const mesh = new THREE.Mesh(this.geos[t], this.mat);
    mesh.position.set(x, this.T.H(x, z), z);
    mesh.rotation.y = this.yaw[i];
    mesh.castShadow = true;
    this.scene.add(mesh);
    const sp = Math.hypot(vx, vz);
    this.debris.push({
      mesh,
      vx: vx * 0.8 + (Math.random() - 0.5) * 2,
      vz: vz * 0.8 + (Math.random() - 0.5) * 2,
      vy: vy + sp * 0.12,
      wx: (Math.random() - 0.5) * 6,
      wz: (Math.random() - 0.5) * 6,
      life: 9,
      ground: false,
    });
    if (t === 1) this.geysers.push({ x, z, y: this.T.H(x, z), life: 9 });
  }
  initSpray() {
    const N = 900;
    this.sprayN = N;
    const g = new THREE.BufferGeometry();
    this.sprayPos = new Float32Array(N * 3);
    this.sprayVel = new Float32Array(N * 3);
    this.sprayLife = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3));
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const cx = cv.getContext('2d');
    const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = gr;
    cx.fillRect(0, 0, 64, 64);
    this.spray = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 0.5,
        map: new THREE.CanvasTexture(cv),
        color: 0xd8ecff,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    this.spray.frustumCulled = false;
    this.scene.add(this.spray);
    this.sprayI = 0;
    for (let i = 0; i < N; i++) this.sprayPos[3 * i + 1] = -999;
  }
  update(dt) {
    for (let k = this.debris.length - 1; k >= 0; k--) {
      const d = this.debris[k];
      d.life -= dt;
      const m = d.mesh;
      if (!d.ground) {
        d.vy -= 18 * dt;
        m.position.x += d.vx * dt;
        m.position.z += d.vz * dt;
        m.position.y += d.vy * dt;
        m.rotation.x += d.wx * dt;
        m.rotation.z += d.wz * dt;
        const gy = this.T.H(m.position.x, m.position.z);
        if (m.position.y < gy) {
          m.position.y = gy;
          d.vy *= -0.3;
          d.vx *= 0.5;
          d.vz *= 0.5;
          d.wx *= 0.5;
          d.wz *= 0.5;
          if (Math.abs(d.vy) < 1.5) {
            d.ground = true;
            m.rotation.x = (Math.round(m.rotation.x / (Math.PI / 2)) * Math.PI) / 2;
            m.rotation.z = (Math.PI / 2) * (m.rotation.z > 0 ? 1 : -1);
          }
        }
      }
      if (d.life < 1.5) m.scale.setScalar(Math.max(0.001, d.life / 1.5));
      if (d.life <= 0) {
        this.scene.remove(m);
        this.debris.splice(k, 1);
      }
    }
    for (let k = this.geysers.length - 1; k >= 0; k--) {
      const g = this.geysers[k];
      g.life -= dt;
      if (g.life <= 0) {
        this.geysers.splice(k, 1);
        continue;
      }
      const n = Math.floor(dt * 160);
      for (let j = 0; j < n; j++) {
        const i = (this.sprayI = (this.sprayI + 1) % this.sprayN);
        this.sprayPos[3 * i] = g.x;
        this.sprayPos[3 * i + 1] = g.y + 0.4;
        this.sprayPos[3 * i + 2] = g.z;
        const a = Math.random() * 6.283,
          s = Math.random() * 1.2;
        this.sprayVel[3 * i] = Math.cos(a) * s;
        this.sprayVel[3 * i + 1] = 9 + Math.random() * 5 * Math.min(1, g.life / 3);
        this.sprayVel[3 * i + 2] = Math.sin(a) * s;
        this.sprayLife[i] = 2.2;
      }
    }
    let any = false;
    for (let i = 0; i < this.sprayN; i++) {
      if (this.sprayLife[i] <= 0) continue;
      any = true;
      this.sprayLife[i] -= dt;
      this.sprayVel[3 * i + 1] -= 9.8 * dt;
      this.sprayPos[3 * i] += this.sprayVel[3 * i] * dt;
      this.sprayPos[3 * i + 1] += this.sprayVel[3 * i + 1] * dt;
      this.sprayPos[3 * i + 2] += this.sprayVel[3 * i + 2] * dt;
      if (this.sprayLife[i] <= 0) this.sprayPos[3 * i + 1] = -999;
    }
    if (any || this._any) this.spray.geometry.attributes.position.needsUpdate = true;
    this._any = any;
  }
  // street-lamp light map + glowing lamp heads for night driving
  lampLight(extent, D) {
    const [x0, z0, x1, z1] = extent;
    const W = 4096,
      Hh = Math.round((W * (z1 - z0)) / (x1 - x0));
    const ppm = W / (x1 - x0);
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hh;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#000';
    cx.fillRect(0, 0, W, Hh);
    cx.globalCompositeOperation = 'lighter';
    const spot = document.createElement('canvas');
    spot.width = spot.height = 64;
    const sx = spot.getContext('2d');
    const gr = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,190,110,0.55)');
    gr.addColorStop(0.45, 'rgba(255,170,90,0.22)');
    gr.addColorStop(1, 'rgba(255,150,70,0)');
    sx.fillStyle = gr;
    sx.fillRect(0, 0, 64, 64);
    const heads = [];
    for (let i = 0; i < this.n; i++) {
      const t = this.p[3 * i + 2];
      if (t !== 0 && t !== 3) continue;
      const x = this.p[3 * i],
        z = this.p[3 * i + 1],
        yw = this.yaw[i];
      const hx = x + Math.sin(yw) * 1.6,
        hz = z + Math.cos(yw) * 1.6;
      const r = (t === 0 ? 17 : 6) * ppm;
      cx.drawImage(spot, (hx - x0) * ppm - r, (hz - z0) * ppm - r, 2 * r, 2 * r);
      if (t === 0) heads.push(hx, this.T.H(x, z) + 7.25, hz);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(heads, 3));
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gx = gc.getContext('2d');
    const g2 = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g2.addColorStop(0, 'rgba(255,240,210,1)');
    g2.addColorStop(0.2, 'rgba(255,200,130,0.6)');
    g2.addColorStop(1, 'rgba(255,160,80,0)');
    gx.fillStyle = g2;
    gx.fillRect(0, 0, 64, 64);
    const glow = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 3.2,
        map: new THREE.CanvasTexture(gc),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0,
      }),
    );
    glow.frustumCulled = false;
    return { tex, glow };
  }
}
