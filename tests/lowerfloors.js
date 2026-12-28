// lower floors where the ground falls away: every lower-floor window keeps 40 cm of wall under its sill above the ground
// along its whole width, never reaches below the wall itself, and sits on the same storey lines as the floors above
async () => {
  const B = window.__rr.world.B,
    T = window.__rr.world.T;
  let houses = 0,
    wins = 0,
    over6 = 0,
    over3 = 0,
    withLow3 = 0,
    cut = 0;
  B.list.forEach((b) => {
    if (b.kind !== 0 || b.mh > 0.5) return;
    const d = b.raised || 0;
    if (d > 6) over6++;
    if (d > 2.9) over3++;
    const fh = 2.9,
      ws = 3.4,
      gLo = b.gLo !== undefined ? b.gLo : b.base - 1.6;
    let n = 0;
    for (const R of b.rings) {
      const m = R.length / 2;
      let per = 0;
      for (let k = 0; k < m; k++) {
        const ax = R[2 * k],
          az = R[2 * k + 1],
          bx = R[(2 * k + 2) % (2 * m)],
          bz = R[(2 * k + 3) % (2 * m)],
          L = Math.hypot(bx - ax, bz - az);
        if (L < 0.05) continue;
        const hA = T.H(ax, az),
          hB = T.H(bx, bz),
          kk = (hB - hA) / L,
          ns = Math.max(1, Math.ceil(L));
        let bump = 0;
        for (let j = 1; j < ns; j++)
          bump = Math.max(bump, T.H(ax + ((bx - ax) * j) / ns, az + ((bz - az) * j) / ns) - (hA + ((hB - hA) * j) / ns));
        const g0 = hA - b.base - kk * per;
        for (let c = Math.floor(per / ws); c * ws < per + L; c++) {
          const u0 = c * ws,
            gc = Math.max(g0 + kk * u0, g0 + kk * (u0 + ws)) + bump;
          for (let r = -1; r >= -4; r--) {
            if (r * fh + 0.3 * fh >= gc + 0.4) {
              n++;
              if (r * fh + 0.3 * fh < gLo - b.base) cut++; // window below the wall's own bottom
              // the ground at the window's actual span (not just cell ends) under the sill?
              const s0 = Math.max(u0 + 0.27 * ws, per),
                s1 = Math.min(u0 + 0.73 * ws, per + L);
              for (let q = 0; q <= 4; q++) {
                const uu = s0 + ((s1 - s0) * q) / 4,
                  t = (uu - per) / L;
                if (t < 0 || t > 1) continue;
                if (T.H(ax + (bx - ax) * t, az + (bz - az) * t) - b.base > r * fh + 0.3 * fh - 0.05) {
                  cut += 1000;
                  break;
                }
              }
            }
          }
        }
        per += L;
      }
    }
    if (n) {
      houses++;
      wins += n;
      if (d > 2.9) withLow3++;
    }
  });
  return {
    housesWithLowerFloors: houses,
    lowerWindows: wins,
    raisedOver6: over6,
    raisedOver2_9: over3,
    ofThoseWithLower: withLow3,
    belowWallOrGroundOverSill: cut,
  };
};
