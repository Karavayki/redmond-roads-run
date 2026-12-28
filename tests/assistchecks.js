// Steering help checks, run in the game page by the play-test (tests/smoke.mjs). One function expression.
// Scripted drivers hold a speed with the throttle and brake only and touch the steering only where a test says so.
async (opts = {}) => {
  const r = window.__rr,
    car = r.car,
    R = r.world.R,
    E = R.edges;
  const names = opts.roads || [
    'Avondale Road Northeast',
    'East Lake Sammamish Parkway Northeast',
    'Northeast Novelty Hill Road',
    'Northeast Union Hill Road',
    'Bear Creek Parkway',
    'West Lake Sammamish Parkway Northeast',
    'Redmond Ridge Drive Northeast',
    'Northeast Redmond Fall City Road',
    'Old Redmond Road',
    '148th Avenue Northeast',
  ];
  const curviness = (e) => {
    const p = e.pts,
      n = p.length / 2;
    let t = 0;
    for (let k = 1; k < n - 1; k++) {
      const a = Math.atan2(p[2 * k] - p[2 * k - 2], p[2 * k + 1] - p[2 * k - 1]),
        b = Math.atan2(p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]);
      t += Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    }
    return t / Math.max(1, e.len);
  };
  const starts = [];
  for (const nm of names) {
    let best = null;
    E.forEach((e, i) => {
      if (R.name(e) !== nm || e.len < 120 || e.fl & 2 || e.code > 5) return;
      const c = curviness(e);
      if (!best || c > best[0]) best = [c, i];
    });
    if (best) starts.push([nm, best[1]]);
  }
  // put the car in its lane on edge ei, heading along it, off centre by dl metres and off line by da radians
  const put = (ei, dl = 0, da = 0, v = 0) => {
    const e = E[ei],
      s = Math.min(30, e.len / 3),
      p = R.pointAt(e, s, 1),
      sd = R.sideAt(e, 0, 0, []);
    const lane = e.oneway
      ? -sd[1] + ((sd[1] + sd[3]) / Math.max(1, e.lanes)) * 0.5
      : sd[3] / (e.mode === 1 && e.lanes >= 4 ? 4 : 2);
    const off = lane + dl,
      x = p.x - p.dz * off,
      z = p.z + p.dx * off,
      yaw = Math.atan2(-p.dx, -p.dz) + da;
    car.place(x, z, yaw);
    car.vx = -Math.sin(yaw) * v;
    car.vz = -Math.cos(yaw) * v;
    car.freeT = 1;
    car.steer = 0;
    car.keySteer = 0;
    car.keyWas = 0;
    car.laneOff = null;
  };
  const drive = (sec, v, steerAt = null) => {
    let maxLat = 0,
      air = 0,
      maxAir = 0,
      onFor = 0,
      n = 0,
      signs = 0,
      lastSign = 0,
      lats = [],
      left = false;
    for (let t = 0; t < sec; t += 0.05) {
      const sp = car.fwd;
      const steer = steerAt ? steerAt(t) : 0;
      r.sim(0.05, { throttle: sp < v ? 1 : 0, brake: sp > v + 2 ? 0.6 : 0, steer, keys: true });
      const i = car.assistInfo;
      n++;
      air = car.grounded ? 0 : air + 0.05;
      maxAir = Math.max(maxAir, air);
      {
        const q = R.laneTarget(car.x, car.z, -Math.sin(car.yaw), -Math.cos(car.yaw), 5);
        if (q) i.lat = q.lat;
      }
      if (opts.trace)
        (out.trace || (out.trace = [])).push(
          opts.trace === 'full'
            ? [
                +t.toFixed(2),
                +i.lat.toFixed(2),
                +i.on.toFixed(2),
                (R.laneTarget(car.x, car.z, -Math.sin(car.yaw), -Math.cos(car.yaw), 5) || {}).ei,
                Math.round(car.x),
                Math.round(car.z),
                +car.fwd.toFixed(1),
                +car.steer.toFixed(2),
                car.grounded ? 1 : 0,
                +car.y.toFixed(1),
                +r.world.surfaceY(car.x, car.z, car.y + 1.2).toFixed(1),
                +r.world.T.H(car.x, car.z).toFixed(1),
              ]
            : +i.lat.toFixed(2),
        );
      const g = r.world.ground(car.x, car.z, car.y);
      if (!g.onRoad || i.ang > 0.61) {
        left = true;
        continue;
      }
      if (i.on > 0) onFor++;
      const q2 = R.laneTarget(car.x, car.z, -Math.sin(car.yaw), -Math.cos(car.yaw), 5),
        nearEnd = q2 && (q2.s < 10 || q2.s > q2.e.len - 10); // where a divided road joins a junction the lanes shift
      lats.push(i.lat);
      if (t > 2 && !nearEnd) {
        maxLat = Math.max(maxLat, Math.abs(i.lat));
        const sg = Math.sign(i.lat);
        if (lats.length > 1 && Math.abs(i.lat - lats[lats.length - 2]) > 1) lastSign = 0; // moved into the next lane: not a weave
        if (Math.abs(i.lat) > 0.25 && sg !== lastSign) {
          if (lastSign) signs++;
          lastSign = sg;
        }
      }
    }
    return {
      maxAir: +maxAir.toFixed(2),
      maxLat: +maxLat.toFixed(2),
      onFrac: +(onFor / n).toFixed(2),
      weave: signs,
      left,
      endLat: lats.length ? +lats[lats.length - 1].toFixed(2) : null,
    };
  };
  const out = { keep: [], settle: [], taps: null, held: null };
  const maxCars = r.traffic.max;
  r.traffic.clear();
  r.traffic.max = 0; // an empty town: only the steering is tested
  if (opts.only !== 'taps') {
    // 1. no steering keys on curvy real roads at 25, 45 and 70 mph: the car's centre stays in its lane
    for (const [nm, ei] of starts)
      for (const mph of opts.mph || [25, 45, 70]) {
        const v = mph * 0.447;
        put(ei, 0, 0, v);
        const res = drive(opts.sec || 14, v);
        out.keep.push([nm.replace(/Northeast/g, 'NE'), mph, res.maxLat, res.left ? 'left road' : 'kept', res.weave, res.maxAir]);
      }
    // 2. started 1 to 3 m off centre and up to 30 degrees off line: settles without weaving
    if (starts.length)
      for (const [dl, da] of opts.settle || [
        [1, 0],
        [2, 0.2],
        [3, 0],
        [-1.5, -0.35],
        [1, 0.52],
        [-2, 0.3],
      ]) {
        const v = 45 * 0.447;
        put(starts[0][1], dl, da, v);
        const res = drive(8, v);
        out.settle.push([dl, +(da * 57.3).toFixed(0), res.endLat, res.weave, res.left ? 'left road' : 'kept']);
      }
  }
  // 3. short taps of the steering do not set off a weave
  if (starts.length) {
    const v = 45 * 0.447;
    put(starts[1 % starts.length][1], 0, 0, v);
    out.taps = drive(10, v, (t) => (t > 2 && t < 2.12 ? 1 : t > 5 && t < 5.1 ? -1 : 0));
  }
  // 4. a held steer takes the car off the road promptly
  if (starts.length) {
    const v = 45 * 0.447;
    put(starts[0][1], 0, 0, v);
    let tLeft = null;
    for (let t = 0; t < 4; t += 0.05) {
      r.sim(0.05, { throttle: 1, steer: t > 0.5 ? 1 : 0, keys: true });
      const g = r.world.ground(car.x, car.z, car.y);
      if (tLeft === null && (!g.onRoad || car.assistInfo.ang > 0.61)) tLeft = +(t - 0.5).toFixed(2);
    }
    out.held = { secondsToLeave: tLeft };
  }
  // 5. progressive keys (help switched off, so only the keys steer): a tap from straight turns a little, several
  // taps more, a held key the most; a press while already in a deep turn adds more than the same press from straight;
  // and a 90 degree junction turn at town speed is still possible
  if (starts.length && opts.keys !== false) {
    const was = car.assist;
    car.assist = 0;
    const v = 25 * 0.447;
    const yawAfter = (pattern, sec = 1.2) => {
      put(starts[0][1], 0, 0, v);
      car.keySteer = 0;
      const y0 = car.yaw;
      for (let t = 0; t < sec; t += 0.05) r.sim(0.05, { throttle: car.fwd < v ? 1 : 0, steer: pattern(t) ? 1 : 0, keys: true });
      return Math.abs(car.yaw - y0);
    };
    const tap = yawAfter((t) => t < 0.1),
      taps = yawAfter((t) => t < 0.1 || (t > 0.25 && t < 0.35) || (t > 0.5 && t < 0.6)),
      held = yawAfter((t) => t < 0.6);
    // the size of one 0.1 s press, from straight and from inside a deep turn of the same direction
    const press = (deep) => {
      put(starts[0][1], 0, 0, v);
      car.keySteer = 0;
      if (deep) {
        for (let t = 0; t < 0.8; t += 0.05) r.sim(0.05, { throttle: 1, steer: 1, keys: true });
        for (let t = 0; t < 0.3; t += 0.05) r.sim(0.05, { throttle: 1, steer: 0, keys: true });
      }
      const k0 = car.keySteer;
      r.sim(0.1, { throttle: 1, steer: 1, keys: true });
      return car.keySteer - k0;
    };
    const pStraight = press(false),
      pDeep = press(true);
    // a held key at 25 mph: how far does the car go while turning 90 degrees?
    put(starts[0][1], 0, 0, v);
    car.keySteer = 0;
    const y0 = car.yaw;
    let dist = 0,
      tt = 0;
    while (Math.abs(car.yaw - y0) < Math.PI / 2 && tt < 4) {
      const ox = car.x,
        oz = car.z;
      r.sim(0.05, { throttle: car.fwd < v ? 1 : 0, steer: 1, keys: true });
      dist += Math.hypot(car.x - ox, car.z - oz);
      tt += 0.05;
    }
    car.assist = was;
    out.keys = {
      tap: +tap.toFixed(3),
      taps: +taps.toFixed(3),
      held: +held.toFixed(3),
      pressStraight: +pStraight.toFixed(3),
      pressDeep: +pDeep.toFixed(3),
      turn90: { metres: +dist.toFixed(1), seconds: +tt.toFixed(2), done: Math.abs(car.yaw - y0) >= Math.PI / 2 },
    };
  }
  r.traffic.max = maxCars;
  car.keySteer = 0;
  car.steer = 0;
  return out;
};
