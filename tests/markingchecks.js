// road markings, checked across the whole map: a pedestrian crossing runs kerb to kerb across the whole road or
// is not drawn at all (never up to a median and not beyond it), sits clear of the junction, and lane lines stop short
// of it; and the concrete of a median never spills onto the lanes of the carriageway beside it
(async () => { const R = window.__rr.world.R, out = { crossings: 0, divided: 0, half: 0, inJunction: 0, short: 0 };
  for (const e of R.edges) { if (e.code > 7) continue;
    const [cA, cB] = R.crossings(e), rb = R.ribbon(e), S = rb.S, P = rb.P;
    for (const [has, node, atA] of [[cA, e.a, true], [cB, e.b, false]]) {
      if (!has) { if (R.deg[node] >= 3 && e.code <= 4 && (S[0][0] - S[0][1] > 1 || S[0][2] - S[0][3] > 1)) out.divided++; continue; }
      out.crossings++;
      const jr = R.junctionR(node);
      // every sample of the road where the stripes lie: no median on either side, so the stripes reach both kerbs
      for (let j = 0; j < P.length; j++) { const d = atA ? P[j][2] : e.len - P[j][2]; if (d < jr + 0.5 || d > jr + 4.5) continue; const sd = S[j]; if (sd[0] - sd[1] >= 0.3 || sd[2] - sd[3] >= 0.3) out.half++; }
      if (R.deg[node] < 3 || jr <= 0) out.inJunction++;
      if (e.len < R.junctionR(e.a) + R.junctionR(e.b) + 12) out.short++;
      if (e.mode === 3 || e.oneway && e.mode !== 1 && e.mode !== 2) out.half++;
    } }
  // medians: the outer edge of every median half stays off the other carriageway's lanes
  out.medianSpill = 0; out.medianPts = 0; out.medianCuts = R.medianCuts; const sd = [0, 0, 0, 0];
  for (let ei = 0; ei < R.edges.length; ei++) { const e = R.edges[ei], S = e.side; if (!S || e.code > 7 || (e.fl & 2)) continue; const p = e.pts, n = p.length / 2;
    for (let k = 1; k < n - 1; k++) for (const side of [0, 2]) { const med = S[4 * k + side] - S[4 * k + side + 1]; if (med < 0.5) continue; out.medianPts++;
      let ux = p[2 * k + 2] - p[2 * k - 2], uz = p[2 * k + 3] - p[2 * k - 1]; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
      const nx = side ? -uz : uz, nz = side ? ux : -ux, d = S[4 * k + side] - 0.3, x = p[2 * k] + nx * d, z = p[2 * k + 1] + nz * d;
      const b = R.blocks(x, z, -0.3, (f) => f !== e && f.code <= 7 && !(f.fl & 2)); if (b && b.kind === 'road') { R.sideAt(b.e, b.k, b.t, sd); if (b.across > -sd[1] + 0.3 && b.across < sd[3] - 0.3) out.medianSpill++; } } }
  return out; })
