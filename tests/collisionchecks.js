// car-to-car contact checks for the smoke test: head-on, rear-end, side and glancing hits from 10 to 90 mph,
// then full throttle against a car for 5 s
async () => {
  const r = window.__rr,
    R = r.world.R,
    T = r.traffic,
    c = r.car,
    maxCars = T.max,
    was = c.assist;
  T.max = 0;
  T.clear();
  const n = R.nearest(
    -2500,
    200,
    3000,
    (e) =>
      e.code >= 2 &&
      e.code <= 4 &&
      e.len > 250 &&
      !(e.fl & 3) &&
      Math.hypot(e.pts[0] - e.pts[e.pts.length - 2], e.pts[1] - e.pts[e.pts.length - 1]) > e.len * 0.98,
  );
  const yaw0 = Math.atan2(-n.dirx, -n.dirz),
    fx = -Math.sin(yaw0),
    fz = -Math.cos(yaw0),
    rx = -fz,
    rz = fx,
    STEP = 1 / 120;
  const go = (v) => {
    c.place(n.px - fx * 40, n.pz - fz * 40, yaw0);
    c.vx = fx * v;
    c.vz = fz * v;
    c.assist = 0;
    c.events.length = 0;
  };
  const add = (f, s, yaw, v) => {
    T.clear();
    const t = {
      lane: 0.5,
      tall: 1,
      ei: n.ei,
      dir: 1,
      s: 0,
      v,
      vt: v,
      x: c.x + fx * f + rx * s,
      z: c.z + fz * f + rz * s,
      y: c.y,
      yaw,
      color: 0xd8d8d8,
      free: false,
      ft: 0,
      rest: 0,
      kvx: 0,
      kvz: 0,
      kw: 0,
      prevD: 999,
      near: false,
      hitCool: 0,
      pitch: 0,
      roll: 0,
    };
    T.cars.push(t);
    return t;
  };
  const run = (secs, inp, t) => {
    let depth = 0,
      maxT = 0,
      maxP = 0,
      vy = 0,
      hits = 0;
    for (let i = 0; i < Math.round(secs / STEP); i++) {
      c.step(STEP, inp);
      T.step(STEP, c);
      if (t) {
        depth = Math.max(depth, T.overlap(t, c));
        maxT = Math.max(maxT, Math.hypot(t.free ? t.kvx : t.v, t.free ? t.kvz : 0));
      }
      maxP = Math.max(maxP, Math.hypot(c.vx, c.vz));
      vy = Math.max(vy, Math.abs(c.vy));
    }
    hits = c.events.filter((e) => e.type === 'hitcar').length;
    return { depth, maxT, maxP, vy, hits };
  };
  const out = { cases: [], worst: 0, launch: [], spin: null, push: null };
  // each other car starts 3 m clear of ours, whatever the length of the car being driven
  const L = c.spec.len / 2,
    kinds = {
      'head-on': (v) => add(L + 2.25 + 3, 0, yaw0 + Math.PI, 8),
      'rear-end': (v) => add(L + 2.25 + 3, 0, yaw0, 6),
      side: (v) => add(L + 0.92 + 3, 0, yaw0 + Math.PI / 2, 0),
      glancing: (v) => add(L + 2.25 + 3, 1.5, yaw0, 0),
    };
  for (const mph of [10, 30, 50, 70, 90])
    for (const k in kinds) {
      const v = mph * 0.447,
        coast = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
      go(v);
      T.clear();
      const base = run(1.2, coast, null); // the same run with no car in the way
      go(v);
      const t = kinds[k](v),
        t0 = t.v;
      const res = run(1.2, coast, t);
      out.cases.push({ k, mph, depth: +res.depth.toFixed(3), hit: res.hits });
      out.worst = Math.max(out.worst, res.depth);
      // no launch: the other car never leaves faster than the closing speed plus its own; ours never goes faster, or
      // bounces up more, than it does on the same run with nothing in the way
      if (res.maxT > v + t0 + 0.5 || res.maxP > base.maxP + 0.3 || res.vy > base.vy + 1.5)
        out.launch.push({ k, mph, maxT: +res.maxT.toFixed(1), maxP: +res.maxP.toFixed(1), vy: +res.vy.toFixed(1) });
    }
  // an off-centre side hit at 50 mph spins both cars
  go(22.4);
  const ts = add(12, 1.6, yaw0 + Math.PI / 2, 0);
  const w0 = c.w;
  let wP = 0,
    wT = 0;
  for (let i = 0; i < 120; i++) {
    c.step(STEP, { throttle: 0, brake: 0, steer: 0 });
    T.step(STEP, c);
    wP = Math.max(wP, Math.abs(c.w - w0));
    wT = Math.max(wT, Math.abs(ts.kw));
  }
  out.spin = { player: +wP.toFixed(2), other: +wT.toFixed(2) };
  // full throttle from rest against a car standing nose to tail, for 5 s: it is shoved along and ours goes slower
  const S = c.spec,
    gap = S.len / 2 + 2.25 + 0.3;
  go(0);
  run(5, { throttle: 1, brake: 0, steer: 0 }, null);
  const dFree = Math.hypot(c.x - (n.px - fx * 40), c.z - (n.pz - fz * 40));
  go(0);
  const tp = add(gap, 0, yaw0, 0),
    x0 = tp.x,
    z0 = tp.z;
  const pr = run(5, { throttle: 1, brake: 0, steer: 0 }, tp),
    dPush = Math.hypot(c.x - (n.px - fx * 40), c.z - (n.pz - fz * 40));
  out.push = {
    depth: +pr.depth.toFixed(3),
    shoved: +Math.hypot(tp.x - x0, tp.z - z0).toFixed(1),
    ours: +dPush.toFixed(1),
    alone: +dFree.toFixed(1),
  };
  T.clear();
  T.max = maxCars;
  c.assist = was;
  c.events.length = 0;
  c.place(n.px, n.pz, yaw0);
  return out;
};
