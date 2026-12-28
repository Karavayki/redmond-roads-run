// traffic the player sees: cars on the player's own road ahead (within 200 m, within 15 m of the road's line, both
// carriageways) and in the 35-degree cone ahead, on a main road and a residential street, the player carried along
// each at a steady speed for a minute and a half (High's 56 cars). Before cars were put on the road ahead: about 4.6 and 1.5
async () => {
  const r = window.__rr,
    T = r.traffic,
    R = r.world.R,
    c = r.car;
  const max0 = T.max;
  T.max = 56;
  const wx0 = r.weather.mode;
  r.weather.setMode('clear');
  r.weather.snap();
  T.wet = 0;
  T.snow = 0;
  c.wet = 0;
  c.snow = 0;
  const out = {};
  const along = (px, pz, fx, fz, D) => {
    const n = R.nearest(px, pz, 14, (e) => e.code <= 5);
    if (!n) return null;
    let ei = n.ei,
      e = n.e,
      fwd = n.dirx * fx + n.dirz * fz >= 0 ? 1 : -1,
      sa = n.s,
      rem = D;
    for (let k = 0; k < 14; k++) {
      const left = fwd > 0 ? e.len - sa : sa;
      if (rem <= left) return { ei, e, sa: fwd > 0 ? sa + rem : sa - rem, fwd };
      rem -= left;
      const node = fwd > 0 ? e.b : e.a,
        p = e.pts,
        m = p.length;
      let dx = fwd > 0 ? p[m - 2] - p[m - 4] : p[0] - p[2],
        dz = fwd > 0 ? p[m - 1] - p[m - 3] : p[1] - p[3];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      let best = -1,
        bd = 0.7;
      for (const oi of R.adj[node]) {
        if (oi === ei) continue;
        const E = R.edges[oi];
        if (E.code > 5 || Math.abs(E.code - e.code) > 1) continue;
        const q = E.pts,
          Q = q.length,
          st = E.a === node;
        let ex = st ? q[2] - q[0] : q[Q - 4] - q[Q - 2],
          ez = st ? q[3] - q[1] : q[Q - 3] - q[Q - 1];
        const el = Math.hypot(ex, ez) || 1,
          dt = (ex * dx + ez * dz) / el;
        if (dt > bd) {
          bd = dt;
          best = oi;
        }
      }
      if (best < 0) return null;
      ei = best;
      e = R.edges[ei];
      fwd = e.a === node ? 1 : -1;
      sa = fwd > 0 ? 0 : e.len;
    }
    return null;
  };

  for (const [nm, f, x0, z0] of [
    ['arterial', (e) => e.code >= 2 && e.code <= 3 && e.len > 250 && !(e.fl & 3), -2500, 200],
    ['residential', (e) => e.code >= 5 && e.code <= 6 && e.len > 150 && !(e.fl & 3), -1500, 600],
  ]) {
    const n = R.nearest(x0, z0, 6000, f);
    c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
    c.assist = 1;
    T.clear();
    T.fill(c.x, c.z, -Math.sin(c.yaw), -Math.cos(c.yaw));
    let cone = 0,
      own = 0,
      near150 = 0,
      k = 0;
    let rx = n.px,
      rz = n.pz,
      rfx = -Math.sin(c.yaw),
      rfz = -Math.cos(c.yaw);
    const V = nm === 'arterial' ? 17 : 11;
    for (let i = 0; i < 90 * 30; i++) {
      r.game.time = 100;
      {
        const a = along(rx, rz, rfx, rfz, V / 30);
        if (a) {
          const e = a.e,
            p = e.pts,
            cum = e.cum;
          let q = 0;
          while (q < cum.length - 2 && cum[q + 1] < a.sa) q++;
          const L = cum[q + 1] - cum[q] || 1,
            tt = Math.min(1, Math.max(0, (a.sa - cum[q]) / L));
          const nx = p[2 * q] + (p[2 * q + 2] - p[2 * q]) * tt,
            nz = p[2 * q + 1] + (p[2 * q + 3] - p[2 * q + 1]) * tt;
          let dx = (p[2 * q + 2] - p[2 * q]) * a.fwd,
            dz = (p[2 * q + 3] - p[2 * q + 1]) * a.fwd;
          const l = Math.hypot(dx, dz) || 1;
          rfx = dx / l;
          rfz = dz / l;
          rx = nx;
          rz = nz;
        }
      }
      const rgt = [-rfz, rfx];
      c.place(rx + rgt[0] * 1.8, rz + rgt[1] * 1.8, Math.atan2(-rfx, -rfz));
      c.vx = rfx * V;
      c.vz = rfz * V;
      r.sim(1 / 30, {});
      if (i % 15 === 0 && i > 60) {
        k++;
        const fx = -Math.sin(c.yaw),
          fz = -Math.cos(c.yaw);
        const pts = [];
        for (let d = 0; d <= 200; d += 10) {
          const a = along(c.x, c.z, fx, fz, d);
          if (!a) break;
          const e = a.e,
            p = e.pts,
            cum = e.cum;
          let q = 0;
          while (q < cum.length - 2 && cum[q + 1] < a.sa) q++;
          const L = cum[q + 1] - cum[q] || 1,
            tt = (a.sa - cum[q]) / L;
          pts.push([p[2 * q] + (p[2 * q + 2] - p[2 * q]) * tt, p[2 * q + 1] + (p[2 * q + 3] - p[2 * q + 1]) * tt]);
        }
        for (const q of T.cars) {
          const dx = q.x - c.x,
            dz = q.z - c.z,
            d = Math.hypot(dx, dz);
          if (d < 150) near150++;
          if (d > 200 || d < 3) continue;
          if ((dx * fx + dz * fz) / d > Math.cos(0.6)) cone++;
          let m = 1e9;
          for (const [px, pz] of pts) m = Math.min(m, Math.hypot(q.x - px, q.z - pz));
          if (m < 15) own++;
        }
      }
    }
    out[nm] = {
      coneAhead200: +(cone / k).toFixed(2),
      onOwnRoadAhead200: +(own / k).toFixed(2),
      within150: +(near150 / k).toFixed(1),
    };
  }
  T.max = max0;
  r.weather.setMode(wx0);
  r.weather.snap();
  return out;
};
