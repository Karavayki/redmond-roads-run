// Play-test, part 3: weather and wet grip, memory use, streaming without stalls, a run starting, the map's houses, trees and signs, the graphics settings and key labels.
// tests/smoke.mjs runs the parts in order on one game page and gives each the shared helpers.
import fs from 'node:fs';
import path from 'node:path';

export default async (t) => {
  const { p, ev, check, shot, pageFn, counts } = t;
  // weather: each condition sets the sky, rain and haze it should; roads get wet in the rain and dry after it;
  // wet roads hold less; every surface still draws (a shader that fails to build is a page error)
  const wx = await p.evaluate(() => {
    const r = window.__rr,
      w = r.weather,
      c = r.car,
      R = r.world.R,
      out = { kinds: {} },
      was = w.mode;
    for (const k of Object.keys(r.WEATHER)) {
      w.setMode(k);
      w.snap();
      w.update(0.016, r.camera, r.sky, null, false);
      r.render(0.016);
      out.kinds[k] = {
        rain: +w.cur.rain.toFixed(2),
        drops: w.drops.visible,
        fog: +r.scene.fog.density.toFixed(5),
        cloud: +w.cur.cloud.toFixed(2),
        wet: +w.wet.toFixed(2),
      };
    }
    w.setMode('clear');
    w.snap();
    w.wet = 0;
    w.kind = 'rain';
    for (let i = 0; i < 60 * 30; i++) w.update(1 / 30, r.camera, null, null, true);
    out.wetAfter60 = +w.wet.toFixed(2);
    w.kind = 'clear';
    for (let i = 0; i < 300 * 10; i++) w.update(1 / 10, r.camera, null, null, true);
    out.wetAfterDry = +w.wet.toFixed(2);
    const n = R.nearest(-2500, 200, 3000, (e) => e.code >= 2 && e.code <= 4 && e.len > 250 && !(e.fl & 3)),
      a0 = c.assist;
    const lock = (wet) => {
      c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
      c.vx = -Math.sin(c.yaw) * 30;
      c.vz = -Math.cos(c.yaw) * 30;
      c.assist = 0;
      c.aids = 0;
      c.wet = wet;
      let pk = 0;
      for (let k = 0; k < 120; k++) {
        c.step(1 / 120, { throttle: 0, brake: 0, steer: 1, handbrake: 0, keys: false });
        pk = Math.max(pk, Math.abs(c.fwd * c.w));
      }
      return pk;
    };
    out.dry = +lock(0).toFixed(1);
    out.wetGrip = +lock(1).toFixed(1);
    c.wet = 0;
    c.assist = a0;
    c.aids = 1;
    c.steer = 0;
    w.setMode('storm');
    w.snap();
    w.flash = 1;
    w.snap();
    out.flashAfterSnap = r.WEATHER && w.flash;
    w.setMode(was);
    w.snap();
    return out;
  });
  const K6 = wx.kinds;
  check(
    Object.keys(K6).length === 7 &&
      K6.snow.wet > 0.5 &&
      !K6.snow.drops &&
      K6.snow.cloud > 0.9 &&
      !K6.clear.drops &&
      K6.rain.drops &&
      K6.storm.rain > K6.rain.rain &&
      K6.fog.fog > K6.clear.fog * 8 &&
      K6.cloudy.cloud > K6.clear.cloud + 0.4 &&
      K6.rain.wet > 0.5 &&
      K6.clear.wet === 0,
    'seven weathers: clear, cloudy, drizzle, rain, storm, wet snow and fog each set their sky, rain and haze',
    JSON.stringify(K6),
  );
  check(
    wx.wetAfter60 > 0.6 && wx.wetAfterDry === 0,
    'roads get wet in a minute of rain and dry out after it stops',
    `wet ${wx.wetAfter60} after a minute of rain, ${wx.wetAfterDry} five minutes after`,
  );
  check(wx.flashAfterSnap === 0, 'starting a run in a storm leaves no lightning flash from before', `flash ${wx.flashAfterSnap}`);
  check(wx.wetGrip < wx.dry * 0.92, 'a wet road holds less in a hard turn', `${wx.dry} m/s2 dry, ${wx.wetGrip} wet`);

  // road surfaces and sidewalks keep their many samples in flat number lists, not one small list per sample: memory
  // clean-up pauses grow with the number of objects the page holds (3 million small lists made 50 to 130 ms pauses)
  const mem = await ev(() => {
    const w = window.__rr.world;
    let ribs = 0,
      flat = 0,
      walks = 0,
      wflat = 0,
      objs = 0;
    for (const e of w.R.edges) {
      const rb = e._rib;
      if (!rb) continue;
      ribs++;
      if (['P', 'L', 'Rr', 'D', 'S'].every((k) => ArrayBuffer.isView(rb[k]))) flat++;
    }
    for (const V of (w.SW._v || new Map()).values()) {
      walks++;
      if (ArrayBuffer.isView(V)) wflat++;
    }
    const seen = new Set(),
      st = [w.D.roads, w.SW._v];
    while (st.length) {
      const o = st.pop();
      if (!o || typeof o !== 'object' || seen.has(o) || ArrayBuffer.isView(o)) continue;
      seen.add(o);
      objs++;
      for (const v of o instanceof Map ? o.values() : Array.isArray(o) ? o : Object.values(o))
        if (v && typeof v === 'object') st.push(v);
    }
    return { ribs, flat, walks, wflat, objs };
  });
  check(
    mem.ribs > 30000 && mem.flat === mem.ribs && mem.walks > 10000 && mem.wflat === mem.walks && mem.objs < 300000,
    'road surfaces and sidewalks keep their samples in flat number lists (few objects for memory clean-up)',
    JSON.stringify(mem),
  );

  // streaming without stalls: a 4 km drive at 70 mph through town and woods, one simulated frame at a time, with the
  // usual per-frame budget; no frame's map work may stall the game, nothing may be left half built, and no shader may
  // be compiled mid-drive (every one is prepared before the run starts)
  const st = await p.evaluate(() => {
    const r = window.__rr,
      w = r.world,
      R = w.R,
      cam = r.camera.position;
    const route = [];
    let n = R.nearest(-3000, -600, 3000, (e) => e.code >= 2 && e.code <= 4 && e.len > 300 && !(e.fl & 2));
    let x = n.px,
      z = n.pz,
      dx = n.dirx,
      dz = n.dirz;
    for (let k = 0; k < 4000 / 0.5; k++) {
      const m = R.nearest(x + dx * 0.5, z + dz * 0.5, 40, (e) => e.code <= 6 && !(e.fl & 2));
      if (m) {
        const d = m.dirx * dx + m.dirz * dz >= 0 ? 1 : -1;
        dx = m.dirx * d;
        dz = m.dirz * d;
        x = m.px + dx * 0.5;
        z = m.pz + dz * 0.5;
      } else {
        x += dx * 0.5;
        z += dz * 0.5;
      }
      route.push(x, z);
    }
    w.stats = {}; // only the drive's own steps (the start of a run builds the first blocks with a larger budget)
    const progs0 = r.renderer.info.programs.length,
      times = [];
    let frames = 0;
    for (let i = 0; i < route.length; i += 1) {
      // 0.5 m a step = 60 frames a second at 30 m/s
      const t = performance.now();
      w.update(route[2 * i] || x, route[2 * i + 1] || z, 3);
      times.push(performance.now() - t);
      frames++;
      if (i % 240 === 0) {
        cam.set(route[2 * i] || x, w.T.H(route[2 * i] || x, route[2 * i + 1] || z) + 3, route[2 * i + 1] || z);
        r.renderer.render(r.scene, r.camera);
      }
      if (2 * i >= route.length) break;
    }
    let settle = 0;
    while (w.busy && settle < 4000) {
      w.update(x, z, 3);
      settle++;
    }
    times.sort((a, b) => a - b);
    return {
      frames,
      p99: +times[Math.floor(times.length * 0.99)].toFixed(1),
      max: +times[times.length - 1].toFixed(1),
      over50: times.filter((v) => v > 50).length,
      settle,
      busy: w.busy,
      newPrograms: r.renderer.info.programs.length - progs0,
      newNames: r.renderer.info.programs.slice(progs0).map((q) => q.name + ' ' + q.cacheKey.slice(-50).replace(/\s+/g, ' ')),
      stats: Object.fromEntries(Object.entries(w.stats || {}).map(([k, v]) => [k, +v[2].toFixed(0)])),
    };
  });
  check(
    st.p99 < 8 && st.over50 <= 1 && !st.busy && st.newPrograms === 0,
    'a long drive builds the map in small steps: no long stall, nothing left half built, no shader built mid-drive',
    `${st.frames} frames, 99% under ${st.p99} ms, longest ${st.max} ms, ${st.over50} over 50 ms (this machine draws in software and runs about 4 times slower than a laptop), ${st.newPrograms} shaders built mid-drive${st.newNames.length ? ' ' + JSON.stringify(st.newNames) : ''}; slowest steps ${JSON.stringify(st.stats)}`,
  );

  check(
    counts.hmin > 0 && counts.hmax < 260 && counts.hmax - counts.hmin > 40,
    'lidar terrain decoded with real relief',
    `${counts.hmin.toFixed(1)}..${counts.hmax.toFixed(1)} m`,
  );
  check(await p.isVisible('#menu'), 'main menu shows');
  await shot('01-menu');

  // a run starts
  await ev(async () => {
    await window.__rr.startRun('rush');
  });
  // (in this rush run)
  // the map: up to a fifth of the screen each way, tilted, turning with the car, sharp close up, quick to draw
  // tall foundations on steep ground carry lower floors with whole windows on the downhill side, clear of the ground
  const LOWC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'lowerfloors.js'), 'utf8');
  const lf = await p.evaluate(`(${pageFn(LOWC)})()`);
  const lfSh = await p.evaluate(() => {
    const r = window.__rr,
      gl = r.renderer.getContext(),
      progs = r.renderer.info.programs || [];
    return progs.some((pr) => {
      const sh = gl.getAttachedShaders(pr.program) || [];
      return sh.some((x) => /gCell/.test(gl.getShaderSource(x) || ''));
    });
  });
  check(
    lf.housesWithLowerFloors > 2000 && lf.belowWallOrGroundOverSill === 0 && lfSh,
    'houses on steep ground have lower floors on the downhill side, every window 40 cm clear of the ground along its width',
    JSON.stringify({ ...lf, shader: lfSh }),
  );
  // the place name under the street name is the place the car is in, at once after a jump, and blank where none is named
  const hd = await ev(() => {
    const r = window.__rr,
      g = r.game,
      W = r.world,
      out = [],
      keep = [g.time, r.car.x, r.car.z, r.car.yaw];
    let none = null; // the run clock and the car are put back after
    for (let k = 0; k < 400 && !none; k++) {
      const x = -6000 + ((k * 7919) % 12000),
        z = -5800 + ((k * 104729) % 11600);
      const n = W.R.nearest(x, z, 60, (e) => e.code <= 6);
      if (n && !g.hoodAt(n.px, n.pz)) none = n;
    }
    for (const [x, z] of [[3611 - 0.84, -779], none ? [none.px, none.pz] : null, [-2500, 200]].filter(Boolean)) {
      const n = W.R.nearest(x, z, 200, (e) => e.code <= 6);
      r.car.place(n.px, n.pz, 0);
      g.time = Math.max(g.time, 60);
      r.sim(0.1, {});
      out.push([document.querySelector('#hood').textContent, g.hoodAt(n.px, n.pz) || '', r.state]);
    } // (time on the run's clock, so it never ends mid-check)
    g.time = keep[0];
    r.car.place(keep[1], keep[2], keep[3]);
    r.sim(0.001, {});
    g.time = keep[0];
    return { out, foundUnnamed: !!none };
  });
  check(
    hd.out.every(([a, b]) => a === b),
    'the place name is the place the car is in, at once after a jump, and blank where no place is named',
    JSON.stringify(hd),
  );
  // needle trees full enough: the share of each conifer's crown outline that is foliage, and a small triangle cost
  const TFC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'treefill.js'), 'utf8');
  const tf = await p.evaluate(`(${pageFn(TFC)})()`);
  check(
    tf.fill &&
      tf.fill.fir >= 0.78 &&
      tf.fill.cedar >= 0.72 &&
      tf.fill.hemlock >= 0.69 &&
      tf.fill.spruce >= 0.87 &&
      tf.fill.pine >= 0.9 &&
      Object.values(tf.tris).every(([a, b]) => a <= 3400 && b <= 700),
    'needle trees are full, not thin or burned-looking, for few triangles',
    JSON.stringify(tf),
  );
  // slush on the road is broken up (no painted-looking lines) and the door is drawn only right at the door
  const rsh = await ev(() => {
    const r = window.__rr,
      gl = r.renderer.getContext();
    let slush = false,
      door = false;
    for (const pr of r.renderer.info.programs || [])
      for (const x of gl.getAttachedShaders(pr.program) || []) {
        const t = gl.getShaderSource(x) || '';
        if (/clump/.test(t) && /uSlushR/.test(t)) slush = true;
        if (/step\(abs\(du\), hw \+ fr/.test(t)) door = true;
      }
    return { slush, door };
  });
  check(rsh.slush, 'slush on the road is broken and uneven, never a clean painted-looking line', JSON.stringify(rsh));
  // every house has a roof (pitched, hipped, or a low edge round a flat top where the footprint allows no clean rim)
  const RFC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'roofchecks.js'), 'utf8');
  const rfc = await p.evaluate(`(${pageFn(RFC)})()`);
  check(
    rfc.houses > 30000 && rfc.flat < rfc.houses * 0.005 && rfc.flatNoEdge === 0,
    'every house has a roof: pitched or hipped, or a low edge round a flat top',
    JSON.stringify(rfc),
  );
  check(
    rfc.tallHouses === 0 && rfc.fixedH > 500,
    'no house stands taller than about four storeys (heights no house has are not used)',
    JSON.stringify({ tall: rfc.tallHouses, fixed: rfc.fixedH }),
  );
  // business signs from the map's places: never on a house, never two overlapping on a wall, never across a door or past
  // the roof edge; and the ones within reach are drawn
  const SGC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'signchecks.js'), 'utf8');
  const sgc = await p.evaluate(`(${pageFn(SGC)})()`);
  check(
    sgc.total > 300 &&
      sgc.byCity.Redmond > 150 &&
      sgc.byCity.Bellevue > 50 &&
      sgc.onHouse === 0 &&
      sgc.overlap === 0 &&
      sgc.overDoor === 0 &&
      sgc.overRoof === 0 &&
      sgc.tooSmall === 0 &&
      sgc.oldDoor === 0 &&
      sgc.doorOverlap === 0,
    'business signs on shops and offices, never on a house, overlapping, across a door or past the roof; every signed shop with glass doors, none overlapping',
    JSON.stringify(sgc),
  );
  // doors on the street-facing wall of houses, flats, shops, offices and civic buildings: clear of corners and windows,
  // at a floor's level, steps where the floor stands above the ground
  const DRC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'doorchecks.js'), 'utf8');
  const dc = await p.evaluate(`(${pageFn(DRC)})()`);
  check(
    dc.houses > 30000 &&
      (dc.byKind[1] || 0) > 500 &&
      (dc.byKind[2] || 0) > 1000 &&
      dc.cornerClash === 0 &&
      dc.windowClash === 0 &&
      dc.tooHigh === 0 &&
      dc.steps > 20000 &&
      dc.lower > 300 &&
      dc.faceAway < dc.houses * 0.01 &&
      dc.shopHighDoor === 0 &&
      dc.shopNoDoor < dc.shops * 0.1 &&
      rsh.door,
    'front doors on the street side of houses, flats, shops and offices, clear of corners and windows, with steps up to raised floors; a shop entrance at the ground in front',
    JSON.stringify(dc),
  );
  // shops on a slope: the shopfront down at the ground bay by bay, the window rows above level along the whole wall
  const SRC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'shoprows.js'), 'utf8');
  const src = await p.evaluate(`(${pageFn(SRC)})()`);
  check(
    src.slopeWalls > 1000 &&
      src.mismatch <= src.slopeWalls * 0.001 &&
      src.rowsAbove > src.slopeWalls * 0.5 &&
      src.stretchMin >= 0.75 &&
      src.stretchMax <= 1.6,
    'shops on a slope: shopfront at the ground, window rows above level along the whole wall and filling it to the roof',
    JSON.stringify(src),
  );
  // rain and wet snow: much less grip, longer stops, spin-outs from hard braking (ours and traffic), and no stuck cars
  const WETC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'wetgrip.js'), 'utf8');
  const wg = await p.evaluate(`(${pageFn(WETC)})()`);
  check(
    wg.stop.rain > wg.stop.dry * 1.4 &&
      wg.stop.snow > wg.stop.rain * 1.4 &&
      wg.stop.snowNoAids > wg.stop.snow &&
      wg.corner.rain < wg.corner.dry * 0.75 &&
      wg.corner.snow < wg.corner.rain * 0.75 &&
      wg.corner.snowNoAids < wg.corner.dryNoAids * 0.5,
    'rain and wet snow: longer stops and less cornering grip, with the aids on and off',
    JSON.stringify({ stop: wg.stop, corner: wg.corner }),
  );
  check(
    wg.spins.dry === 0 &&
      wg.spins.rain > 0.02 &&
      wg.spins.snow > wg.spins.rain * 2 &&
      wg.catch.caught >= 18 &&
      wg.full.turned === 10 &&
      wg.full.stopped === 10 &&
      wg.full.drove === 10 &&
      wg.full.helpStepsDuringSpin === 0,
    'hard braking spins the car out: never dry, now and then in rain, often in snow; caught when steered against, otherwise it spins to a stop and drives on, and the steering help never undoes it',
    JSON.stringify({ spins: wg.spins, catch: wg.catch, full: wg.full }),
  );
  check(
    wg.trafficSpin.spun && wg.trafficSpin.backInLane && wg.snowRun.stuckCarSteps === 0 && wg.snowRun.mostLooseAtOnce <= 8,
    'traffic spins when it must brake hard in snow, turns back into its lane, and a long run in snow leaves no car stuck',
    JSON.stringify({ trafficSpin: wg.trafficSpin, snowRun: wg.snowRun }),
  );
  // changing the graphics level never rebuilds the screen buffer when its size stays the same (drawing in software that
  // alone took many seconds)
  const qs = await ev(() => {
    const r = window.__rr,
      out = [];
    for (const lv of ['med', 'low', 'high', 'auto']) {
      const t = performance.now();
      r.applyQuality(lv);
      out.push(+(performance.now() - t).toFixed(1));
    }
    return out;
  });
  check(
    Math.max(...qs) < 60,
    'changing the graphics level takes no time in itself (the screen buffer is not rebuilt)',
    `${qs.join(', ')} ms`,
  );
  // every key but the arrows on screen with its state; each key changes its own label and cycles back
  const KEYC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'keychecks.js'), 'utf8');
  const kc = await p.evaluate(`(${pageFn(KEYC)})()`);
  check(
    kc.panels &&
      kc.wasd &&
      [
        'Space',
        'ShiftLeft',
        'KeyH',
        'KeyR',
        'KeyC',
        'KeyZ',
        'KeyT',
        'KeyE',
        'KeyL',
        'KeyM',
        'KeyG',
        'KeyV',
        'KeyU',
        'KeyX',
        'KeyI',
        'KeyP',
      ].every((k) => kc.listed.includes(k)),
    "every key but the arrows is shown on screen with a word beside it (W A S D as the arrows' stand-ins)",
    JSON.stringify({ listed: kc.listed, wasd: kc.wasd }),
  );
  check(
    Object.values(kc.changed).every(([a, b]) => a && b && a !== b) && Object.values(kc.back).every(Boolean),
    'each key with a state changes its label when pressed, and cycles back to where it started',
    JSON.stringify({ changed: kc.changed, back: kc.back }),
  );
  // (software drawing only: the first frames after going up a level stall while it builds the new level's pictures; the
  // same build measured 9 to 12 s on one machine and 26 s on the online one, so the bar is 35 s: it guards against the
  // minute-long stalls there were before)
  check(
    kc.graphicsWorstMs < 35000,
    'a full turn of the graphics levels mid-drive holds the game under 35 s in software drawing (the worst level change is measured)',
    `longest frame ${kc.graphicsWorstMs} ms`,
  );
  const MAPC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'mapchecks.js'), 'utf8');
  const mp = await p.evaluate(`(${pageFn(MAPC)})()`);
  check(
    mp.size[0] <= Math.max(200, mp.size[2] * 0.2) + 1 && mp.size[1] <= Math.max(130, mp.size[3] * 0.2) + 1 && mp.size[0] >= 200,
    'the map is larger, and no more than a fifth of the screen each way',
    `${mp.size[0]} x ${mp.size[1]} px on ${mp.size[2]} x ${mp.size[3]}`,
  );
  check(
    mp.tiles >= 4 && mp.stepMax < 10,
    'the close view gets sharp tiles, each built in short steps',
    `${mp.tiles} tiles, longest step ${mp.stepMax} ms, the one longest of all ${mp.stepWorst} ms (this machine runs about 4 times slower than a laptop)`,
  );
  check(
    Math.max(...mp.ms) < 2.5,
    'drawing the map takes little time, at every zoom, day and night',
    `${mp.ms.join(', ')} ms (close by day, close by night, wide by day, wide by night, whole city)`,
  );
  check(
    mp.heading < 0.03 && mp.restart < 0.001 && mp.arrow === 0,
    'the map turns with the car, so the car always points up: in bends, sliding, reversing and after a restart',
    JSON.stringify({ heading: mp.heading, restart: mp.restart, arrow: mp.arrow }),
  );
  check(
    mp.marks === mp.want && mp.want > 0 && mp.badPin === 0 && mp.overlap === 0,
    'every place to go has a beacon on the map or a pointer on its frame, and pointers never sit on top of each other',
    JSON.stringify({ marks: mp.marks, want: mp.want, badPin: mp.badPin, overlap: mp.overlap }),
  );
  check(
    mp.names[0] + mp.names[1] > 0 && mp.names[2] >= 2 && mp.zooms.join() === '0,1,2,0',
    'street and neighbourhood names show, and Z steps through close, wide and the whole city',
    JSON.stringify({ names: mp.names, zooms: mp.zooms }),
  );

  // the 3D picture at no more than 1080p (stretched to a larger window), and the graphics chip on the pause screen
  await p.setViewportSize({ width: 2560, height: 1440 });
  await p.waitForTimeout(300);
  const rs = await ev(() => {
    const r = window.__rr,
      c = r.renderer.domElement;
    r.applyQuality('high');
    return { px: c.width * c.height, css: [innerWidth, innerHeight], res: r.resName, soft: r.probe.soft };
  });
  await p.setViewportSize({ width: 960, height: 540 });
  await p.waitForTimeout(300);
  {
    const cap = rs.soft ? 480 * 270 : 1920 * 1080;
    check(
      rs.res === 'auto' && rs.px <= cap * 1.01 && rs.px > cap * 0.9,
      'in a 1440p window the 3D picture is drawn at 1080p (480 by 270 when drawing in software)',
      `${rs.px} pixels in a ${rs.css.join(' x ')} window${rs.soft ? ', software drawing' : ''}`,
    );
  }
  const gp = await ev(() => {
    const r = window.__rr;
    r.applyQuality('auto');
    document.querySelector('#gpu').textContent = '';
    r.showGpu();
    return { t: document.querySelector('#gpu').textContent, soft: r.softGL, name: r.glName };
  }); // what the pause screen shows
  check(
    gp.t.includes('Drawing with:') && gp.t.includes(gp.name) && (!gp.soft || gp.t.includes('graphics acceleration')),
    'the pause screen names the graphics chip, with a hint when the browser draws without one',
    gp.t.slice(0, 160),
  );
};
