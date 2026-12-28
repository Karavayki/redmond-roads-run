// driving aids checks for the smoke test: each aid against the same drive with the aids off
async () => {
  const r = window.__rr,
    W = r.world,
    R = W.R,
    c = r.car,
    maxCars = r.traffic.max,
    was = c.assist,
    wasAids = c.aids;
  r.traffic.max = 0;
  r.traffic.clear();
  const n = R.nearest(-2500, 200, 3000, (e) => e.code >= 2 && e.code <= 4 && e.len > 250 && !(e.fl & 3));
  const go = (v, aids, x = n.px, z = n.pz) => {
    c.place(x, z, Math.atan2(-n.dirx, -n.dirz));
    c.vx = -Math.sin(c.yaw) * v;
    c.vz = -Math.cos(c.yaw) * v;
    c.assist = 0;
    c.aids = aids;
    c.events.length = 0;
  };
  const run = (secs, inp, f) => {
    for (let k = 0; k < secs * 120; k++) {
      c.step(1 / 120, Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: 0, keys: false }, inp));
      c.pose(1 / 120);
      if (f) f();
    }
  };
  const out = {};
  // anti-lock brakes: brake hard while steering from 55 mph
  for (const a of [1, 0]) {
    go(25, a);
    const y0 = c.yaw;
    let abs = 0;
    run(0.8, { brake: 1, steer: 0.6 }, () => {
      abs = Math.max(abs, c.abs);
    });
    out['abs' + a] = { turned: +Math.abs(c.yaw - y0).toFixed(3), abs: +abs.toFixed(2), v: +c.speed.toFixed(1) };
  }
  // stability: full lock at 70 mph, how far the tail slides out
  for (const a of [1, 0]) {
    go(32, a);
    let slip = 0,
      esc = 0;
    run(1.2, { steer: 1 }, () => {
      slip = Math.max(slip, c.slip);
      esc = Math.max(esc, c.esc);
    });
    out['esc' + a] = { slip: +slip.toFixed(2), esc: +esc.toFixed(2) };
  }
  // traction: nitro launch on grass beside the road
  let gx = null,
    gz = null;
  for (let d = 14; d < 60 && gx === null; d += 2)
    for (const sd of [1, -1]) {
      const x = n.px + n.dirz * d * sd,
        z = n.pz - n.dirx * d * sd,
        g = W.ground(x, z, W.T.H(x, z));
      if (!g.onRoad && !g.water && !W.R.blocks?.(x, z)) {
        gx = x;
        gz = z;
        break;
      }
    }
  for (const a of [1, 0]) {
    if (gx === null) break;
    go(2, a, gx, gz);
    let tc = 0,
      spin = 0;
    run(0.6, { throttle: 1, boost: true }, () => {
      tc = Math.max(tc, c.tc);
      spin = Math.max(spin, c.spinR);
    });
    out['tc' + a] = { tc: +tc.toFixed(2), spin: +spin.toFixed(2), onRoad: W.ground(c.x, c.z, c.y).onRoad };
  }
  // levelling in the air
  for (const a of [1, 0]) {
    go(20, a);
    c.grounded = false;
    c.y += 20;
    c.vy = 2;
    c.pitch = 0.25;
    c.roll = -0.2;
    for (let k = 0; k < 120; k++) c.pose(1 / 120);
    out['air' + a] = { pitch: +c.pitch.toFixed(3), roll: +c.roll.toFixed(3) };
  }
  // stuck: drive a while, then pinned with the throttle down
  for (const a of [1, 0]) {
    go(12, a);
    c.assist = 1;
    run(4, { throttle: 0.4 });
    const trail = c.safe.length;
    c.assist = 0;
    const px = c.x,
      pz = c.z;
    for (let k = 0; k < 600; k++) {
      c.vx = c.vz = 0;
      c.watchStuck(1 / 120, { throttle: 1, brake: 0 }, false);
    }
    out['stuck' + a] = {
      trail,
      back: c.events.some((e) => e.type === 'unstuck'),
      moved: +Math.hypot(c.x - px, c.z - pz).toFixed(1),
      onRoad: W.ground(c.x, c.z, c.y).onRoad,
    };
  }
  c.assist = was;
  c.aids = wasAids;
  c.steer = 0;
  r.traffic.max = maxCars;
  return out;
};
