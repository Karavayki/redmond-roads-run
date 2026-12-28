// Fits the lidar ground to the roads, so the drawn terrain never rises over a road.
// Lidar is bare earth on an 8 m grid; a road ribbon drawn over it can dip under small humps
// (creek banks, crests, grid cells that straddle a cut). Before anything else uses the ground,
// every grid node near a road gets the road's own height, smoothed along the road: flat across,
// blending back to the lidar ground a few cells out. Bridges and tunnels are left alone.
// one corner of a road's drawn edge, from the ribbon's flat [x, y, z, ...] list
const row = (V, j) => [V[3 * j], V[3 * j + 1], V[3 * j + 2]];

export function fitTerrainToRoads(heights, t, edges) {
  const nx = t.nx,
    nz = t.nz,
    c = t.cell,
    x0 = t.x0,
    z0 = t.z0;
  const orig = heights.slice();
  const H = (x, z) => {
    // bilinear lookup on the original lidar grid (triangle split as the mesh)
    let fx = (x - x0) / c,
      fz = (z - z0) / c;
    fx = Math.min(Math.max(fx, 0), nx - 1.001);
    fz = Math.min(Math.max(fz, 0), nz - 1.001);
    const j = fx | 0,
      i = fz | 0,
      u = fx - j,
      v = fz - i,
      k = i * nx + j,
      h = orig;
    if (u + v < 1) return h[k] + (h[k + 1] - h[k]) * u + (h[k + nx] - h[k]) * v;
    return h[k + nx + 1] + (h[k + nx] - h[k + nx + 1]) * (1 - u) + (h[k + 1] - h[k + nx + 1]) * (1 - v);
  };
  const N = nx * nz;
  const bestD = new Float32Array(N).fill(1e9),
    tgt = new Float32Array(N),
    core = new Float32Array(N);
  const STEP = 2,
    BLEND = 12,
    SMOOTH = 10;
  for (const e of edges) {
    if (e.code > 7 || e.fl & 3) continue;
    const p = e.pts,
      n = p.length / 2;
    if (n < 2) continue;
    // samples every 2 m with their arc length
    const S = [];
    let s = 0;
    for (let k = 0; k < n - 1; k++) {
      const ax = p[2 * k],
        az = p[2 * k + 1],
        bx = p[2 * k + 2],
        bz = p[2 * k + 3];
      const L = Math.hypot(bx - ax, bz - az),
        m = Math.max(1, Math.ceil(L / STEP));
      for (let j = 0; j < m; j++) S.push(ax + ((bx - ax) * j) / m, az + ((bz - az) * j) / m, s + (L * j) / m);
      s += L;
    }
    S.push(p[2 * n - 2], p[2 * n - 1], s);
    const len = s,
      m = S.length / 3;
    const raw = new Float32Array(m);
    for (let i = 0; i < m; i++) raw[i] = H(S[3 * i], S[3 * i + 1]);
    // smooth along the road (window shrinks to zero at the ends, so connected roads meet at the lidar height)
    const prof = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const si = S[3 * i + 2],
        win = Math.min(SMOOTH, si, len - si);
      let sum = 0,
        wsum = 0;
      for (let k = i; k >= 0 && si - S[3 * k + 2] <= win; k--) {
        const w = 1 - (si - S[3 * k + 2]) / (win + 1e-3);
        sum += raw[k] * w;
        wsum += w;
      }
      for (let k = i + 1; k < m && S[3 * k + 2] - si <= win; k++) {
        const w = 1 - (S[3 * k + 2] - si) / (win + 1e-3);
        sum += raw[k] * w;
        wsum += w;
      }
      prof[i] = wsum > 0 ? sum / wsum : raw[i];
    }
    const hw = e.w / 2,
      cr = hw + 6,
      R = cr + BLEND;
    for (let i = 0; i < m; i++) {
      const x = S[3 * i],
        z = S[3 * i + 1];
      const j0 = Math.max(0, Math.floor((x - R - x0) / c)),
        j1 = Math.min(nx - 1, Math.ceil((x + R - x0) / c));
      const i0 = Math.max(0, Math.floor((z - R - z0) / c)),
        i1 = Math.min(nz - 1, Math.ceil((z + R - z0) / c));
      for (let ii = i0; ii <= i1; ii++)
        for (let jj = j0; jj <= j1; jj++) {
          const d = Math.hypot(x0 + jj * c - x, z0 + ii * c - z);
          if (d > R) continue;
          const k = ii * nx + jj;
          // the nearest road decides; at a tie the road edge distance (relative to its width) decides
          const rel = d - cr;
          if (rel < bestD[k]) {
            bestD[k] = rel;
            tgt[k] = prof[i];
            core[k] = cr;
          }
        }
    }
  }
  let moved = 0;
  for (let k = 0; k < N; k++) {
    const rel = bestD[k];
    if (rel > BLEND) continue;
    if (rel <= 0) heights[k] = tgt[k];
    else {
      const t2 = rel / BLEND,
        sm = t2 * t2 * (3 - 2 * t2);
      heights[k] = tgt[k] + (orig[k] - tgt[k]) * sm;
    }
    if (Math.abs(heights[k] - orig[k]) > 0.05) moved++;
  }
  return moved;
}

// Second pass, once the road ribbons exist: the ground near every road takes the road's own height, so the drawn
// road always meets the ground right beside it. A grid node under a road goes just under the road surface there
// (so no terrain triangle pokes through between ribbon vertices), a node within one cell of a road edge goes just
// under that edge, and nodes further out blend back to the fitted ground over two more cells (a gentle bank where a
// road is truly raised or cut in).
// Where roads are close, the nearest one decides; under two roads, the lower. Ground is never raised in a river,
// creek or lake beside a road, or near a bridge deck. Last, any ground still above a road surface between grid
// nodes is pressed down under it. Bridges and tunnels are left alone.
export function seatRoads(T, R, water = []) {
  const nx = T.nx,
    nz = T.nz,
    c = T.cell,
    h = T.h,
    N = nx * nz,
    DROP = 0.08,
    BLEND = 2 * c;
  // every ribbon first, all from the same ground; changing the ground under one road before the next road's ribbon
  // is built would set roads that meet at different heights (a step at the junction)
  for (const e of R.edges) if (e.code <= 7 && !(e.fl & 3)) R.ribbon(e);
  const best = new Float32Array(N).fill(1e9),
    tgt = new Float32Array(N),
    noRaise = new Uint8Array(N);
  const offer = (k, d, y) => {
    // d: distance outside the road (0 under it); y: height for that node
    if (d < best[k] - 1e-3 || (d < 1e-3 && best[k] < 1e-3 && y < tgt[k])) {
      best[k] = d;
      tgt[k] = y;
    }
  };
  // visit the grid nodes near one quad of a ribbon (corners [L0, R0, L1, R1]) with their distance outside it and
  // the road height at their nearest point on it
  const nearQuad = (q, reach, fn) => {
    const m0x = (q[0][0] + q[1][0]) / 2,
      m0z = (q[0][2] + q[1][2]) / 2,
      m1x = (q[2][0] + q[3][0]) / 2,
      m1z = (q[2][2] + q[3][2]) / 2;
    let ux = m1x - m0x,
      uz = m1z - m0z;
    const ul = Math.hypot(ux, uz);
    if (ul < 0.05) return; // a repeated point: no quad
    ux /= ul;
    uz /= ul;
    const hw0 = Math.hypot(q[1][0] - q[0][0], q[1][2] - q[0][2]) / 2 || 0.5,
      hw1 = Math.hypot(q[3][0] - q[2][0], q[3][2] - q[2][2]) / 2 || 0.5;
    const rr = Math.max(hw0, hw1) + reach;
    const j0 = Math.max(0, Math.floor((Math.min(m0x, m1x) - rr - T.x0) / c)),
      j1 = Math.min(nx - 1, Math.ceil((Math.max(m0x, m1x) + rr - T.x0) / c));
    const i0 = Math.max(0, Math.floor((Math.min(m0z, m1z) - rr - T.z0) / c)),
      i1 = Math.min(nz - 1, Math.ceil((Math.max(m0z, m1z) + rr - T.z0) / c));
    for (let i = i0; i <= i1; i++)
      for (let jj = j0; jj <= j1; jj++) {
        const x = T.x0 + jj * c,
          z = T.z0 + i * c,
          al = (x - m0x) * ux + (z - m0z) * uz;
        const a = Math.min(1, Math.max(0, al / ul)),
          hw = hw0 + (hw1 - hw0) * a,
          cr = (x - m0x) * -uz + (z - m0z) * ux;
        // past the quad's ends the distance grows, so the quad that a node is level with always wins
        const d = Math.max(0, Math.abs(cr) - hw) + Math.max(0, -al, al - ul);
        if (d > reach) continue;
        const b = Math.min(1, Math.max(0, (cr / hw + 1) / 2));
        fn(i * nx + jj, d, (q[0][1] * (1 - b) + q[1][1] * b) * (1 - a) + (q[2][1] * (1 - b) + q[3][1] * b) * a);
      }
  };
  for (const e of R.edges) {
    if (e.code > 7 || e.fl & 1) continue;
    const { L, Rr, n } = R.ribbon(e);
    for (let j = 0; j < n - 1; j++) {
      const q = [row(L, j), row(Rr, j), row(L, j + 1), row(Rr, j + 1)];
      if (e.fl & 2)
        nearQuad(q, c + BLEND, (k) => {
          noRaise[k] = 1;
        }); // a bridge deck: the ground by it is never raised
      else nearQuad(q, c + BLEND, (k, d, y) => offer(k, d, y - DROP));
    }
  }
  // rivers, creeks and lakes: no raising beside a road (under the road itself the ground is the road's)
  const wl = water
    .filter((w) => w.kind === 2 || w.kind === 3)
    .map((w) => {
      let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity;
      const e = w.ext;
      for (let k = 0; k < e.length; k += 2) {
        x0 = Math.min(x0, e[k]);
        x1 = Math.max(x1, e[k]);
        z0 = Math.min(z0, e[k + 1]);
        z1 = Math.max(z1, e[k + 1]);
      }
      return { ext: e, bb: [x0, z0, x1, z1] };
    });
  // nodes within a cell of a shore or bank count too: their ground triangles reach into the water
  for (const w of wl) {
    const e = w.ext;
    for (let a = 0, b = e.length - 2; a < e.length; b = a, a += 2) {
      const ax = e[b],
        az = e[b + 1],
        bx = e[a],
        bz = e[a + 1],
        dx = bx - ax,
        dz = bz - az,
        L2 = dx * dx + dz * dz || 1e-6;
      const j0 = Math.max(0, Math.floor((Math.min(ax, bx) - c - T.x0) / c)),
        j1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + c - T.x0) / c));
      const i0 = Math.max(0, Math.floor((Math.min(az, bz) - c - T.z0) / c)),
        i1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + c - T.z0) / c));
      for (let i = i0; i <= i1; i++)
        for (let jj = j0; jj <= j1; jj++) {
          const k = i * nx + jj;
          if (best[k] > c + BLEND || noRaise[k]) continue;
          const x = T.x0 + jj * c,
            z = T.z0 + i * c;
          let t = ((x - ax) * dx + (z - az) * dz) / L2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 <= c * c) noRaise[k] = 1;
        }
    }
  }
  // water filled into a mask of grid nodes, one row of nodes at a time (where the outline crosses the row)
  const wet = new Uint8Array(N);
  for (const w of wl) {
    const e = w.ext,
      b = w.bb,
      i0 = Math.max(0, Math.ceil((b[1] - T.z0) / c)),
      i1 = Math.min(nz - 1, Math.floor((b[3] - T.z0) / c));
    for (let i = i0; i <= i1; i++) {
      const z = T.z0 + i * c,
        xs = [];
      for (let a = 0, bb = e.length - 2; a < e.length; bb = a, a += 2) {
        const za = e[a + 1],
          zb = e[bb + 1];
        if (za > z !== zb > z) xs.push(e[a] + ((e[bb] - e[a]) * (z - za)) / (zb - za));
      }
      xs.sort((p, q) => p - q);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const j0 = Math.max(0, Math.ceil((xs[q] - T.x0) / c)),
          j1 = Math.min(nx - 1, Math.floor((xs[q + 1] - T.x0) / c));
        for (let jj = j0; jj <= j1; jj++) wet[i * nx + jj] = 1;
      }
    }
  }
  const inWater = (k) => wet[k] === 1;
  let moved = 0;
  for (let k = 0; k < N; k++) {
    const d = best[k];
    if (d > c + BLEND) continue;
    // under a road and within one cell of its edge: the road's height; then back to the fitted ground over two cells
    const y = d <= c ? tgt[k] : tgt[k] + (h[k] - tgt[k]) * ((t) => t * t * (3 - 2 * t))((d - c) / BLEND);
    if (y > h[k] && d > 1e-3 && (noRaise[k] || inWater(k))) continue;
    if (Math.abs(h[k] - y) > 0.01) {
      h[k] = y;
      moved++;
    }
  }
  // any ground still above a road surface between grid nodes: lower the corners of that ground triangle under it.
  // Checked on a lattice over each quad (corners and edges included, under 1 m apart along and a quarter of the
  // width across); lowering ground never makes a new spot poke through, so later passes look only at quads that
  // needed it
  const LAT = [];
  for (let a = 0; a <= 6; a++) for (let b = 0; b <= 4; b++) LAT.push([a / 6, b / 4]);
  let todo = [];
  for (let ei = 0; ei < R.edges.length; ei++) {
    const e = R.edges[ei];
    if (e.code > 7 || e.fl & 1) continue;
    const n = R.ribbon(e).n - 1;
    for (let j = 0; j < n; j++) todo.push(ei, j);
  } // bridge decks too
  for (let pass = 0; pass < 6 && todo.length; pass++) {
    const next = [];
    for (let t = 0; t < todo.length; t += 2) {
      const { L, Rr } = R.ribbon(R.edges[todo[t]]),
        j = todo[t + 1];
      let hit = false;
      for (const [al, ac] of LAT) {
        // the quad is drawn as triangles (L0, R0, L1) and (L1, R0, R1)
        const tri =
          al + ac < 1
            ? [row(L, j), row(Rr, j), row(L, j + 1), ac, al]
            : [row(Rr, j + 1), row(L, j + 1), row(Rr, j), 1 - ac, 1 - al];
        const [P0, P1, P2, w1, w2] = tri;
        const x = P0[0] + (P1[0] - P0[0]) * w1 + (P2[0] - P0[0]) * w2,
          y = P0[1] + (P1[1] - P0[1]) * w1 + (P2[1] - P0[1]) * w2,
          z = P0[2] + (P1[2] - P0[2]) * w1 + (P2[2] - P0[2]) * w2;
        const over = T.H(x, z) - (y - 0.05);
        if (over <= 0) continue;
        let fx = (x - T.x0) / c,
          fz = (z - T.z0) / c;
        fx = Math.min(Math.max(fx, 0), nx - 1.001);
        fz = Math.min(Math.max(fz, 0), nz - 1.001);
        // lower the triangle's corners by the least that does it: each in proportion to its weight at this point
        // (the corner nearest the point moves most, a corner off beside the road hardly at all)
        const jj = fx | 0,
          i = fz | 0,
          u = fx - jj,
          v = fz - i,
          k = i * nx + jj;
        const ks = u + v < 1 ? [k, k + 1, k + nx] : [k + nx + 1, k + nx, k + 1],
          ws = u + v < 1 ? [1 - u - v, u, v] : [u + v - 1, 1 - u, 1 - v];
        const s2 = ws[0] * ws[0] + ws[1] * ws[1] + ws[2] * ws[2],
          need = over + 0.02;
        for (let q = 0; q < 3; q++) h[ks[q]] -= (need * ws[q]) / s2;
        hit = true;
      }
      if (hit) next.push(todo[t], j);
    }
    todo = next;
  }
  return moved;
}

// Checks every road and sidewalk against the terrain as drawn at each detail level. Returns, per level,
// how many sample points have ground above the drawn surface (and the worst few, for debugging).
const LATC = [];
for (let a = 0; a <= 6; a++)
  for (let b = 0; b <= 4; b++) LATC.push([Math.min(0.999, Math.max(0.001, a / 6)), Math.min(0.999, Math.max(0.001, b / 4))]);
// dense: check each quad on a lattice about 1 m apart (and banks too) instead of seven points
export function coverReport(world, levels = [1, 2, 4], tol = 0.03, dense = false) {
  const T = world.T,
    R = world.R,
    out = {};
  const coarse = (step) => {
    const c = T.cell;
    const V = (i, j) => T.coarseVertex(i, j, step);
    return (x, z) => {
      let fx = (x - T.x0) / c / step,
        fz = (z - T.z0) / c / step;
      const J = Math.floor(fx),
        I = Math.floor(fz),
        u = fx - J,
        v = fz - I;
      const i = I * step,
        j = J * step;
      const a = V(i, j),
        b = V(i, j + step),
        d = V(i + step, j),
        e = V(i + step, j + step);
      if (u + v < 1) return a + (b - a) * u + (d - a) * v;
      return e + (d - e) * (1 - u) + (b - e) * (1 - v);
    };
  };
  for (const lv of levels) {
    const G = lv === 1 ? (x, z) => T.H(x, z) : coarse(lv);
    let n = 0,
      bad = 0;
    const worst = [];
    const [ex0, ez0, ex1, ez1] = world.ext;
    // footpaths get twice the tolerance: a 6 cm bump in a path cannot be seen
    const check = (x, z, y, what) => {
      if (x < ex0 || x > ex1 || z < ez0 || z > ez1) return;
      n++;
      const g = G(x, z);
      if (g > y + (what === 'path' ? tol * 2 : tol)) {
        bad++;
        if (worst.length < 8 || g - y > worst[worst.length - 1][0]) {
          worst.push([+(g - y).toFixed(2), Math.round(x), Math.round(z), what]);
          worst.sort((p, q) => q[0] - p[0]);
          worst.length = Math.min(8, worst.length);
        }
      }
    };
    for (let ei = 0; ei < R.edges.length; ei++) {
      const e = R.edges[ei];
      if (e.code > 7 || e.fl & 1) continue; // bridge decks are checked too (above the ground); tunnels are not drawn
      const { L, Rr, n } = R.ribbon(e);
      for (let j = 0; j < n - 1; j++) {
        // the quad L[j] R[j] L[j+1] R[j+1] is drawn as triangles (L0, R0, L1) and (L1, R0, R1)
        for (const [a, b] of dense
          ? LATC
          : [
              [0.25, 0.1],
              [0.5, 0.5],
              [0.75, 0.9],
              [0.1, 0.5],
              [0.9, 0.5],
              [0.5, 0.05],
              [0.5, 0.95],
            ]) {
          // a: along (0..1), b: across (0 left .. 1 right)
          const tri =
            a + b < 1 ? [row(L, j), row(Rr, j), row(L, j + 1), b, a] : [row(Rr, j + 1), row(L, j + 1), row(Rr, j), 1 - b, 1 - a];
          const [P0, P1, P2, w1, w2] = tri;
          const x = P0[0] + (P1[0] - P0[0]) * w1 + (P2[0] - P0[0]) * w2,
            y = P0[1] + (P1[1] - P0[1]) * w1 + (P2[1] - P0[1]) * w2,
            z = P0[2] + (P1[2] - P0[2]) * w1 + (P2[2] - P0[2]) * w2;
          check(x, z, y, 'road');
          // a bank of another road lying over this one (by more than 5 cm: where two banks meet a road they can touch it)
          if (dense && lv === 1) {
            const bk = R.drawnY(x, z, y + 3, 0, true, false),
              rd = R.drawnY(x, z, y + 3, 0, true, true);
            if (bk !== null && bk > (rd === null ? y : Math.max(y, rd)) + Math.max(tol, 0.05)) {
              bad++;
              if (worst.length < 8) worst.push([+(bk - y).toFixed(2), Math.round(x), Math.round(z), 'bank']);
            }
          }
        }
      }
    }
    if (lv === 1)
      for (let id = 0; id < world.SW.list.length; id++) {
        for (const [A, B] of world.SW.tops(id))
          for (const a of [0.25, 0.5, 0.75])
            check(
              A[0] + (B[0] - A[0]) * a,
              A[2] + (B[2] - A[2]) * a,
              A[1] + (B[1] - A[1]) * a,
              world.SW.kinds[id] ? 'path' : 'sidewalk',
            );
      }
    out[lv] = { samples: n, covered: bad, worst };
  }
  return out;
}
