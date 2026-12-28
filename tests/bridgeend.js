// traffic at a bridge's end on a slope (NE Union Hill Rd over the creek, where a car once dipped half a metre into the
// road): the player drives back and forth past it in rain and wet snow with busy traffic, so cars spin out and slide
// over the deck's end; no traffic wheel is ever under the drawn road (as in drivecheck: a road that is not a deck up
// to 3 m above the tyre, or a deck within 0.6 m)
async () => {
  const r = window.__rr,
    W = r.world,
    R = W.R,
    c = r.car,
    TR = r.traffic,
    max0 = TR.max,
    wx0 = r.weather.mode;
  const road = (x, z, y) => {
    let s = -Infinity;
    const a = R.drawnY(x, z, y + 3, 0, true, true);
    if (a !== null && a > s) s = a;
    const b = R.drawnY(x, z, y + 0.6, 0, false, true);
    if (b !== null && b > s) s = b;
    return s;
  };
  const res = { frames: 0, sink: 0, worst: 0, at: null };
  for (const wx of ['rain', 'snow']) {
    r.weather.setMode(wx);
    r.weather.snap();
    for (const [px, pz] of [
      [-4345, 4526],
      [-4355, 4438],
    ]) {
      const n = R.nearest(px, pz, 50, () => true),
        yaw = Math.atan2(-n.dirx, -n.dirz);
      c.place(n.px + Math.cos(yaw) * 6, n.pz - Math.sin(yaw) * 6, yaw);
      TR.clear();
      TR.max = 56;
      TR.fill(c.x, c.z);
      for (let i = 0; i < 30 * 60; i++) {
        {
          const fx = -Math.sin(c.yaw),
            fz = -Math.cos(c.yaw);
          c.vx = fx * 33;
          c.vz = fz * 33;
        }
        if (i % 240 === 0) {
          const y2 = yaw + (i % 480 ? Math.PI : 0),
            bx = n.px + Math.sin(y2) * 300,
            bz = n.pz + Math.cos(y2) * 300,
            m = R.nearest(bx, bz, 80, () => true);
          if (m) c.place(m.px, m.pz, Math.atan2(-(n.px - m.px), -(n.pz - m.pz)));
        }
        r.game.time = 100;
        r.sim(1 / 30, { throttle: 0.6 });
        for (const t of TR.cars) {
          if (Math.hypot(t.x - c.x, t.z - c.z) > 300) continue;
          res.frames++;
          const tfx = -Math.sin(t.yaw),
            tfz = -Math.cos(t.yaw),
            trx = Math.cos(t.yaw),
            trz = -Math.sin(t.yaw),
            tp = Math.sin(t.pitch || 0),
            tr = Math.sin(t.roll || 0);
          let ts = 0;
          for (const f of [1.4, -1.4])
            for (const q of [-0.8, 0.8]) {
              const x = t.x + tfx * f + trx * q,
                z = t.z + tfz * f + trz * q,
                py = t.y + f * tp + q * tr;
              ts = Math.max(ts, road(x, z, py) - py);
            }
          if (ts > 0.15) {
            res.sink++;
            if (ts > res.worst) {
              res.worst = +ts.toFixed(2);
              res.at = [Math.round(t.x), Math.round(t.z), !!t.free];
            }
          }
        }
      }
    }
  }
  TR.max = max0;
  r.weather.setMode(wx0);
  r.weather.snap();
  TR.clear();
  return res;
};
