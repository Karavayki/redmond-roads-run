// traffic around the player: how many cars are near (within 150 and 300 m, and ahead in view), that none appears in
// view out of nothing, that driving cars never touch (their bodies, as boxes, never overlap), that traffic keeps moving (no gridlock), and how long the
// traffic takes each simulated second. Drives a minute and a half along a main road with the steering help on.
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
  c.snow = 0; // dry roads, whatever the weather the last check left   // the High count, whatever level the test runs at
  const n = R.nearest(-1500, 800, 6000, (e) => e.code <= 2 && e.len > 300 && !(e.fl & 3));
  c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
  c.assist = 1;
  T.clear();
  T.fill(c.x, c.z);
  let ms = 0;
  const U0 = T.update,
    S0 = T.step;
  T.update = function (...a) {
    const t = performance.now();
    const v = U0.apply(this, a);
    ms += performance.now() - t;
    return v;
  };
  T.step = function (...a) {
    const t = performance.now();
    const v = S0.apply(this, a);
    ms += performance.now() - t;
    return v;
  };
  const seen = new Set();
  let pop = 0,
    overlap = 0,
    s150 = 0,
    s300 = 0,
    view = 0,
    k = 0,
    moving = 0,
    driving = 0,
    art = 0;
  const inView = (q) => {
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw),
      dx = q.x - (c.x - fx * 8),
      dz = q.z - (c.z - fz * 8),
      d = Math.hypot(dx, dz) || 1;
    return (dx * fx + dz * fz) / d > 0.6 && d < 200;
  };
  // two cars touch where their bodies (as boxes: length by 1.8 m) overlap
  const touch = (A, B2) => {
    if (Math.abs(A.y - B2.y) > 2) return false;
    const fx = -Math.sin(A.yaw),
      fz = -Math.cos(A.yaw),
      dx = B2.x - A.x,
      dz = B2.z - A.z,
      al = Math.abs(dx * fx + dz * fz),
      sd = Math.abs(dx * fz - dz * fx);
    return al < (A.len + B2.len) / 2 - 0.2 && sd < 1.7;
  };
  for (const q of T.cars) seen.add(q);
  for (let i = 0; i < 90 * 30; i++) {
    r.sim(1 / 30, { throttle: c.speed < 13 ? 0.7 : 0 });
    for (const q of T.cars)
      if (!seen.has(q)) {
        seen.add(q);
        if (inView(q)) pop++;
      }
    if (i % 30 === 0) {
      k++;
      const fx = -Math.sin(c.yaw),
        fz = -Math.cos(c.yaw);
      for (const q of T.cars) {
        const dx = q.x - c.x,
          dz = q.z - c.z,
          d = Math.hypot(dx, dz);
        if (d < 150) s150++;
        if (d < 300) {
          s300++;
          if (R.edges[q.ei].code <= 2) art++;
        }
        if (d < 250 && (dx * fx + dz * fz) / (d || 1) > 0.5) view++;
        if (!q.free) {
          driving++;
          if (q.v > 1) moving++;
        }
      }
      const dr = T.cars.filter((q) => !q.free);
      for (let a = 0; a < dr.length; a++) for (let b = a + 1; b < dr.length; b++) if (touch(dr[a], dr[b])) overlap++;
    }
  }
  T.update = U0;
  T.step = S0;
  T.max = max0;
  r.weather.setMode(wx0);
  r.weather.snap();
  return {
    max: T.max,
    within150: +(s150 / k).toFixed(1),
    within300: +(s300 / k).toFixed(1),
    aheadInView: +(view / k).toFixed(1),
    onArterial300: +(art / k).toFixed(1),
    appearedInView: pop,
    overlaps: overlap,
    movingShare: +(moving / Math.max(1, driving)).toFixed(2),
    msPerSimSecond: +(ms / 90).toFixed(1),
  };
};
