import * as THREE from 'three';
import { patch } from './shared.js';

const CELL = 24;
export const CLASS_NAMES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'local', 'service', 'track'];

class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a; const top = a[0]; const last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

export class Roads {
  constructor(D, terrain) {
    this.T = terrain; this.nodes = D.roads.nodes; this.edges = D.roads.edges; this.names = D.meta.roadNames;
    const [x0, z0, x1, z1] = D.meta.extent; this.gx0 = x0; this.gz0 = z0;
    this.gw = Math.ceil((x1 - x0) / CELL) + 1; this.gh = Math.ceil((z1 - z0) / CELL) + 1;
    const nn = this.nodes.length / 2;
    this.adj = Array.from({ length: nn }, () => []);
    this.grid = new Map();
    for (let ei = 0; ei < this.edges.length; ei++) {
      const e = this.edges[ei]; const p = e.pts; let L = 0; e.cum = new Float32Array(p.length / 2);
      for (let k = 1; k < p.length / 2; k++) { L += Math.hypot(p[2 * k] - p[2 * k - 2], p[2 * k + 1] - p[2 * k - 1]); e.cum[k] = L; }
      e.len = L;
      this.adj[e.a].push(ei); this.adj[e.b].push(ei);
      for (let k = 0; k < p.length / 2 - 1; k++) {
        const ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3];
        const r = e.w / 2 + 2;
        const c0 = Math.floor((Math.min(ax, bx) - r - x0) / CELL), c1 = Math.floor((Math.max(ax, bx) + r - x0) / CELL);
        const r0 = Math.floor((Math.min(az, bz) - r - z0) / CELL), r1 = Math.floor((Math.max(az, bz) + r - z0) / CELL);
        for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
          const key = cz * this.gw + cx; let l = this.grid.get(key); if (!l) this.grid.set(key, l = []); l.push(ei, k);
        }
      }
    }
    this.deg = new Uint8Array(nn); for (let i = 0; i < nn; i++) this.deg[i] = Math.min(255, this.adj[i].length);
    // bridge decks: straight interpolation between the end heights (lidar is bare earth, bridges are removed from it)
    for (const e of this.edges) {
      if (e.fl & 2) { const p = e.pts, n = p.length / 2; e.ya = terrain.H(p[0], p[1]); e.yb = terrain.H(p[2 * n - 2], p[2 * n - 1]); }
    }
    this.driveable = (e) => e.code <= 6;
    this.anyRoad = (e) => e.code <= 8;
  }
  nodePos(i) { return [this.nodes[2 * i], this.nodes[2 * i + 1]]; }
  name(e) { return this.names[e.name] || ''; }
  // surface height of edge e at arc length s (bridges are flat lines, others follow the ground)
  edgeY(e, s, x, z) {
    if (e.fl & 2) return e.ya + (e.yb - e.ya) * (s / Math.max(1, e.len));
    return this.T.H(x, z);
  }
  // nearest road point. filter(e) optional.
  nearest(x, z, maxD = 30, filter = null) {
    let best = null, bd = maxD * maxD;
    const cr = Math.ceil(maxD / CELL);
    const cx0 = Math.floor((x - this.gx0) / CELL), cz0 = Math.floor((z - this.gz0) / CELL);
    for (let cz = cz0 - cr; cz <= cz0 + cr; cz++) for (let cx = cx0 - cr; cx <= cx0 + cr; cx++) {
      const l = this.grid.get(cz * this.gw + cx); if (!l) continue;
      for (let i = 0; i < l.length; i += 2) {
        const ei = l[i], k = l[i + 1], e = this.edges[ei]; if (filter && !filter(e)) continue;
        const p = e.pts, ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-6;
        let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + dx * t, pz = az + dz * t, d = (x - px) ** 2 + (z - pz) ** 2;
        if (d < bd) { bd = d; best = { ei, e, k, t, px, pz, d: Math.sqrt(d), s: e.cum[k] + t * Math.sqrt(L2), dirx: dx / Math.sqrt(L2), dirz: dz / Math.sqrt(L2) }; }
      }
    }
    return best;
  }
  // road under the car: deck height if on a bridge and not below it
  surface(x, z, y) {
    const n = this.nearest(x, z, 9);
    if (!n || n.d > n.e.w / 2 + 0.8) return { onRoad: false, y: null, n };
    let yy = null;
    if (n.e.fl & 2) { const dy = this.edgeY(n.e, n.s); if (y === undefined || y > dy - 3.5) yy = dy; }
    return { onRoad: true, y: yy, n };
  }
  nearestNode(x, z, maxD = 200, filter = this.driveable) {
    const n = this.nearest(x, z, Math.min(maxD, 120), filter);
    if (!n) return -1;
    return n.s < n.e.len / 2 ? n.e.a : n.e.b;
  }
  // A* over the road graph. Returns {pts:[x,z,...], len} from node s to node g.
  route(s, g, filter = this.driveable) {
    if (s < 0 || g < 0) return null;
    const N = this.nodes, gx = N[2 * g], gz = N[2 * g + 1];
    const dist = new Map([[s, 0]]), prev = new Map(), heap = new Heap(); heap.push(0, s);
    const closed = new Set(); let it = 0;
    while (heap.size && it++ < 120000) {
      const [, u] = heap.pop(); if (closed.has(u)) continue; closed.add(u);
      if (u === g) break;
      const du = dist.get(u);
      for (const ei of this.adj[u]) {
        const e = this.edges[ei]; if (!filter(e) && u !== s && (e.a !== g && e.b !== g)) continue;
        const v = e.a === u ? e.b : e.a; if (closed.has(v)) continue;
        const sp = Math.max(15, e.mph) + (e.code <= 2 ? 8 : 0);
        const nd = du + e.len / sp;
        if (nd < (dist.get(v) ?? Infinity)) {
          dist.set(v, nd); prev.set(v, ei);
          heap.push(nd + Math.hypot(N[2 * v] - gx, N[2 * v + 1] - gz) / 68, v);
        }
      }
    }
    if (!prev.has(g) && s !== g) return null;
    const chain = []; let v = g;
    while (v !== s) { const ei = prev.get(v); chain.push([ei, v]); const e = this.edges[ei]; v = e.a === v ? e.b : e.a; }
    chain.reverse();
    const pts = [N[2 * s], N[2 * s + 1]]; let len = 0;
    for (const [ei, to] of chain) {
      const e = this.edges[ei], p = e.pts, n = p.length / 2; len += e.len;
      if (e.b === to) for (let k = 1; k < n; k++) pts.push(p[2 * k], p[2 * k + 1]);
      else for (let k = n - 2; k >= 0; k--) pts.push(p[2 * k], p[2 * k + 1]);
    }
    return { pts, len, edges: chain.map((c) => c[0]) };
  }
  // ribbon geometry for a set of edges
  // ribbon vertices of one edge (left and right rows), exactly as drawn
  ribbon(e) {
    if (e._rib) return e._rib;
    const T = this.T; const p = e.pts, n = p.length / 2; const hw = e.w / 2;
    const P = [];
    for (let k = 0; k < n - 1; k++) {
      const ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3];
      const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / 5));
      for (let j = 0; j < m; j++) P.push([ax + (bx - ax) * j / m, az + (bz - az) * j / m, e.cum[k] + L * j / m]);
    }
    P.push([p[2 * n - 2], p[2 * n - 1], e.len]);
    const lift = 0.1 + 0.012 * (9 - e.code);
    const L = [], Rr = [], D = [];
    for (let j = 0; j < P.length; j++) {
      const [x, z, s] = P[j];
      const a = P[Math.max(0, j - 1)], b = P[Math.min(P.length - 1, j + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const rx = -dz, rz = dx;
      for (const side of [-1, 1]) {
        const vx = x + rx * hw * side, vz = z + rz * hw * side;
        let y;
        if (e.fl & 2) y = this.edgeY(e, s);
        else {
          // envelope of the ground around the vertex (half way to the next vertex each way), so the
          // straight edge to the next vertex never dips under a bump between them
          y = Math.max(T.H(vx, vz), T.H(vx + dx * 2.5, vz + dz * 2.5), T.H(vx - dx * 2.5, vz - dz * 2.5), T.H(x, z) - 0.3);
        }
        (side < 0 ? L : Rr).push([vx, y + lift, vz]);
      }
      D.push([s, dx, dz]);
    }
    return (e._rib = { P, L, Rr, D, lift });
  }
  buildGeometry(list) {
    const pos = [], nor = [], uv = [], info = [], idx = [];
    const T = this.T; const nrm = new THREE.Vector3();
    let base = 0;
    for (const ei of list) {
      const e = this.edges[ei]; const { P, L, Rr } = this.ribbon(e);
      const fadeA = this.deg[e.a] >= 3 ? 0 : 999, fadeB = this.deg[e.b] >= 3 ? 0 : 999;
      for (let j = 0; j < P.length; j++) {
        const s = P[j][2]; const de = Math.min(s + fadeA, e.len - s + fadeB);
        for (const side of [-1, 1]) {
          const v = side < 0 ? L[j] : Rr[j];
          pos.push(v[0], v[1], v[2]);
          if (e.fl & 2) nor.push(0, 1, 0); else { T.normal(v[0], v[2], nrm); nor.push(nrm.x, nrm.y, nrm.z); }
          uv.push(s, side); info.push(e.code, de, e.w);
        }
        if (j > 0) { const q = base + 2 * j; idx.push(q - 2, q - 1, q, q, q - 1, q + 1); }
      }
      base += 2 * P.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
    g.setIndex(idx); g.computeBoundingSphere();
    return g;
  }
  // junction discs for nodes with three or more roads
  junctionGeometry(nodes) {
    const pos = [], nor = [], idx = []; const T = this.T; let base = 0; const S = 14;
    for (const ni of nodes) {
      if (this.deg[ni] < 3) continue;
      let w = 0, bridge = false; for (const ei of this.adj[ni]) { const e = this.edges[ei]; if (e.code > 7) continue; w = Math.max(w, e.w); if (e.fl & 2) bridge = true; }
      if (!w || bridge) continue;
      const x = this.nodes[2 * ni], z = this.nodes[2 * ni + 1], r = w * 0.55;
      pos.push(x, T.H(x, z) + 0.09, z); nor.push(0, 1, 0);
      for (let k = 0; k < S; k++) { const a = k / S * Math.PI * 2, vx = x + Math.cos(a) * r, vz = z + Math.sin(a) * r; pos.push(vx, Math.max(T.H(vx, vz), T.H(x, z) - 0.3) + 0.09, vz); nor.push(0, 1, 0); }
      for (let k = 0; k < S; k++) idx.push(base, base + 1 + ((k + 1) % S), base + 1 + k);
      base += S + 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx); g.computeBoundingSphere(); return g;
  }
  // simple deck slab + parapets under bridge edges
  bridgeGeometry(list) {
    const boxes = [];
    for (const ei of list) {
      const e = this.edges[ei]; if (!(e.fl & 2)) continue;
      const p = e.pts, n = p.length / 2;
      for (let k = 0; k < n - 1; k++) {
        const ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3];
        const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
        const ya = this.edgeY(e, e.cum[k]), yb = this.edgeY(e, e.cum[k + 1]);
        boxes.push({ ax, az, bx, bz, ya, yb, w: e.w });
      }
    }
    const pos = [], nor = [], idx = []; let base = 0;
    const quad = (a, b, c, d, nx, ny, nz) => { pos.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) nor.push(nx, ny, nz); idx.push(base, base + 1, base + 2, base, base + 2, base + 3); base += 4; };
    for (const bx_ of boxes) {
      const { ax, az, bx, bz, ya, yb, w } = bx_; const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), rx = -dz / L, rz = dx / L, hw = w / 2 + 0.4;
      for (const s of [-1, 1]) {
        const ox = rx * hw * s, oz = rz * hw * s;
        // parapet
        const A = [ax + ox, ya + 0.1, az + oz], B = [bx + ox, yb + 0.1, bz + oz], C = [bx + ox, yb + 1.0, bz + oz], Dd = [ax + ox, ya + 1.0, az + oz];
        quad(A, B, C, Dd, rx * s, 0, rz * s); quad(B, A, Dd, C, -rx * s, 0, -rz * s);
        // slab side
        quad([ax + ox, ya - 1.4, az + oz], [bx + ox, yb - 1.4, bz + oz], [bx + ox, yb + 0.1, bz + oz], [ax + ox, ya + 0.1, az + oz], rx * s, 0, rz * s);
      }
      quad([ax - rx * hw, ya - 1.4, az - rz * hw], [ax + rx * hw, ya - 1.4, az + rz * hw], [bx + rx * hw, yb - 1.4, bz + rz * hw], [bx - rx * hw, yb - 1.4, bz - rz * hw], 0, -1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx); g.computeBoundingSphere(); return g;
  }
}

export function roadMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return patch(m, {
    vert: 'attribute vec3 aInfo; varying vec3 vInfo; varying vec2 vRUv;',
    frag: 'varying vec3 vInfo; varying vec2 vRUv;\nfloat band(float x, float c, float w){ return 1.0 - smoothstep(w*0.5, w*0.5 + 0.06, abs(x - c)); }',
    colorFrag: /* glsl */`
      float code = vInfo.x, de = vInfo.y, w = vInfo.z;
      float across = vRUv.y * w * 0.5, along = vRUv.x;
      float n = fbm(vWP.xz * 0.35);
      vec3 asph = vec3(0.075, 0.078, 0.085) * (0.85 + 0.3 * n);
      asph *= 1.0 - 0.18 * smoothstep(0.55, 1.0, abs(vRUv.y));     // worn edges
      asph *= 1.0 + 0.12 * band(across, w * 0.22, 1.2) + 0.12 * band(across, -w * 0.22, 1.2);  // tyre polish
      float fade = smoothstep(w * 0.55, w * 0.55 + 3.0, de);
      vec3 col = asph;
      if (code <= 3.5) {
        float edgeL = band(abs(across), w * 0.5 - 0.45, 0.15);
        float centre = band(abs(across), 0.17, 0.11);
        float lanes = (w >= 9.5) ? band(abs(across), w * 0.25, 0.13) * step(0.55, fract(along / 12.0)) : 0.0;
        col = mix(col, vec3(0.85), edgeL * fade);
        col = mix(col, vec3(0.9, 0.68, 0.12), centre * fade);
        col = mix(col, vec3(0.82), lanes * fade);
      } else if (code < 4.5) {
        float centre = band(across, 0.0, 0.12) * step(0.5, fract(along / 9.0));
        col = mix(col, vec3(0.9, 0.7, 0.15), centre * fade);
      }
      // crosswalk stripes just before busy junctions
      if (code <= 4.5 && de < w * 0.55 + 4.0 && de > w * 0.55 + 1.0) col = mix(col, vec3(0.8), step(0.5, fract(across / 1.2)) * 0.85);
      diffuseColor.rgb = col;`,
    emissive: 'totalEmissiveRadiance += lampLight(vWP) * (diffuseColor.rgb * 3.0 + 0.3);',
  });
}
// pass uv through for the road shader
export function patchRoadUv(m) {
  const old = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    old(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vInfo = aInfo; vRUv = uv;');
  };
  return m;
}
