// top speed checks for the smoke test: every car tops out at 75 mph, 65 to 75 takes about 20 s (nitro about 13 s),
// and no hit, slope or jump takes any car past 75
async () => {
  const r = window.__rr,
    R = r.world.R,
    T = r.traffic,
    c = r.car,
    spec0 = c.spec,
    maxCars = T.max,
    was = c.assist;
  T.max = 0;
  T.clear();
  // a level spot on a straight road (on a slope gravity would add to or take from the engine's pull)
  const H = (x, z) => r.world.T.H(x, z);
  let n = null;
  for (const e of R.edges) {
    if (!(e.code >= 2 && e.code <= 4 && e.len > 250 && !(e.fl & 3))) continue;
    const p = e.pts,
      m = Math.floor(p.length / 4) * 2;
    const ax = p[m],
      az = p[m + 1],
      bx = p[m + 2],
      bz = p[m + 3],
      L = Math.hypot(bx - ax, bz - az);
    if (L < 1) continue;
    const dx = (bx - ax) / L,
      dz = (bz - az) / L,
      cx = (ax + bx) / 2,
      cz = (az + bz) / 2;
    if (Math.abs(H(cx + dx * 15, cz + dz * 15) - H(cx - dx * 15, cz - dz * 15)) < 0.03) {
      n = { ei: R.edges.indexOf(e), e, px: cx, pz: cz, dirx: dx, dirz: dz };
      break;
    }
  }
  const yaw0 = Math.atan2(-n.dirx, -n.dirz),
    fx = -Math.sin(yaw0),
    fz = -Math.cos(yaw0),
    STEP = 1 / 120,
    MPH = 2.23694;
  const go = (mph, yw = yaw0) => {
    c.place(n.px, n.pz, yw);
    c.vx = (-Math.sin(yw) * mph) / MPH;
    c.vz = (-Math.cos(yw) * mph) / MPH;
    c.assist = 0;
    c.events.length = 0;
  };
  // the car is held on one spot of a flat straight road (its speed kept), so the road never runs out
  const I0 = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
  const hold = (secs, inp0, each) => {
    const inp = Object.assign({}, I0, inp0),
      yw0 = c.yaw;
    const x0 = c.x,
      z0 = c.z;
    let top = 0;
    for (let i = 0; i < Math.round(secs / STEP); i++) {
      if (inp.boost) c.nitro = 100;
      c.step(STEP, inp);
      T.step(STEP, c);
      c.x = x0;
      c.z = z0;
      c.yaw = yw0;
      const v = Math.hypot(c.vx, c.vz) * MPH;
      top = Math.max(top, v);
      if (each && each(i * STEP, v) === false) break;
    }
    return top;
  };
  const out = { cars: [], over: [] };
  for (const S of r.CARS) {
    c.spec = S;
    const row = { id: S.id };
    // 65 to 75 on the speedometer (which shows 75 from 74.5), facing each way, so any slope evens out
    const time = (boost) => {
      let sum = 0,
        top = 0;
      for (const yw of [yaw0, yaw0 + Math.PI]) {
        go(65, yw);
        let t75 = null;
        top = Math.max(
          top,
          hold(40, { throttle: 1, boost }, (t, v) => {
            if (v >= 74.5 && t75 === null) t75 = t;
          }),
        );
        if (t75 === null) return [null, top];
        sum += t75;
      }
      return [sum / 2, top];
    };
    [row.t, row.top] = time(false);
    [row.nt, row.ntop] = time(true);
    // smooth through 55 mph: the push changes only a little from one step to the next
    go(50);
    let pv = null,
      pa = null,
      jump = 0;
    hold(4, { throttle: 1 }, (t, v) => {
      const a = pv === null ? null : (v - pv) / MPH / STEP;
      if (a !== null && pa !== null && v > 52 && v < 58) jump = Math.max(jump, Math.abs(a - pa));
      pa = a;
      pv = v;
      if (v > 60) return false;
    });
    row.jump = +jump.toFixed(2);
    out.cars.push(row);
    // events: thrown at 90 mph, falling through the air at 85, rear-ended at 90 by a knocked car
    go(90);
    c.step(STEP, Object.assign({}, I0, { throttle: 1, boost: true }));
    if (Math.hypot(c.vx, c.vz) * MPH > 75.01) out.over.push(S.id + ' thrown');
    go(85);
    c.grounded = false;
    c.y += 6;
    for (let i = 0; i < 30; i++) c.step(STEP, Object.assign({}, I0, { throttle: 1 }));
    if (Math.hypot(c.vx, c.vz) * MPH > 75.01) out.over.push(S.id + ' air');
    go(74);
    const k = {
      lane: 0.5,
      tall: 1,
      ei: n.ei,
      dir: 1,
      s: 0,
      v: 0,
      vt: 0,
      x: c.x - fx * 8,
      z: c.z - fz * 8,
      y: c.y,
      yaw: yaw0,
      color: 0,
      free: true,
      ft: 0,
      rest: 0,
      kvx: fx * 40,
      kvz: fz * 40,
      kw: 0,
      prevD: 999,
      near: false,
      hitCool: 0,
    };
    T.clear();
    T.cars.push(k);
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      c.step(STEP, Object.assign({}, I0, { throttle: 1 }));
      T.step(STEP, c);
      worst = Math.max(worst, Math.hypot(c.vx, c.vz) * MPH, Math.hypot(k.kvx, k.kvz) * MPH);
    }
    T.clear();
    if (worst > 75.01) out.over.push(S.id + ' rear-ended ' + worst.toFixed(1));
  }
  c.spec = spec0;
  T.max = maxCars;
  c.assist = was;
  c.events.length = 0;
  c.place(n.px, n.pz, yaw0);
  c.vx = c.vz = 0;
  return out;
};
