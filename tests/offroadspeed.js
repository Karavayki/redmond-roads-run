// off-road speed: on grass and dirt the car tops out at 30 mph, takes a while from 15 to 30, slows smoothly to 25 when
// it comes off the road fast, can't pass 30 with nitro or downhill, and brushing the verge for a moment costs little
async () => {
  const r = window.__rr,
    w = r.world,
    R = w.R,
    c = r.car,
    T = r.traffic,
    STEP = 1 / 120,
    MPH = 0.44704;
  const maxCars = T.max;
  T.max = 0;
  T.clear();
  const was = c.assist,
    aidsWas = c.aids;
  const level = (e) => {
    let lo = 1e9,
      hi = -1e9;
    for (let i = 0; i < e.pts.length; i += 2) {
      const h = w.T.H(e.pts[i], e.pts[i + 1]);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return hi - lo < 0.6;
  };
  const n = R.nearest(
    -2500,
    200,
    6000,
    (e) =>
      e.code >= 2 &&
      e.code <= 5 &&
      e.len > 420 &&
      !(e.fl & 3) &&
      Math.hypot(e.pts[0] - e.pts[e.pts.length - 2], e.pts[1] - e.pts[e.pts.length - 1]) > e.len * 0.98 &&
      level(e),
  );
  const yaw0 = Math.atan2(-n.dirx, -n.dirz),
    fx = -Math.sin(yaw0),
    fz = -Math.cos(yaw0);
  // the same straight, flat road, with the ground under the car reported as grass (or not): only the speed rules differ
  const g0 = w.ground,
    col0 = w.collide,
    sw0 = w.SW.near;
  let grass = true;
  w.ground = function (x, z, y) {
    const res = g0.call(this, x, z, y);
    if (grass) {
      res.onRoad = false;
      res.water = false;
    }
    return res;
  };
  w.collide = () => {};
  w.SW.near = function (...a) {
    return grass ? false : sw0.apply(this, a);
  };
  let dir = 1;
  const start = (mph, k) => {
    c.place(n.px - fx * 200 * dir, n.pz - fz * 200 * dir, dir > 0 ? yaw0 : yaw0 + Math.PI);
    c.vx = fx * mph * MPH * dir;
    c.vz = fz * mph * MPH * dir;
    c.assist = 0;
    c.offK = k;
    c.offCap = k > 0.5 ? mph * MPH : 75 * MPH;
    c.nitro = 100;
  };
  const inp = (thr, boost) => ({ throttle: thr, brake: 0, steer: 0, handbrake: false, boost: !!boost, keys: false });
  const out = {};
  // 15 to 30 under full throttle (the speedometer shows 30 from 29.5)
  let t = 0,
    top = 0;
  out.t15to30 = [];
  for (dir of [1, -1]) {
    grass = true;
    start(15, 1);
    t = 0;
    while (c.speed < 29.5 * MPH && t < 40) {
      c.step(STEP, inp(1));
      t += STEP;
    }
    out.t15to30.push(+t.toFixed(1));
  }
  dir = 1;
  out.grade = +(((w.T.H(n.px + fx * 150, n.pz + fz * 150) - w.T.H(n.px - fx * 200, n.pz - fz * 200)) / 350) * 100).toFixed(2);
  for (let i = 0; i < 20 / STEP; i++) {
    c.step(STEP, inp(1));
    top = Math.max(top, c.speed);
  }
  out.topHeld = +(top / MPH).toFixed(2);
  // nitro from 15
  start(15, 1);
  top = 0;
  for (let i = 0; i < 25 / STEP; i++) {
    c.step(STEP, inp(1, true));
    top = Math.max(top, c.speed);
  }
  out.topNitro = +(top / MPH).toFixed(2);
  // off the road at 60 mph, coasting: time to 25, and how smooth (largest change of slowing from one step to the next)
  grass = true;
  start(60, 0);
  t = 0;
  let last = c.speed,
    lastA = null,
    jerk = 0,
    maxDec = 0;
  while (c.speed > 25 * MPH && t < 30) {
    c.step(STEP, inp(0));
    t += STEP;
    const a = (last - c.speed) / STEP;
    if (lastA !== null) jerk = Math.max(jerk, Math.abs(a - lastA));
    lastA = a;
    maxDec = Math.max(maxDec, a);
    last = c.speed;
  }
  out.t60to25 = +t.toFixed(1);
  out.maxDecelG = +(maxDec / 9.81).toFixed(2);
  out.maxStepChange = +jerk.toFixed(2);
  for (let i = 0; i < 4 / STEP; i++) c.step(STEP, inp(0));
  out.coastAfter4s = +(c.speed / MPH).toFixed(1);
  // off the road at 60 with the throttle held: comes down to 30 and holds there
  start(60, 0);
  for (let i = 0; i < 20 / STEP; i++) c.step(STEP, inp(1));
  out.throttleFrom60 = +(c.speed / MPH).toFixed(2);
  // brushing the verge at 60 for 0.3 s
  grass = false;
  start(60, 0);
  for (let i = 0; i < 0.8 / STEP; i++) c.step(STEP, inp(1));
  const ref = c.speed;
  start(60, 0);
  grass = true;
  for (let i = 0; i < 0.3 / STEP; i++) c.step(STEP, inp(1));
  grass = false;
  for (let i = 0; i < 0.5 / STEP; i++) c.step(STEP, inp(1));
  out.brushLoss = +((ref - c.speed) / MPH).toFixed(2);
  // on the road nothing changed: 0 to 60 as before
  grass = false;
  start(0, 0);
  t = 0;
  while (c.speed < 60 * MPH && t < 30) {
    c.step(STEP, inp(1));
    t += STEP;
  }
  out.road0to60 = +t.toFixed(1);
  w.ground = g0;
  w.collide = col0;
  w.SW.near = sw0;
  // the real ground: full throttle and nitro across grass from random spots near the start; once really on the
  // grass (offK at 1 for 2 s) the car never shows more than 30
  let seed = 7,
    worst = 0,
    routes = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  const x0 = c.x,
    z0 = c.z;
  for (let k = 0; k < 300 && routes < 24; k++) {
    const x = n.px + (rnd() - 0.5) * 900,
      z = n.pz + (rnd() - 0.5) * 900;
    if (R.blocks(x, z, 8) || w.B.insideAny(x, z, null)) continue;
    w.update(x, z, 400);
    const yaw = rnd() * Math.PI * 2;
    c.place(x, z, yaw);
    c.assist = 0;
    c.vx = -Math.sin(yaw) * 12;
    c.vz = -Math.cos(yaw) * 12;
    c.offK = 0;
    c.offCap = 75 * MPH;
    c.nitro = 100;
    routes++;
    let full = 0;
    for (let i = 0; i < 8 / STEP; i++) {
      c.step(STEP, inp(1, i % 240 < 120));
      full = c.offK >= 1 && c.offCap <= 30 * MPH + 0.01 ? full + STEP : 0;
      if (full > 0.5) worst = Math.max(worst, c.speed);
    }
  }
  out.realRoutes = routes;
  out.realWorstMph = +(worst / MPH).toFixed(2);
  c.place(x0, z0, yaw0);
  c.vx = c.vz = 0;
  c.assist = was;
  c.aids = aidsWas;
  T.max = maxCars;
  return out;
};
