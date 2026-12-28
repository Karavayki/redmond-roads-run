// "glass walls": nothing may stop the car where nothing is drawn. Long off-road drives from random spots near the
// start; at every step where a collision pushed the car or took speed off it, something drawn (not ground, road,
// pavement, grass or water) must stand within reach of the car at body height.
async () => {
  const r = window.__rr,
    w = r.world,
    THREE = r.THREE,
    c = r.car,
    T = r.traffic,
    R = w.R,
    STEP = 1 / 120;
  const maxCars = T.max;
  T.max = 0;
  T.clear();
  const was = c.assist;
  const flat = new Set([w.mats.ground, w.mats.road, w.mats.junction, w.mats.sidewalk, w.mats.water].filter(Boolean));
  const shown = (o) => {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  const ray = new THREE.Raycaster(),
    o3 = new THREE.Vector3(),
    d3 = new THREE.Vector3();
  const solids = () => {
    const l = [];
    r.scene.traverse((o) => {
      if (!o.isMesh || !shown(o)) return;
      if (flat.has(o.material) || flat.has(o.userData.full)) return;
      if (r.grass && o === r.grass.mesh) return;
      for (let p = o; p; p = p.parent) if (p === r.carModel) return;
      l.push(o);
    });
    return l;
  };
  const seen = (x, y, z, reach, list) => {
    for (const N of [24, 360])
      for (const h of [0.5, 1.1])
        for (let a = 0; a < N; a++) {
          const ang = (a / N) * Math.PI * 2;
          o3.set(x, y + h, z);
          d3.set(Math.sin(ang), 0, Math.cos(ang));
          ray.set(o3, d3);
          ray.far = reach;
          const hit = ray.intersectObjects(list, false)[0];
          if (hit) return true;
        }
    return false;
  };
  const orig = w.collide,
    smash0 = w.props.smash;
  let smashed = false;
  w.props.smash = function (...a) {
    smashed = true;
    return smash0.apply(this, a);
  };
  let hits = 0,
    ghosts = [],
    steps = 0,
    routes = 0;
  const x0 = c.x,
    z0 = c.z,
    yaw0 = c.yaw;
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  for (let n = 0; n < 400 && routes < 36; n++) {
    const x = x0 + (rnd() - 0.5) * 900,
      z = z0 + (rnd() - 0.5) * 900;
    if (R.blocks(x, z, 6) || w.B.insideAny(x, z, null) || (w.water && w.water.inside && w.water.inside(x, z))) continue;
    for (let k = 0; k < 40 && w.busy !== false; k++) w.update(x, z, 400);
    w.update(x, z, 2000);
    let list = solids();
    const yaw = rnd() * Math.PI * 2;
    c.place(x, z, yaw);
    c.assist = 0;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    c.vx = fx * 12;
    c.vz = fz * 12;
    routes++;
    let st = 0;
    w.collide = (cc, ox, oz) => {
      const bx = cc.x,
        bz = cc.z,
        sp = Math.hypot(cc.vx, cc.vz);
      smashed = false;
      orig(cc, ox, oz);
      if (smashed) return;
      /* a smashed post falls: gone from sight, rightly */ const moved = Math.hypot(cc.x - bx, cc.z - bz),
        sp2 = Math.hypot(cc.vx, cc.vz);
      if (moved > 0.002 || sp2 < sp * 0.97 - 0.05) {
        hits++;
        if (!w.B.insideAny(bx, bz, cc.y) && !seen(bx, cc.y, bz, cc.spec.len * 0.5 + 2.2, list) && ghosts.length < 12) {
          const why = [];
          const b = w.B.collide(bx, bz, cc.spec.wid * 0.55 + cc.spec.len * 0.3, cc.y);
          if (b) why.push('bld' + w.B.list.indexOf(b.b));
          const tn = w.trees.near(bx, bz, 5);
          if (tn.length) why.push('tree' + tn.length / 3);
          const pn = w.props.near(bx, bz, 5);
          if (pn.length) why.push('prop' + pn.map((i) => w.props.p[3 * i + 2]).join('/'));
          ghosts.push([Math.round(bx), Math.round(bz), +moved.toFixed(3), +(sp - sp2).toFixed(2), why.join(' ')]);
        }
      }
    };
    for (let i = 0; i < 6 / STEP; i++) {
      if (i % 120 === 0) st = (rnd() - 0.5) * 1.2;
      c.step(STEP, { throttle: 0.7, brake: 0, steer: st, handbrake: false, boost: false, keys: false });
      steps++;
      if (i % 240 === 239) {
        w.update(c.x, c.z, 50);
        list = solids();
      }
    }
    w.collide = orig;
  }
  c.assist = was;
  T.max = maxCars;
  w.props.smash = smash0;
  w.restoreProps && w.restoreProps();
  c.place(x0, z0, yaw0);
  c.vx = c.vz = 0;
  for (let k = 0; k < 20; k++) w.update(x0, z0, 400);
  return { routes, steps, hits, ghostCount: ghosts.length, ghosts };
};
