// doors: every house, flat, office, civic and shop building with a wall facing a street gets one entrance on that
// wall, clear of both corners, never across a window, at a floor's level, with steps where the floor is above the
// ground; counts map-wide by kind
async () => {
  const B = window.__rr.world.B,
    out = {
      byKind: {},
      steps: 0,
      lower: 0,
      none: 0,
      cornerClash: 0,
      windowClash: 0,
      faceAway: 0,
      tooHigh: 0,
      sameAsNext: 0,
      houses: 0,
      shops: 0,
      shopNoDoor: 0,
      shopHighDoor: 0,
    };
  const R = window.__rr.world.R;
  let prev = null;
  for (const b of B.list) {
    if ([3, 5, 6].includes(b.kind) || b.mh > 0.5) continue;
    const d = B.doorFor(b);
    const k = b.kind;
    if (b.shop) {
      out.shops++;
      if (!d) out.shopNoDoor++;
      else if (d.rise > 0.5) out.shopHighDoor++;
    } // a shop's entrance is at the ground in front, whatever the slope
    if (!d) {
      out.none++;
      continue;
    }
    out.byKind[k] = (out.byKind[k] || 0) + 1;
    if (d.rise >= 0.12) out.steps++;
    if (d.v < 0) out.lower++;
    if (d.rise > 2.6) out.tooHigh++;
    // the wall: corners and windows
    const R0 = b.rings[0],
      m = R0.length / 2;
    let per = 0,
      wall = null;
    for (let q = 0; q < m; q++) {
      const ax = R0[2 * q],
        az = R0[2 * q + 1],
        bx = R0[(2 * q + 2) % (2 * m)],
        bz = R0[(2 * q + 3) % (2 * m)],
        L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      if (q === d.k) {
        wall = { per, L, ax, az, bx, bz };
        break;
      }
      per += L;
    }
    if (!wall || d.u - d.w / 2 < wall.per + 1.19 || d.u + d.w / 2 > wall.per + wall.L - 1.19) out.cornerClash++;
    if (k === 0) {
      out.houses++;
      const ws = 3.4,
        f = (((d.u / ws) % 1) + 1) % 1;
      if (Math.abs(f - 0.5) * ws > 0.01 || (0.5 - 0.27 + 0.06) * ws + 0.05 > 1.1 || ws / 2 + 0.27 * ws - d.w / 2 < 1.5)
        out.windowClash++;
    } // in the middle of a window column, that window and its trim left out whole (the shader leaves 1.1 m each side clear), the next ones 1.5 m or more away
    // the wall faces the nearest street
    if (wall) {
      let nx = (wall.bz - wall.az) / wall.L,
        nz = -(wall.bx - wall.ax) / wall.L;
      const mx = (wall.ax + wall.bx) / 2,
        mz = (wall.az + wall.bz) / 2;
      if (B.pointIn(b, mx + nx * 0.4, mz + nz * 0.4)) {
        nx = -nx;
        nz = -nz;
      }
      const nr = R.nearest(mx, mz, 90, (e) => e.code <= 8);
      if (nr && (nr.px - mx) * nx + (nr.pz - mz) * nz < 0) out.faceAway++;
    }
    if (
      k === 0 &&
      prev &&
      prev.kind === 0 &&
      Math.hypot(b.cx - prev.cx, b.cz - prev.cz) < 40 &&
      prev.door &&
      prev.door.style === d.style
    )
      out.sameAsNext++;
    prev = b;
  }
  return out;
};
