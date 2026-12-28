// map checks for the smoke test: size, speed of drawing, sharp tiles built in small steps, the car always pointing
// up, beacons and pointers, names, and the three zoom steps
async () => {
  const r = window.__rr,
    h = r.hud,
    c = r.car,
    g = r.game,
    cv = document.querySelector('#minimap'),
    out = {};
  out.size = [cv.clientWidth, cv.clientHeight, innerWidth, innerHeight];
  const was = h.mapZoom,
    draw = (n = 1) => {
      for (let i = 0; i < n; i++) {
        h._mapTime = performance.now() - 40;
        h._mapForce = true;
        h.drawMap(c, 0.4, g, 0);
      }
    };
  h.mapZoom = 0;
  h.map.cache.clear();
  // the close view's tiles: each step of building one is short
  const steps = [];
  for (let i = 0; i < 48; i++) {
    const t = performance.now();
    draw();
    steps.push(performance.now() - t);
  }
  out.tiles = [...h.map.cache.values()].filter((t) => t.step >= 4).length;
  {
    const st = steps.slice(2).sort((a, b) => b - a);
    out.stepMax = +st[1].toFixed(2);
    out.stepWorst = +st[0].toFixed(2);
  } // one outlier allowed: a garbage collection or a busy test machine can land in any single step out.steps = steps.map((v) => +v.toFixed(1)).slice(0, 14);
  // drawing the map once everything is ready, at all three zooms, by day and by night
  const time = (z, night) => {
    h.mapZoom = z;
    draw(6);
    const t = performance.now();
    for (let i = 0; i < 40; i++) {
      h._mapForce = true;
      h.drawMap(c, 0.4, g, night);
    }
    return +((performance.now() - t) / 40).toFixed(2);
  };
  out.ms = [time(0, 0), time(0, 1), time(1, 0), time(1, 1), time(2, 0)];
  // the car always points up: the map turns with the car's own heading whatever the camera does, through bends,
  // a slide (moving sideways), reversing, and a restart somewhere else
  h.mapZoom = 0;
  const x0 = c.x,
    z0 = c.z,
    yaw0 = c.yaw,
    off = [];
  const turned = () => {
    let d = h._mapYaw - c.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d);
  };
  for (const dy of [0.3, 0.9, 1.6, 2.6, -1.2, -2.9]) {
    c.yaw = yaw0 + dy;
    draw(12);
    off.push(turned());
  }
  c.vx = Math.cos(c.yaw) * 12;
  c.vz = -Math.sin(c.yaw) * 12;
  draw(12);
  off.push(turned()); // sliding sideways
  c.vx = Math.sin(c.yaw) * 8;
  c.vz = Math.cos(c.yaw) * 8;
  draw(12);
  off.push(turned()); // reversing
  c.x += 600;
  c.yaw += 2;
  draw(1);
  out.restart = +turned().toFixed(3); // a restart elsewhere: at once
  out.heading = +Math.max(...off).toFixed(3);
  out.arrow = h._arrowRot;
  c.x = x0;
  c.z = z0;
  c.yaw = yaw0;
  c.vx = c.vz = 0;
  draw(1);
  // beacons: one for every place to go, standing on the map or pinned to its frame; pointers never on top of each
  // other, and only the current target's pointer shows a distance
  const marks = h.mapMarks || [],
    drawn = marks.filter((k) => !k.inside && !k.merged);
  out.marks = marks.length;
  out.want = g.phase === 'choose' ? g.offers.length : g.order ? 1 : 0;
  out.badPin = drawn.filter((k) => !(k.x <= k.m + 1 || k.x >= k.W - k.m - 1 || k.y <= k.m + 1 || k.y >= k.H - k.m - 1)).length;
  out.overlap = drawn.filter((k, i) => drawn.some((q, j) => j < i && Math.hypot(q.x - k.x, q.y - k.y) < 16)).length;
  // names: street names close up, neighbourhood names further out and across the whole city
  // (at a fixed spot in town, so the test does not depend on where the run happened to start)
  {
    const px = c.x,
      pz = c.z,
      py = c.yaw,
      n = r.world.R.nearest(-3282, 160, 60, (e) => e.code <= 4);
    if (n) c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
    out.names = [];
    for (const z of [0, 1, 2]) {
      h.mapZoom = z;
      draw(3);
      out.names.push((h.mapNames || []).length);
    }
    c.place(px, pz, py);
    c.vx = c.vz = 0;
    draw(1);
  }
  h.mapZoom = 0;
  const z0b = h.mapZoom;
  h.toggleMapZoom();
  const z1 = h.mapZoom;
  h.toggleMapZoom();
  const z2 = h.mapZoom;
  h.toggleMapZoom();
  out.zooms = [z0b, z1, z2, h.mapZoom];
  h.mapZoom = was;
  return out;
};
