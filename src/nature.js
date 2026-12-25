import * as THREE from 'three';
import { patch, hashInt, U } from './shared.js';

// ---------- tree models (merged primitives with vertex colours) ----------
function colored(geo, hex, jitter = 0) {
  geo = geo.index ? geo.toNonIndexed() : geo; const n = geo.attributes.position.count; const c = new THREE.Color(hex);
  const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = 1 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * jitter; a[3 * i] = c.r * k; a[3 * i + 1] = c.g * k; a[3 * i + 2] = c.b * k; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geo.deleteAttribute('uv'); return geo;
}
function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
// soft crown: outward normals from the crown centre + darker underside, so clumps read as foliage, not facets
function crown(blobs, centre, hex, y0, y1, detail = 0) {
  const c = new THREE.Color(hex); const out = [];
  blobs.forEach(([x, y, z, r], bi) => {
    const g = new THREE.IcosahedronGeometry(r, detail).toNonIndexed(); g.translate(x, y, z);
    const P = g.attributes.position, N = g.attributes.normal, n = P.count; const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
      let ox = px - centre[0], oy = (py - centre[1]) * 0.8, oz = pz - centre[2]; const l = Math.hypot(ox, oy, oz) || 1;
      const nx = N.getX(i) * 0.35 + ox / l * 0.65, ny = N.getY(i) * 0.35 + oy / l * 0.65 + 0.1, nz = N.getZ(i) * 0.35 + oz / l * 0.65; const m = Math.hypot(nx, ny, nz);
      N.setXYZ(i, nx / m, ny / m, nz / m);
      const t = Math.min(1, Math.max(0, (py - y0) / (y1 - y0)));
      const k = (0.62 + 0.5 * t) * (0.92 + 0.16 * ((Math.sin((i >> 1) * 12.9898 + bi * 7.1) * 43758.5453 % 1 + 1) % 1));
      col[3 * i] = c.r * k; col[3 * i + 1] = c.g * k * 1.02; col[3 * i + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); out.push(g);
  });
  return out;
}
export function treeGeometries() {
  const conifer = [colored(new THREE.CylinderGeometry(0.2, 0.34, 3, 7).translate(0, 1.5, 0), 0x5a4030)];
  const tiers = [[1.8, 3.3, 3.6], [3.4, 2.9, 3.4], [5.0, 2.45, 3.2], [6.6, 2.0, 3.0], [8.1, 1.55, 2.8], [9.5, 1.1, 2.5], [10.8, 0.65, 2.1]];
  tiers.forEach(([y, r, h], i) => {
    const g = new THREE.ConeGeometry(r, h, 9, 1, false).translate(0, y + h / 2, 0).rotateY(i * 0.9).toNonIndexed();
    const N = g.attributes.normal; for (let k = 0; k < N.count; k++) { const nx = N.getX(k), ny = N.getY(k) + 0.35, nz = N.getZ(k); const m = Math.hypot(nx, ny, nz); N.setXYZ(k, nx / m, ny / m, nz / m); }
    const P = g.attributes.position, col = new Float32Array(P.count * 3), c = new THREE.Color([0x1d452a, 0x21492d, 0x244f30, 0x285533, 0x2b5a36, 0x2f5f39, 0x33653c][i]);
    for (let k = 0; k < P.count; k++) { const t = (P.getY(k) - y) / h; const f = 0.7 + 0.45 * t; col[3 * k] = c.r * f; col[3 * k + 1] = c.g * f; col[3 * k + 2] = c.b * f; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); conifer.push(g);
  });
  const broad = [colored(new THREE.CylinderGeometry(0.18, 0.3, 3.8, 7).translate(0, 1.9, 0), 0x5b4535),
    colored(new THREE.CylinderGeometry(0.06, 0.12, 2.0, 5).rotateZ(0.7).translate(0.6, 3.6, 0), 0x5b4535),
    colored(new THREE.CylinderGeometry(0.06, 0.12, 1.8, 5).rotateZ(-0.6).rotateY(1.2).translate(-0.3, 3.7, -0.5), 0x5b4535)];
  broad.push(...crown([[0, 4.8, 0, 2.3], [1.4, 5.2, 0.4, 1.7], [-1.3, 5.3, -0.4, 1.8], [0.3, 5.4, 1.4, 1.6], [-0.2, 5.5, -1.4, 1.7], [0.5, 6.5, 0.2, 1.7], [-0.6, 6.7, -0.3, 1.4], [0.1, 7.4, 0, 1.1]], [0, 5.6, 0], 0x4c7d35, 3.0, 8.4));
  const bush = crown([[0, 0.75, 0, 1.0], [0.75, 0.7, 0.3, 0.75], [-0.6, 0.65, -0.35, 0.8], [0.1, 1.15, -0.1, 0.7]], [0, 0.6, 0], 0x587538, 0, 1.8);
  const coniferFar = [colored(new THREE.ConeGeometry(2.9, 10.5, 6).translate(0, 7.0, 0), 0x264f31)];
  const broadFar = crown([[0, 5.4, 0, 2.9], [0.4, 6.6, 0.2, 2.0]], [0, 5.8, 0], 0x4e7f37, 3, 8.5, 0);
  return { near: [merge(conifer), merge(broad), merge(bush)], far: [merge(coniferFar), merge(broadFar), merge(crown([[0, 0.75, 0, 1.1]], [0, 0.6, 0], 0x587538, 0, 1.8, 0))] };
}
export function treeMaterial() {
  return patch(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    vertMain: /* glsl */`
      #ifdef USE_INSTANCING
      vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      float sway = sin(uTime * 1.3 + ip.x * 0.05 + ip.z * 0.07) * 0.5 + sin(uTime * 2.7 + ip.x * 0.11) * 0.25;
      transformed.x += sway * 0.012 * transformed.y * transformed.y * 0.1;
      transformed.z += sway * 0.008 * transformed.y * transformed.y * 0.1;
      #endif`,
    emissive: 'totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 1.0;',
  });
}

// ---------- the trees of one chunk ----------
export class Trees {
  constructor(D, terrain) {
    this.T = terrain; this.mask = D.treemask; this.t = D.meta.terrain;
    this.real = D.trees;
    this.realGrid = new Map(); const C = 32;
    for (let i = 0; i < this.real.length / 4; i++) {
      const key = Math.floor(this.real[4 * i] / C) * 100003 + Math.floor(this.real[4 * i + 1] / C);
      let l = this.realGrid.get(key); if (!l) this.realGrid.set(key, l = []); l.push(i);
    }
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
      out.push(x, z, type, 0.75 + hashInt(j, i * 3) * 0.75);
    }
  }
  chunkTrees(i0, j0, n) {
    const out = [];
    for (let i = i0; i < i0 + n; i++) for (let j = j0; j < j0 + n; j++) this.cellTrees(i, j, out);
    const t = this.t, xa = t.x0 + (j0 - 0.5) * t.cell, xb = xa + n * t.cell, za = t.z0 + (i0 - 0.5) * t.cell, zb = za + n * t.cell;
    for (let ci = Math.floor(xa / 32); ci <= Math.floor(xb / 32); ci++) for (let cj = Math.floor(za / 32); cj <= Math.floor(zb / 32); cj++) {
      const l = this.realGrid.get(ci * 100003 + cj); if (!l) continue;
      for (const k of l) { const x = this.real[4 * k], z = this.real[4 * k + 1]; if (x >= xa && x < xb && z >= za && z < zb) out.push(x, z, this.real[4 * k + 2], this.real[4 * k + 3]); }
    }
    return out;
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

export function buildTreeMeshes(list, geos, mat, terrain, far) {
  const groups = [[], [], []];
  for (let k = 0; k < list.length; k += 4) groups[list[k + 2]].push(k);
  const meshes = []; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), e = new THREE.Euler();
  for (let type = 0; type < 3; type++) {
    const g = groups[type]; if (!g.length) continue;
    const im = new THREE.InstancedMesh(far ? geos.far[type] : geos.near[type], mat, g.length);
    g.forEach((k, n) => {
      const x = list[k], z = list[k + 1], sc = list[k + 3];
      const hh = hashInt(Math.round(x * 3), Math.round(z * 3));
      e.set(0, hh * 6.28, 0); q.setFromEuler(e);
      const wide = type === 0 ? 0.85 + 0.3 * hh : 1;
      s.set(sc * wide, sc * (type === 0 ? 1.05 + 0.35 * hashInt(Math.round(z), 5) : 1), sc * wide);
      p.set(x, terrain.H(x, z) - 0.25, z);
      m4.compose(p, q, s); im.setMatrixAt(n, m4);
      const v = 0.8 + 0.4 * hashInt(Math.round(z * 7), Math.round(x * 7));
      c.setRGB(v, v * (0.95 + 0.1 * hh), v * 0.92); im.setColorAt(n, c);
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = !far; im.receiveShadow = false;
    im.computeBoundingSphere();
    meshes.push(im);
  }
  return meshes;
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
        vec2 p = vWP.xz; float e = 0.6;
        vec3 n = normalize(vec3(wav(p - vec2(e, 0.0)) - wav(p + vec2(e, 0.0)), 1.2, wav(p - vec2(0.0, e)) - wav(p + vec2(0.0, e))));
        vec3 v = normalize(cameraPosition - vWP);
        float fr = pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.85 + 0.12;
        vec3 deep = abs(vKind - 1.0) < 0.5 ? vec3(0.1, 0.55, 0.62) : vec3(0.03, 0.12, 0.16);
        vec3 sky = mix(uSkyCol * 0.8, uSkyCol * 1.15, n.y);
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
    for (const v of all) { pos.push(v.x, w.level, v.y); kind.push(w.kind); }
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
