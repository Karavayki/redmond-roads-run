// traffic lamps at night: each headlight shows in its own warm white, not the car's paint (a dark blue car's lamps were
// dark blue before), its glow sits just in front of the lamp at the lamp's height on every body shape, so no body hides
// it (on the longer and taller bodies it sat inside the nose), and tail lights glow red
async () => {
  const r = window.__rr,
    T = r.traffic,
    R = r.world.R,
    c = r.car,
    cam = r.camera;
  const was = r.qName || 'auto',
    wx = r.weather.mode,
    hour = r.sky.hour,
    saved = T.cars.slice(),
    home = { x: c.x, z: c.z, yaw: c.yaw };
  r.applyQuality('high');
  r.weather.setMode('clear');
  r.weather.snap();
  const out = { glow: [], tailRed: true, lamp: null };
  // the glows of one car of each body shape (yaw 0: forward is -z)
  const SH = [
    [0.9, 1],
    [1, 1],
    [1.08, 1],
    [1, 1.1],
    [1.04, 1.18],
  ];
  T.cars.length = 0;
  SH.forEach(([len, tall], i) =>
    T.cars.push({ x: i * 20, y: 0, z: 0, yaw: 0, len, tall, color: 0x1e3a6a, v: 0, pitch: 0, roll: 0 }),
  );
  T.draw(0, 0);
  SH.forEach(([len, tall], i) => {
    const j = i * 12;
    out.glow.push({ ahead: +(-T.lpos[j + 2] - 2.31 * len).toFixed(2), high: +(T.lpos[j + 1] - 0.8 * tall).toFixed(2) });
    if (!(T.lcol[j + 6] > 5 * T.lcol[j + 7])) out.tailRed = false;
  });
  // a dark blue car coming the other way, 9 m ahead, seen from behind the player's car at night: its lamp's brightest pixel
  let best = null,
    bl = 0;
  R.edges.forEach((e, i) => {
    if (!e || e.code < 3 || e.code > 5 || e.oneway || e.fl & 3) return;
    const p = R.pointAt(e, e.len / 2, 1);
    if (Math.hypot(p.x - c.x, p.z - c.z) > 600) return;
    if (e.len > bl) {
      bl = e.len;
      best = i;
    }
  });
  const e = R.edges[best],
    sd = R.sideAt(e, 0, 0, [0, 0, 0, 0]);
  const at = (s, side) => {
    const p = R.pointAt(e, s, 1),
      off = side > 0 ? sd[3] * 0.5 : -sd[1] * 0.5;
    return { x: p.x - p.dz * off, z: p.z + p.dx * off, yaw: Math.atan2(-p.dx, -p.dz) };
  };
  const me = at(10, 1),
    it = at(19, -1);
  c.place(me.x, me.z, me.yaw);
  r.sky.hour = 22;
  T.cars.length = 0;
  T.cars.push({
    x: it.x,
    z: it.z,
    y: T.sy(it.x, it.z),
    yaw: it.yaw + Math.PI,
    len: 1,
    tall: 1,
    color: 0x1e3a6a,
    v: 0,
    pitch: 0,
    roll: 0,
  });
  const car = T.cars[0],
    fx = -Math.sin(car.yaw),
    fz = -Math.cos(car.yaw),
    rx = Math.cos(car.yaw),
    rz = -Math.sin(car.yaw);
  for (let k = 0; k < 3; k++) {
    T.draw(c.x, c.z);
    r.render(0.5);
  }
  const gl = r.renderer.getContext(),
    W = gl.drawingBufferWidth,
    H = gl.drawingBufferHeight;
  const P = cam.position
    .clone()
    .set(car.x + fx * 2.3 + rx * 0.55, car.y + 0.8, car.z + fz * 2.3 + rz * 0.55)
    .project(cam);
  const px = Math.round(((P.x + 1) / 2) * W),
    py = Math.round(((P.y + 1) / 2) * H),
    buf = new Uint8Array(4 * 9 * 9);
  T.draw(c.x, c.z);
  r.render(1 / 60);
  gl.readPixels(px - 4, py - 4, 9, 9, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  let lum = -1;
  for (let i = 0; i < 81; i++) {
    const l = buf[4 * i] + buf[4 * i + 1] + buf[4 * i + 2];
    if (l > lum) {
      lum = l;
      out.lamp = [buf[4 * i], buf[4 * i + 1], buf[4 * i + 2]];
    }
  }
  // put everything back
  T.cars.length = 0;
  for (const s of saved) T.cars.push(s);
  c.place(home.x, home.z, home.yaw);
  r.sky.hour = hour;
  r.weather.setMode(wx);
  r.weather.snap();
  r.applyQuality(was);
  return out;
};
