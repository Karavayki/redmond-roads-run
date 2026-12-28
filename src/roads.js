import * as THREE from 'three';
import { patch } from './shared.js';

const CELL = 24;

class Heap {
  // keys and values in two flat arrays (no small array per entry): a route search pushes tens of thousands
  constructor() {
    this.k = [];
    this.v = [];
  }
  clear() {
    this.k.length = 0;
    this.v.length = 0;
  }
  push(key, val) {
    const K = this.k,
      V = this.v;
    let i = K.length;
    K.push(key);
    V.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p];
      V[i] = V[p];
      i = p;
    }
    K[i] = key;
    V[i] = val;
  }
  pop() {
    const K = this.k,
      V = this.v,
      top = V[0],
      lk = K.pop(),
      lv = V.pop(),
      n = K.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = -1,
          mk = lk;
        if (l < n && K[l] < mk) {
          m = l;
          mk = K[l];
        }
        if (r < n && K[r] < mk) {
          m = r;
          mk = K[r];
        }
        if (m < 0) break;
        K[i] = K[m];
        V[i] = V[m];
        i = m;
      }
      K[i] = lk;
      V[i] = lv;
    }
    return top;
  }
  get size() {
    return this.k.length;
  }
}

const BANK_PTS = [];
for (const t of [0, 0.25, 0.5, 0.75, 1]) for (const f of [0.1, 0.35, 0.65, 1]) BANK_PTS.push([t, f]); // points tested across each bank strip

const NO_QUADS = new Float64Array(0); // a road with no banks
export class Roads {
  constructor(D, terrain) {
    this.T = terrain;
    this.nodes = D.roads.nodes;
    this.edges = D.roads.edges;
    this.names = D.meta.roadNames;
    const [x0, z0, x1, z1] = D.meta.extent;
    this.gx0 = x0;
    this.gz0 = z0;
    this.gw = Math.ceil((x1 - x0) / CELL) + 1;
    this.gh = Math.ceil((z1 - z0) / CELL) + 1;
    const nn = this.nodes.length / 2;
    this.adj = Array.from({ length: nn }, () => []);
    this.grid = new Map();
    for (let ei = 0; ei < this.edges.length; ei++) {
      const e = this.edges[ei];
      const p = e.pts;
      let L = 0;
      e.cum = new Float32Array(p.length / 2);
      for (let k = 1; k < p.length / 2; k++) {
        L += Math.hypot(p[2 * k] - p[2 * k - 2], p[2 * k + 1] - p[2 * k - 1]);
        e.cum[k] = L;
      }
      e.len = L;
      this.adj[e.a].push(ei);
      this.adj[e.b].push(ei);
      for (let k = 0; k < p.length / 2 - 1; k++) {
        const ax = p[2 * k],
          az = p[2 * k + 1],
          bx = p[2 * k + 2],
          bz = p[2 * k + 3];
        const r = e.w / 2 + 2;
        const c0 = Math.floor((Math.min(ax, bx) - r - x0) / CELL),
          c1 = Math.floor((Math.max(ax, bx) + r - x0) / CELL);
        const r0 = Math.floor((Math.min(az, bz) - r - z0) / CELL),
          r1 = Math.floor((Math.max(az, bz) + r - z0) / CELL);
        for (let cz = r0; cz <= r1; cz++)
          for (let cx = c0; cx <= c1; cx++) {
            const key = cz * this.gw + cx;
            let l = this.grid.get(key);
            if (!l) this.grid.set(key, (l = []));
            l.push(ei, k);
          }
      }
    }
    this.deg = new Uint8Array(nn);
    for (let i = 0; i < nn; i++) this.deg[i] = Math.min(255, this.adj[i].length);
    this.fixMedians();
    // bridge decks (lidar is bare earth, bridges are removed from it). A bridge is often several pieces end to
    // end: its ends rest on the ground where it meets an ordinary road, and the joints in between take heights
    // spread evenly along the chain, so a deck never dips to the river or road below at a joint.
    const ny = new Float32Array(nn),
      fixed = new Uint8Array(nn);
    for (let i = 0; i < nn; i++) {
      ny[i] = terrain.H(this.nodes[2 * i], this.nodes[2 * i + 1]);
      fixed[i] = this.adj[i].some((j) => !(this.edges[j].fl & 2)) || this.adj[i].length === 1 ? 1 : 0;
    }
    const deckNodes = [];
    for (let i = 0; i < nn; i++) if (!fixed[i] && this.adj[i].some((j) => this.edges[j].fl & 2)) deckNodes.push(i);
    for (let it = 0; it < 300 && deckNodes.length; it++)
      for (const i of deckNodes) {
        let sw = 0,
          sy = 0;
        for (const j of this.adj[i]) {
          const e = this.edges[j];
          if (!(e.fl & 2)) continue;
          const o = e.a === i ? e.b : e.a,
            w = 1 / Math.max(1, e.len);
          sw += w;
          sy += ny[o] * w;
        }
        if (sw) ny[i] = sy / sw;
      }
    for (const e of this.edges) {
      if (!(e.fl & 2)) continue;
      e.ya = ny[e.a];
      e.yb = ny[e.b];
      // never under the ground: where the ground under a deck rises above the straight line, the deck follows it
      const p = e.pts,
        n = p.length / 2;
      e.deckY = new Float32Array(n);
      const hw = e.w / 2 + 0.6; // across the whole deck, edges included
      for (let k = 0; k < n; k++) {
        const k0 = Math.max(0, k - 1),
          k1 = Math.min(n - 1, k + 1);
        let dx = p[2 * k1] - p[2 * k0],
          dz = p[2 * k1 + 1] - p[2 * k0 + 1];
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
        let g = -Infinity; // highest ground within 2.5 m along and across the deck's width
        for (const a of [-2.5, 0, 2.5]) {
          const x = p[2 * k] + dx * a,
            z = p[2 * k + 1] + dz * a;
          g = Math.max(g, terrain.H(x, z), terrain.H(x - dz * hw, z + dx * hw), terrain.H(x + dz * hw, z - dx * hw));
        }
        e.deckY[k] = Math.max(e.ya + (e.yb - e.ya) * (e.cum[k] / Math.max(1, e.len)), g);
      }
    }
    this.driveable = (e) => e.code <= 6;
    this.within7 = (e) => e.code <= 7;
    this.anyRoad = (e) => e.code <= 8;
  }
  // The median of a divided road is drawn as two halves, one by each carriageway, each out to the half-width the
  // data gives. Where the carriageways come together or split, those half-widths disagree with where the other
  // carriageway really is, and the concrete spills over its lanes in steps. Here each half is cut back to the true
  // middle of the gap between the two carriageways' inner edges (and to nothing where they touch).
  fixMedians() {
    const fd = [0, 0, 0, 0];
    let cut = 0;
    for (let ei = 0; ei < this.edges.length; ei++) {
      const e = this.edges[ei],
        S = e.side;
      if (!S || e.code > 7) continue;
      const p = e.pts,
        n = p.length / 2;
      for (let k = 0; k < n; k++) {
        for (const side of [0, 2]) {
          // 0: left half (gL over cL), 2: right half (gR over cR)
          const med = S[4 * k + side] - S[4 * k + side + 1];
          if (med <= 0.05) continue;
          const k0 = Math.max(0, k - 1),
            k1 = Math.min(n - 1, k + 1);
          let ux = p[2 * k1] - p[2 * k0],
            uz = p[2 * k1 + 1] - p[2 * k0 + 1];
          const l = Math.hypot(ux, uz) || 1;
          ux /= l;
          uz /= l;
          const nx = side ? -uz : uz,
            nz = side ? ux : -ux; // pointing across the median
          const x = p[2 * k],
            z = p[2 * k + 1],
            reach = S[4 * k + side] * 2 + 6;
          let best = Infinity,
            bestHalf = 0;
          const c0 = Math.floor((x - reach - this.gx0) / CELL),
            c1 = Math.floor((x + reach - this.gx0) / CELL),
            r0 = Math.floor((z - reach - this.gz0) / CELL),
            r1 = Math.floor((z + reach - this.gz0) / CELL);
          for (let cz = r0; cz <= r1; cz++)
            for (let cx = c0; cx <= c1; cx++) {
              const L = this.grid.get(cz * this.gw + cx);
              if (!L) continue;
              for (let i = 0; i < L.length; i += 2) {
                const fi = L[i];
                if (fi === ei) continue;
                const f = this.edges[fi];
                if (f.code > 7 || (f.fl & 2) !== (e.fl & 2)) continue;
                const q = f.pts,
                  j = L[i + 1],
                  ax = q[2 * j],
                  az = q[2 * j + 1],
                  dx = q[2 * j + 2] - ax,
                  dz = q[2 * j + 3] - az,
                  sl = Math.hypot(dx, dz);
                if (sl < 0.05) continue;
                const vx = dx / sl,
                  vz = dz / sl,
                  dot = vx * ux + vz * uz;
                if (Math.abs(dot) < 0.8) continue; // only a road running alongside
                // where the line across the median from this point meets that piece
                const den = nx * vz - nz * vx;
                if (Math.abs(den) < 1e-6) continue;
                const t = ((ax - x) * vz - (az - z) * vx) / den,
                  u = ((ax - x) * nz - (az - z) * nx) / den;
                if (t <= 0 || t > reach || u < -0.01 || u > sl + 0.01) continue;
                if (t < best) {
                  this.sideAt(f, j, u / sl, fd);
                  // the side of that road which faces this one
                  const facesLeft = -vz * -nx + vx * -nz < 0;
                  best = t;
                  bestHalf = facesLeft ? fd[1] : fd[3];
                }
              }
            }
          if (best === Infinity) continue;
          const half = Math.max(0, (best - S[4 * k + side + 1] - bestHalf) / 2);
          if (half < med - 0.05) {
            S[4 * k + side] = S[4 * k + side + 1] + half;
            cut++;
          }
        }
      }
    }
    // a median never widens or narrows faster than 1 m in 8 along the road (only ever narrowing it to get there), so
    // its nose is a clean taper instead of a step where the samples are far apart
    for (const e of this.edges) {
      const S = e.side;
      if (!S || e.code > 7) continue;
      const n = e.pts.length / 2,
        cum = e.cum;
      for (const side of [0, 2]) {
        for (let k = 1; k < n; k++) {
          const lim = S[4 * (k - 1) + side] - S[4 * (k - 1) + side + 1] + (cum[k] - cum[k - 1]) / 8;
          if (S[4 * k + side] - S[4 * k + side + 1] > lim) S[4 * k + side] = S[4 * k + side + 1] + Math.max(0, lim);
        }
        for (let k = n - 2; k >= 0; k--) {
          const lim = S[4 * (k + 1) + side] - S[4 * (k + 1) + side + 1] + (cum[k + 1] - cum[k]) / 8;
          if (S[4 * k + side] - S[4 * k + side + 1] > lim) S[4 * k + side] = S[4 * k + side + 1] + Math.max(0, lim);
        }
      }
    }
    this.medianCuts = cut;
  }
  name(e) {
    return this.names[e.name] || '';
  }
  // drawn and carriageway half widths [gL, cL, gR, cR] at piece k, fraction t (left faces oncoming traffic)
  sideAt(e, k, t, out = [0, 0, 0, 0]) {
    const sd = e.side;
    if (!sd) {
      const h = e.w / 2;
      out[0] = out[1] = out[2] = out[3] = h;
      return out;
    }
    const n = e.pts.length / 2,
      a = Math.min(k, n - 1),
      b = Math.min(k + 1, n - 1);
    for (let i = 0; i < 4; i++) out[i] = sd[4 * a + i] + (sd[4 * b + i] - sd[4 * a + i]) * t;
    return out;
  }
  // the same by arc length
  sideAtS(e, s, out) {
    const cum = e.cum;
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const L = cum[k + 1] - cum[k] || 1;
    return this.sideAt(e, k, Math.min(1, Math.max(0, (s - cum[k]) / L)), out);
  }
  // the furthest any edge of the road reaches from its centre line, anywhere along it (kept per side table: medians
  // are only ever cut back in place, which keeps it an upper bound, and a rounded bend brings a new table)
  widest(e) {
    const S = e.side;
    if (!S) return e.w / 2;
    if (e._wideOf !== S) {
      let m = 0;
      for (let i = 0; i < S.length; i++) if (S[i] > m) m = S[i];
      e._wide = m;
      e._wideOf = S;
    }
    return e._wide;
  }
  // The pieces and junction discs of roads that could reach into the box [x0, x1] x [z0, z1], as a flat list of lines
  // [ax, az, bx, bz, reach]: each piece reaches its road's widest edge plus pad, each disc its radius plus pad (a disc
  // is a line of no length). skip(f) leaves a road out. A point that nearPiece() finds clear of every line gets
  // nothing from blocks() with a margin up to pad, so callers testing many points in one place test this first.
  piecesNear(x0, z0, x1, z1, pad, skip = null) {
    const out = [],
      seenP = new Set(),
      seenN = new Set(),
      P = 40 + pad;
    for (let cz = Math.floor((z0 - P - this.gz0) / CELL); cz <= Math.floor((z1 + P - this.gz0) / CELL); cz++)
      for (let cx = Math.floor((x0 - P - this.gx0) / CELL); cx <= Math.floor((x1 + P - this.gx0) / CELL); cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 2) {
          const fi = l[i],
            f = this.edges[fi];
          if (skip && skip(f)) continue;
          const k = l[i + 1],
            key = fi * 4096 + k;
          if (seenP.has(key)) continue;
          seenP.add(key);
          const q = f.pts,
            ax = q[2 * k],
            az = q[2 * k + 1],
            bx = q[2 * k + 2],
            bz = q[2 * k + 3],
            r = this.widest(f) + pad + 0.02;
          if (
            Math.max(ax, bx) + r >= x0 &&
            Math.min(ax, bx) - r <= x1 &&
            Math.max(az, bz) + r >= z0 &&
            Math.min(az, bz) - r <= z1
          )
            out.push(ax, az, bx, bz, r);
          for (const ni of [f.a, f.b]) {
            if (seenN.has(ni)) continue;
            seenN.add(ni);
            const jr = this.junctionR(ni);
            if (jr <= 0) continue;
            const nx = this.nodes[2 * ni],
              nz = this.nodes[2 * ni + 1],
              rr = jr + pad + 0.02;
            if (nx + rr >= x0 && nx - rr <= x1 && nz + rr >= z0 && nz - rr <= z1) out.push(nx, nz, nx, nz, rr);
          }
        }
      }
    return out;
  }
  nearPiece(list, x, z) {
    for (let i = 0; i < list.length; i += 5) {
      const ax = list[i],
        az = list[i + 1],
        dx = list[i + 2] - ax,
        dz = list[i + 3] - az,
        r = list[i + 4],
        L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t,
        ez = z - az - dz * t;
      if (ex * ex + ez * ez < r * r) return true;
    }
    return false;
  }
  // Is (x, z) on a drivable surface (a carriageway or a junction), with a margin? Returns what it is on, or null.
  // Medians wide enough to stand on (1.6 m or more) are not drivable.
  blocks(x, z, margin = 0.5, filter = this.within7) {
    // called for every grass blade, road-edge piece and wheel, so far pieces are turned away before their widths are
    // looked up: a point further across than the road's widest edge anywhere along it can't be on it; and each road's
    // junction discs are tried once per call, not once per piece of it
    const cx0 = Math.floor((x - this.gx0) / CELL),
      cz0 = Math.floor((z - this.gz0) / CELL),
      stamp = (this._bstamp = (this._bstamp || 0) + 1);
    const sd = this._bsd || (this._bsd = [0, 0, 0, 0]);
    let best = null;
    for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
      for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 2) {
          const ei = l[i],
            k = l[i + 1],
            e = this.edges[ei];
          if (!filter(e)) continue;
          const p = e.pts,
            ax = p[2 * k],
            az = p[2 * k + 1],
            bx = p[2 * k + 2],
            bz = p[2 * k + 3];
          const dx = bx - ax,
            dz = bz - az,
            L = Math.hypot(dx, dz);
          if (L < 0.05) continue;
          const ux = dx / L,
            uz = dz / L,
            al = (x - ax) * ux + (z - az) * uz;
          if (al < -0.01 || al > L + 0.01) continue;
          const across = (x - ax) * -uz + (z - az) * ux,
            wide = this.widest(e) + margin;
          if (across > -wide && across < wide) {
            const t = al / L;
            this.sideAt(e, k, t, sd);
            const op = e._op || this.openings(e),
              sAt = e.cum[k] + al,
              open = (op[0] && sAt < op[0]) || (op[1] && e.len - sAt < op[1]);
            const medL = sd[0] - sd[1] >= 1.6 && !open ? sd[1] : sd[0],
              medR = sd[2] - sd[3] >= 1.6 && !open ? sd[3] : sd[2];
            if (across > -medL - margin && across < medR + margin) {
              const depth = Math.min(across + medL + margin, medR + margin - across);
              if (!best || depth > best.depth)
                best = {
                  kind: 'road',
                  e,
                  ei,
                  k,
                  t,
                  across,
                  depth,
                  ux,
                  uz,
                  out: across < 0 ? -(sd[1] + margin) : sd[3] + margin,
                  px: ax + ux * al,
                  pz: az + uz * al,
                };
            }
          }
          if (e._bst === stamp) continue;
          e._bst = stamp;
          for (let q = 0; q < 2; q++) {
            // junction and dead-end discs (junctionR is 0 where none is drawn)
            const ni = q ? e.b : e.a,
              r = this.junctionR(ni) + margin,
              nx = this.nodes[2 * ni],
              nz = this.nodes[2 * ni + 1],
              d = Math.hypot(x - nx, z - nz);
            if (r > margin && d < r && (!best || r - d > best.depth)) best = { kind: 'junction', ni, d, r, depth: r - d, nx, nz };
          }
        }
      }
    return best;
  }
  // height of the middle of the disc at node ni: the lowest of the road ends that meet there (so the disc meets
  // them instead of sitting in a dip below them), never under the ground
  junctionY(ni) {
    if (!this._jy) this._jy = new Map();
    let y = this._jy.get(ni);
    if (y !== undefined) return y;
    const nx = this.nodes[2 * ni],
      nz = this.nodes[2 * ni + 1];
    let lo = Infinity;
    for (const ei of this.adj[ni]) {
      const e = this.edges[ei];
      if (e.code > 7 || e.fl & 3) continue;
      const rb = this.ribbon(e),
        k = e.a === ni ? 0 : rb.n - 1;
      lo = Math.min(lo, (rb.L[3 * k + 1] + rb.Rr[3 * k + 1]) / 2 - rb.lift);
    }
    y = Math.max(this.T.H(nx, nz), lo === Infinity ? -Infinity : lo - 0.02);
    this._jy.set(ni, y);
    return y;
  }
  // radius of the junction disc drawn at node ni (0 when none is drawn)
  junctionR(ni) {
    if (this._jr === undefined) this._jr = new Float32Array(this.deg.length).fill(-1);
    if (this._jr[ni] >= 0) return this._jr[ni];
    let w = 0,
      bridge = false;
    // a disc where three or more roads meet, and a turning disc at a dead end (traffic turns there)
    if (this.deg[ni] >= 3 || this.deg[ni] === 1)
      for (const ei of this.adj[ni]) {
        const e = this.edges[ei];
        if (e.code > 7) continue;
        w = Math.max(w, e.w);
        if (e.fl & 2) bridge = true;
      }
    return (this._jr[ni] = bridge ? 0 : w * 0.55);
  }
  // Height of the topmost road surface as it is drawn at (x, z): the ribbon triangles and junction discs, exactly
  // as the meshes are built. Surfaces more than `above` over yHint are ignored, so a car under a bridge stays
  // under it. Returns null where no road is drawn.
  drawnY(x, z, yHint = Infinity, above = 1.6, noDecks = false, noBanks = false) {
    // noDecks: leave bridge decks out; noBanks: blacktop only
    const cx0 = Math.floor((x - this.gx0) / CELL),
      cz0 = Math.floor((z - this.gz0) / CELL);
    let best = -Infinity;
    const stamp = (this._dyStamp = (this._dyStamp || 0) + 1); // each road once per call (marked on the road: no set to clear)
    const T = this.T,
      lim = yHint + above;
    const tri = (a, b, c) => {
      // height on triangle abc (vertices [x, y, z]) at (x, z), or NaN outside
      const v0x = b[0] - a[0],
        v0z = b[2] - a[2],
        v1x = c[0] - a[0],
        v1z = c[2] - a[2],
        v2x = x - a[0],
        v2z = z - a[2];
      const den = v0x * v1z - v1x * v0z;
      if (Math.abs(den) < 1e-9) return NaN;
      const u = (v2x * v1z - v1x * v2z) / den,
        v = (v0x * v2z - v2x * v0z) / den;
      if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) return NaN;
      return a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v;
    };
    const triF = (A, ia, B, ib, C, ic) => {
      // the same, with the corners kept in flat [x, y, z, ...] lists (the ribbons)
      const ax = A[ia],
        az = A[ia + 2],
        v0x = B[ib] - ax,
        v0z = B[ib + 2] - az,
        v1x = C[ic] - ax,
        v1z = C[ic + 2] - az,
        v2x = x - ax,
        v2z = z - az;
      const den = v0x * v1z - v1x * v0z;
      if (Math.abs(den) < 1e-9) return NaN;
      const u = (v2x * v1z - v1x * v2z) / den,
        v = (v0x * v2z - v2x * v0z) / den;
      if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) return NaN;
      return A[ia + 1] + (B[ib + 1] - A[ia + 1]) * u + (C[ic + 1] - A[ia + 1]) * v;
    };
    for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
      for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 2) {
          const ei = l[i],
            e = this.edges[ei];
          if (e._dyst === stamp) continue;
          e._dyst = stamp;
          if (noDecks && e.fl & 2) continue;
          const p = e.pts,
            bb = this.edgeBox(e),
            wr = e.w + 8;
          let near = false;
          if (x > bb[0] - wr && x < bb[2] + wr && z > bb[1] - wr && z < bb[3] + wr)
            for (let k = 0; k < p.length / 2 - 1 && !near; k++) {
              const ax = p[2 * k],
                az = p[2 * k + 1],
                bx = p[2 * k + 2],
                bz = p[2 * k + 3];
              const dx = bx - ax,
                dz = bz - az,
                L2 = dx * dx + dz * dz || 1e-6;
              let t = ((x - ax) * dx + (z - az) * dz) / L2;
              t = t < 0 ? 0 : t > 1 ? 1 : t;
              if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < (e.w + 8) ** 2) near = true;
            }
          if (near) {
            const { L, Rr, n } = this.ribbon(e),
              qb = this.ribbonBoxes(e);
            for (let j = 0; j < n - 1; j++) {
              if (x < qb[4 * j] || x > qb[4 * j + 1] || z < qb[4 * j + 2] || z > qb[4 * j + 3]) continue;
              const a = 3 * j,
                c = a + 3; // the quad L[j] R[j] L[j+1] R[j+1], drawn as (L0, R0, L1) and (L1, R0, R1)
              let y = triF(L, a, Rr, a, L, c);
              if (y !== y) y = triF(L, c, Rr, a, Rr, c);
              if (y === y && y <= lim && y > best) best = y;
            }
          }
          if (near && !noBanks && e._sk !== null) {
            const Q = this.skirtQuads(e);
            for (let a = 0; a < Q.length; a += 12) {
              // banks, as drawn
              const b = a + 3,
                c = a + 6,
                d = a + 9;
              const mnx = Math.min(Q[a], Q[b], Q[c], Q[d]),
                mxx = Math.max(Q[a], Q[b], Q[c], Q[d]);
              if (x < mnx || x > mxx) continue;
              const mnz = Math.min(Q[a + 2], Q[b + 2], Q[c + 2], Q[d + 2]),
                mxz = Math.max(Q[a + 2], Q[b + 2], Q[c + 2], Q[d + 2]);
              if (z < mnz || z > mxz) continue;
              let y = triF(Q, a, Q, c, Q, b);
              if (y !== y) y = triF(Q, b, Q, c, Q, d);
              if (y === y && y <= lim && y > best) best = y;
            }
          }
          for (const ni of [e.a, e.b]) {
            const r = this.junctionR(ni);
            if (r <= 0) continue;
            const nx = this.nodes[2 * ni],
              nz = this.nodes[2 * ni + 1],
              dd = Math.hypot(x - nx, z - nz);
            if (dd >= r) continue;
            // same 14-sided disc as junctionGeometry
            const S = 14,
              hc = this.junctionY(ni),
              ang = (Math.atan2(z - nz, x - nx) + Math.PI * 2) % (Math.PI * 2),
              k = Math.floor((ang / (Math.PI * 2)) * S) % S;
            const vtx = (q) => {
              const a2 = (q / S) * Math.PI * 2,
                vx = nx + Math.cos(a2) * r,
                vz = nz + Math.sin(a2) * r;
              return [vx, Math.max(T.H(vx, vz), hc - 0.3) + 0.09, vz];
            };
            const y = tri([nx, hc + 0.09, nz], vtx(k), vtx((k + 1) % S));
            if (y === y && y <= lim && y > best) best = y;
          }
        }
      }
    return best === -Infinity ? null : best;
  }
  // Steering help: the centre of the lane the car is in, `look` metres ahead along the road in the car's direction
  // of travel (following the road's curve and, at junctions, the straightest way on or the preferred route).
  // Returns null off the road. ang is the angle between the car's heading and the road.
  laneTarget(x, z, fx, fz, look, prefer = null, keepOff = null, from = -1) {
    // the road the car is on: near, and running the way the car points (on a divided road, its own carriageway)
    // first a street running within 41 degrees of the car's heading; only when there is none, a service lane the car
    // is driving along, or up to 70 degrees off the street it was following, the next piece of it or a street of the
    // route the arrows show (half way round a sharp corner, or knocked askew), reaching a little further
    const fe = from >= 0 ? this.edges[from] : null;
    let n = null,
      bs = Infinity;
    const cx0 = Math.floor((x - this.gx0) / CELL),
      cz0 = Math.floor((z - this.gz0) / CELL);
    for (let pass = 0; pass < 2 && !n; pass++) {
      const maxCode = pass ? 7 : 6,
        reach = pass ? 12 : 8,
        minDot = pass ? 0.35 : 0.75;
      for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
        for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
          const l = this.grid.get(cz * this.gw + cx);
          if (!l) continue;
          for (let i = 0; i < l.length; i += 2) {
            const ei = l[i],
              k = l[i + 1],
              e = this.edges[ei];
            if (e.code > maxCode) continue;
            const onRoute =
              pass &&
              (ei === from ||
                (fe && (e.a === fe.a || e.a === fe.b || e.b === fe.a || e.b === fe.b) && e.name === fe.name) ||
                (prefer && prefer.has(ei)));
            if (pass && !onRoute && e.code !== 7) continue;
            const p = e.pts,
              ax = p[2 * k],
              az = p[2 * k + 1],
              dx = p[2 * k + 2] - ax,
              dz = p[2 * k + 3] - az,
              L = Math.hypot(dx, dz);
            if (L < 0.05) continue;
            const ux = dx / L,
              uz = dz / L,
              al = (x - ax) * ux + (z - az) * uz;
            if (al < -reach || al > L + reach) continue; // reaches across junctions
            const t = Math.min(1, Math.max(0, al / L)),
              d = Math.abs((x - ax) * -uz + (z - az) * ux),
              dot = fx * ux + fz * uz;
            if (Math.abs(dot) < (onRoute ? minDot : 0.75) || d > 14) continue;
            const out = al < 0 ? -al : al > L ? al - L : 0;
            const score = d + out * 0.8 + (e.oneway && dot < 0 ? 8 : 0) + (1 - Math.abs(dot)) * 6;
            if (score < bs) {
              bs = score;
              n = {
                ei,
                e,
                k,
                t,
                px: ax + ux * al,
                pz: az + uz * al,
                s: e.cum[k] + Math.min(L, Math.max(0, al)),
                dirx: ux,
                dirz: uz,
              };
            }
          }
        }
    }
    if (!n) return null;
    const e = n.e,
      sd = this.sideAt(e, n.k, n.t, this._lt || (this._lt = [0, 0, 0, 0]));
    const across = (x - n.px) * -n.dirz + (z - n.pz) * n.dirx;
    if (across < -sd[0] - 1.2 || across > sd[2] + 1.2) return null;
    const along = fx * n.dirx + fz * n.dirz,
      sign = along >= 0 ? 1 : -1;
    // lanes in the travel frame (metres to the right of the centre line, as the car drives) and the kerb on the right
    const lanes = (ed, sdv, sg) => {
      const c = [];
      if (ed.oneway) {
        const L = Math.max(1, ed.lanes),
          lw = (sdv[1] + sdv[3]) / L;
        for (let i = 0; i < L; i++) c.push((-sdv[1] + lw * (i + 0.5)) * sg);
      } else {
        const per = ed.mode === 1 && ed.lanes >= 4 ? 2 : 1;
        for (let i = 0; i < per; i++) c.push(((sdv[3] * (i + 0.5)) / per) * sg, ((-sdv[1] * (i + 0.5)) / per) * sg);
      }
      return { c, kerb: sg > 0 ? sdv[3] : sdv[1] };
    };
    const here = lanes(e, sd, sign),
      latT = across * sign;
    let cur = here.c[0];
    for (const c of here.c) if (Math.abs(c - latT) < Math.abs(cur - latT)) cur = c; // the lane the car is in
    // keep to the lane already chosen (counted from the right kerb) until the car is clearly in another one
    let fromKerb = here.kerb - cur;
    if (keepOff !== null) {
      let kept = here.c[0];
      for (const c of here.c) if (Math.abs(here.kerb - c - keepOff) < Math.abs(here.kerb - kept - keepOff)) kept = c;
      if (Math.abs(latT - kept) < 2.3) fromKerb = here.kerb - kept;
    }
    const pa = this.walk(n.ei, n.s, sign, look, prefer);
    const ahead = lanes(pa.e, this.sideAtS(pa.e, pa.s, []), pa.sign);
    // on a two-way road ahead, a car driving with the traffic keeps to the lanes on the right
    const withTraffic = e.oneway ? sign > 0 : here.kerb - fromKerb > 0;
    const pool = !pa.e.oneway && withTraffic ? ahead.c.filter((c) => c > 0) : ahead.c;
    let off = pool[0];
    for (const c of pool) if (Math.abs(ahead.kerb - c - fromKerb) < Math.abs(ahead.kerb - off - fromKerb)) off = c;
    // how far the car points off the road: against the road's run over 24 m, so a kink where a divided road meets
    // a junction does not switch the help off
    const pf = this.walk(n.ei, n.s, sign, 12, prefer),
      pb = this.walk(n.ei, n.s, -sign, 12);
    let cx = pf.x - pb.x,
      cz = pf.z - pb.z;
    const cl = Math.hypot(cx, cz);
    const angC = cl > 6 ? Math.acos(Math.min(1, Math.abs(fx * cx + fz * cz) / cl)) : 9;
    return {
      tx: pa.x - pa.dz * off,
      tz: pa.z + pa.dx * off,
      tdx: pa.dx,
      tdz: pa.dz,
      ang: Math.min(angC, Math.acos(Math.min(1, Math.abs(along)))),
      lat: latT - (here.kerb - fromKerb),
      e,
      sign,
      offT: fromKerb,
      ei: n.ei,
      s: n.s,
    };
  }
  // the fastest speed (m/s) from which the car can still slow down in time for every bend in the next `range`
  // metres along the road, taking each bend at lateral acceleration aLat and braking at aBrk
  bendSpeed(ei, s, sign, range, aLat, aBrk, prefer = null) {
    const step = 8;
    let prev = this.walk(ei, s, sign, 0, prefer),
      vmax = Infinity,
      pdx = prev.dx,
      pdz = prev.dz;
    for (let d = step; d <= range; d += step) {
      const q = this.walk(ei, s, sign, d, prefer);
      const turn = Math.acos(Math.max(-1, Math.min(1, pdx * q.dx + pdz * q.dz)));
      if (turn > 0.02) {
        const vs = Math.sqrt((aLat * step) / turn);
        vmax = Math.min(vmax, Math.sqrt(vs * vs + 2 * aBrk * Math.max(0, d - step)));
      }
      pdx = q.dx;
      pdz = q.dz;
    }
    return vmax;
  }
  // the point `dist` metres along the road from edge ei at arc length s, in direction sign, carrying on through
  // junctions; returns position and travel direction
  walk(ei, s, sign, dist, prefer = null) {
    let e = this.edges[ei];
    for (let hop = 0; hop < 4; hop++) {
      const tgt = sign > 0 ? s + dist : s - dist;
      if (tgt >= 0 && tgt <= e.len) return Object.assign(this.pointAt(e, tgt, sign), { e, s: tgt, sign });
      dist -= sign > 0 ? e.len - s : s;
      const node = sign > 0 ? e.b : e.a,
        end = this.pointAt(e, sign > 0 ? e.len : 0, sign);
      let best = null,
        bs = -2;
      for (const oj of this.adj[node]) {
        if (oj === ei) continue;
        const o = this.edges[oj];
        if (o.code > 6) continue;
        const os = o.a === node ? 1 : -1;
        const st = this.pointAt(o, os > 0 ? 0 : o.len, os);
        let score = st.dx * end.dx + st.dz * end.dz;
        if (o.oneway && os < 0) score -= 1.5;
        if (o.name && o.name === e.name) score += 0.6; // carry on along the same street
        if (o.len < 12 && o.code !== e.code) score -= 0.3; // not into a short link
        if (prefer && prefer.has(oj)) score += 3;
        if (score > bs) {
          bs = score;
          best = [oj, os];
        }
      }
      if (!best || bs < -0.2) return Object.assign(end, { e, s: sign > 0 ? e.len : 0, sign });
      ei = best[0];
      e = this.edges[ei];
      sign = best[1];
      s = sign > 0 ? 0 : e.len;
    }
    return Object.assign(this.pointAt(e, s, sign), { e, s, sign });
  }
  pointAt(e, s, sign) {
    const p = e.pts,
      cum = e.cum;
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const L = cum[k + 1] - cum[k] || 1,
      t = Math.min(1, Math.max(0, (s - cum[k]) / L));
    let dx = p[2 * k + 2] - p[2 * k],
      dz = p[2 * k + 3] - p[2 * k + 1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    return {
      x: p[2 * k] + (p[2 * k + 2] - p[2 * k]) * t,
      z: p[2 * k + 1] + (p[2 * k + 3] - p[2 * k + 1]) * t,
      dx: dx * sign,
      dz: dz * sign,
    };
  }
  // may traffic go along e leaving node u?
  allowed(e, u) {
    return !e.oneway || e.a === u;
  }
  // surface height of edge e at arc length s (bridges are flat lines, others follow the ground)
  edgeY(e, s, x, z) {
    if (e.fl & 2) {
      const c = e.cum,
        d = e.deckY;
      let k = 0;
      while (k < c.length - 2 && c[k + 1] < s) k++;
      const t = Math.min(1, Math.max(0, (s - c[k]) / (c[k + 1] - c[k] || 1)));
      return d[k] + (d[k + 1] - d[k]) * t;
    }
    return this.T.H(x, z);
  }
  // nearest road point. filter(e) optional.
  nearest(x, z, maxD = 30, filter = null) {
    let best = null,
      bd = maxD * maxD;
    const cr = Math.ceil(maxD / CELL);
    const cx0 = Math.floor((x - this.gx0) / CELL),
      cz0 = Math.floor((z - this.gz0) / CELL);
    for (let cz = cz0 - cr; cz <= cz0 + cr; cz++)
      for (let cx = cx0 - cr; cx <= cx0 + cr; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 2) {
          const ei = l[i],
            k = l[i + 1],
            e = this.edges[ei];
          if (filter && !filter(e)) continue;
          const p = e.pts,
            ax = p[2 * k],
            az = p[2 * k + 1],
            bx = p[2 * k + 2],
            bz = p[2 * k + 3];
          const dx = bx - ax,
            dz = bz - az,
            L2 = dx * dx + dz * dz || 1e-6;
          let t = ((x - ax) * dx + (z - az) * dz) / L2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + dx * t,
            pz = az + dz * t,
            d = (x - px) ** 2 + (z - pz) ** 2;
          if (d < bd) {
            bd = d;
            best = {
              ei,
              e,
              k,
              t,
              px,
              pz,
              d: Math.sqrt(d),
              s: e.cum[k] + t * Math.sqrt(L2),
              dirx: dx / Math.sqrt(L2),
              dirz: dz / Math.sqrt(L2),
            };
          }
        }
      }
    return best;
  }
  // road under the car: deck height if on a bridge and not below it
  surface(x, z, y) {
    const n = this.nearest(x, z, 12);
    if (!n) return { onRoad: false, y: null, n };
    const sd = this.sideAt(n.e, n.k, n.t, this._sd || (this._sd = [0, 0, 0, 0]));
    const across = (x - n.px) * -n.dirz + (z - n.pz) * n.dirx; // > 0: right of the centre line
    if ((across > sd[2] + 0.8 || across < -sd[0] - 0.8) && !this.blocks(x, z, 0.8)) return { onRoad: false, y: null, n }; // a junction counts as road
    let yy = null;
    if (n.e.fl & 2) {
      const dy = this.edgeY(n.e, n.s);
      if (y === undefined || y > dy - 3.5) yy = dy;
    }
    return { onRoad: true, y: yy, n };
  }
  nearestNode(x, z, maxD = 200, filter = this.driveable) {
    const n = this.nearest(x, z, Math.min(maxD, 120), filter);
    if (!n) return -1;
    return n.s < n.e.len / 2 ? n.e.a : n.e.b;
  }
  // A* over the road graph. Returns {pts:[x,z,...], len} from node s to node g.
  // the quickest way from node s to node g (A*, by travel time). The search keeps its working state in flat arrays
  // that are reused (stamped per search), so a long search costs no garbage; it can also run a few milliseconds at a
  // time (routeBegin / routeRun), so the route shown on screen is refreshed without a stall
  route(s, g, filter = this.driveable, wrongWay = 0) {
    const S = this._sync || (this._sync = this.newSearch());
    this.routeBegin(S, s, g, filter, wrongWay);
    let r;
    while ((r = this.routeRun(S, Infinity)) === undefined);
    return r;
  }
  newSearch() {
    const n = this.nodes.length / 2;
    return {
      dist: new Float64Array(n),
      prev: new Int32Array(n),
      seen: new Uint32Array(n),
      done: new Uint32Array(n),
      gen: 0,
      heap: new Heap(),
    };
  }
  routeBegin(S, s, g, filter = this.driveable, wrongWay = 0) {
    S.s = s;
    S.g = g;
    S.filter = filter;
    S.wrongWay = wrongWay;
    S.it = 0;
    S.heap.clear();
    S.found = false;
    S.fail = s < 0 || g < 0;
    if (S.fail) return;
    if (++S.gen > 4e9) {
      S.gen = 1;
      S.seen.fill(0);
      S.done.fill(0);
    }
    S.seen[s] = S.gen;
    S.dist[s] = 0;
    S.prev[s] = -1;
    S.heap.push(0, s);
  }
  // runs the search until the deadline (a performance.now() time); undefined while not finished, then the route or null
  routeRun(S, deadline) {
    if (S.fail) return null;
    const N = this.nodes,
      g = S.g,
      s = S.s,
      gx = N[2 * g],
      gz = N[2 * g + 1],
      G = S.gen,
      dist = S.dist,
      prev = S.prev,
      seen = S.seen,
      done = S.done,
      heap = S.heap,
      filter = S.filter,
      wrongWay = S.wrongWay;
    let n = 0;
    while (heap.size && S.it < 120000) {
      if ((++n & 255) === 0 && performance.now() > deadline) return undefined;
      S.it++;
      const u = heap.pop();
      if (done[u] === G) continue;
      done[u] = G;
      if (u === g) {
        S.found = true;
        break;
      }
      const du = dist[u];
      for (const ei of this.adj[u]) {
        const e = this.edges[ei];
        if (!filter(e) && u !== s && e.a !== g && e.b !== g) continue;
        const v = e.a === u ? e.b : e.a;
        if (done[v] === G) continue;
        const against = e.oneway && e.a !== u;
        if (against && !wrongWay) continue; // never route the player the wrong way down a one-way road
        const sp = Math.max(15, e.mph) + (e.code <= 2 ? 8 : 0);
        const nd = du + (e.len / sp) * (against ? 40 : 1);
        if (seen[v] !== G || nd < dist[v]) {
          seen[v] = G;
          dist[v] = nd;
          prev[v] = ei;
          heap.push(nd + Math.hypot(N[2 * v] - gx, N[2 * v + 1] - gz) / 68, v);
        }
      }
    }
    if (!S.found && s !== g) {
      if (wrongWay) return null;
      this.routeBegin(S, s, g, filter, 1);
      return this.routeRun(S, deadline);
    }
    const chain = [];
    let v = g;
    while (v !== s) {
      const ei = prev[v];
      chain.push([ei, v]);
      const e = this.edges[ei];
      v = e.a === v ? e.b : e.a;
    }
    chain.reverse();
    const pts = [N[2 * s], N[2 * s + 1]];
    let len = 0;
    for (const [ei, to] of chain) {
      const e = this.edges[ei],
        p = e.pts,
        n2 = p.length / 2;
      len += e.len;
      if (e.b === to) for (let k = 1; k < n2; k++) pts.push(p[2 * k], p[2 * k + 1]);
      else for (let k = n2 - 2; k >= 0; k--) pts.push(p[2 * k], p[2 * k + 1]);
    }
    return { pts, len, edges: chain.map((c) => c[0]), againstFlow: !!wrongWay }; // againstFlow: no legal way exists in the data
  }
  // ribbon geometry for a set of edges
  // ribbon vertices of one edge (left and right rows), exactly as drawn
  // height of the drawn surface of edge e itself at distance s along it (the middle of the ribbon there)
  ribbonY(e, s) {
    const { P, L, Rr, n } = this.ribbon(e);
    let lo = 0,
      hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (P[5 * m + 2] <= s) lo = m;
      else hi = m;
    }
    const L0 = P[5 * lo + 2],
      L1 = P[5 * hi + 2],
      t = L1 > L0 ? Math.min(1, Math.max(0, (s - L0) / (L1 - L0))) : 0;
    const y0 = (L[3 * lo + 1] + Rr[3 * lo + 1]) / 2,
      y1 = (L[3 * hi + 1] + Rr[3 * hi + 1]) / 2;
    return y0 + (y1 - y0) * t;
  }
  // A road's drawn surface: a sample every 5 m or less along it, each with its two edge corners. Kept for every road
  // (heights, wheels and grass ask it all the time) in flat number lists, not a small list per sample, so the many
  // thousands of samples are a handful of objects for memory clean-up to look at:
  //   P: x, z, s (distance along), k (piece), t (place on the piece)   5 a sample
  //   L, Rr: x, y, z of the left and right edge corners                 3 a sample
  //   D: s, dx, dz (direction along)                                     3 a sample
  //   S: the four side offsets (sideAt)                                  4 a sample
  // stored: the vertex heights as worked out when the map was baked (city.js), as stored(j, 0 left / 1 right) = height
  // above the ground under the vertex
  ribbon(e, stored = null) {
    if (e._rib) return e._rib;
    const T = this.T;
    const p = e.pts,
      np = p.length / 2;
    let n = 1;
    const segs = new Int32Array(Math.max(1, np - 1));
    for (let k = 0; k < np - 1; k++) {
      const L = Math.hypot(p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]);
      segs[k] = Math.max(1, Math.ceil(L / 5));
      n += segs[k];
    }
    const P = new Float64Array(5 * n);
    let q = 0;
    for (let k = 0; k < np - 1; k++) {
      const ax = p[2 * k],
        az = p[2 * k + 1],
        bx = p[2 * k + 2],
        bz = p[2 * k + 3];
      const L = Math.hypot(bx - ax, bz - az),
        m = segs[k];
      for (let j = 0; j < m; j++) {
        P[q++] = ax + ((bx - ax) * j) / m;
        P[q++] = az + ((bz - az) * j) / m;
        P[q++] = e.cum[k] + (L * j) / m;
        P[q++] = k;
        P[q++] = j / m;
      }
    }
    P[q++] = p[2 * np - 2];
    P[q++] = p[2 * np - 1];
    P[q++] = e.len;
    P[q++] = np - 2;
    P[q++] = 1;
    const lift = 0.1 + 0.012 * (9 - e.code);
    const L = new Float64Array(3 * n),
      Rr = new Float64Array(3 * n),
      D = new Float64Array(3 * n),
      S = new Float64Array(4 * n),
      sd = [0, 0, 0, 0];
    for (let j = 0; j < n; j++) {
      const x = P[5 * j],
        z = P[5 * j + 1],
        s = P[5 * j + 2],
        k = P[5 * j + 3],
        t = P[5 * j + 4];
      const a = 5 * Math.max(0, j - 1),
        b = 5 * Math.min(n - 1, j + 1);
      let dx = P[b] - P[a],
        dz = P[b + 1] - P[a + 1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const rx = -dz,
        rz = dx;
      this.sideAt(e, k, t, sd);
      for (const side of [-1, 1]) {
        // a paved median reaches 0.8 m further, so the two halves of a divided road always meet (no strip of
        // ground showing between them)
        const hw = side < 0 ? sd[0] + (sd[0] - sd[1] >= 1.0 ? 0.8 : 0) : sd[2] + (sd[2] - sd[3] >= 1.0 ? 0.8 : 0);
        const vx = x + rx * hw * side,
          vz = z + rz * hw * side;
        let y;
        if (stored) {
          const V = side < 0 ? L : Rr;
          V[3 * j] = vx;
          V[3 * j + 1] = T.H(vx, vz) + stored(j, side < 0 ? 0 : 1);
          V[3 * j + 2] = vz;
          continue;
        }
        if (e.fl & 2) y = this.edgeY(e, s);
        else {
          // envelope of the ground around the vertex (half way to the next vertex each way), so the
          // straight edge to the next vertex never dips under a bump between them
          y = Math.max(T.H(vx, vz), T.H(vx + dx * 2.5, vz + dz * 2.5), T.H(vx - dx * 2.5, vz - dz * 2.5), T.H(x, z) - 0.3);
        }
        const V = side < 0 ? L : Rr;
        V[3 * j] = vx;
        V[3 * j + 1] = y + lift;
        V[3 * j + 2] = vz;
      }
      D[3 * j] = s;
      D[3 * j + 1] = dx;
      D[3 * j + 2] = dz;
      S[4 * j] = sd[0];
      S[4 * j + 1] = sd[1];
      S[4 * j + 2] = sd[2];
      S[4 * j + 3] = sd[3];
    }
    return (e._rib = { n, P, L, Rr, D, S, lift });
  }
  // Banks: where the 8 m ground grid can't meet a road edge exactly (two roads at different heights close together,
  // a road on a fill or in a cut), a strip of ground runs from just under the road edge down or up to the drawn
  // ground 2 m out, so the road never shows a step against the ground beside it. Drawn with the ground's own
  // material, and driven on like the ground. Only where the edge and the ground 2 m out differ by more than 12 cm.
  // Built on first use, after the ground has been fitted to the roads.
  skirt(e) {
    while (!this.skirtStep(e, Infinity));
    return e._sk;
  }
  // the same work a slice at a time: true once the banks of e are worked out, false when the deadline (a
  // performance.now() time) came first; the next call carries on where this one stopped, even inside one long road
  skirtStep(e, deadline) {
    if (e._sk !== undefined) return true;
    if (e.code > 7 || e.fl & 3) {
      e._sk = null;
      return true;
    }
    const { L, Rr, D, n } = this.ribbon(e),
      T = this.T,
      W = 2.0;
    const st = e._skS || (e._skS = { j: 0, j2: 0, out: { Lo: [], Ro: [], needL: [], needR: [] } }),
      out = st.out;
    // the other roads' pieces and junction discs that could lie under this road's banks, each as a line with the
    // distance it reaches (its widest edge, or the disc, plus the test's margin): a bank point clear of all of them
    // needs no road test at all, and the test gives the same answer (most bank points lie by no other road)
    if (!st.near) {
      let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity;
      for (const V of [L, Rr])
        for (let i = 0; i < V.length; i += 3) {
          if (V[i] < x0) x0 = V[i];
          if (V[i] > x1) x1 = V[i];
          if (V[i + 2] < z0) z0 = V[i + 2];
          if (V[i + 2] > z1) z1 = V[i + 2];
        }
      st.near = this.piecesNear(x0 - W - 1, z0 - W - 1, x1 + W + 1, z1 + W + 1, 0.32, (f) => f === e || f.code > 8);
      st.other = (f) => f !== e && f.code <= 8;
    }
    const nr = st.near,
      other = st.other,
      maybe = this.plainBanks ? () => true : (x, z) => this.nearPiece(nr, x, z); // plainBanks: test every point (kept for the check)
    for (; st.j < n; st.j++) {
      if ((st.j & 7) === 7 && performance.now() > deadline) return false;
      const j = st.j,
        dx = D[3 * j + 1],
        dz = D[3 * j + 2];
      for (const side of [-1, 1]) {
        const V = side < 0 ? L : Rr,
          ox = V[3 * j] - dz * side * W,
          oz = V[3 * j + 2] + dx * side * W;
        // never over another road, a junction or a bridge
        const free = !maybe(ox, oz) || !this.blocks(ox, oz, 0.3, other);
        (side < 0 ? out.Lo : out.Ro).push(free ? [ox, T.H(ox, oz) - 0.03, oz] : null);
      }
    }
    for (; st.j2 < n - 1; st.j2++) {
      if ((st.j2 & 3) === 3 && performance.now() > deadline) return false;
      const j = st.j2;
      for (const side of [-1, 1]) {
        const V = side < 0 ? L : Rr,
          O = side < 0 ? out.Lo : out.Ro;
        let ok = O[j] && O[j + 1] && Math.max(Math.abs(V[3 * j + 1] - O[j][1]), Math.abs(V[3 * j + 4] - O[j + 1][1])) > 0.15;
        // and none right at a junction, where the other roads and the disc take that ground
        if (ok)
          for (const ni of [e.a, e.b]) {
            const r = this.junctionR(ni);
            if (
              r > 0 &&
              Math.min(
                Math.hypot(V[3 * j] - this.nodes[2 * ni], V[3 * j + 2] - this.nodes[2 * ni + 1]),
                Math.hypot(V[3 * j + 3] - this.nodes[2 * ni], V[3 * j + 5] - this.nodes[2 * ni + 1]),
              ) <
                r + 0.5
            )
              ok = false;
          }
        // and no part of the strip over another road (where roads meet, the bank of one could lie on the other)
        if (ok)
          for (const [t, f] of BANK_PTS) {
            const ix = V[3 * j] + (V[3 * j + 3] - V[3 * j]) * t,
              iz = V[3 * j + 2] + (V[3 * j + 5] - V[3 * j + 2]) * t,
              ox = O[j][0] + (O[j + 1][0] - O[j][0]) * t,
              oz = O[j][2] + (O[j + 1][2] - O[j][2]) * t;
            const px = ix + (ox - ix) * f,
              pz = iz + (oz - iz) * f;
            if (maybe(px, pz) && this.blocks(px, pz, 0.2, other)) {
              ok = false;
              break;
            }
          }
        (side < 0 ? out.needL : out.needR).push(ok);
      }
    }
    delete e._skS;
    // kept in flat number lists (outer corners 3 a sample, NaN where there is none), not a small list per sample
    const pack = (A) => {
      const F = new Float64Array(3 * A.length).fill(NaN);
      A.forEach((v, j) => {
        if (v) F.set(v, 3 * j);
      });
      return F;
    };
    e._sk =
      !out.needL.some(Boolean) && !out.needR.some(Boolean)
        ? null
        : {
            Lo: pack(out.Lo),
            Ro: pack(out.Ro),
            needL: Uint8Array.from(out.needL, Number),
            needR: Uint8Array.from(out.needR, Number),
          };
    return true;
  }
  // the bank quads of one road as [inner0, inner1, outer0, outer1] corner lists (inner corners just under the edge)
  // an edge's bounding box and its ribbon quads' boxes, worked out once (drawnY asks for them on every call: for each
  // wheel and body corner on every physics step, and for every grass blade); kept per point list and per ribbon
  edgeBox(e) {
    if (e._bbOf !== e.pts) {
      const p = e.pts;
      let a = Infinity,
        b = Infinity,
        c = -Infinity,
        d = -Infinity;
      for (let k = 0; k < p.length; k += 2) {
        if (p[k] < a) a = p[k];
        if (p[k] > c) c = p[k];
        if (p[k + 1] < b) b = p[k + 1];
        if (p[k + 1] > d) d = p[k + 1];
      }
      e._bb = [a, b, c, d];
      e._bbOf = e.pts;
    }
    return e._bb;
  }
  ribbonBoxes(e) {
    const rib = this.ribbon(e);
    if (e._rbOf === rib) return e._rb;
    const { L, Rr, n } = rib,
      q = new Float64Array(4 * Math.max(0, n - 1));
    for (let j = 0; j < n - 1; j++) {
      const a = 3 * j,
        c = a + 3;
      q[4 * j] = Math.min(L[a], Rr[a], L[c], Rr[c]);
      q[4 * j + 1] = Math.max(L[a], Rr[a], L[c], Rr[c]);
      q[4 * j + 2] = Math.min(L[a + 2], Rr[a + 2], L[c + 2], Rr[c + 2]);
      q[4 * j + 3] = Math.max(L[a + 2], Rr[a + 2], L[c + 2], Rr[c + 2]);
    }
    e._rb = q;
    e._rbOf = rib;
    return q;
  }
  // one flat number list, 12 a quad: inner0, inner1, outer0, outer1 as x, y, z (inner corners just under the edge)
  skirtQuads(e) {
    const sk = this.skirt(e);
    if (!sk) return NO_QUADS;
    const rib = this.ribbon(e);
    if (e._skqOf === sk && e._skqRib === rib) return e._skq;
    const { L, Rr, n } = rib;
    let m = 0;
    for (let j = 0; j < n - 1; j++) m += sk.needL[j] + sk.needR[j];
    const q = new Float64Array(12 * m);
    let o = 0;
    const put = (V, O, j) => {
      for (const i of [3 * j, 3 * j + 3]) {
        q[o++] = V[i];
        q[o++] = V[i + 1] - 0.02;
        q[o++] = V[i + 2];
      }
      for (let i = 3 * j; i < 3 * j + 6; i++) q[o++] = O[i];
    };
    for (let j = 0; j < n - 1; j++) {
      if (sk.needL[j]) put(L, sk.Lo, j);
      if (sk.needR[j]) put(Rr, sk.Ro, j);
    }
    e._skq = q;
    e._skqOf = sk;
    e._skqRib = rib;
    return q;
  }
  skirtGeometry(list) {
    const pos = [],
      idx = [];
    let base = 0;
    for (const ei of list) {
      const Q = this.skirtQuads(this.edges[ei]);
      for (let i = 0; i < Q.length; i += 12) {
        for (let k = 0; k < 12; k++) pos.push(Q[i + k]);
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        base += 4;
      }
    }
    if (!base) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // both windings face up: flip any normal that points down (the left and right banks wind opposite ways)
    const nr = g.attributes.normal.array;
    for (let i = 0; i < nr.length; i += 3)
      if (nr[i + 1] < 0) {
        nr[i] = -nr[i];
        nr[i + 1] = -nr[i + 1];
        nr[i + 2] = -nr[i + 2];
      }
    g.computeBoundingSphere();
    return g;
  }
  // whether each end of a road gets a pedestrian crossing: only at a real junction, only on a two-way road with no
  // median, so the stripes always run from kerb to kerb across the whole road; a divided road gets none (its two
  // carriageways meet the junction at different places, so their stripes would never line up across the median)
  crossings(e) {
    if (e._cw) return e._cw;
    const { S, n } = this.ribbon(e),
      res = [false, false];
    for (const [i, node] of [
      [0, e.a],
      [1, e.b],
    ]) {
      const o = i ? 4 * (n - 1) : 0,
        sd = [S[o], S[o + 1], S[o + 2], S[o + 3]];
      if ((e.mode === 1 || e.mode === 2) && sd[0] - sd[1] < 0.3 && sd[2] - sd[3] < 0.3) {
        // a plain two-way road, with no median anywhere the stripes lie
        const jr = this.junctionR(node),
          P = this.ribbon(e).P;
        let clear = true;
        for (let j = 0; j < n; j++) {
          const d = i ? e.len - P[5 * j + 2] : P[5 * j + 2];
          if (d > jr - 1 && d < jr + 6) {
            const q = 4 * j;
            if (S[q] - S[q + 1] >= 0.3 || S[q + 2] - S[q + 3] >= 0.3) clear = false;
          }
        }
        res[i] = clear && this.crossBase(e, node, i);
      } else if (this.dividedBase(e, node, i)) {
        // one half of a divided road: only where the other half gets one too across the same street (found by
        // following the cross street from this junction to the next one)
        res[i] = this.adj[node].some((fi) => {
          const f = this.edges[fi];
          if (f === e || f.len > 80 || this.alongside(e, f, node)) return false;
          const m = f.a === node ? f.b : f.a;
          return this.adj[m].some((gi) => {
            const g = this.edges[gi];
            return g !== f && g !== e && this.dividedBase(g, m, g.a === m ? 0 : 1) && this.crossingsNoPair(g)[g.a === m ? 0 : 1];
          });
        });
      }
    }
    // both ends with stripes need room for both
    if (res[0] && res[1] && e.len < this.crossR(e, e.a) + this.crossR(e, e.b) + 9) res[0] = res[1] = false;
    return (e._cw = res);
  }
  // the other half's own room rule (both its ends with stripes need room for both), without asking it about pairs
  crossingsNoPair(g) {
    const r = [0, 1].map((i) => this.dividedBase(g, i ? g.b : g.a, i));
    if (r[0] && r[1] && g.len < this.crossR(g, g.a) + this.crossR(g, g.b) + 9) return [false, false];
    return r;
  }
  // a junction where a crossing may go: a real junction on a main road, with room for the stripes
  crossR(e, node) {
    return e.side && this.openings(e)[e.a === node ? 0 : 1] > 0 ? this.pairR(e, node) : this.junctionR(node);
  }
  crossBase(e, node) {
    return this.deg[node] >= 3 && this.junctionR(node) > 0 && e.code <= 4 && e.len > this.crossR(e, node) + 4.5;
  }
  // the end of one half of a divided road where a crossing may go: the median opens there, and the junction has
  // signals or a main road crossing it
  dividedBase(g, node, i) {
    if (!g.side || !this.crossBase(g, node) || !(this.openings(g)[i] > 0)) return false;
    return (
      this.signalAt(node) ||
      this.adj[node].some((fi) => {
        const f = this.edges[fi];
        return f !== g && f.code <= 4 && !this.alongside(g, f, node);
      })
    );
  }
  // How far from the junction a divided road's markings start: the larger of this junction's size and that of the
  // junction where the same cross street meets the other half, so the two halves' crossings line up
  // (where the cross street meets the two halves at points offset along the road, the half that meets it first
  // starts its crossing that much further out, so the stripes still form one straight line across)
  pairR(e, node) {
    const jr = this.junctionR(node);
    if (!e.side) return jr;
    const p = e.pts,
      k = e.a === node ? 0 : p.length - 2,
      k2 = e.a === node ? 2 : p.length - 4;
    let ux = p[k2] - p[k],
      uz = p[k2 + 1] - p[k + 1];
    const l = Math.hypot(ux, uz) || 1;
    ux /= l;
    uz /= l;
    let r = jr,
      off = 0;
    for (const fi of this.adj[node]) {
      const f = this.edges[fi];
      if (f === e || f.len > 80 || this.alongside(e, f, node)) continue;
      const m = f.a === node ? f.b : f.a;
      if (this.deg[m] < 3) continue;
      r = Math.max(r, this.junctionR(m));
      off = Math.max(
        off,
        Math.min(15, (this.nodes[2 * m] - this.nodes[2 * node]) * ux + (this.nodes[2 * m + 1] - this.nodes[2 * node + 1]) * uz),
      );
    }
    return r + off;
  }
  // is f running the same way as e at node n (the next piece of the same carriageway), rather than across it?
  alongside(e, f, n) {
    const dir = (g) => {
      const p = g.pts,
        k = g.a === n ? 0 : p.length - 2,
        k2 = g.a === n ? 2 : p.length - 4;
      const dx = p[k2] - p[k],
        dz = p[k2 + 1] - p[k + 1],
        l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    const [ax, az] = dir(e),
      [bx, bz] = dir(f);
    return Math.abs(ax * bx + az * bz) > 0.75;
  }
  // traffic signals by junction: set once the street props are known
  // (every junction node within 35 m of a signal: both halves of a divided road meet the cross street at nodes of
  // their own, and both should count)
  setSignals(xs) {
    this._sig = new Set();
    for (let k = 0; k < xs.length; k += 2) this.junctionsNear(xs[k], xs[k + 1], 35, this._sig);
  }
  signalAt(n) {
    return !!(this._sig && this._sig.has(n));
  }
  junctionsNear(x, z, r, out) {
    const cx0 = Math.floor((x - this.gx0) / CELL),
      cz0 = Math.floor((z - this.gz0) / CELL),
      g = Math.ceil(r / CELL);
    for (let cz = cz0 - g; cz <= cz0 + g; cz++)
      for (let cx = cx0 - g; cx <= cx0 + g; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 2) {
          const e = this.edges[l[i]];
          for (const n of [e.a, e.b])
            if (this.deg[n] >= 3 && Math.hypot(this.nodes[2 * n] - x, this.nodes[2 * n + 1] - z) < r) out.add(n);
        }
      }
    return out;
  }
  // How far from each end the median of a divided road opens for a junction (0: it does not). It opens wherever
  // a street (not a service lane) meets this carriageway from across, so cross traffic and left turns can get
  // through: from the junction out past where a crossing would lie.
  openings(e) {
    if (e._op) return e._op;
    const S = e.side,
      n2 = e.pts.length / 2,
      res = [0, 0];
    if (S && e.code <= 6)
      for (const [i, node, k] of [
        [0, e.a, 0],
        [1, e.b, n2 - 1],
      ]) {
        if (this.deg[node] < 3 || !(S[4 * k] - S[4 * k + 1] > 0.3 || S[4 * k + 2] - S[4 * k + 3] > 0.3)) continue;
        if (
          this.adj[node].some((fi) => {
            const f = this.edges[fi];
            return f !== e && f.code <= 6 && (f.fl & 2) === (e.fl & 2) && !this.alongside(e, f, node);
          })
        )
          res[i] = this.pairR(e, node) + 6;
      }
    // a short piece open at one end opens all along (its two ends' flags would meet mid-way)
    if ((res[0] || res[1]) && e.len < (res[0] || this.pairR(e, e.a) + 6) + (res[1] || this.pairR(e, e.b) + 6)) {
      res[0] = res[0] || this.pairR(e, e.a) + 6;
      res[1] = res[1] || this.pairR(e, e.b) + 6;
    }
    return (e._op = res);
  }
  buildGeometry(list) {
    const pos = [],
      nor = [],
      uv = [],
      info = [],
      edge = [],
      ends = [],
      idx = [];
    const T = this.T;
    const nrm = new THREE.Vector3();
    let base = 0;
    for (const ei of list) {
      const e = this.edges[ei];
      const { L, Rr, S, D, n } = this.ribbon(e);
      // markings measure from the edge of the junction disc (the widest road there), so lines and crossings never
      // lie inside the junction where a wider road crosses
      const rA = this.crossR(e, e.a),
        rB = this.crossR(e, e.b);
      const fadeA = this.deg[e.a] >= 3 ? e.w * 0.55 - rA : 999,
        fadeB = this.deg[e.b] >= 3 ? e.w * 0.55 - rB : 999;
      // what each end has (1: a crossing, 2: the median opens), the same on every vertex of the road, so nothing is
      // blended between its two ends; the shader works out which end is nearer
      const mk = e.mode + e.lanes * 8,
        [cwA, cwB] = this.crossings(e),
        [opA, opB] = this.openings(e),
        fA = (cwA ? 1 : 0) + (opA ? 2 : 0),
        fB = (cwB ? 1 : 0) + (opB ? 2 : 0);
      for (let j = 0; j < n; j++) {
        const s = D[3 * j];
        const de = Math.min(s + fadeA, e.len - s + fadeB),
          q4 = 4 * j,
          s0 = S[q4],
          s1 = S[q4 + 1],
          s2 = S[q4 + 2],
          s3 = S[q4 + 3];

        for (const side of [-1, 1]) {
          const V = side < 0 ? L : Rr,
            vx = V[3 * j],
            vy = V[3 * j + 1],
            vz = V[3 * j + 2];
          pos.push(vx, vy, vz);
          if (e.fl & 2) nor.push(0, 1, 0);
          else {
            T.normal(vx, vz, nrm);
            nor.push(nrm.x, nrm.y, nrm.z);
          }
          uv.push(s, side < 0 ? -s0 : s2);
          info.push(e.code, de, e.w, mk);
          ends.push(fadeA, e.len + fadeB, fA, fB);
          edge.push(s1, s3, s0, s2);
        }
        if (j > 0) {
          const q = base + 2 * j;
          idx.push(q - 2, q - 1, q, q, q - 1, q + 1);
        }
      }
      base += 2 * n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 4));
    g.setAttribute('aEnds', new THREE.Float32BufferAttribute(ends, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
  // junction discs for nodes with three or more roads
  junctionGeometry(nodes) {
    const pos = [],
      nor = [],
      idx = [];
    const T = this.T;
    let base = 0;
    const S = 14;
    for (const ni of nodes) {
      const r = this.junctionR(ni);
      if (r <= 0) continue; // the same discs that drawnY and onRoad know
      const x = this.nodes[2 * ni],
        z = this.nodes[2 * ni + 1],
        hc = this.junctionY(ni);
      pos.push(x, hc + 0.09, z);
      nor.push(0, 1, 0);
      for (let k = 0; k < S; k++) {
        const a = (k / S) * Math.PI * 2,
          vx = x + Math.cos(a) * r,
          vz = z + Math.sin(a) * r;
        pos.push(vx, Math.max(T.H(vx, vz), hc - 0.3) + 0.09, vz);
        nor.push(0, 1, 0);
      }
      for (let k = 0; k < S; k++) idx.push(base, base + 1 + ((k + 1) % S), base + 1 + k);
      base += S + 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
  // simple deck slab + parapets under bridge edges: the sides follow each bend with a mitred corner (a segment's own
  // offset left a wedge-shaped gap on the outside of every bend), and run 0.3 m past the ends of the edge, so pieces of
  // one bridge meet without a gap
  bridgeGeometry(list) {
    const pos = [],
      nor = [],
      idx = [];
    let base = 0;
    const quad = (a, b, c, d, nx, ny, nz) => {
      pos.push(...a, ...b, ...c, ...d);
      for (let i = 0; i < 4; i++) nor.push(nx, ny, nz);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    };
    for (const ei of list) {
      const e = this.edges[ei];
      if (!(e.fl & 2)) continue;
      const p = e.pts,
        n0 = p.length / 2,
        P = [];
      for (let k = 0; k < n0; k++) {
        const x = p[2 * k],
          z = p[2 * k + 1],
          q = P[P.length - 1];
        if (!q || Math.hypot(x - q.x, z - q.z) >= 0.5) P.push({ x, z, y: this.edgeY(e, e.cum[k]) });
      }
      const n = P.length;
      if (n < 2) continue;
      const hw = e.w / 2 + 0.4,
        seg = [];
      for (let k = 0; k < n - 1; k++) {
        const dx = P[k + 1].x - P[k].x,
          dz = P[k + 1].z - P[k].z,
          L = Math.hypot(dx, dz);
        seg.push({ ux: dx / L, uz: dz / L });
      }
      // the offset direction at each point: the mitre between the two segments' sideways directions
      const off = P.map((_, k) => {
        const a = seg[Math.max(0, k - 1)],
          b = seg[Math.min(n - 2, k)];
        let rx = -(a.uz + b.uz),
          rz = a.ux + b.ux;
        const L = Math.hypot(rx, rz) || 1;
        rx /= L;
        rz /= L;
        const c = Math.max(0.5, rx * -b.uz + rz * b.ux); // cos of half the turn (limited where it turns very sharply)
        return { rx: rx / c, rz: rz / c };
      });
      const ext = (k, s) => {
        const u = seg[k === 0 ? 0 : n - 2];
        return { x: P[k].x + u.ux * 0.3 * s, z: P[k].z + u.uz * 0.3 * s };
      };
      const at = (k) => (k === 0 ? ext(0, -1) : k === n - 1 ? ext(n - 1, 1) : P[k]);
      for (let k = 0; k < n - 1; k++) {
        const A0 = at(k),
          B0 = at(k + 1),
          ya = P[k].y,
          yb = P[k + 1].y,
          oa = off[k],
          ob = off[k + 1],
          u = seg[k];
        for (const s of [-1, 1]) {
          const ax = A0.x + oa.rx * hw * s,
            az = A0.z + oa.rz * hw * s,
            bx = B0.x + ob.rx * hw * s,
            bz = B0.z + ob.rz * hw * s,
            nx = -u.uz * s,
            nz = u.ux * s;
          const A = [ax, ya + 0.1, az],
            B = [bx, yb + 0.1, bz],
            C = [bx, yb + 1.0, bz],
            Dd = [ax, ya + 1.0, az];
          quad(A, B, C, Dd, nx, 0, nz);
          quad(B, A, Dd, C, -nx, 0, -nz); // parapet, both faces
          quad([ax, ya - 1.4, az], [bx, yb - 1.4, bz], [bx, yb + 0.1, bz], [ax, ya + 0.1, az], nx, 0, nz); // slab side
        }
        quad(
          [A0.x - oa.rx * hw, ya - 1.4, A0.z - oa.rz * hw],
          [A0.x + oa.rx * hw, ya - 1.4, A0.z + oa.rz * hw],
          [B0.x + ob.rx * hw, yb - 1.4, B0.z + ob.rz * hw],
          [B0.x - ob.rx * hw, yb - 1.4, B0.z - ob.rz * hw],
          0,
          -1,
          0,
        );
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}

// junction and dead-end discs: the same asphalt as the road (colour and grain), so a turning circle beyond
// the end of a road reads as road, not as a dark patch
export function junctionMaterial() {
  // drawn a little in front of the ground: the offset grows with distance (under 1 cm within 50 m, about 2 m at 1.1 km,
  // where the ground's next detail level starts), so the coarser far ground never hides a road that sits level with the detailed ground
  const m = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -16,
  });
  return patch(m, {
    sky: 1,
    sheen: 0.35,
    wet: 1,
    colorFrag: /* glsl */ `
      float n = fbm(vWP.xz * 0.35);
      diffuseColor.rgb = vec3(0.075, 0.078, 0.085) * (0.85 + 0.3 * n);`,
    emissive: 'totalEmissiveRadiance += lampLight(vWP) * (diffuseColor.rgb * 3.0 + 0.3);',
  }); // street lamps, as on the road
}
export function roadMaterial() {
  const m = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -20,
  }); // in front of junction discs and the ground
  return patch(m, {
    sky: 1,
    sheen: 0.35,
    wet: 1,
    // asphalt: coarse stones in the mix, fine grain, and the odd crack (a thin dip where a noise field crosses its middle)
    bump: 'float cr = 1.0 - smoothstep(0.0, 0.035, abs(vnoise(p * 0.28) - 0.5)); return 0.006 * vnoise(p * 9.0) + 0.003 * vnoise(p * 31.0) - 0.012 * cr * step(0.62, vnoise(p * 0.05 + 4.0));',
    vert: 'attribute vec4 aInfo; attribute vec4 aEdge; attribute vec4 aEnds; varying vec4 vInfo; varying vec4 vEdge; varying vec2 vRUv; varying vec4 vEnds;',
    frag: 'varying vec4 vInfo; varying vec4 vEdge; varying vec2 vRUv; varying vec4 vEnds;\nfloat band(float x, float c, float w){ return 1.0 - smoothstep(w*0.5, w*0.5 + 0.06, abs(x - c)); }',
    colorFrag: /* glsl */ `
      float code = vInfo.x, de = vInfo.y, w = vInfo.z, mk = vInfo.w;
      float fl = vRUv.x + vEnds.x <= vEnds.y - vRUv.x ? vEnds.z : vEnds.w; float op = step(1.5, fl), cw = mod(fl, 2.0);
      float opening = op * (1.0 - step(w * 0.55 + 6.0, de));   // the median opens here for a junction
      float mode = mod(mk, 8.0), lanes = floor(mk / 8.0 + 0.01);
      float across = vRUv.y, along = vRUv.x;          // metres; left of the centre line is negative
      float cL = vEdge.x, cR = vEdge.y, gL = vEdge.z, gR = vEdge.w;
      float n = fbm(vWP.xz * 0.35);
      vec3 asph = vec3(0.075, 0.078, 0.085) * (0.85 + 0.3 * n);
      float rel = across < 0.0 ? -across / max(cL, 0.5) : across / max(cR, 0.5);
      asph *= 1.0 - 0.18 * smoothstep(0.55, 1.0, rel);     // worn edges
      if (uBumpAmt > 0.0) {
        // wheel tracks: two polished bands per lane, and an oily streak down the middle of each lane
        float lp = fract(abs(across) / 3.5), trk = smoothstep(0.13, 0.04, min(abs(lp - 0.25), abs(lp - 0.75)));
        float oil = smoothstep(0.09, 0.0, abs(lp - 0.5)) * (0.4 + 0.6 * vnoise(vec2(along * 0.25, across)));
        asph *= 1.0 - 0.1 * trk * uBumpAmt - 0.22 * oil * uBumpAmt;
        // repair patches: the odd rectangle of newer, darker asphalt with a sealed seam
        vec2 cell = floor(vec2(along / 7.0, across / 3.5)); float ph = hash12(cell + 17.0);
        vec2 cf = fract(vec2(along / 7.0, across / 3.5)); float inP = step(0.94, ph) * step(0.12, cf.x) * step(cf.x, 0.88) * step(0.15, cf.y) * step(cf.y, 0.85);
        asph = mix(asph, asph * 0.62 + 0.004, inP * uBumpAmt);
        // cracks: thin dark lines
        float crk = 1.0 - smoothstep(0.0, 0.03, abs(vnoise(vWP.xz * 0.28) - 0.5));
        asph *= 1.0 - 0.55 * crk * step(0.6, vnoise(vWP.xz * 0.05 + 4.0)) * uBumpAmt;
        // lighter, sun-bleached grain far from the tracks
        asph *= 0.92 + 0.16 * vnoise(vWP.xz * 2.3);
      }
      // lines start after the junction, and stop short of a crossing
      float fade = cw > 0.5 ? smoothstep(w * 0.55 + 4.5, w * 0.55 + 5.0, de) : smoothstep(w * 0.55, w * 0.55 + 3.0, de);
      vec3 col = asph;
      vec3 white = vec3(0.85), yellow = vec3(0.9, 0.68, 0.12);
      float dash12 = step(0.55, fract(along / 12.0));
      if (mode > 0.5 && mode < 1.5) {               // two-way main road: double yellow centre, white edges, lane lines
        float per = max(1.0, floor(lanes / 2.0 + 0.01));
        col = mix(col, white, (band(across, -cL + 0.45, 0.15) + band(across, cR - 0.45, 0.15)) * fade);
        col = mix(col, yellow, band(abs(across), 0.17, 0.11) * fade);
        if (per > 1.5) col = mix(col, white, (band(across, cR * 0.5, 0.13) + band(across, -cL * 0.5, 0.13)) * dash12 * fade);
      } else if (mode > 1.5 && mode < 2.5) {        // collector: dashed yellow centre
        col = mix(col, yellow, band(across, 0.0, 0.12) * step(0.5, fract(along / 9.0)) * fade);
      } else if (mode > 2.5 && mode < 3.5) {        // one-way carriageway: yellow on the left edge, white on the right, white lane dashes
        col = mix(col, yellow, band(across, -cL + 0.35, 0.14) * fade);
        col = mix(col, white, band(across, cR - 0.4, 0.15) * fade);
        float lw = (cL + cR) / max(1.0, lanes);
        for (int i = 1; i < 4; i++) { if (float(i) < lanes) col = mix(col, white, band(across, -cL + lw * float(i), 0.13) * dash12 * fade); }
      } else if (mode > 3.5 && mode < 4.5) {        // two-way ramp: white edges only
        col = mix(col, white, (band(across, -cL + 0.35, 0.14) + band(across, cR - 0.35, 0.14)) * fade);
      }
      // median: the strip between this carriageway's left edge and the middle of a divided road
      float med = gL - cL;
      if (across < -cL - 0.02 && med > 1.0 && opening < 0.5) {
        float kerb = 1.0 - smoothstep(0.0, 0.25, -cL - across);
        vec3 conc = vec3(0.17, 0.17, 0.16) * (0.85 + 0.25 * fbm(vWP.xz * 1.7));
        col = mix(conc, vec3(0.32, 0.32, 0.3), kerb * 0.8);
      }
      if (across > cR + 0.02 && gR - cR > 1.0 && opening < 0.5) col = vec3(0.17, 0.17, 0.16) * (0.85 + 0.25 * fbm(vWP.xz * 1.7));
      // crosswalk stripes just before busy junctions
      // (through a median opening the stripes run on to the middle, where the other half's stripes meet them)
      float xL = opening > 0.5 && med > 0.3 ? -gL : -cL + 0.25, xR = opening > 0.5 && gR - cR > 0.3 ? gR : cR - 0.25;
      { float sx = (across + cL) / 1.2, sw = max(fwidth(sx), 1e-4), Fa = floor(sx + sw * 0.5) * 0.5 + max(fract(sx + sw * 0.5) - 0.5, 0.0), Fb = floor(sx - sw * 0.5) * 0.5 + max(fract(sx - sw * 0.5) - 0.5, 0.0);   /* the stripes averaged over the pixel: no scattered dots where they shrink to a pixel or less (far off or at a slant) */
      if (cw > 0.5 && de < w * 0.55 + 4.0 && de > w * 0.55 + 1.0 && across > xL && across < xR) col = mix(col, vec3(0.8), clamp((Fa - Fb) / sw, 0.0, 1.0) * 0.85); }
      diffuseColor.rgb = col;
      // slush in wet snow: along the edges and in a ridge between each lane's wheel tracks, which stay dark and wet;
      // the lane lines stay clear (traffic keeps them swept), so the markings stay readable
      // the slush is broken and uneven (clumps, gaps, a wandering soft edge), so it never reads as a painted line
      if (uSlushR > 0.004) { float wob = (vnoise(vec2(along * 0.11, 3.0)) - 0.5) * 0.5 + (vnoise(vec2(along * 0.6, 7.0)) - 0.5) * 0.2;
        float lpS = fract((abs(across) + wob) / 3.5), nS = fbm(vWP.xz * 0.5 + 9.0), clump = smoothstep(0.32, 0.62, vnoise(vec2(along * 0.18, across * 0.7)) * 0.7 + vnoise(vWP.xz * 1.7) * 0.3);
        float ridge = smoothstep(0.2, 0.02, abs(lpS - 0.5) * (0.8 + 0.6 * vnoise(vec2(along * 0.4, 1.0)))) * 0.8 * clump;
        float edgeS = smoothstep(0.72 + 0.12 * vnoise(vec2(along * 0.2, 5.0)), 1.0, rel) * (0.5 + 0.5 * clump);
        float slS = clamp((ridge + edgeS) * uSlushR * (0.5 + 0.9 * nS) - 0.12, 0.0, 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.54, 0.57) * (0.85 + 0.3 * vnoise(vWP.xz * 4.0)), slS); }`,
    emissive: 'totalEmissiveRadiance += lampLight(vWP) * (diffuseColor.rgb * 3.0 + 0.3);',
  });
}
// pass uv through for the road shader
export function patchRoadUv(m) {
  const old = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    old(sh);
    sh.vertexShader = sh.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n vInfo = aInfo; vEdge = aEdge; vRUv = uv; vEnds = aEnds;',
    );
  };
  return m;
}
