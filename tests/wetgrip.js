// Grip in rain and wet snow: longer stops and wider cornering (with the aids on and off), spin-outs from hard braking
// (never dry, now and then in rain, often in snow; catchable at first, otherwise a spin to a stop, then the car
// drives on; the steering help never undoes one), and traffic that keeps longer gaps, spins when it must brake hard,
// and turns back into its lane: no stuck cars after a long run in snow.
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
  const assistWas = c.assist,
    aidsWas = c.aids,
    randWas = c.rand;
  const level = (e) => {
    let lo = 1e9,
      hi = -1e9;
    for (let i = 0; i < e.pts.length; i += 2) {
      const h = w.T.H(e.pts[i], e.pts[i + 1]);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return hi - lo < 0.8;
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
  const col0 = w.collide;
  w.collide = () => {};
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  const SURF = { dry: [0, 0], rain: [1, 0], snow: [1, 1] };
  const start = (mph, surf, aids, assist = 0) => {
    c.place(n.px - fx * 150, n.pz - fz * 150, yaw0);
    c.vx = fx * mph * MPH;
    c.vz = fz * mph * MPH;
    [c.wet, c.snow] = SURF[surf];
    c.aids = aids;
    c.assist = assist;
    c.freeT = 5;
    c.steer = 0;
    c.keySteer = 0;
  };
  const I = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, keys: false }, o);
  const out = { stop: {}, corner: {}, spins: {}, catch: {}, full: {} };
  // stopping distance from 45 mph, brakes full on, no spins (rand pinned high)
  for (const surf of ['dry', 'rain', 'snow'])
    for (const aids of [1, 0]) {
      c.rand = () => 0.9999;
      start(45, surf, aids);
      const x0 = c.x,
        z0 = c.z;
      let t = 0;
      while (c.speed > 0.3 && t < 20) {
        c.step(STEP, I({ brake: 1 }));
        t += STEP;
      }
      out.stop[`${surf}${aids ? '' : 'NoAids'}`] = +Math.hypot(c.x - x0, c.z - z0).toFixed(1);
    }
  // cornering: the most sideways pull the car holds at 35 mph with full lock (g), aids on and off
  for (const surf of ['dry', 'rain', 'snow'])
    for (const aids of [1, 0]) {
      c.rand = () => 0.9999;
      start(35, surf, aids);
      let sum = 0,
        k = 0;
      for (let i = 0; i < 2.5 / STEP; i++) {
        c.step(STEP, I({ throttle: c.speed < 35 * MPH ? 0.6 : 0, steer: 1, keys: true }));
        if (i > 1.0 / STEP) {
          sum += Math.abs(c.w) * c.speed;
          k++;
        }
      }
      out.corner[`${surf}${aids ? '' : 'NoAids'}`] = +(sum / k / 9.81).toFixed(2);
    }
  // spin-outs: 120 hard stops from 45 mph on each surface (half of them with a little steering), aids and help on
  for (const surf of ['dry', 'rain', 'snow']) {
    let spins = 0;
    c.rand = rnd;
    for (let k = 0; k < 120; k++) {
      start(45, surf, 1, 1);
      const st = k % 2 ? 0.25 : 0;
      for (let i = 0; i < 2.5 / STEP; i++) {
        c.step(STEP, I({ brake: 1, steer: st, keys: !!st }));
        if (c.spin) {
          spins++;
          break;
        }
      }
    }
    out.spins[surf] = +(spins / 120).toFixed(2);
  }
  // catching one: a spin starts (forced), the driver steers against it and comes off the brakes within 0.3 s
  {
    let caught = 0,
      maxYaw = 0;
    for (let k = 0; k < 20; k++) {
      start(45, 'snow', 1, 1);
      c.rand =
        k % 2
          ? () => 0
          : (() => {
              let q = 0;
              return () => (q++ === 0 ? 0 : 0.9);
            })();
      c.steer = 0;
      let i = 0;
      while (!c.spin && i < 3 / STEP) {
        c.step(STEP, I({ brake: 1 }));
        i++;
      }
      if (!c.spin) continue;
      const dir = c.spin.dir,
        y0 = c.yaw;
      c.rand = () => 0.9999;
      for (let j = 0; j < 0.3 / STEP; j++) c.step(STEP, I({ brake: 1 }));
      for (let j = 0; j < 2.5 / STEP && c.spin; j++) c.step(STEP, I({ steer: -dir, keys: true }));
      const dy = Math.abs(Math.atan2(Math.sin(c.yaw - y0), Math.cos(c.yaw - y0)));
      maxYaw = Math.max(maxYaw, dy);
      if (!c.spin && dy < 1.2) caught++;
    }
    out.catch = { caught, of: 20, worstTurnDeg: Math.round(maxYaw * 57.3) };
  }
  // not caught: the car swings round, slides to a stop, and drives on afterwards (help on: it must not undo the spin)
  {
    let turned = 0,
      stopped = 0,
      drove = 0,
      tStop = 0,
      assistDuring = 0;
    for (let k = 0; k < 10; k++) {
      start(45, 'snow', 1, 1);
      c.rand = () => 0;
      let i = 0;
      while (!c.spin && i < 3 / STEP) {
        c.step(STEP, I({ brake: 1 }));
        i++;
      }
      if (!c.spin) continue;
      let tot = 0,
        prev = c.yaw,
        t = 0;
      c.rand = () => 0.9999;
      while (c.spin && t < 12) {
        c.step(STEP, I({ brake: 1 }));
        if (c.assistInfo.on > 0) assistDuring++;
        tot += Math.abs(Math.atan2(Math.sin(c.yaw - prev), Math.cos(c.yaw - prev)));
        prev = c.yaw;
        t += STEP;
      }
      if (tot > 1.6) turned++;
      if (!c.spin && c.speed < 1.5) {
        stopped++;
        tStop = Math.max(tStop, t);
      }
      for (let j = 0; j < 3 / STEP; j++) c.step(STEP, I({ throttle: 1 }));
      if (c.speed > 4) drove++;
    }
    out.full = { turned, stopped, drove, of: 10, longestSlideS: +tStop.toFixed(1), helpStepsDuringSpin: assistDuring };
  }
  w.collide = col0;
  c.rand = randWas;
  c.assist = assistWas;
  c.aids = aidsWas;
  c.wet = 0;
  c.snow = 0;
  // traffic in snow: one car at 45 mph meets a stopped car; it brakes hard, spins (forced), stops, turns back into its lane
  {
    T.max = 0;
    T.clear();
    T.wet = 1;
    T.snow = 1;
    const rnd0 = T.rand;
    c.place(n.px - fx * 175, n.pz - fz * 175, yaw0); // behind it, watching (a loose car out of sight would just be taken away)
    for (let q = 0; q < 200 && !T.cars.length; q++) T.trySpawn(n.px, n.pz, true);
    const a = T.cars[0];
    let res = { spawned: !!a };
    if (a) {
      a.ei = n.ei;
      a.dir = 1;
      a.s = Math.max(5, n.s - 120);
      a.v = a.vt = 20;
      a.free = false;
      T.place(a, false);
      const fx2 = -Math.sin(a.yaw),
        fz2 = -Math.cos(a.yaw); // a stopped car ahead (it can be pushed, and drives off again)
      for (let q = 0; q < 200 && T.cars.length < 2; q++) T.trySpawn(n.px, n.pz, true);
      const b = T.cars[1];
      if (b) {
        b.free = true;
        b.x = a.x + fx2 * 45;
        b.z = a.z + fz2 * 45;
        b.yaw = a.yaw;
        b.kvx = b.kvz = b.kw = 0;
        b.rest = 0;
        b.y = a.y;
      }
      T.rand = () => 0;
      let t = 0,
        spun = false,
        back = false,
        minGap = 1e9;
      while (t < 40) {
        for (let i = 0; i < 2; i++) T.step(STEP, c);
        T.update(STEP * 2, c, []);
        t += STEP * 2;
        if (a.spun) spun = true;
        if (spun && !a.free) {
          back = true;
          break;
        }
        if (b) minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z));
        T.rand = spun ? () => 0.9999 : () => 0;
      }
      res = {
        spawned: true,
        spun,
        backInLane: back,
        secs: +t.toFixed(1),
        recovered: T.recovered,
        stillListed: T.cars.includes(a),
        minGap: +minGap.toFixed(1),
      };
    }
    T.rand = rnd0;
    out.trafficSpin = res;
  }
  // a long run in snow around a driving player: no car left stuck, no endless pile-up
  {
    T.max = maxCars;
    T.clear();
    T.wet = 1;
    T.snow = 1;
    c.wet = 1;
    c.snow = 1;
    let tt = 0,
      stuck = 0,
      spinsAt0 = T.spins,
      rec0 = T.recovered,
      maxLoose = 0;
    c.place(n.px, n.pz, yaw0);
    T.fill(c.x, c.z);
    while (tt < 180) {
      c.vx = c.vz = 0;
      for (let i = 0; i < 4; i++) T.step(STEP, c);
      T.update(STEP * 4, c, []);
      tt += STEP * 4;
      let loose = 0;
      for (const q of T.cars) {
        if (q.free) loose++;
        if (q.free && q.rest > 12 && !q.recover) stuck++;
      }
      maxLoose = Math.max(maxLoose, loose);
    }
    out.snowRun = {
      secs: 180,
      cars: T.cars.length,
      spins: T.spins - spinsAt0,
      recovered: T.recovered - rec0,
      stuckCarSteps: stuck,
      mostLooseAtOnce: maxLoose,
    };
    T.wet = 0;
    T.snow = 0;
    c.wet = 0;
    c.snow = 0;
    T.clear();
  }
  T.max = maxCars;
  c.place(n.px, n.pz, yaw0);
  c.vx = c.vz = 0;
  return out;
};
