import * as THREE from 'three';
import { hashInt } from './shared.js';

// ---------- the trees of one chunk ----------
export class Trees {
  constructor(D, terrain) {
    this.T = terrain; this.mask = D.treemask; this.t = D.meta.terrain;
    this.real = D.trees; this.block = null;
    this.realGrid = new Map(); const C = 32;
    for (let i = 0; i < this.real.length / 4; i++) {
      const key = Math.floor(this.real[4 * i] / C) * 100003 + Math.floor(this.real[4 * i + 1] / C);
      let l = this.realGrid.get(key); if (!l) this.realGrid.set(key, l = []); l.push(i);
    }
  }
  // drop the mapped trees whose trunk would stand on a road or in a junction
  setBlock(f) {
    this.block = f; const keep = [];
    for (let i = 0; i < this.real.length / 4; i++) { const x = this.real[4 * i], z = this.real[4 * i + 1]; if (!f(x, z)) keep.push(x, z, this.real[4 * i + 2], this.real[4 * i + 3]); }
    this.realRemoved = this.real.length / 4 - keep.length; this.real = Float32Array.from(keep);
    this.realGrid = new Map(); const C = 32;
    for (let i = 0; i < this.real.length / 4; i++) { const key = Math.floor(this.real[4 * i] / C) * 100003 + Math.floor(this.real[4 * i + 1] / C); let l = this.realGrid.get(key); if (!l) this.realGrid.set(key, l = []); l.push(i); }
  }
  // the scattered trees of mask cell (i, j): deterministic, so drawing and collisions agree
  cellTrees(i, j, out) {
    const t = this.t; if (i < 0 || j < 0 || i >= t.nz || j >= t.nx) return;
    const v = this.mask[i * t.nx + j]; if (!v) return;
    const dens = v === 3 ? 0.8 : v === 2 ? 0.5 : 0.38;
    const r = hashInt(i, j);
    const n = r < dens * 0.25 ? 2 : r < dens ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const hx = hashInt(i * 7 + k, j * 13 + 1), hz = hashInt(i * 11 + 3, j * 5 + k), ht = hashInt(i + k * 31, j * 3 + 7);
      const x = t.x0 + (j - 0.5 + hx) * t.cell, z = t.z0 + (i - 0.5 + hz) * t.cell;
      let type = v === 1 ? (ht < 0.8 ? 2 : 1) : (ht < (v === 3 ? 0.78 : 0.68) ? 0 : 1);
      if (this.block && this.block(x, z)) continue;     // no trunk stands on a road
      out.push(x, z, type, 0.75 + hashInt(j, i * 3) * 0.75);
    }
  }
  chunkTrees(i0, j0, n) { const st = {}; this.chunkTreesStep(st, i0, j0, n, Infinity); return st.out; }
  // the same a row of cells at a time: true once st.out holds the chunk's trees, false when the deadline (a
  // performance.now() time) came first; the next call carries on from the next row
  chunkTreesStep(st, i0, j0, n, deadline) {
    if (!st.out) { st.out = []; st.i = i0; }
    const out = st.out;
    for (; st.i < i0 + n; st.i++) { if (st.i > i0 && performance.now() > deadline) return false; for (let j = j0; j < j0 + n; j++) this.cellTrees(st.i, j, out); }
    const t = this.t, xa = t.x0 + (j0 - 0.5) * t.cell, xb = xa + n * t.cell, za = t.z0 + (i0 - 0.5) * t.cell, zb = za + n * t.cell;
    for (let ci = Math.floor(xa / 32); ci <= Math.floor(xb / 32); ci++) for (let cj = Math.floor(za / 32); cj <= Math.floor(zb / 32); cj++) {
      const l = this.realGrid.get(ci * 100003 + cj); if (!l) continue;
      for (const k of l) { const x = this.real[4 * k], z = this.real[4 * k + 1]; if (x >= xa && x < xb && z >= za && z < zb) out.push(x, z, this.real[4 * k + 2], this.real[4 * k + 3]); }
    }
    st.done = true; return true;
  }
  // trunks near (x, z) for collisions: [x, z, r]
  near(x, z, rad = 6) {
    const t = this.t, res = [];
    const j0 = Math.round((x - t.x0) / t.cell), i0 = Math.round((z - t.z0) / t.cell), tmp = [];
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) this.cellTrees(i, j, tmp);
    const C = 32, ci = Math.floor(x / C), cj = Math.floor(z / C);
    for (let a = ci - 1; a <= ci + 1; a++) for (let b = cj - 1; b <= cj + 1; b++) { const l = this.realGrid.get(a * 100003 + b); if (l) for (const k of l) tmp.push(this.real[4 * k], this.real[4 * k + 1], this.real[4 * k + 2], this.real[4 * k + 3]); }
    for (let k = 0; k < tmp.length; k += 4) if (tmp[k + 2] !== 2 && Math.abs(tmp[k] - x) < rad && Math.abs(tmp[k + 1] - z) < rad) res.push(tmp[k], tmp[k + 1], 0.35 * tmp[k + 3] + 0.15);
    return res;
  }
}

// ---------- water ----------
export function waterMaterial() {
  const m = new THREE.ShaderMaterial({
    fog: true, transparent: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 }, uSunDir: { value: new THREE.Vector3() }, uSkyCol: { value: new THREE.Color() }, uLampMap: { value: null }, uExtent: { value: new THREE.Vector4() } }]),
    vertexShader: /* glsl */`
      attribute float aKind; varying vec3 vWP; varying float vKind;
      #include <fog_pars_vertex>
      void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vKind = aKind; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uNight; uniform vec3 uSunDir, uSkyCol; uniform sampler2D uLampMap; uniform vec4 uExtent;
      varying vec3 vWP; varying float vKind;
      #include <fog_pars_fragment>
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), u.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), u.x), u.y); }
      float wav(vec2 p){ return vn(p * 0.25 + vec2(uTime * 0.12, uTime * 0.05)) * 0.6 + vn(p * 0.7 - vec2(uTime * 0.2, -uTime * 0.13)) * 0.3 + vn(p * 2.1 + uTime * 0.4) * 0.1; }
      void main(){
        vec2 p = vWP.xz * (abs(vKind - 3.0) < 0.5 ? 1.8 : 1.0); float e = 0.6;   // rivers and creeks: smaller, busier ripples
        vec3 n = normalize(vec3(wav(p - vec2(e, 0.0)) - wav(p + vec2(e, 0.0)), 1.2, wav(p - vec2(0.0, e)) - wav(p + vec2(0.0, e))));
        vec3 v = normalize(cameraPosition - vWP);
        bool flow = abs(vKind - 3.0) < 0.5;
        float fr = flow ? pow(1.0 - max(dot(n, v), 0.0), 5.0) * 0.5 + 0.08 : pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.85 + 0.12;   // rivers seen low down stay blue, not sky-white
        vec3 deep = abs(vKind - 1.0) < 0.5 ? vec3(0.1, 0.55, 0.62) : abs(vKind - 3.0) < 0.5 ? vec3(0.06, 0.22, 0.30) : vec3(0.03, 0.12, 0.16);
        vec3 sky = mix(uSkyCol * 0.8, uSkyCol * 1.15, n.y) * (flow ? 0.75 : 1.0);
        vec3 col = mix(deep, sky, fr);
        vec3 h = normalize(normalize(uSunDir) + v);
        col += pow(max(dot(n, h), 0.0), 220.0) * vec3(1.0, 0.95, 0.85) * 2.5 * (1.0 - uNight) * step(0.0, uSunDir.y);
        vec2 luv = (vWP.xz - uExtent.xy) / uExtent.zw; col += texture2D(uLampMap, luv + n.xz * 0.002).rgb * uNight * 1.4;
        col *= 1.0 - 0.75 * uNight;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.userData.shared = true;
  return m;
}
export function waterGeometry(polys) {
  const pos = [], kind = [], idx = []; let base = 0;
  for (const w of polys) {
    const toV = (a) => { const r = []; for (let k = 0; k < a.length / 2; k++) r.push(new THREE.Vector2(a[2 * k], a[2 * k + 1])); return r; };
    const ext = toV(w.ext), holes = w.holes.map(toV);
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(ext, holes); } catch (e) { continue; }
    const all = ext.concat(...holes);
    all.forEach((v, k) => { pos.push(v.x, w.levels ? w.levels[k] : w.level, v.y); kind.push(w.kind); });   // rivers: level per vertex
    for (const [a, b, c] of tris) {
      const ax = all[a].x, az = all[a].y, bx = all[b].x, bz = all[b].y, cx = all[c].x, cz = all[c].y;
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (ny > 0) idx.push(base + a, base + b, base + c); else idx.push(base + a, base + c, base + b);
    }
    base += all.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx); g.computeBoundingSphere(); return g;
}
// is (x,z) in water, and how deep? (point in polygon over a coarse grid)
export class WaterIndex {
  constructor(polys) {
    this.polys = polys; this.grid = new Map(); const C = 64; this.C = C;
    polys.forEach((w, i) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < w.ext.length; k += 2) { x0 = Math.min(x0, w.ext[k]); x1 = Math.max(x1, w.ext[k]); z0 = Math.min(z0, w.ext[k + 1]); z1 = Math.max(z1, w.ext[k + 1]); }
      w.bb = [x0, z0, x1, z1];
      for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) { const key = a * 100003 + b; let l = this.grid.get(key); if (!l) this.grid.set(key, l = []); l.push(i); }
    });
  }
  // what at() would say anywhere in the box [x0, x1] x [z0, z1]: 'dry' (no water anywhere in it), 'wet' (all of it in
  // one water) or 'edge' (a shore crosses it: ask point by point). One pass over the nearby shores per box, instead
  // of one per point, which for a long shoreline was most of the cost of placing grass
  boxState(x0, z0, x1, z1) {
    const seen = this._seen || (this._seen = new Set()); seen.clear();
    const cross = (R) => { for (let k = 0, m = R.length / 2, j = m - 1; k < m; j = k++) { const ax = R[2 * j], az = R[2 * j + 1], bx = R[2 * k], bz = R[2 * k + 1];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
      const sd = (qx, qz) => (bx - ax) * (qz - az) - (bz - az) * (qx - ax), s1 = sd(x0, z0), s2 = sd(x1, z0), s3 = sd(x0, z1), s4 = sd(x1, z1);
      if (Math.min(s1, s2, s3, s4) <= 0 && Math.max(s1, s2, s3, s4) >= 0) return true; } return false; };
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    for (let a = Math.floor(x0 / this.C); a <= Math.floor(x1 / this.C); a++) for (let b = Math.floor(z0 / this.C); b <= Math.floor(z1 / this.C); b++) {
      const l = this.grid.get(a * 100003 + b); if (!l) continue;
      for (const i of l) { if (seen.has(i)) continue; seen.add(i); const w = this.polys[i], bb = w.bb; if (bb[0] > x1 || bb[2] < x0 || bb[1] > z1 || bb[3] < z0) continue;
        if (cross(w.ext) || w.holes.some(cross)) return 'edge';
        if (inRing(w.ext, cx, cz) && !w.holes.some((h) => inRing(h, cx, cz))) return 'wet'; }
    }
    return 'dry';
  }
  at(x, z) {
    const l = this.grid.get(Math.floor(x / this.C) * 100003 + Math.floor(z / this.C)); if (!l) return null;
    for (const i of l) {
      const w = this.polys[i]; if (x < w.bb[0] || x > w.bb[2] || z < w.bb[1] || z > w.bb[3]) continue;
      if (inRing(w.ext, x, z) && !w.holes.some((h) => inRing(h, x, z))) return w;
    }
    return null;
  }
}
function inRing(R, x, z) { let c = false; const m = R.length / 2; for (let k = 0, j = m - 1; k < m; j = k++) { const xi = R[2 * k], zi = R[2 * k + 1], xj = R[2 * j], zj = R[2 * j + 1]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; }
