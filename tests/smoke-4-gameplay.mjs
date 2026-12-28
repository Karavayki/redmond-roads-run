// Play-test, part 4: driving, drifting, solid buildings, corners, picking up and delivering, hydrants, road edges on the ground, near misses, nitro, jumps, the lake, coffee cups, the clock, the daily route, gamepad, free roam, night, phones, low graphics.
// tests/smoke.mjs runs the parts in order on one game page and gives each the shared helpers.
import fs from 'node:fs';
import path from 'node:path';

export default async (t) => {
  const { p, ev, check, shot, pageFn } = t;
  let s = await ev(() => {
    const g = window.__rr.game;
    return {
      st: window.__rr.state,
      t: g.time,
      offers: g.offers.length,
      onRoad: window.__rr.world.ground(window.__rr.car.x, window.__rr.car.z, window.__rr.car.y).onRoad,
    };
  });
  check(
    s.st === 'play' && s.t === 120 && s.offers >= 1 && s.onRoad,
    'a Rush hour run starts on a street with a 2:00 clock and order offers',
    JSON.stringify(s),
  );
  const life = await ev(() => {
    const r = window.__rr,
      k = r.world.SW.kinds;
    let sw = 0;
    for (const v of k) if (v === 0) sw++;
    return { sw, paths: k.length - sw, cars: r.traffic.cars.length };
  });
  check(
    life.sw > 1000 && life.paths > 1000 && life.cars > 5,
    'sidewalks, paths and traffic are in the city',
    `${life.sw} sidewalk lines, ${life.paths} paths, ${life.cars} cars`,
  );

  // driving
  s = await ev(() => {
    const c0 = window.__rr.car,
      was = c0.assist,
      R = window.__rr.world.R;
    c0.assist = 0; // pure acceleration: the help would ease off before a bend
    // from rest on a long straight street with no traffic, so a hill, a car or a wall ahead never decides the result
    const straight = (e) =>
      e.code >= 2 &&
      e.code <= 4 &&
      e.len > 250 &&
      !(e.fl & 3) &&
      Math.hypot(e.pts[0] - e.pts[e.pts.length - 2], e.pts[1] - e.pts[e.pts.length - 1]) > e.len * 0.98;
    const n = R.nearest(c0.x, c0.z, 1500, straight) || R.nearest(-2500, 200, 4000, straight);
    c0.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
    window.__rr.traffic.clear();
    window.__rr.game.startHour = 11;
    window.__rr.sim(2.5, { throttle: 1 });
    const c = window.__rr.car;
    c.assist = was;
    return { v: c.speed, y: c.y, h: window.__rr.world.surfaceY(c.x, c.z, c.y + 1.2), grounded: c.grounded };
  }); // against the drawn road, which can stand above the terrain
  check(s.v > 12, 'the car accelerates', `${(s.v * 2.237).toFixed(0)} mph after 2.5 s`);
  check(Math.abs(s.y - s.h) < 1, 'the car stays on the ground', `${(s.y - s.h).toFixed(2)} m above the surface`);
  await shot('02-driving');

  // steering and handbrake drift
  s = await ev(() => {
    const r = window.__rr,
      c = r.car,
      R = r.world.R;
    // on a long straight road at 50 mph, so nothing in the way decides the result
    const straight = (e) =>
      e.code >= 2 &&
      e.code <= 4 &&
      e.len > 200 &&
      !(e.fl & 3) &&
      Math.hypot(e.pts[0] - e.pts[e.pts.length - 2], e.pts[1] - e.pts[e.pts.length - 1]) > e.len * 0.98;
    // (always the same road, on a dry clear day, with no traffic near: the result must not hang on where earlier checks left the car)
    r.weather.setMode('clear');
    r.weather.snap();
    c.wet = 0;
    c.snow = 0;
    r.traffic.clear();
    const n = R.nearest(-2500, 200, 4000, straight);
    c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
    c.vx = n.dirx * 22;
    c.vz = n.dirz * 22;
    const y0 = c.yaw;
    r.sim(0.6, { throttle: 1, steer: 1, handbrake: true });
    return { dyaw: c.yaw - y0, slip: c.slip };
  });
  check(
    Math.abs(s.dyaw) > 0.3 && s.slip > 2,
    'handbrake turn makes the car slide',
    `turned ${s.dyaw.toFixed(2)} rad, slip ${s.slip.toFixed(1)} m/s`,
  );

  // buildings are solid
  s = await ev(() => {
    const r = window.__rr,
      c = r.car,
      W = r.world;
    let inside = 0,
      tried = 0;
    const big = W.B.list.filter((b) => b.area > 1500 && b.kind !== 6).slice(0, 400);
    for (let k = 0; k < 6; k++) {
      const b = big[k * 60];
      const a = k;
      c.place(b.cx + Math.sin(a) * 90, b.cz + Math.cos(a) * 90, a);
      c.vx = c.vz = 0;
      for (let i = 0; i < 80; i++) {
        c.yaw = Math.atan2(-(b.cx - c.x), -(b.cz - c.z));
        r.sim(0.1, { throttle: 1 });
      }
      tried++;
      if (W.B.pointIn(b, c.x, c.z)) inside++;
    }
    return { inside, tried };
  });
  check(s.inside === 0, 'driving flat out at buildings never ends up inside one', `${s.tried} buildings`);
  // corners at full speed: aim at building corners from all sides, the car is never inside a building at any step
  s = await ev(() => {
    const r = window.__rr,
      c = r.car,
      W = r.world,
      was = c.assist,
      t0 = r.game.time;
    c.assist = 0;
    r.game.time = 1e9;
    let tried = 0,
      hits = 0;
    const bad = [];
    const big = W.B.list.filter((b) => b.area > 300 && b.kind !== 6 && b.rings[0].length >= 8);
    for (let k = 0; k < 160; k++) {
      const b = big[(k * 37) % big.length],
        R = b.rings[0],
        m = R.length / 2,
        v = (k * 7) % m,
        cx = R[2 * v],
        cz = R[2 * v + 1];
      const a = k * 2.39996,
        sx = cx + Math.sin(a) * 50,
        sz = cz + Math.cos(a) * 50;
      if (W.B.insideAny(sx, sz, null)) continue;
      const yaw = Math.atan2(-(cx - sx), -(cz - sz));
      c.place(sx, sz, yaw);
      c.vx = -Math.sin(yaw) * 45;
      c.vz = -Math.cos(yaw) * 45;
      tried++;
      let inside = false;
      for (let t = 0; t < 2.5 && !inside; t += 0.05) {
        r.sim(0.05, { throttle: 1 });
        if (W.B.insideAny(c.x, c.z, c.y)) inside = true;
      }
      if (inside) {
        hits++;
        if (bad.length < 3) bad.push([Math.round(cx), Math.round(cz)]);
      }
    }
    c.assist = was;
    r.game.time = t0;
    return { tried, hits, bad };
  });
  check(
    s.tried > 100 && s.hits === 0,
    'crashing into building corners at 100 mph never leaves the car inside a building',
    `${s.tried} corners, ${s.hits} inside${s.bad.length ? ' ' + JSON.stringify(s.bad) : ''}`,
  );

  // pick up an order
  s = await ev(() => {
    const r = window.__rr,
      g = r.game,
      o = g.offers[0];
    r.car.place(o.x + 4, o.z, 0);
    r.sim(0.2, {});
    r.sim(0.2, {});
    return {
      ph: g.phase,
      dest: g.order && g.order.dest.name,
      len: g.order && g.order.len,
      route: g.route && g.route.len,
      t: g.time,
    };
  });
  check(
    s.ph === 'deliver' && s.len > 300,
    'stopping at an orange beacon picks up an order',
    `deliver to ${s.dest}, ${Math.round(s.len)} m by road`,
  );
  check(s.route > 0, 'a road route to the customer is planned', `${Math.round(s.route)} m`);
  // too fast: no handover
  s = await ev(() => {
    const r = window.__rr,
      g = r.game,
      d = g.order.dest;
    const c = r.car;
    c.place(d.x - 30 * Math.sin(0.3), d.z - 30 * Math.cos(0.3), 0.3);
    c.vx = -Math.sin(0.3) * -30;
    c.vz = -Math.cos(0.3) * -30;
    const yaw = Math.atan2(-(d.x - c.x), -(d.z - c.z));
    c.yaw = yaw;
    c.vx = -Math.sin(yaw) * 32;
    c.vz = -Math.cos(yaw) * 32;
    r.sim(0.1, { throttle: 1 });
    return { ph: g.phase };
  });
  check(s.ph === 'deliver', 'blasting through the drop-off at speed does not deliver');
  s = await ev(() => {
    const r = window.__rr,
      g = r.game,
      d = g.order.dest;
    const t0 = g.time,
      s0 = g.score;
    r.car.place(d.x + 3, d.z + 3, 0);
    r.sim(0.2, {});
    return { n: g.deliveries, dscore: g.score - s0, dt: g.time - t0, ph: g.phase, offers: g.offers.length };
  });
  check(
    s.n === 1 && s.dscore > 30 && s.dt > 5 && s.ph === 'choose' && s.offers >= 1,
    'stopping at the green beacon delivers, pays and adds time',
    `+${s.dscore} points, +${s.dt.toFixed(0)} s`,
  );
  s = await ev(() => {
    const r = window.__rr,
      g = r.game;
    r.sim(2.5, {});
    return {
      ok: !!g.routeTarget && g.offers.includes(g.routeTarget),
      stillOld: !!g.routeTarget && !g.offers.includes(g.routeTarget),
    };
  });
  check(s.ok, 'after a delivery the arrow and route point to an order offer, not the stop just finished', JSON.stringify(s));
  await shot('03-delivered');

  // smashing a fire hydrant (try a few, approaching from 8 m straight at it)
  s = await ev(() => {
    const r = window.__rr,
      W = r.world,
      c = r.car;
    const cand = [];
    for (let i = 0; i < W.props.n; i++)
      if (W.props.p[3 * i + 2] === 1 && !W.props.broken[i])
        cand.push([Math.hypot(W.props.p[3 * i] - c.x, W.props.p[3 * i + 1] - c.z), i]);
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, hyd] of cand.slice(0, 8)) {
      const x = W.props.p[3 * hyd],
        z = W.props.p[3 * hyd + 1];
      let ok = false;
      for (const a of [0, 1.57, 3.14, 4.71]) {
        const px = x + Math.sin(a) * 8,
          pz = z + Math.cos(a) * 8;
        if (!W.B.collide(px, pz, 2) && !W.B.collide((px + x) / 2, (pz + z) / 2, 1.5)) {
          c.place(px, pz, a);
          ok = true;
          break;
        }
      }
      if (!ok) continue;
      const s0 = r.game.score;
      for (let i = 0; i < 15; i++) r.sim(0.1, { throttle: 1 });
      if (W.props.broken[hyd]) return { broken: 1, d: r.game.score - s0, gey: W.props.geysers.length };
    }
    return { broken: 0, d: 0, gey: 0 };
  });
  check(s.broken === 1 && s.d >= 60 && s.gey >= 1, 'hitting a fire hydrant bursts it and scores', `+${s.d}`);

  // road edges level with the ground beside them, at every detail level of the ground (map-wide)
  const EG = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'edgegap.js'), 'utf8');
  s = await p.evaluate(`(${pageFn(EG)})([1, 2])`);
  // (banks carry each road edge down or up to the ground, but not right at a junction or over another road; what is
  // left is where two roads at different heights meet)
  check(
    s[1].over35cm <= s[1].edges * 0.005 && s[1].over1m <= s[1].edges * 0.00015 && s[2].over1m <= s[2].edges * 0.002,
    'road edges sit level with the ground beside them (close up and at the next detail level)',
    `${s[1].over35cm} of ${s[1].edges} over 35 cm, ${s[1].over1m} over 1 m; far: ${s[2].over1m} over 1 m`,
  );

  // sidewalks and paths lie on the ground: each long edge a little over the ground beside it, never under it
  const SC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'sidewalkcheck.js'), 'utf8');
  s = await p.evaluate(`(${pageFn(SC)})()`);
  check(
    s.pieces > 1e5 && s.over30 <= s.pieces * 0.03 && s.over60 <= s.pieces * 0.004 && s.buried === 0,
    'sidewalks and paths lie on the ground (no slab standing up, none sunk)',
    `${s.pieces} pieces: ${s.over30} edges over 30 cm above the ground beside them, ${s.over60} over 60 cm, ${s.buried} sunk; worst ${JSON.stringify(s.worst.slice(0, 2))}`,
  );

  // long drives over every class of road at 25, 45 and 90 mph, onto roads from the side, landings and pushes:
  // no wheel, body corner or belly point of the player's car, and no traffic wheel, is ever under the blacktop
  const DC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'drivecheck.js'), 'utf8');
  s = await p.evaluate(`(${pageFn(DC)})({ perClass: 2, speeds: [25, 45, 75], secs: 6 })`); // 75 mph: the top speed
  check(
    s.wheelSink === 0 && s.bodyHit === 0 && s.trafficSink === 0,
    'no car is ever cut by the road surface (wheels, body, belly, traffic)',
    `${s.frames} frames: ${s.wheelSink} wheel, ${s.bodyHit} body; traffic ${s.trafficSink} of ${s.trafficFrames}; worst ${JSON.stringify(s.worst.slice(0, 2))}`,
  );

  // near miss with traffic
  s = await ev(() => {
    const r = window.__rr,
      T = r.traffic,
      c = r.car,
      R = r.world.R;
    const straight = (e) =>
      e.code <= 4 &&
      e.len > 140 &&
      Math.hypot(e.pts[0] - e.pts[e.pts.length - 2], e.pts[1] - e.pts[e.pts.length - 1]) > e.len * 0.98;
    const n = R.nearest(-2500, 200, 3000, straight);
    T.clear(); // always the same street, so where the last test left the car never decides it
    const car = {
      ei: n.ei,
      dir: 1,
      s: 60,
      v: 0,
      vt: 0,
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      color: 0xffffff,
      knock: 0,
      kvx: 0,
      kvz: 0,
      kw: 0,
      prevD: 999,
      near: false,
      hitCool: 0,
    };
    T.place(car, true);
    T.cars.push(car);
    T.max = 1; // a parked car: the pass is 30 m/s faster
    const fx = -Math.sin(car.yaw),
      fz = -Math.cos(car.yaw),
      rx = Math.cos(car.yaw),
      rz = -Math.sin(car.yaw);
    c.place(car.x - fx * 40 - rx * 3.4, car.z - fz * 40 - rz * 3.4, car.yaw);
    c.vx = fx * 30;
    c.vz = fz * 30;
    const was = c.assist;
    c.assist = 0; // a straight pass at a set distance: the lane help would move the line
    const m0 = r.game.runStats.near;
    for (let i = 0; i < 30; i++) {
      car.v = car.vt = 0;
      r.sim(0.05, { throttle: 1 });
    }
    c.assist = was;
    return { near: r.game.runStats.near - m0, hits: 0 };
  });
  check(s.near === 1, 'passing close to a car at speed scores exactly one near miss', `${s.near} counted`);

  // the nitro gauge shows the tank, and a new run starts with it full
  s = await ev(() => {
    const r = window.__rr;
    r.car.nitro = 100;
    r.render(0.1);
    const w = document.querySelector('#nitrow i').getBoundingClientRect().width;
    r.car.nitro = 0;
    return { w };
  });
  check(s.w > 100, 'the nitro gauge fills when the tank is full', `${s.w.toFixed(0)} px wide`);
  // the minimap shows Lake Sammamish as water
  s = await ev(() => {
    const r = window.__rr,
      m = r.hud.map,
      W = r.world;
    const lake = W.D.water
      .filter((w) => w.kind === 2)
      .sort((a, b) => (b.bb[2] - b.bb[0]) * (b.bb[3] - b.bb[1]) - (a.bb[2] - a.bb[0]) * (a.bb[3] - a.bb[1]))[0];
    let n = 0,
      wet = 0;
    for (let k = 0; k < 400 && n < 40; k++) {
      const px = lake.bb[0] + (lake.bb[2] - lake.bb[0]) * ((k * 0.618) % 1),
        pz = lake.bb[1] + (lake.bb[3] - lake.bb[1]) * ((k * 0.382 + 0.5) % 1);
      if (W.water.at(px, pz) !== lake || W.R.nearest(px, pz, 30)) continue;
      n++;
      const d = m.c.getContext('2d').getImageData(Math.floor((px - m.x0) / m.S), Math.floor((pz - m.z0) / m.S), 1, 1).data;
      if (d[2] > 100 && d[2] > d[0] + 40) wet++;
    }
    return { n, wet };
  });
  check(s.n >= 20 && s.wet === s.n, 'the minimap shows Lake Sammamish as water', `${s.wet} of ${s.n} lake points blue`);

  // a jump: dropping in from a height lands with an air bonus
  s = await ev(() => {
    const r = window.__rr,
      c = r.car;
    c.place(c.x, c.z, c.yaw);
    c.y += 9;
    c.grounded = false;
    c.vx = -Math.sin(c.yaw) * 20;
    c.vz = -Math.cos(c.yaw) * 20;
    const s0 = r.game.score;
    for (let i = 0; i < 20; i++) r.sim(0.1, {});
    return { d: r.game.score - s0, air: r.game.best.air };
  });
  check(s.air > 0.6 && s.d > 0, 'airtime is rewarded on landing', `${s.air.toFixed(2)} s in the air`);

  // driving into Lake Sammamish gets you towed back
  s = await ev(() => {
    const r = window.__rr,
      W = r.world;
    const lake = W.D.water
      .filter((w) => w.kind === 2)
      .sort((a, b) => (b.bb[2] - b.bb[0]) * (b.bb[3] - b.bb[1]) - (a.bb[2] - a.bb[0]) * (a.bb[3] - a.bb[1]))[0];
    const c = r.car;
    let px = 0,
      pz = 0;
    for (let k = 0; k < 400; k++) {
      px = lake.bb[0] + (lake.bb[2] - lake.bb[0]) * ((k * 0.618) % 1);
      pz = lake.bb[1] + (lake.bb[3] - lake.bb[1]) * ((k * 0.382 + 0.5) % 1);
      if (W.water.at(px, pz) === lake && !W.R.nearest(px, pz, 30)) break;
    }
    c.place(px, pz, 0);
    const t0 = r.game.time,
      n0 = r.game.runStats.towed;
    for (let i = 0; i < 25; i++) r.sim(0.1, {});
    return {
      onRoad: W.ground(c.x, c.z, c.y).onRoad,
      dt: r.game.time - t0,
      towed: r.game.runStats.towed - n0,
      lake: !!r.game.save.ach.lake,
    };
  });
  check(
    s.onRoad && s.towed === 1 && s.dt < -3.5 && s.lake,
    'a splash into Lake Sammamish tows you back to a road with a time penalty',
    `${s.dt.toFixed(1)} s`,
  );

  // collect a coffee cup
  s = await ev(() => {
    const r = window.__rr,
      g = r.game;
    for (let k = 0; k < 20 && g.cups.length < 3; k++) r.sim(0.6, {});
    let last = { n: -1 };
    for (let k = 0; k < 3 && g.cups.length; k++) {
      // a few different cups, in case one sits where the car cannot be placed
      const cup = g.cups[Math.min(k, g.cups.length - 1)],
        n0 = g.cups.length,
        t0 = g.time;
      r.car.place(cup.x, cup.z, 0);
      r.sim(0.05, {});
      last = {
        took: g.cups.length < n0 + 4 && !g.cups.includes(cup),
        dt: +(g.time - t0).toFixed(2),
        at: [Math.round(cup.x), Math.round(cup.z)],
      };
      if (last.took && last.dt > 1) break;
    }
    return last;
  });
  check(s.took && s.dt > 1, 'driving through a coffee cup adds time', JSON.stringify(s));

  // the clock running out ends the run and saves the best score
  s = await ev(() => {
    const r = window.__rr,
      g = r.game;
    g.time = 0.2;
    r.sim(0.5, {});
    const sv = JSON.parse(localStorage.getItem('rrr.save'));
    return {
      st: r.state,
      over: document.querySelector('#over').classList.contains('show'),
      best: sv.best,
      score: g.score,
      cash: sv.cash,
    };
  });
  check(
    s.st === 'over' && s.over && s.best === s.score && s.cash >= s.score,
    'running out of time shows the results and saves the best score',
    `score ${s.score}`,
  );
  await shot('04-over');

  // daily route is the same for everyone today
  // a run started after using up the nitro begins with a full tank
  s = await ev(async () => {
    const r = window.__rr;
    r.car.nitro = 0;
    await r.startRun('rush');
    return { n: r.car.nitro };
  });
  check(s.n === 100, 'every run starts with a full nitro tank', `${s.n}`);
  // gamepad Start pauses and resumes, Y puts the car back on the road (the pad is read every frame, in every state)
  s = await ev(async () => {
    const r = window.__rr,
      pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    const was = navigator.getGamepads;
    navigator.getGamepads = () => [pad];
    const wasPaused = r.paused;
    r.paused = false;
    const frames = (n) =>
      new Promise((res) => {
        let k = 0;
        const f = () => (++k >= n ? res() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      });
    const tap = async (b) => {
      pad.buttons[b].pressed = true;
      await frames(3);
      pad.buttons[b].pressed = false;
      await frames(3);
    };
    await frames(3);
    const s0 = r.state;
    await tap(9);
    const s1 = r.state;
    await tap(9);
    const s2 = r.state;
    navigator.getGamepads = was;
    r.paused = wasPaused;
    return { s0, s1, s2 };
  });
  check(s.s0 === 'play' && s.s1 === 'pause' && s.s2 === 'play', 'the gamepad Start button pauses and resumes', JSON.stringify(s));
  s = await ev(async () => {
    const r = window.__rr;
    await r.startRun('daily');
    const a = [r.car.x, r.car.z, r.game.offers.map((o) => o.name).join()];
    await r.startRun('daily');
    const b = [r.car.x, r.car.z, r.game.offers.map((o) => o.name).join()];
    return a.join() === b.join();
  });
  check(s, 'the daily route starts the same way every time today');

  // free roam has no clock
  s = await ev(async () => {
    const r = window.__rr;
    await r.startRun('free');
    r.sim(3, { throttle: 1 });
    return { t: r.game.time, st: r.state };
  });
  check(s.t === Infinity && s.st === 'play', 'free roam has no timer');

  // night: lamps and lit windows switch on
  s = await ev(() => {
    const r = window.__rr;
    r.game.startHour = 22;
    r.game.elapsed = 0;
    r.sim(0.1, {});
    r.render(0.1);
    return { night: r.sky.night, glow: r.world.lampGlow.visible };
  });
  check(s.night > 0.9 && s.glow, 'street lamps light up at night');
  await shot('05-night');

  // a second Play click while the first start is still running does not start the run again
  s = await ev(async () => {
    const r = window.__rr,
      g = r.game,
      orig = g.start;
    let n = 0;
    g.start = function (...a) {
      n++;
      return orig.apply(this, a);
    };
    await Promise.all([r.startRun('rush'), r.startRun('rush')]);
    g.start = orig;
    return { n };
  });
  check(s.n === 1, 'two quick clicks on Play start one run', `${s.n} starts`);
  // phones: the touch layer has pause and back-to-road buttons (pause also leads to the menu, the way out of Free roam)
  s = await ev(async () => {
    const r = window.__rr,
      wasPaused = r.paused;
    r.paused = false;
    const frames = (n) =>
      new Promise((res) => {
        let k = 0;
        const f = () => (++k >= n ? res() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      });
    const tap = async (sel) => {
      document.querySelector(sel).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await frames(3);
    };
    await r.startRun('free');
    await frames(2);
    const s0 = r.state;
    await tap('.t-pause');
    const s1 = r.state;
    await tap('.t-pause');
    const s2 = r.state;
    const c = r.car,
      W = r.world;
    let off = null;
    for (let k = 0; k < 200 && !off; k++) {
      const x = c.x + 40 + k * 7,
        z = c.z + 30;
      if (!W.ground(x, z, 999).onRoad && !W.water.at(x, z) && !W.B.collide(x, z, 3) && W.R.nearest(x, z, 100)) off = [x, z];
    }
    if (off) c.place(off[0], off[1], 0);
    const before = W.ground(c.x, c.z, c.y).onRoad;
    await tap('.t-road');
    const after = W.ground(c.x, c.z, c.y).onRoad;
    r.paused = wasPaused;
    return { s0, s1, s2, moved: !!off, before, after };
  });
  check(
    s.s0 === 'play' && s.s1 === 'pause' && s.s2 === 'play' && s.moved && !s.before && s.after,
    'on a phone the touch buttons pause, resume and put the car back on the road',
    JSON.stringify(s),
  );

  // low graphics setting still renders
  s = await ev(() => {
    const r = window.__rr;
    r.applyQuality('low');
    r.game.startHour = 15;
    r.sim(0.1, {});
    r.render(0.1);
    return r.renderer.info.render.calls > 10;
  });
  check(s, 'low graphics setting renders');
  await ev(() => window.__rr.applyQuality('auto'));
};
