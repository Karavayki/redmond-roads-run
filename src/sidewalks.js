import * as THREE from 'three';
import { patch } from './shared.js';

// Raised concrete sidewalks with a curb, drawn along Overture's footway/sidewalk lines.
// Pieces that run over a road (where a sidewalk line crosses a street) are left out.
const HW = 0.95,
  TOP = 0.12,
  DROP = 0.9; // curb faces reach well below the ground so slab ends never float on slopes

export class Sidewalks {
  // stored: the points keepBeside moved when the map was baked ({ id, k, xz, nudged }, see bake.js); without it they
  // are worked out here
  constructor(D, terrain, roads, buildings = null, stored = null) {
    this.list = D.sidewalks || [];
    this.kinds = D.sidewalkKinds || new Uint8Array(this.list.length);
    this.T = terrain;
    this.R = roads;
    this.B = buildings;
    if (stored) {
      // the same lines keepBeside makes, from its stored moves (exact float values)
      for (let id = 0; id < this.list.length; id++) this.densify(id);
      const { id, k, xz } = stored;
      for (let i = 0; i < id.length; i++) {
        const p = this.list[id[i]];
        p[2 * k[i]] = xz[2 * i];
        p[2 * k[i] + 1] = xz[2 * i + 1];
      }
      this.nudged = stored.nudged;
      return;
    }
    const t0 = performance.now();
    this.nudged = this.keepBeside();
    this.nudgeMs = Math.round(performance.now() - t0);
  }
  // the line with points every 3 m or less (kept in the list)
  densify(id) {
    let p = this.list[id];
    const q = [];
    for (let k = 0; k < p.length / 2 - 1; k++) {
      const ax = p[2 * k],
        az = p[2 * k + 1],
        bx = p[2 * k + 2],
        bz = p[2 * k + 3],
        m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
      for (let j = 0; j < m; j++) q.push(ax + ((bx - ax) * j) / m, az + ((bz - az) * j) / m);
    }
    q.push(p[p.length - 2], p[p.length - 1]);
    if (q.length !== p.length) p = this.list[id] = Float32Array.from(q);
    return p;
  }
  // A sidewalk running beside a road but drawn a little too close to it (the road's drawn width and the mapped line
  // disagree) would lose those pieces and break into short slabs. Each such point is moved out to just past the
  // road's edge instead, when the sidewalk runs along the road (not across it), away from a junction, by at most
  // 3.5 m, and the new spot is clear of every road and building. Returns how many points moved.
  keepBeside() {
    const R = this.R;
    let moved = 0;
    const road = (e) => e.code <= 7 && !(e.fl & 3);
    this.moves = []; // (id, point, x, z) for the bake
    for (let id = 0; id < this.list.length; id++) {
      // points every 3 m or less first, so a long straight piece can be moved where it runs close, not only at its ends
      const p = this.densify(id);
      const n = p.length / 2,
        kind = this.kinds[id],
        hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8;
      for (let k = 0; k < n; k++) {
        const x = p[2 * k],
          z = p[2 * k + 1],
          r = R.nearest(x, z, 12, road);
        if (!r) continue;
        const need = r.e.w / 2 + hw + 0.2;
        if (r.d >= need - 0.05 || r.d < 1 || need - r.d > 3.5) continue;
        const a = Math.max(0, k - 1),
          b = Math.min(n - 1, k + 1);
        let dx = p[2 * b] - p[2 * a],
          dz = p[2 * b + 1] - p[2 * a + 1];
        const l = Math.hypot(dx, dz);
        if (l < 0.1) continue;
        if (Math.abs((dx * r.dirx + dz * r.dirz) / l) < 0.8) continue; // crossing the road, or turning a corner: left out as before
        if ([r.e.a, r.e.b].some((ni) => Math.hypot(x - R.nodes[2 * ni], z - R.nodes[2 * ni + 1]) < R.junctionR(ni) + 3)) continue;
        const nx = r.px + ((x - r.px) / r.d) * need,
          nz = r.pz + ((z - r.pz) / r.d) * need;
        const r2 = R.nearest(nx, nz, 12, road);
        if (r2 && r2.d < r2.e.w / 2 + hw + 0.15) continue;
        if (this.B && this.B.insideAny(nx, nz, null)) continue;
        p[2 * k] = nx;
        p[2 * k + 1] = nz;
        moved++;
        this.moves.push(id, k, nx, nz);
      }
    }
    return moved;
  }
  // is (x, z) on a sidewalk or path, with a margin? (a coarse grid of the lines, built on first use)
  // does any sidewalk's grid cell hold a piece for some point of the box [x0, x1] x [z0, z1]? (no: near() finds
  // nothing anywhere in it)
  anyNear(x0, z0, x1, z1) {
    const C = 16;
    if (!this._g) this.near(x0, z0);
    for (let i = Math.floor(z0 / C); i <= Math.floor(z1 / C); i++)
      for (let j = Math.floor(x0 / C); j <= Math.floor(x1 / C); j++) {
        const l = this._g.get(i * 100003 + j);
        if (l && l.length) return true;
      }
    return false;
  }
  near(x, z, m = 0.5, drawn = false) {
    const C = 16;
    if (!this._g) {
      this._g = new Map();
      this.list.forEach((p, id) => {
        for (let k = 0; k < p.length / 2 - 1; k++) {
          const ax = p[2 * k],
            az = p[2 * k + 1],
            bx = p[2 * k + 2],
            bz = p[2 * k + 3];
          for (let i = Math.floor(Math.min(az, bz) / C) - 1; i <= Math.floor(Math.max(az, bz) / C) + 1; i++)
            for (let j = Math.floor(Math.min(ax, bx) / C) - 1; j <= Math.floor(Math.max(ax, bx) / C) + 1; j++) {
              const key = i * 100003 + j;
              let l = this._g.get(key);
              if (!l) this._g.set(key, (l = []));
              l.push(id, k);
            }
        }
      });
    }
    const l = this._g.get(Math.floor(z / C) * 100003 + Math.floor(x / C));
    if (!l) return false;
    for (let q = 0; q < l.length; q += 2) {
      const id = l[q],
        k = l[q + 1],
        p = this.list[id],
        kind = this.kinds[id],
        hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8;
      const ax = p[2 * k],
        az = p[2 * k + 1],
        dx = p[2 * k + 2] - ax,
        dz = p[2 * k + 3] - az,
        L2 = dx * dx + dz * dz || 1e-6;
      let t = ((x - ax) * dx + (z - az) * dz) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < hw + m) {
        if (!drawn) return true;
        // only a piece that is drawn: pieces too close to a road are left out (see tops)
        const px = ax + dx * t,
          pz = az + dz * t,
          r = this.R.nearest(px, pz, 12, (e) => e.code <= 7 && !(e.fl & 3));
        if (!r || r.d > r.e.w / 2 + hw + 0.15) return true;
      }
    }
    return false;
  }
  // the drawn vertices of one sidewalk or path: [x, z, s, y] every 3 m, with ok = false where the piece would run
  // over a road (it is left out there). The top sits a little over the ground right under it: the highest drawn
  // ground across its width and half way to the next vertex each way, plus 12 cm for a sidewalk (6 cm for a path), so
  // it follows the slope and the lawn meets its edges. At each end of a run (where it stops, or meets a road at a
  // crossing) it comes down to the ground.
  // a sidewalk's vertices as worked out when the map was baked: { ok, yl, yr }, each vertex drawn or not and its left
  // and right edge heights above the ground under its middle
  setVerts(id, stored) {
    if (!this._v) this._v = new Map();
    this._v.delete(id);
    this.verts(id, stored);
  }
  verts(id, stored = null) {
    if (!this._v) this._v = new Map();
    let V = this._v.get(id);
    if (V) return V;
    const T = this.T,
      R = this.R,
      p = this.list[id],
      n = p.length / 2,
      kind = this.kinds[id];
    const hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8,
      top = kind === 0 ? TOP : 0.06;
    const P = [];
    let s = 0;
    for (let k = 0; k < n - 1; k++) {
      const ax = p[2 * k],
        az = p[2 * k + 1],
        bx = p[2 * k + 2],
        bz = p[2 * k + 3];
      const L = Math.hypot(bx - ax, bz - az),
        m = Math.max(1, Math.ceil(L / 3));
      for (let j = 0; j < m; j++) P.push([ax + ((bx - ax) * j) / m, az + ((bz - az) * j) / m, s + (L * j) / m]);
      s += L;
    }
    P.push([p[2 * n - 2], p[2 * n - 1], s]);
    if (stored) {
      const F = new Float64Array(9 * P.length);
      for (let j = 0; j < P.length; j++) {
        const [x, z, sv] = P[j],
          a = P[Math.max(0, j - 1)],
          b = P[Math.min(P.length - 1, j + 1)];
        let dx = b[0] - a[0],
          dz = b[1] - a[1];
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
        const g = T.H(x, z),
          yl = g + stored.yl[j],
          yr = g + stored.yr[j];
        F[9 * j] = x;
        F[9 * j + 1] = z;
        F[9 * j + 2] = sv;
        F[9 * j + 3] = (yl + yr) / 2;
        F[9 * j + 4] = stored.ok[j];
        F[9 * j + 5] = dx;
        F[9 * j + 6] = dz;
        F[9 * j + 7] = yl;
        F[9 * j + 8] = yr;
      }
      this._v.set(id, F);
      return F;
    }
    const ok = P.map(([x, z]) => {
      const r = R.nearest(x, z, 12, (e) => e.code <= 7 && !(e.fl & 3));
      return !r || r.d > r.e.w / 2 + hw + 0.15;
    });
    V = P.map(([x, z, sv], j) => {
      const a = P[Math.max(0, j - 1)],
        b = P[Math.min(P.length - 1, j + 1)];
      let dx = b[0] - a[0],
        dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const rx = -dz * hw,
        rz = dx * hw;
      // each edge on the ground under it (so the slab leans with a slope across it), the highest of there and a
      // quarter of the way to the next vertex each way; neither edge below the ground at the centre line
      const edge = (sx, sz) =>
        Math.max(T.H(x + sx, z + sz), T.H(x + sx + dx * 0.75, z + sz + dz * 0.75), T.H(x + sx - dx * 0.75, z + sz - dz * 0.75));
      let gl = edge(-rx, -rz),
        gr = edge(rx, rz);
      const gc = Math.max(T.H(x, z), T.H(x + dx * 0.75, z + dz * 0.75), T.H(x - dx * 0.75, z - dz * 0.75));
      if ((gl + gr) / 2 < gc) {
        const up = gc - (gl + gr) / 2;
        gl += up;
        gr += up;
      }
      const end = !ok[j] || j === 0 || j === P.length - 1 || !ok[j - 1] || !ok[j + 1],
        t = end ? 0.025 : top;
      return [x, z, sv, (gl + gr) / 2 + t, ok[j] ? 1 : 0, dx, dz, gl + t, gr + t];
    });
    // kept as one flat number list, 9 a vertex (x, z, s, y, drawn, dx, dz, yLeft, yRight): a few hundred thousand
    // vertices as one object each would be that many more objects for memory clean-up to look at
    const F = new Float64Array(9 * V.length);
    for (let j = 0; j < V.length; j++) F.set(V[j], 9 * j);
    this._v.set(id, F);
    return F;
  }
  // Once, before the ground is drawn: any ground still above a sidewalk or path between its vertices (where the
  // ground bends between grid points) is pressed down under it, the corners of that ground triangle each lowered in
  // proportion to their weight there. Returns how many points needed it.
  seat() {
    const T = this.T,
      h = T.h,
      nx = T.nx,
      nz = T.nz,
      c = T.cell;
    let n = 0;
    for (let id = 0; id < this.list.length; id++) {
      const kind = this.kinds[id],
        hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8,
        V = this.verts(id);
      for (let j = 0; j < V.length / 9 - 1; j++) {
        const ia = 9 * j,
          ib = ia + 9;
        if (!V[ia + 4] || !V[ib + 4]) continue;
        for (const t of [0, 0.25, 0.5, 0.75, 1])
          for (const u of [-1, -0.5, 0, 0.5, 1]) {
            const px = V[ia + 0] + (V[ib + 0] - V[ia + 0]) * t,
              pz = V[ia + 1] + (V[ib + 1] - V[ia + 1]) * t,
              dx = V[ia + 5] + (V[ib + 5] - V[ia + 5]) * t,
              dz = V[ia + 6] + (V[ib + 6] - V[ia + 6]) * t;
            const x = px - dz * hw * u,
              z = pz + dx * hw * u;
            const yl = V[ia + 7] + (V[ib + 7] - V[ia + 7]) * t,
              yr = V[ia + 8] + (V[ib + 8] - V[ia + 8]) * t,
              y = yl + ((yr - yl) * (u + 1)) / 2;
            const over = T.H(x, z) - (y - 0.03);
            if (over <= 0) continue;
            let fx = (x - T.x0) / c,
              fz = (z - T.z0) / c;
            fx = Math.min(Math.max(fx, 0), nx - 1.001);
            fz = Math.min(Math.max(fz, 0), nz - 1.001);
            const jj = fx | 0,
              i = fz | 0,
              uu = fx - jj,
              vv = fz - i,
              k = i * nx + jj;
            const ks = uu + vv < 1 ? [k, k + 1, k + nx] : [k + nx + 1, k + nx, k + 1],
              ws = uu + vv < 1 ? [1 - uu - vv, uu, vv] : [uu + vv - 1, 1 - uu, 1 - vv];
            const s2 = ws[0] * ws[0] + ws[1] * ws[1] + ws[2] * ws[2];
            for (let q = 0; q < 3; q++) h[ks[q]] -= ((over + 0.02) * ws[q]) / s2;
            n++;
          }
      }
    }
    return n;
  }
  // drawn top centre line of one sidewalk or path, as [[A, B], ...] segments (test hook)
  tops(id) {
    const V = this.verts(id),
      out = [];
    for (let j = 0; j < V.length / 9 - 1; j++) {
      const a = 9 * j,
        b = a + 9;
      if (V[a + 4] && V[b + 4])
        out.push([
          [V[a], V[a + 3], V[a + 1]],
          [V[b], V[b + 3], V[b + 1]],
        ]);
    }
    return out;
  }
  buildGeometry(ids) {
    const pos = [],
      nor = [],
      uv = [],
      idx = [];
    let base = 0;
    const quad = (a, b, c, d, n, u0, u1, v0, v1) => {
      pos.push(...a, ...b, ...c, ...d);
      for (let i = 0; i < 4; i++) nor.push(...n);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    };
    for (const id of ids) {
      const kind = this.kinds[id],
        hw = kind === 0 ? HW : kind === 2 ? 1.2 : 0.8,
        V = this.verts(id);
      for (let j = 0; j < V.length / 9 - 1; j++) {
        const ia = 9 * j,
          ib = ia + 9;
        if (!V[ia + 4] || !V[ib + 4]) continue;
        const ax = V[ia],
          az = V[ia + 1],
          sa = V[ia + 2],
          bx = V[ib],
          bz = V[ib + 1],
          sb = V[ib + 2];
        // each vertex is turned to the mean direction of its two segments, so pieces join without a gap or a step
        const ra = [-V[ia + 6] * hw, V[ia + 5] * hw],
          rb = [-V[ib + 6] * hw, V[ib + 5] * hw];
        let dx = bx - ax,
          dz = bz - az;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
        const aL = [ax - ra[0], V[ia + 7], az - ra[1]],
          aR = [ax + ra[0], V[ia + 8], az + ra[1]],
          bL = [bx - rb[0], V[ib + 7], bz - rb[1]],
          bR = [bx + rb[0], V[ib + 8], bz + rb[1]];
        if (kind > 0) {
          quad(aL, aR, bR, bL, [0, 1, 0], kind === 2 ? 4 : 3, kind === 2 ? 4 : 3, sa, sb);
          continue;
        }
        quad(aL, aR, bR, bL, [0, 1, 0], -1, 1, sa, sb);
        // curb faces on both sides (reaching under the ground, so a slab never floats on a slope)
        const dn = (v) => [v[0], v[1] - DROP, v[2]];
        quad(dn(aR), dn(bR), bR, aR, [-dz, 0, dx], 2, 2, sa, sb);
        quad(dn(bL), dn(aL), aL, bL, [dz, 0, -dx], 2, 2, sb, sa);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function sidewalkMaterial() {
  const m = new THREE.MeshLambertMaterial({
    color: 0xb9b6ad,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -16,
  });
  const mat = patch(m, {
    sky: 1,
    wet: 0.7,
    snow: 0.55,
    // concrete: fine grain and a shallow joint every 1.5 m along both axes
    bump: 'vec2 q = abs(fract(p / 1.5) - 0.5); float j = 1.0 - smoothstep(0.47, 0.495, max(q.x, q.y)); return 0.003 * vnoise(p * 20.0) - 0.006 * (1.0 - j);',
    vert: 'varying vec2 vSUv;',
    frag: 'varying vec2 vSUv;',
    colorFrag: /* glsl */ `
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
  mat.onBeforeCompile = (sh) => {
    old(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vSUv = uv;');
  };
  return mat;
}
