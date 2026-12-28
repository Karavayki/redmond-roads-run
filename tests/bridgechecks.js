// Bridge checks, run in the game page by the play-test (tests/smoke.mjs). One function expression.
// 1. No bridge deck lies under the ground (the deck of a flagged piece is a straight line between its ends).
// 2. A car can drive over every drivable bridge of 25 m or more without dropping through it.
// 3. A car on a road that passes under a bridge stays on that road and is not lifted onto the deck.
async (opts = {}) => {
  const r = window.__rr,
    car = r.car,
    W = r.world,
    R = W.R,
    E = R.edges,
    T = W.T;
  const maxCars = r.traffic.max;
  r.traffic.clear();
  r.traffic.max = 0;
  const was = car.assist;
  car.assist = 0;
  const out = {
    buried: { pieces: 0, samples: 0, worst: 0, list: [] },
    over: { bridges: 0, dropped: 0, list: [] },
    under: { crossings: 0, lifted: 0, list: [] },
  };
  const drive = E.map((e, i) => i).filter((i) => E[i].code <= 6);
  const bridges = drive.filter((i) => E[i].fl & 2);
  // 1. decks above the ground
  for (const i of bridges) {
    const e = E[i];
    let bad = false;
    for (let s = 0; s <= e.len; s += 4) {
      const p = R.pointAt(e, s, 1),
        dy = R.edgeY(e, s) - T.H(p.x, p.z);
      out.buried.samples++;
      if (dy < -0.5) {
        bad = true;
        out.buried.worst = Math.min(out.buried.worst, +dy.toFixed(2));
      }
    }
    if (bad) {
      out.buried.pieces++;
      if (out.buried.list.length < 6) out.buried.list.push([R.name(e), Math.round(e.pts[0]), Math.round(e.pts[1])]);
    }
  }
  // chains of bridge pieces (a bridge is often several pieces end to end): walk each from one end
  const adjB = new Map();
  for (const i of bridges)
    for (const n of [E[i].a, E[i].b]) {
      if (!adjB.has(n)) adjB.set(n, []);
      adjB.get(n).push(i);
    }
  const seen = new Set(),
    chains = [];
  for (const i of bridges) {
    if (seen.has(i)) continue;
    const ch = [i];
    seen.add(i);
    for (const dir of [0, 1]) {
      let node = dir ? E[i].b : E[i].a;
      for (let k = 0; k < 40; k++) {
        const nx = (adjB.get(node) || []).filter((j) => !seen.has(j));
        if (nx.length !== 1) break;
        const j = nx[0];
        seen.add(j);
        dir ? ch.push(j) : ch.unshift(j);
        node = E[j].a === node ? E[j].b : E[j].a;
      }
    }
    const len = ch.reduce((a, j) => a + E[j].len, 0);
    if (len >= 25) chains.push({ ch, len });
  }
  // 2. drive over each bridge, along its longest piece
  for (const { ch, len } of chains.slice(0, opts.maxBridges || 400)) {
    const ei = ch.reduce((a, j) => (E[j].len > E[a].len ? j : a), ch[0]),
      e = E[ei];
    if (e.len < 10) continue;
    out.over.bridges++;
    const s0 = Math.min(3, e.len * 0.1),
      p = R.pointAt(e, s0, 1),
      yaw = Math.atan2(-p.dx, -p.dz);
    car.place(p.x, p.z, yaw);
    car.y = car.wheels(R.edgeY(e, s0) + 0.5);
    car.vx = p.dx * 8;
    car.vz = p.dz * 8;
    car.steer = car.keySteer = 0; // start on the deck
    let worst = 0;
    for (let t = 0; t < (e.len - s0) / 8; t += 0.05) {
      r.sim(0.05, { throttle: car.fwd < 8 ? 0.5 : 0 });
      const n = R.nearest(car.x, car.z, 6, (x) => x === e);
      if (!n || n.s > e.len - 3) break;
      car.yaw = Math.atan2(-n.dirx, -n.dirz);
      const sp = car.fwd;
      car.vx = n.dirx * sp;
      car.vz = n.dirz * sp; // follow the deck
      worst = Math.min(worst, car.y - R.edgeY(e, n.s));
    }
    if (worst < -1.5) {
      out.over.dropped++;
      if (out.over.list.length < 6)
        out.over.list.push([R.name(e), Math.round(e.pts[0]), Math.round(e.pts[1]), +worst.toFixed(1), Math.round(len)]);
    }
  }
  // 3. roads that pass under a bridge: find crossings of a deck piece with a non-bridge drivable piece
  const seg = (e, k) => [e.pts[2 * k], e.pts[2 * k + 1], e.pts[2 * k + 2], e.pts[2 * k + 3]];
  const cross = (a, b) => {
    const [x1, z1, x2, z2] = a,
      [x3, z3, x4, z4] = b,
      d = (x2 - x1) * (z4 - z3) - (z2 - z1) * (x4 - x3);
    if (Math.abs(d) < 1e-6) return null;
    const t = ((x3 - x1) * (z4 - z3) - (z3 - z1) * (x4 - x3)) / d,
      u = ((x3 - x1) * (z2 - z1) - (z3 - z1) * (x2 - x1)) / d;
    return t > 0 && t < 1 && u > 0 && u < 1 ? [x1 + (x2 - x1) * t, z1 + (z2 - z1) * t] : null;
  };
  const found = [];
  for (const bi of bridges) {
    const b = E[bi];
    if (b.len < 15) continue;
    for (let k = 0; k < b.pts.length / 2 - 1; k++) {
      const sb = seg(b, k),
        mx = (sb[0] + sb[2]) / 2,
        mz = (sb[1] + sb[3]) / 2;
      const near = R.nearest(
        mx,
        mz,
        40,
        (x) => x.code <= 6 && !(x.fl & 3) && x !== b && x.a !== b.a && x.a !== b.b && x.b !== b.a && x.b !== b.b,
      );
      if (!near) continue;
      const o = near.e;
      for (let m = 0; m < o.pts.length / 2 - 1; m++) {
        const c = cross(sb, seg(o, m));
        if (c) found.push({ b, o, m, c });
      }
    }
  }
  const done = new Set();
  for (const { b, o, c } of found) {
    const key = E.indexOf(o) + ':' + Math.round(c[0] / 20) + ':' + Math.round(c[1] / 20);
    if (done.has(key)) continue;
    done.add(key);
    const nb = R.nearest(c[0], c[1], 3, (x) => x === b);
    if (!nb) continue;
    const deck = R.edgeY(b, nb.s),
      ground = W.surfaceY(c[0], c[1], T.H(c[0], c[1]) + 0.5);
    if (deck - ground < 2.5) continue; // not really over the road
    out.under.crossings++;
    const no = R.nearest(c[0], c[1], 3, (x) => x === o);
    if (!no) {
      out.under.crossings--;
      continue;
    }
    const lowAt = R.drawnY(c[0], c[1], deck - 1.2, 0);
    if (lowAt !== null && lowAt > T.H(c[0], c[1]) + 1.0) {
      out.under.crossings--;
      continue;
    } // a ramp climbing under the deck, not a road at ground level
    // drive along the road under the deck, from 20 m before the crossing to 20 m after it
    const sA = Math.max(0, no.s - 20),
      sB = Math.min(o.len, no.s + 20),
      p0 = R.pointAt(o, sA, 1);
    car.place(p0.x, p0.z, Math.atan2(-p0.dx, -p0.dz));
    car.vx = p0.dx * 10;
    car.vz = p0.dz * 10;
    car.steer = car.keySteer = 0;
    let lift = 0;
    for (let t = 0; t < 6; t += 0.05) {
      r.sim(0.05, { throttle: car.fwd < 10 ? 0.5 : 0 });
      const n = R.nearest(car.x, car.z, 6, (x) => x === o);
      if (!n || n.s >= sB) break;
      car.yaw = Math.atan2(-n.dirx, -n.dirz);
      const sp = car.fwd;
      car.vx = n.dirx * sp;
      car.vz = n.dirz * sp;
      if (Math.hypot(car.x - c[0], car.z - c[1]) > 12) continue;
      const low = R.drawnY(car.x, car.z, deck - 1.2, 0);
      lift = Math.max(lift, car.y - Math.max(T.H(car.x, car.z), low === null ? -Infinity : low)); // above the road under the deck?
    }
    if (lift > 1.5) {
      out.under.lifted++;
      if (out.under.list.length < 6)
        out.under.list.push([R.name(o), Math.round(c[0]), Math.round(c[1]), +lift.toFixed(1), +(deck - ground).toFixed(1)]);
    }
    if (out.under.crossings >= (opts.maxUnder || 200)) break;
  }
  car.assist = was;
  r.traffic.max = maxCars;
  return out;
};
