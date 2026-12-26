import * as THREE from 'three';
import { patch } from './shared.js';

// Raised concrete sidewalks with a curb, drawn along Overture's footway/sidewalk lines.
// Pieces that run over a road (where a sidewalk line crosses a street) are left out.
const HW = 0.95, TOP = 0.3, DROP = 0.9;   // curb faces reach well below the ground so slab ends never float on slopes

export class Sidewalks {
  constructor(D, terrain, roads) { this.list = D.sidewalks || []; this.kinds = D.sidewalkKinds || new Uint8Array(this.list.length); this.T = terrain; this.R = roads; }
  // drawn top centre line of one sidewalk or path, as [[A, B], ...] segments (test hook)
  tops(id) {
    const T = this.T, R = this.R, p = this.list[id], n = p.length / 2, kind = this.kinds[id];
    const hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8, top = kind === 0 ? TOP : 0.1; const P = []; let s = 0;
    for (let k = 0; k < n - 1; k++) { const ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3]; const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / 3)); for (let j = 0; j < m; j++) P.push([ax + (bx - ax) * j / m, az + (bz - az) * j / m]); s += L; }
    P.push([p[2 * n - 2], p[2 * n - 1]]);
    const ok = P.map(([x, z]) => { const r = R.nearest(x, z, 12, (e) => e.code <= 7 && !(e.fl & 3)); return !r || r.d > r.e.w / 2 + hw + 0.15; });
    const out = [];
    for (let j = 0; j < P.length - 1; j++) if (ok[j] && ok[j + 1]) out.push([[P[j][0], this.y(P[j][0], P[j][1], top), P[j][1]], [P[j + 1][0], this.y(P[j + 1][0], P[j + 1][1], top), P[j + 1][1]]]);
    return out;
  }
  // top height at a vertex: the ground envelope half way to the neighbours (1.5 m) plus the slab height
  y(x, z, top) { const T = this.T; let m = T.H(x, z); for (let k = 0; k < 8; k++) { const a = k * 0.785; m = Math.max(m, T.H(x + Math.cos(a) * 2, z + Math.sin(a) * 2)); } return m + top; }
  buildGeometry(ids) {
    const T = this.T, R = this.R; const pos = [], nor = [], uv = [], idx = []; let base = 0;
    const quad = (a, b, c, d, n, u0, u1, v0, v1) => {
      pos.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) nor.push(...n);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1); idx.push(base, base + 1, base + 2, base, base + 2, base + 3); base += 4;
    };
    for (const id of ids) {
      const p = this.list[id], n = p.length / 2, kind = this.kinds[id];
      const hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8, top = kind === 0 ? TOP : 0.1;
      const P = []; let s = 0;
      for (let k = 0; k < n - 1; k++) {
        const ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3];
        const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / 3));
        for (let j = 0; j < m; j++) P.push([ax + (bx - ax) * j / m, az + (bz - az) * j / m, s + L * j / m]);
        s += L;
      }
      P.push([p[2 * n - 2], p[2 * n - 1], s]);
      const ok = P.map(([x, z]) => { const r = R.nearest(x, z, 12, (e) => e.code <= 7 && !(e.fl & 3)); return !r || r.d > r.e.w / 2 + hw + 0.15; });
      for (let j = 0; j < P.length - 1; j++) {
        if (!ok[j] || !ok[j + 1]) continue;
        const [ax, az, sa] = P[j], [bx, bz, sb] = P[j + 1];
        let dx = bx - ax, dz = bz - az; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const rx = -dz * hw, rz = dx * hw;
        const ya = this.y(ax, az, top), yb = this.y(bx, bz, top);
        const aL = [ax - rx, ya, az - rz], aR = [ax + rx, ya, az + rz], bL = [bx - rx, yb, bz - rz], bR = [bx + rx, yb, bz + rz];
        if (kind > 0) { quad(aL, aR, bR, bL, [0, 1, 0], kind === 2 ? 4 : 3, kind === 2 ? 4 : 3, sa, sb); continue; }
        quad(aL, aR, bR, bL, [0, 1, 0], -1, 1, sa, sb);
        // curb faces on both sides
        const dn = (v) => [v[0], v[1] - DROP, v[2]];
        quad(dn(aR), dn(bR), bR, aR, [-dz, 0, dx], 2, 2, sa, sb);
        quad(dn(bL), dn(aL), aL, bL, [dz, 0, -dx], 2, 2, sb, sa);
        // end caps where a run starts or stops
        if (j === 0 || !ok[j - 1]) quad(dn(aL), dn(aR), aR, aL, [-dx, 0, -dz], 2, 2, sa, sa);
        if (j === P.length - 2 || !ok[j + 2]) quad(dn(bR), dn(bL), bL, bR, [dx, 0, dz], 2, 2, sb, sb);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeBoundingSphere();
    return g;
  }
}

export function sidewalkMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xb9b6ad, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -16 });
  const mat = patch(m, {
    vert: 'varying vec2 vSUv;',
    frag: 'varying vec2 vSUv;',
    colorFrag: /* glsl */`
      float curb = step(1.5, vSUv.x) * step(vSUv.x, 2.5);
      float path = step(2.5, vSUv.x) * step(vSUv.x, 3.5), cyc = step(3.5, vSUv.x);
      float s = vSUv.y / 1.6;                    // slab joints every 1.6 m
      float w = max(fwidth(s), 1e-4);
      float j = 1.0 - smoothstep(0.0, w * 1.5, min(fract(s), 1.0 - fract(s)));
      j *= (1.0 - clamp(w * 4.0 - 0.5, 0.0, 1.0)) * step(vSUv.x, 2.5);
      float edge = smoothstep(0.82, 0.9, abs(vSUv.x)) * step(abs(vSUv.x), 1.2);
      diffuseColor.rgb *= (0.92 + 0.1 * vnoise(vWP.xz * 1.3)) * (1.0 - 0.28 * j) * (1.0 - 0.1 * edge);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.77, 0.73), curb * 0.6);
      vec3 gravel = vec3(0.66, 0.6, 0.5) * (0.85 + 0.3 * vnoise(vWP.xz * 3.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, gravel, path);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.33, 0.35) * (0.9 + 0.15 * vnoise(vWP.xz * 2.0)), cyc);`,
    emissive: 'totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 1.6;',
  });
  const old = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => { old(sh); sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vSUv = uv;'); };
  return mat;
}
