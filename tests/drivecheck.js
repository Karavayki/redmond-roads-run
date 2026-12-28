// Drives the player's car over every kind of road, and watches traffic, checking on every frame that no wheel,
// body corner or belly point is under the drawn surface (a road that is not a bridge deck above it, or the drawn
// ground). Run inside the game page by the play-test (tests/smoke.mjs); it reads only the loaded world and the
// car, so it can also measure an older build for a before/after comparison.
// This file is one function expression. opts: { speeds: [mph...], perClass, secs }
(opts = {}) => {
  const r = window.__rr,
    W = r.world,
    R = W.R,
    T = W.T,
    c = r.car,
    TR = r.traffic;
  const speeds = opts.speeds || [25, 45, 90],
    perClass = opts.perClass || 4,
    secs = opts.secs || 6,
    DT = 1 / 30;
  const res = {
    frames: 0,
    wheelSink: 0,
    bodyHit: 0,
    groundBodyHit: 0,
    worstGroundBody: 0,
    worstWheel: 0,
    worstBody: 0,
    trafficFrames: 0,
    trafficSink: 0,
    worstTraffic: 0,
    worst: [],
  };
  const note = (kind, d, x, z, what) => {
    if (res.worst.length < 8 || d > res.worst[res.worst.length - 1][1]) {
      res.worst.push([kind, +d.toFixed(2), Math.round(x), Math.round(z), what]);
      res.worst.sort((a, b) => b[1] - a[1]);
      res.worst.length = Math.min(res.worst.length, 8);
    }
  };
  // the highest surface at (x, z) that a car near height y could be inside: the drawn ground, any road that is not
  // a bridge deck up to 3 m above, and a deck within 0.6 m (the one the car may be driving on)
  // road: the blacktop only (ground: the drawn ground only, reported apart: a steep bank off the road is not a road)
  const road = (x, z, y) => {
    let s = -Infinity;
    const a = R.drawnY(x, z, y + 3, 0, true, true);
    if (a !== null && a > s) s = a;
    const b = R.drawnY(x, z, y + 0.6, 0, false, true);
    if (b !== null && b > s) s = b;
    return s;
  };
  const surf = road;
  const check = (label) => {
    res.frames++;
    const sy = Math.sin(c.yaw),
      cy = Math.cos(c.yaw),
      fx = -sy,
      fz = -cy,
      rx = cy,
      rz = -sy;
    const sp = Math.sin(c.pitchT),
      sr = Math.sin(c.rollT) * Math.cos(c.pitchT),
      L = c.spec.len / 2,
      Wd = c.spec.wid / 2;
    const plane = (f, q) => c.y + f * sp + q * sr;
    let ws = 0,
      bs = 0,
      wx = 0,
      wz2 = 0,
      bx = 0,
      bz = 0;
    for (const f of [c.wz, -c.wz])
      for (const q of [-c.tw, c.tw]) {
        const x = c.x + fx * f + rx * q,
          z = c.z + fz * f + rz * q,
          d = surf(x, z, plane(f, q)) - plane(f, q);
        if (d > ws) {
          ws = d;
          wx = x;
          wz2 = z;
        }
      }
    // body: corners, bumper and side centres and the belly, whose underside is about 0.28 m above the tyre contacts
    for (const [f, q] of [
      [L, -Wd],
      [L, Wd],
      [-L, -Wd],
      [-L, Wd],
      [L, 0],
      [-L, 0],
      [0, -Wd],
      [0, Wd],
      [0, 0],
      [c.wz * 0.5, 0],
      [-c.wz * 0.5, 0],
    ]) {
      const x = c.x + fx * f + rx * q,
        z = c.z + fz * f + rz * q,
        d = surf(x, z, plane(f, q)) - plane(f, q) - 0.28;
      if (d > bs) {
        bs = d;
        bx = x;
        bz = z;
      }
    }
    // the same body points against the drawn ground, counted apart (only where the car is on or by a road)
    let gs = 0;
    for (const [f, q] of [
      [L, -Wd],
      [L, Wd],
      [-L, -Wd],
      [-L, Wd],
      [0, 0],
    ]) {
      const x = c.x + fx * f + rx * q,
        z = c.z + fz * f + rz * q;
      if (!R.blocks(x, z, 2)) continue;
      gs = Math.max(gs, T.H(x, z) - plane(f, q) - 0.28);
    }
    if (gs > 0.05) res.groundBodyHit++;
    res.worstGroundBody = Math.max(res.worstGroundBody, gs);
    if (ws > 0.12) {
      res.wheelSink++;
      note('wheel', ws, wx, wz2, label);
    }
    if (bs > 0.05) {
      res.bodyHit++;
      note('body', bs, bx, bz, label);
    }
    res.worstWheel = Math.max(res.worstWheel, ws);
    res.worstBody = Math.max(res.worstBody, bs);
    for (const t of TR.cars) {
      if (Math.hypot(t.x - c.x, t.z - c.z) > 300) continue;
      res.trafficFrames++;
      const tfx = -Math.sin(t.yaw),
        tfz = -Math.cos(t.yaw),
        trx = Math.cos(t.yaw),
        trz = -Math.sin(t.yaw),
        tp = Math.sin(t.pitch || 0),
        tr = Math.sin(t.roll || 0);
      let ts = 0,
        tx = 0,
        tz = 0;
      for (const f of [1.4, -1.4])
        for (const q of [-0.8, 0.8]) {
          const x = t.x + tfx * f + trx * q,
            z = t.z + tfz * f + trz * q,
            py = t.y + f * tp + q * tr,
            d = surf(x, z, py) - py;
          if (d > ts) {
            ts = d;
            tx = x;
            tz = z;
          }
        }
      if (ts > 0.15) {
        res.trafficSink++;
        note('traffic', ts, tx, tz, 'traffic');
      }
      res.worstTraffic = Math.max(res.worstTraffic, ts);
    }
  };
  const was = c.assist,
    g = r.game,
    time0 = g.time;
  c.assist = 2;
  const run = (mph, frames, label, kick) => {
    const v = mph * 0.44704;
    for (let i = 0; i < frames; i++) {
      const fx = -Math.sin(c.yaw),
        fz = -Math.cos(c.yaw);
      c.vx = fx * v;
      c.vz = fz * v; // hold the speed; the steering help follows the road
      if (kick && i === kick.at) {
        c.vx += kick.x;
        c.vz += kick.z;
      }
      g.time = time0; // the run's clock stands still, so the check never ends the run
      r.sim(DT, { throttle: 0.6 });
      check(label);
    }
  };
  // roads of every class (motorway .. service), spread over the map, not bridges or tunnels
  const byClass = {};
  R.edges.forEach((e, i) => {
    if (e.code <= 7 && !(e.fl & 3) && e.len > 160) (byClass[e.code] || (byClass[e.code] = [])).push(i);
  });
  const picks = [];
  for (const k of Object.keys(byClass)) {
    const l = byClass[k];
    for (let q = 0; q < perClass && q < l.length; q++) picks.push(l[Math.floor(((q + 0.5) * l.length) / perClass)]);
  }
  const at = (e, s) => {
    const p = e.pts;
    let acc = 0;
    for (let k = 0; k < p.length / 2 - 1; k++) {
      const L = Math.hypot(p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]);
      if (acc + L >= s) {
        const t = (s - acc) / L;
        return [
          p[2 * k] + (p[2 * k + 2] - p[2 * k]) * t,
          p[2 * k + 1] + (p[2 * k + 3] - p[2 * k + 1]) * t,
          Math.atan2(-(p[2 * k + 2] - p[2 * k]), -(p[2 * k + 3] - p[2 * k + 1])),
        ];
      }
      acc += L;
    }
    return null;
  };
  const tmax = TR.max;
  TR.max = 20;
  for (const ei of picks) {
    const e = R.edges[ei],
      a = at(e, 30);
    if (!a) continue;
    const [x, z, yaw] = a;
    for (const mph of speeds) {
      // along the road
      c.place(x, z, yaw);
      run(mph, Math.round(secs / DT), `drive ${mph} code ${e.code}`);
      // onto the road from the side: from 14 m off it, at 50 degrees
      const rx = Math.cos(yaw),
        rz = -Math.sin(yaw);
      c.place(x + rx * 14, z + rz * 14, yaw + 0.87);
      run(Math.min(mph, 45), 60, `side entry ${mph} code ${e.code}`);
      // a landing: dropped from 2.5 m above the road at speed
      c.place(x, z, yaw);
      c.y += 2.5;
      c.grounded = false;
      run(mph, 60, `landing ${mph} code ${e.code}`);
      // a push: a sideways hit half way through a drive
      c.place(x, z, yaw);
      run(mph, 60, `push ${mph} code ${e.code}`, { at: 20, x: rx * 12, z: rz * 12 });
    }
  }
  TR.max = tmax;
  c.assist = was;
  g.time = time0;
  return res;
};
