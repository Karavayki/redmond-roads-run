// Fits the lidar ground to the roads, so the drawn terrain never rises over a road.
// Lidar is bare earth on an 8 m grid; a road ribbon drawn over it can dip under small humps
// (creek banks, crests, grid cells that straddle a cut). Before anything else uses the ground,
// every grid node near a road gets the road's own height, smoothed along the road: flat across,
// blending back to the lidar ground a few cells out. Bridges and tunnels are left alone.

export function fitTerrainToRoads(heights, t, edges) {
  const nx = t.nx, nz = t.nz, c = t.cell, x0 = t.x0, z0 = t.z0;
  const orig = heights.slice();
  const H = (x, z) => {   // bilinear lookup on the original lidar grid (triangle split as the mesh)
    let fx = (x - x0) / c, fz = (z - z0) / c;
    fx = Math.min(Math.max(fx, 0), nx - 1.001); fz = Math.min(Math.max(fz, 0), nz - 1.001);
    const j = fx | 0, i = fz | 0, u = fx - j, v = fz - i, k = i * nx + j, h = orig;
    if (u + v < 1) return h[k] + (h[k + 1] - h[k]) * u + (h[k + nx] - h[k]) * v;
    return h[k + nx + 1] + (h[k + nx] - h[k + nx + 1]) * (1 - u) + (h[k + 1] - h[k + nx + 1]) * (1 - v);
  };
  const N = nx * nz;
  const bestD = new Float32Array(N).fill(1e9), tgt = new Float32Array(N), core = new Float32Array(N);
  const STEP = 2, BLEND = 12, SMOOTH = 10;
  for (const e of edges) {
    if (e.code > 7 || (e.fl & 3)) continue;
    const p = e.pts, n = p.length / 2; if (n < 2) continue;
    // samples every 2 m with their arc length
    const S = [];
    let s = 0;
    for (let k = 0; k < n - 1; k++) {
      const ax = p[2 * k], az = p[2 * k + 1], bx = p[2 * k + 2], bz = p[2 * k + 3];
      const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / STEP));
      for (let j = 0; j < m; j++) S.push(ax + (bx - ax) * j / m, az + (bz - az) * j / m, s + L * j / m);
      s += L;
    }
    S.push(p[2 * n - 2], p[2 * n - 1], s);
    const len = s, m = S.length / 3;
    const raw = new Float32Array(m); for (let i = 0; i < m; i++) raw[i] = H(S[3 * i], S[3 * i + 1]);
    // smooth along the road (window shrinks to zero at the ends, so connected roads meet at the lidar height)
    const prof = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const si = S[3 * i + 2], win = Math.min(SMOOTH, si, len - si);
      let sum = 0, wsum = 0;
      for (let k = i; k >= 0 && si - S[3 * k + 2] <= win; k--) { const w = 1 - (si - S[3 * k + 2]) / (win + 1e-3); sum += raw[k] * w; wsum += w; }
      for (let k = i + 1; k < m && S[3 * k + 2] - si <= win; k++) { const w = 1 - (S[3 * k + 2] - si) / (win + 1e-3); sum += raw[k] * w; wsum += w; }
      prof[i] = wsum > 0 ? sum / wsum : raw[i];
    }
    const hw = e.w / 2, cr = hw + 6, R = cr + BLEND;
    for (let i = 0; i < m; i++) {
      const x = S[3 * i], z = S[3 * i + 1];
      const j0 = Math.max(0, Math.floor((x - R - x0) / c)), j1 = Math.min(nx - 1, Math.ceil((x + R - x0) / c));
      const i0 = Math.max(0, Math.floor((z - R - z0) / c)), i1 = Math.min(nz - 1, Math.ceil((z + R - z0) / c));
      for (let ii = i0; ii <= i1; ii++) for (let jj = j0; jj <= j1; jj++) {
        const d = Math.hypot(x0 + jj * c - x, z0 + ii * c - z); if (d > R) continue;
        const k = ii * nx + jj;
        // the nearest road decides; at a tie the road edge distance (relative to its width) decides
        const rel = d - cr;
        if (rel < bestD[k]) { bestD[k] = rel; tgt[k] = prof[i]; core[k] = cr; }
      }
    }
  }
  let moved = 0;
  for (let k = 0; k < N; k++) {
    const rel = bestD[k]; if (rel > BLEND) continue;
    if (rel <= 0) heights[k] = tgt[k];
    else { const t2 = rel / BLEND, sm = t2 * t2 * (3 - 2 * t2); heights[k] = tgt[k] + (orig[k] - tgt[k]) * sm; }
    if (Math.abs(heights[k] - orig[k]) > 0.05) moved++;
  }
  return moved;
}

// Second pass, once the road ribbons exist: any ground node that a road quad overlaps (or that is one cell
// from it) is lowered to just under the drawn road there, so no terrain triangle can poke through between
// ribbon vertices. Only moves nodes down, and only by the few cm to tens of cm that are needed.
export function seatRoads(T, R) {
  const nx = T.nx, nz = T.nz, c = T.cell, h = T.h; let lowered = 0;
  const lower = (k, y) => { if (h[k] > y) { h[k] = y; lowered++; } };
  // every ribbon first, all from the same ground; lowering the ground under one road before the next road's ribbon
  // is built would set roads that meet at different heights (a step at the junction)
  for (const e of R.edges) if (e.code <= 7 && !(e.fl & 3)) R.ribbon(e);
  for (const e of R.edges) {
    if (e.code > 7 || (e.fl & 3)) continue;
    const { L, Rr } = R.ribbon(e);
    for (let j = 0; j < L.length - 1; j++) {
      const q = [L[j], Rr[j], L[j + 1], Rr[j + 1]];
      let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity, ymin = Infinity;
      for (const v of q) { ax = Math.min(ax, v[0]); bx = Math.max(bx, v[0]); az = Math.min(az, v[2]); bz = Math.max(bz, v[2]); ymin = Math.min(ymin, v[1]); }
      const j0 = Math.max(0, Math.floor((ax - T.x0) / c) - 1), j1 = Math.min(nx - 1, Math.ceil((bx - T.x0) / c) + 1);
      const i0 = Math.max(0, Math.floor((az - T.z0) / c) - 1), i1 = Math.min(nz - 1, Math.ceil((bz - T.z0) / c) + 1);
      // road height at the node's spot on the quad (clamped to the quad), by bilinear blend of its corners
      const m0 = [(q[0][0] + q[1][0]) / 2, (q[0][2] + q[1][2]) / 2], m1 = [(q[2][0] + q[3][0]) / 2, (q[2][2] + q[3][2]) / 2];
      let ux = m1[0] - m0[0], uz = m1[1] - m0[1]; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
      const hw = Math.hypot(q[1][0] - q[0][0], q[1][2] - q[0][2]) / 2 || 1;
      for (let i = i0; i <= i1; i++) for (let jj = j0; jj <= j1; jj++) {
        const x = T.x0 + jj * c, z = T.z0 + i * c;
        const a = Math.min(1, Math.max(0, ((x - m0[0]) * ux + (z - m0[1]) * uz) / ul));
        const b = Math.min(1, Math.max(0, (((x - m0[0]) * -uz + (z - m0[1]) * ux) / hw + 1) / 2));
        const y = (q[0][1] * (1 - b) + q[1][1] * b) * (1 - a) + (q[2][1] * (1 - b) + q[3][1] * b) * a;
        lower(i * nx + jj, y - 0.08);
      }
    }
  }
  return lowered;
}

// Checks every road and sidewalk against the terrain as drawn at each detail level. Returns, per level,
// how many sample points have ground above the drawn surface (and the worst few, for debugging).
export function coverReport(world, levels = [1, 2, 4], tol = 0.03) {
  const T = world.T, R = world.R, out = {};
  const coarse = (step) => {
    const nx = T.nx, nz = T.nz, h = T.h, c = T.cell;
    const V = (i, j) => T.coarseVertex(i, j, step);
    return (x, z) => {
      let fx = (x - T.x0) / c / step, fz = (z - T.z0) / c / step;
      const J = Math.floor(fx), I = Math.floor(fz), u = fx - J, v = fz - I;
      const i = I * step, j = J * step;
      const a = V(i, j), b = V(i, j + step), d = V(i + step, j), e = V(i + step, j + step);
      if (u + v < 1) return a + (b - a) * u + (d - a) * v;
      return e + (d - e) * (1 - u) + (b - e) * (1 - v);
    };
  };
  for (const lv of levels) {
    const G = lv === 1 ? (x, z) => T.H(x, z) : coarse(lv);
    let n = 0, bad = 0; const worst = [];
    const [ex0, ez0, ex1, ez1] = world.ext;
    // footpaths get twice the tolerance: a 6 cm bump in a path cannot be seen
    const check = (x, z, y, what) => { if (x < ex0 || x > ex1 || z < ez0 || z > ez1) return; n++; const g = G(x, z); if (g > y + (what === 'path' ? tol * 2 : tol)) { bad++; if (worst.length < 8 || g - y > worst[worst.length - 1][0]) { worst.push([+(g - y).toFixed(2), Math.round(x), Math.round(z), what]); worst.sort((p, q) => q[0] - p[0]); worst.length = Math.min(8, worst.length); } } };
    for (let ei = 0; ei < R.edges.length; ei++) {
      const e = R.edges[ei]; if (e.code > 7 || (e.fl & 1)) continue;   // bridge decks are checked too (above the ground); tunnels are not drawn
      const { L, Rr } = R.ribbon(e);
      for (let j = 0; j < L.length - 1; j++) {
        // the quad L[j] R[j] L[j+1] R[j+1] is drawn as triangles (L0, R0, L1) and (L1, R0, R1)
        for (const [a, b] of [[0.25, 0.1], [0.5, 0.5], [0.75, 0.9], [0.1, 0.5], [0.9, 0.5], [0.5, 0.05], [0.5, 0.95]]) {
          // a: along (0..1), b: across (0 left .. 1 right)
          const tri = a + b < 1 ? [L[j], Rr[j], L[j + 1], b, a] : [Rr[j + 1], L[j + 1], Rr[j], 1 - b, 1 - a];
          const [P0, P1, P2, w1, w2] = tri;
          const x = P0[0] + (P1[0] - P0[0]) * w1 + (P2[0] - P0[0]) * w2, y = P0[1] + (P1[1] - P0[1]) * w1 + (P2[1] - P0[1]) * w2, z = P0[2] + (P1[2] - P0[2]) * w1 + (P2[2] - P0[2]) * w2;
          check(x, z, y, 'road');
        }
      }
    }
    if (lv === 1) for (let id = 0; id < world.SW.list.length; id++) {
      for (const [A, B] of world.SW.tops(id)) for (const a of [0.25, 0.5, 0.75]) check(A[0] + (B[0] - A[0]) * a, A[2] + (B[2] - A[2]) * a, A[1] + (B[1] - A[1]) * a, world.SW.kinds[id] ? 'path' : 'sidewalk');
    }
    out[lv] = { samples: n, covered: bad, worst };
  }
  return out;
}
