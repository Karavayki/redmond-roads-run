// road markings, checked across the whole map: a pedestrian crossing runs kerb to kerb across the whole road or
// is not drawn at all (never up to a median and not beyond it), sits clear of the junction, and lane lines stop short
// of it; and the concrete of a median never spills onto the lanes of the carriageway beside it
async () => {
  const R = window.__rr.world.R,
    out = {
      crossings: 0,
      divided: 0,
      half: 0,
      inJunction: 0,
      short: 0,
      dividedCrossings: 0,
      unpaired: 0,
      openings: 0,
      closedAtStreet: 0,
    };
  for (const e of R.edges) {
    if (e.code > 7) continue;
    const [cA, cB] = R.crossings(e),
      rb = R.ribbon(e),
      S = rb.S,
      P = rb.P;
    for (const [has, node, atA] of [
      [cA, e.a, true],
      [cB, e.b, false],
    ]) {
      if (!has) {
        if (R.deg[node] >= 3 && e.code <= 4 && (S[0] - S[1] > 1 || S[2] - S[3] > 1)) out.divided++;
        continue;
      }
      out.crossings++;
      const jr = R.crossR(e, node);
      // every sample of the road where the stripes lie: no median on either side, so the stripes reach both kerbs
      // on a plain road: no median where the stripes lie; on one half of a divided road: the median opens there,
      // so the stripes run on through the opening, and the other half has a crossing of its own across the street
      const op = R.openings(e)[atA ? 0 : 1];
      for (let j = 0; j < P.length / 5; j++) {
        const d = atA ? P[5 * j + 2] : e.len - P[5 * j + 2];
        if (d < jr + 0.5 || d > jr + 4.5) continue;
        const sd = S.subarray(4 * j, 4 * j + 4);
        if ((sd[0] - sd[1] >= 0.3 || sd[2] - sd[3] >= 0.3) && !(op >= jr + 4.5)) out.half++;
      }
      if (op > 0) {
        out.dividedCrossings++;
        let paired = false;
        for (const fi of R.adj[node]) {
          const f = R.edges[fi];
          if (f === e || f.len > 80 || R.alongside(e, f, node)) continue;
          const m = f.a === node ? f.b : f.a;
          for (const gi of R.adj[m]) {
            const g = R.edges[gi];
            if (g === f || g === e || !g.side) continue;
            const cw = R.crossings(g);
            if (g.a === m ? cw[0] : cw[1]) paired = true;
          }
        }
        if (!paired) out.unpaired++;
      }
      if (R.deg[node] < 3 || jr <= 0) out.inJunction++;
      if (e.len < jr + 4.5 || (cA && cB && e.len < R.crossR(e, e.a) + R.crossR(e, e.b) + 9)) out.short++;
    }
  }
  // medians open at junctions: every end of a divided carriageway where a street meets it from across
  for (const e of R.edges) {
    if (!e.side || e.code > 6) continue;
    const S = e.side,
      n2 = e.pts.length / 2;
    const op = R.openings(e);
    for (const [i, node, k] of [
      [0, e.a, 0],
      [1, e.b, n2 - 1],
    ]) {
      if (R.deg[node] < 3 || !(S[4 * k] - S[4 * k + 1] > 0.3)) continue;
      const street = R.adj[node].some((fi) => {
        const f = R.edges[fi];
        return f !== e && f.code <= 6 && (f.fl & 2) === (e.fl & 2) && !R.alongside(e, f, node);
      });
      if (street) {
        if (op[i] > 0) out.openings++;
        else out.closedAtStreet++;
      }
    }
  }
  // medians: the outer edge of every median half stays off the other carriageway's lanes
  out.medianSpill = 0;
  out.medianPts = 0;
  out.medianCuts = R.medianCuts;
  const sd = [0, 0, 0, 0];
  for (let ei = 0; ei < R.edges.length; ei++) {
    const e = R.edges[ei],
      S = e.side;
    if (!S || e.code > 7 || e.fl & 2) continue;
    const p = e.pts,
      n = p.length / 2;
    for (let k = 1; k < n - 1; k++)
      for (const side of [0, 2]) {
        const med = S[4 * k + side] - S[4 * k + side + 1];
        if (med < 0.5) continue;
        out.medianPts++;
        let ux = p[2 * k + 2] - p[2 * k - 2],
          uz = p[2 * k + 3] - p[2 * k - 1];
        const l = Math.hypot(ux, uz) || 1;
        ux /= l;
        uz /= l;
        const nx = side ? -uz : uz,
          nz = side ? ux : -ux,
          d = S[4 * k + side] - 0.3,
          x = p[2 * k] + nx * d,
          z = p[2 * k + 1] + nz * d;
        const b = R.blocks(x, z, -0.3, (f) => f !== e && f.code <= 7 && !(f.fl & 2));
        if (b && b.kind === 'road') {
          R.sideAt(b.e, b.k, b.t, sd);
          if (b.across > -sd[1] + 0.3 && b.across < sd[3] - 0.3) out.medianSpill++;
        }
      }
  }
  return out;
};
