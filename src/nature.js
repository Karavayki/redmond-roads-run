import * as THREE from 'three';
import { hashInt } from './shared.js';

// ---------- the trees of one chunk ----------
export class Trees {
  constructor(D, terrain) {
    this.T = terrain;
    this.mask = D.treemask;
    this.t = D.meta.terrain;
    this.real = D.trees;
    this.block = null;
    this.realGrid = new Map();
    const C = 32;
    for (let i = 0; i < this.real.length / 4; i++) {
      const key = Math.floor(this.real[4 * i] / C) * 100003 + Math.floor(this.real[4 * i + 1] / C);
      let l = this.realGrid.get(key);
      if (!l) this.realGrid.set(key, (l = []));
      l.push(i);
    }
  }
  // drop the mapped trees whose trunk would stand on a road or in a junction
  setBlock(f) {
    this.block = f;
    const keep = [];
    for (let i = 0; i < this.real.length / 4; i++) {
      const x = this.real[4 * i],
        z = this.real[4 * i + 1];
      if (!f(x, z)) keep.push(x, z, this.real[4 * i + 2], this.real[4 * i + 3]);
    }
    this.realRemoved = this.real.length / 4 - keep.length;
    this.real = Float32Array.from(keep);
    this.realGrid = new Map();
    const C = 32;
    for (let i = 0; i < this.real.length / 4; i++) {
      const key = Math.floor(this.real[4 * i] / C) * 100003 + Math.floor(this.real[4 * i + 1] / C);
      let l = this.realGrid.get(key);
      if (!l) this.realGrid.set(key, (l = []));
      l.push(i);
    }
  }
  // the scattered trees of mask cell (i, j): deterministic, so drawing and collisions agree
  cellTrees(i, j, out) {
    const t = this.t;
    if (i < 0 || j < 0 || i >= t.nz || j >= t.nx) return;
    const v = this.mask[i * t.nx + j];
    if (!v) return;
    const dens = v === 3 ? 0.8 : v === 2 ? 0.5 : 0.38;
    const r = hashInt(i, j);
    const n = r < dens * 0.25 ? 2 : r < dens ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const hx = hashInt(i * 7 + k, j * 13 + 1),
        hz = hashInt(i * 11 + 3, j * 5 + k),
        ht = hashInt(i + k * 31, j * 3 + 7);
      const x = t.x0 + (j - 0.5 + hx) * t.cell,
        z = t.z0 + (i - 0.5 + hz) * t.cell;
      let type = v === 1 ? (ht < 0.8 ? 2 : 1) : ht < (v === 3 ? 0.78 : 0.68) ? 0 : 1;
      if (this.block && this.block(x, z)) continue; // no trunk stands on a road
      out.push(x, z, type, 0.75 + hashInt(j, i * 3) * 0.75);
    }
  }
  chunkTrees(i0, j0, n) {
    const st = {};
    this.chunkTreesStep(st, i0, j0, n, Infinity);
    return st.out;
  }
  // the same a row of cells at a time: true once st.out holds the chunk's trees, false when the deadline (a
  // performance.now() time) came first; the next call carries on from the next row
  chunkTreesStep(st, i0, j0, n, deadline) {
    if (!st.out) {
      st.out = [];
      st.i = i0;
    }
    const out = st.out;
    for (; st.i < i0 + n; st.i++) {
      if (st.i > i0 && performance.now() > deadline) return false;
      for (let j = j0; j < j0 + n; j++) this.cellTrees(st.i, j, out);
    }
    const t = this.t,
      xa = t.x0 + (j0 - 0.5) * t.cell,
      xb = xa + n * t.cell,
      za = t.z0 + (i0 - 0.5) * t.cell,
      zb = za + n * t.cell;
    for (let ci = Math.floor(xa / 32); ci <= Math.floor(xb / 32); ci++)
      for (let cj = Math.floor(za / 32); cj <= Math.floor(zb / 32); cj++) {
        const l = this.realGrid.get(ci * 100003 + cj);
        if (!l) continue;
        for (const k of l) {
          const x = this.real[4 * k],
            z = this.real[4 * k + 1];
          if (x >= xa && x < xb && z >= za && z < zb) out.push(x, z, this.real[4 * k + 2], this.real[4 * k + 3]);
        }
      }
    st.done = true;
    return true;
  }
  // trunks near (x, z) for collisions: [x, z, r]
  near(x, z, rad = 6) {
    const t = this.t,
      res = [];
    const j0 = Math.round((x - t.x0) / t.cell),
      i0 = Math.round((z - t.z0) / t.cell),
      tmp = [];
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) this.cellTrees(i, j, tmp);
    const C = 32,
      ci = Math.floor(x / C),
      cj = Math.floor(z / C);
    for (let a = ci - 1; a <= ci + 1; a++)
      for (let b = cj - 1; b <= cj + 1; b++) {
        const l = this.realGrid.get(a * 100003 + b);
        if (l) for (const k of l) tmp.push(this.real[4 * k], this.real[4 * k + 1], this.real[4 * k + 2], this.real[4 * k + 3]);
      }
    for (let k = 0; k < tmp.length; k += 4)
      if (tmp[k + 2] !== 2 && Math.abs(tmp[k] - x) < rad && Math.abs(tmp[k + 1] - z) < rad)
        res.push(tmp[k], tmp[k + 1], 0.35 * tmp[k + 3] + 0.15);
    return res;
  }
}

// ---------- water ----------
export function waterMaterial() {
  const m = new THREE.ShaderMaterial({
    fog: true,
    transparent: false,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uNight: { value: 0 },
        uSunDir: { value: new THREE.Vector3() },
        uSkyCol: { value: new THREE.Color() },
        uLampMap: { value: null },
        uExtent: { value: new THREE.Vector4() },
      },
    ]),
    vertexShader: /* glsl */ `
      attribute float aKind; varying vec3 vWP; varying float vKind;
      #include <fog_pars_vertex>
      void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vKind = aKind; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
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
  const pos = [],
    kind = [],
    idx = [];
  let base = 0;
  for (const w of polys) {
    const toV = (a) => {
      const r = [];
      for (let k = 0; k < a.length / 2; k++) r.push(new THREE.Vector2(a[2 * k], a[2 * k + 1]));
      return r;
    };
    const ext = toV(w.ext),
      holes = w.holes.map(toV);
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(ext, holes);
    } catch (e) {
      continue;
    }
    const all = ext.concat(...holes);
    all.forEach((v, k) => {
      pos.push(v.x, w.levels ? w.levels[k] : w.level, v.y);
      kind.push(w.kind);
    }); // rivers: level per vertex
    for (const [a, b, c] of tris) {
      const ax = all[a].x,
        az = all[a].y,
        bx = all[b].x,
        bz = all[b].y,
        cx = all[c].x,
        cz = all[c].y;
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (ny > 0) idx.push(base + a, base + b, base + c);
      else idx.push(base + a, base + c, base + b);
    }
    base += all.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
// is (x,z) in water, and how deep? (point in polygon over a coarse grid)
export class WaterIndex {
  constructor(polys) {
    this.polys = polys;
    this.grid = new Map();
    const C = 64;
    this.C = C;
    polys.forEach((w, i) => {
      let x0 = Infinity,
        x1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity;
      for (let k = 0; k < w.ext.length; k += 2) {
        x0 = Math.min(x0, w.ext[k]);
        x1 = Math.max(x1, w.ext[k]);
        z0 = Math.min(z0, w.ext[k + 1]);
        z1 = Math.max(z1, w.ext[k + 1]);
      }
      w.bb = [x0, z0, x1, z1];
      for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++)
        for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) {
          const key = a * 100003 + b;
          let l = this.grid.get(key);
          if (!l) this.grid.set(key, (l = []));
          l.push(i);
        }
    });
  }
  // what at() would say anywhere in the box [x0, x1] x [z0, z1]: 'dry' (no water anywhere in it), 'wet' (all of it in
  // one water) or 'edge' (a shore crosses it: ask point by point). One pass over the nearby shores per box, instead
  // of one per point, which for a long shoreline was most of the cost of placing grass
  // a shore line's pieces sorted into 8 m rows of z (each piece in every row its z-span touches), worked out once per
  // line: a test about a box or a point then looks only at the rows it covers instead of the whole shore, which for
  // the lake runs to thousands of pieces
  rows(R) {
    if (R._rows) return R._rows;
    const RW = 8,
      rows = new Map();
    for (let k = 0, m = R.length / 2, j = m - 1; k < m; j = k++) {
      const za = R[2 * j + 1],
        zb = R[2 * k + 1];
      for (let r = Math.floor(Math.min(za, zb) / RW); r <= Math.floor(Math.max(za, zb) / RW); r++) {
        let l = rows.get(r);
        if (!l) rows.set(r, (l = []));
        l.push(j, k);
      }
    }
    return (R._rows = rows);
  }
  // the pieces of shore line R whose z-span meets [z0, z1], as [xi, zi, xj, zj, ...] (each once)
  band(R, z0, z1) {
    const rows = this.rows(R),
      RW = 8,
      o = [],
      seen = new Set();
    for (let r = Math.floor(z0 / RW); r <= Math.floor(z1 / RW); r++) {
      const l = rows.get(r);
      if (!l) continue;
      for (let q = 0; q < l.length; q += 2) {
        const j = l[q],
          k = l[q + 1];
        if (seen.has(k)) continue;
        seen.add(k);
        const zi = R[2 * k + 1],
          zj = R[2 * j + 1];
        if (Math.max(zi, zj) < z0 || Math.min(zi, zj) > z1) continue;
        o.push(R[2 * k], zi, R[2 * j], zj);
      }
    }
    return o;
  }
  // what at() would say anywhere in the box [x0, x1] x [z0, z1]: 'dry' (no water anywhere in it), 'wet' (all of it in
  // one water) or 'edge' (a shore crosses it: ask point by point, with boxAt). One pass over the nearby shore pieces
  // per box, instead of one per point
  boxState(x0, z0, x1, z1) {
    const seen = this._seen || (this._seen = new Set());
    seen.clear();
    const cross = (R) => {
      const S = this.band(R, z0, z1);
      for (let i = 0; i < S.length; i += 4) {
        const bx = S[i],
          bz = S[i + 1],
          ax = S[i + 2],
          az = S[i + 3];
        if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
        const sd = (qx, qz) => (bx - ax) * (qz - az) - (bz - az) * (qx - ax),
          s1 = sd(x0, z0),
          s2 = sd(x1, z0),
          s3 = sd(x0, z1),
          s4 = sd(x1, z1);
        if (Math.min(s1, s2, s3, s4) <= 0 && Math.max(s1, s2, s3, s4) >= 0) return true;
      }
      return false;
    };
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    for (let a = Math.floor(x0 / this.C); a <= Math.floor(x1 / this.C); a++)
      for (let b = Math.floor(z0 / this.C); b <= Math.floor(z1 / this.C); b++) {
        const l = this.grid.get(a * 100003 + b);
        if (!l) continue;
        for (const i of l) {
          if (seen.has(i)) continue;
          seen.add(i);
          const w = this.polys[i],
            bb = w.bb;
          if (bb[0] > x1 || bb[2] < x0 || bb[1] > z1 || bb[3] < z0) continue;
          if (cross(w.ext) || w.holes.some(cross)) return 'edge';
          if (inBand(this.band(w.ext, cz, cz), cx, cz) && !w.holes.some((h) => inBand(this.band(h, cz, cz), cx, cz)))
            return 'wet';
        }
      }
    return 'dry';
  }
  // at() for many points inside the box [x0, x1] x [z0, z1], answered the same: only the shore pieces that run across
  // the box's band of z can change whether a point in it is inside (a point is inside when a line from it towards +x
  // crosses its shore an odd number of times), so they are picked out once for the box
  boxAt(x0, z0, x1, z1) {
    const seen = new Set(),
      polys = [];
    for (let a = Math.floor(x0 / this.C); a <= Math.floor(x1 / this.C); a++)
      for (let b = Math.floor(z0 / this.C); b <= Math.floor(z1 / this.C); b++) {
        const l = this.grid.get(a * 100003 + b);
        if (!l) continue;
        for (const i of l) {
          if (seen.has(i)) continue;
          seen.add(i);
          const w = this.polys[i],
            bb = w.bb;
          if (bb[0] > x1 || bb[2] < x0 || bb[1] > z1 || bb[3] < z0) continue;
          polys.push({ w, bb, ext: this.band(w.ext, z0, z1), holes: w.holes.map((h) => this.band(h, z0, z1)) });
        }
      }
    return (x, z) => {
      for (const p of polys) {
        const bb = p.bb;
        if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
        if (inBand(p.ext, x, z) && !p.holes.some((h) => inBand(h, x, z))) return p.w;
      }
      return null;
    };
  }
  at(x, z) {
    const l = this.grid.get(Math.floor(x / this.C) * 100003 + Math.floor(z / this.C));
    if (!l) return null;
    for (const i of l) {
      const w = this.polys[i];
      if (x < w.bb[0] || x > w.bb[2] || z < w.bb[1] || z > w.bb[3]) continue;
      if (inRing(w.ext, x, z) && !w.holes.some((h) => inRing(h, x, z))) return w;
    }
    return null;
  }
}
// whether (x, z) is inside, from a set of shore pieces [xi, zi, xj, zj, ...] holding at least every piece whose z-span
// meets z (the same count as inRing)
function inBand(S, x, z) {
  let c = false;
  for (let i = 0; i < S.length; i += 4) {
    const xi = S[i],
      zi = S[i + 1],
      xj = S[i + 2],
      zj = S[i + 3];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function inRing(R, x, z) {
  let c = false;
  const m = R.length / 2;
  for (let k = 0, j = m - 1; k < m; j = k++) {
    const xi = R[2 * k],
      zi = R[2 * k + 1],
      xj = R[2 * j],
      zj = R[2 * j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
