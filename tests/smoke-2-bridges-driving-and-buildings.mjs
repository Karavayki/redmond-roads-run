// Play-test, part 2: bridges, water, the steering help, suspension and tyres, driving aids, car-to-car contacts, buildings, off-road speed, top speed, the detailed car.
// tests/smoke.mjs runs the parts in order on one game page and gives each the shared helpers.
import fs from 'node:fs';
import path from 'node:path';

export default async (t) => {
  const { p, ev, check, pageFn } = t;
  // bridges: decks never under the ground; a car can drive over every drivable bridge of 25 m or more and
  // under every bridge that crosses a road, without dropping through the deck or being lifted onto it
  const BC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'bridgechecks.js'), 'utf8');
  const bc = await p.evaluate(`(${pageFn(BC)})({})`);
  check(
    bc.buried.pieces === 0 && bc.buried.samples > 500,
    'no bridge deck lies under the ground',
    `${bc.buried.samples} deck samples; ${bc.buried.pieces} pieces under the ground${bc.buried.list.length ? ' ' + JSON.stringify(bc.buried.list.slice(0, 2)) : ''}`,
  );
  check(
    bc.over.bridges >= 40 && bc.over.dropped === 0,
    'a car drives over every drivable bridge without dropping through it',
    `${bc.over.bridges} bridges, ${bc.over.dropped} drops${bc.over.list.length ? ' ' + JSON.stringify(bc.over.list.slice(0, 2)) : ''}`,
  );
  check(
    bc.under.crossings >= 20 && bc.under.lifted === 0,
    'a car on a road under a bridge stays on that road',
    `${bc.under.crossings} crossings, ${bc.under.lifted} lifted onto the deck${bc.under.list.length ? ' ' + JSON.stringify(bc.under.list.slice(0, 2)) : ''}`,
  );
  // water: lakes are drawn whole at any distance; rivers and creeks are water surfaces with the ground below them
  const wq = await ev(() => {
    const W = window.__rr.world,
      R = W.R,
      T = W.T,
      D = W.D.water;
    const lake = D.filter((w) => w.kind === 2).sort(
      (a, b) => (b.bb[2] - b.bb[0]) * (b.bb[3] - b.bb[1]) - (a.bb[2] - a.bb[0]) * (a.bb[3] - a.bb[1]),
    )[0];
    const flow = D.filter((w) => w.kind === 3);
    let n = 0,
      under = 0;
    for (const w of flow) {
      if (n >= 400) break;
      const e = w.ext;
      for (let v = 0; v < e.length && n < 400; v += 14) {
        const j = (v + Math.floor(e.length / 2)) % e.length,
          x = e[v] * 0.5 + e[j] * 0.5,
          z = e[v + 1] * 0.5 + e[j + 1] * 0.5; // between two outline points
        if (W.water.at(x, z) !== w || R.nearest(x, z, 14)) continue;
        let best = 0,
          bd = Infinity;
        for (let q = 0; q < e.length; q += 2) {
          const d = (e[q] - x) ** 2 + (e[q + 1] - z) ** 2;
          if (d < bd) {
            bd = d;
            best = q / 2;
          }
        }
        n++;
        if (T.H(x, z) < w.levels[best] - 0.05) under++;
      }
    }
    return { lakeWhole: W.bigWater.includes(lake) && !!W.bigWaterMesh, flows: flow.length, n, under };
  });
  check(wq.lakeWhole, 'Lake Sammamish is drawn whole, whatever part of the map the car is in');
  check(
    wq.flows > 300 && wq.n > 100 && wq.under / wq.n > 0.85,
    'rivers and creeks are drawn as water, with the ground below the surface (they pass under paths and drives)',
    `${wq.flows} rivers and creeks; ground below the water at ${wq.under} of ${wq.n} points`,
  );

  // the weather changes at random; every drive below is on a dry road in clear weather (the weather check sets its own)
  await p.evaluate(() => {
    const w = window.__rr.weather;
    if (w) {
      w.setMode('clear');
      w.snap();
      w.wet = 0;
      window.__rr.car.wet = 0;
    }
  });
  // steering help: lane keeping with no key pressed, recovery from off-line starts, progressive keys
  const AC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'assistchecks.js'), 'utf8');
  const ac = await p.evaluate(`(${pageFn(AC)})({})`);
  const town = ac.keep.filter((k) => k[1] < 60),
    fast = ac.keep.filter((k) => k[1] >= 60);
  const badTown = town.filter((k) => k[3] !== 'kept' || k[2] > 1.8 || k[4] > 3);
  check(
    town.length >= 18 && badTown.length === 0,
    'with no key pressed the car keeps its lane on curvy real roads at 25 and 45 mph',
    `${town.length} drives; worst ${Math.max(...town.map((k) => k[2]))} m off the lane centre${badTown.length ? '; ' + JSON.stringify(badTown) : ''}`,
  );
  check(
    fast.filter((k) => k[3] === 'kept').length >= fast.length - 1,
    'at 70 mph it slows for bends and stays on the road',
    `${fast.filter((k) => k[3] === 'kept').length} of ${fast.length} roads${fast.some((k) => k[3] !== 'kept') ? '; ' + JSON.stringify(fast.filter((k) => k[3] !== 'kept')) : ''}`,
  );
  check(
    ac.keep.filter((k) => k[1] === 25).every((k) => k[5] < 0.5),
    'at town speed no seam in the road throws the car into the air',
    `longest flight ${Math.max(...ac.keep.filter((k) => k[1] === 25).map((k) => k[5]))} s`,
  );
  check(
    ac.settle.length === 6 && ac.settle.every((x) => x[4] === 'kept' && Math.abs(x[2]) < 0.5 && x[3] <= 1),
    'started 1 to 3 m off centre and up to 30 degrees off line, it settles into the lane',
    JSON.stringify(ac.settle),
  );
  check(
    ac.taps && !ac.taps.left && ac.taps.weave <= 3 && ac.held && ac.held.secondsToLeave !== null && ac.held.secondsToLeave <= 2,
    'a held key still steers off the road, and taps do not set off a weave',
    `held key leaves the road in ${ac.held && ac.held.secondsToLeave} s; taps weave ${ac.taps && ac.taps.weave}`,
  );
  const K = ac.keys;
  check(
    K && K.tap < K.taps && K.taps < K.held && K.pressDeep > K.pressStraight * 1.5 && K.turn90.done && K.turn90.metres < 25,
    'steering keys are progressive: a tap turns a little, taps more, a held key most, a press in a deep turn more; a 90 degree turn works at 25 mph',
    K
      ? `turned ${K.tap} / ${K.taps} / ${K.held} rad; press ${K.pressStraight} vs ${K.pressDeep}; 90 degrees in ${K.turn90.metres} m`
      : 'no result',
  );

  // suspension and tyres: weight moves under braking, throttle and cornering, the body dives, squats and leans on its
  // springs, a gentle turn gets all it asks, past the grip the car turns less (never more), and the tyres stay on the road
  const su = await p.evaluate(async () => {
    const r = window.__rr,
      R = r.world.R,
      c = r.car,
      maxCars = r.traffic.max,
      was = c.assist;
    r.traffic.max = 0;
    r.traffic.clear();
    const n = R.nearest(-2500, 200, 3000, (e) => e.code >= 2 && e.code <= 4 && e.len > 250 && !(e.fl & 3));
    const go = (v) => {
      c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
      c.vx = -Math.sin(c.yaw) * v;
      c.vz = -Math.cos(c.yaw) * v;
      c.assist = 0;
    };
    let sink = 0;
    const step = (secs, inp) => {
      const o = [];
      for (let k = 0; k < secs * 120; k++) {
        c.step(1 / 120, Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: 0, keys: false }, inp));
        c.pose(1 / 120);
        if (c.grounded) sink = Math.max(sink, r.world.surfaceY(c.x, c.z, c.y + 1) - c.y);
        o.push(Math.abs(c.fwd * c.w));
      }
      return o;
    };
    go(25);
    step(0.3, { brake: 1 });
    const brake = { front: c.load[0] + c.load[1], pitch: c.bodyPitch };
    go(5);
    step(0.4, { throttle: 1 });
    const accel = { rear: c.load[2] + c.load[3], pitch: c.bodyPitch };
    go(20);
    const g = step(0.6, { steer: 0.15 });
    const gentle = { ay: g[g.length - 1], outside: c.load[1] + c.load[3], roll: c.bodyRoll, use: Math.max(...c.use) };
    go(32);
    const h = step(1.2, { steer: 1 });
    const hard = { peak: Math.max(...h), end: h[h.length - 1], use: c.use[0], lim: 2.6 * c.spec.grip * 1.05 * 1.25 };
    c.assist = was;
    r.traffic.max = maxCars;
    c.steer = 0;
    return { brake, accel, gentle, hard, sink };
  });
  check(
    su.brake.front > 0.6 && su.brake.pitch < -0.02 && su.accel.rear > 0.6 && su.accel.pitch > 0.02,
    'braking moves weight onto the front tyres and the nose dives; accelerating squats onto the rear',
    `front ${su.brake.front.toFixed(2)}, pitch ${su.brake.pitch.toFixed(3)}; rear ${su.accel.rear.toFixed(2)}, pitch ${su.accel.pitch.toFixed(3)}`,
  );
  check(
    su.gentle.outside > 0.6 && su.gentle.roll < -0.02 && su.gentle.use < 1 && su.gentle.ay > 8,
    'a gentle bend loads the outside tyres, the body leans onto them, and the car turns as much as asked',
    `outside ${su.gentle.outside.toFixed(2)}, lean ${su.gentle.roll.toFixed(3)} rad, ${su.gentle.ay.toFixed(1)} m/s2 at ${su.gentle.use.toFixed(2)} of the grip`,
  );
  check(
    su.hard.use > 1 && su.hard.end < su.hard.peak && su.hard.peak <= su.hard.lim,
    'full lock at 70 mph is past the grip: the tyres slide, and the car turns less, never more',
    `peak ${su.hard.peak.toFixed(1)}, then ${su.hard.end.toFixed(1)} m/s2`,
  );
  check(su.sink < 0.05, 'through all of that the tyres never sink into the road', `${su.sink.toFixed(3)} m at worst`);

  // driving aids, each against the same drive with the aids off
  const AIDS = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'aidschecks.js'), 'utf8');
  const ai = await p.evaluate(`(${pageFn(AIDS)})()`);
  check(
    ai.abs1.abs > 0 && ai.abs1.turned > ai.abs0.turned * 1.1,
    'anti-lock brakes: braking hard while steering, the car still turns',
    `turned ${ai.abs1.turned} rad with, ${ai.abs0.turned} without`,
  );
  check(
    ai.esc1.esc > 0 && ai.esc1.slip < ai.esc0.slip * 0.5,
    'stability control: at full lock the tail does not swing out',
    `slide ${ai.esc1.slip} m/s with, ${ai.esc0.slip} without`,
  );
  check(
    ai.tc1 && ai.tc1.tc > 0 && ai.tc1.spin === 0 && ai.tc0.spin > 0,
    'traction control: a nitro launch on grass does not spin the tyres',
    ai.tc1 ? `spin ${ai.tc1.spin} with, ${ai.tc0.spin} without` : 'no grass found',
  );
  check(
    Math.abs(ai.air1.pitch) < 0.05 && Math.abs(ai.air1.roll) < 0.05 && ai.air0.pitch < 0.1,
    'in the air the aids level the car; without them the nose drops',
    JSON.stringify([ai.air1, ai.air0]),
  );
  check(
    ai.stuck1.back && ai.stuck1.onRoad && ai.stuck1.moved > 5 && !ai.stuck0.back,
    'a car pinned with the throttle down goes back to a recent spot on the road',
    JSON.stringify([ai.stuck1, ai.stuck0]),
  );

  // car-to-car contacts: oriented boxes pushed fully apart on every physics step
  // buildings, map-wide, as drawn: clear of the ground near the car (raised on plain foundations), every one roofed with
  // its roof facing up, walls ending on whole storeys, and next-door houses in different colours
  const BLD = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'buildingchecks.js'), 'utf8');
  const bl = await p.evaluate(`(${pageFn(BLD)})()`);
  check(
    bl.n > 40000 && bl.floorUnder === 0 && bl.windowsUnder === 0 && bl.roofUnder === 0,
    'no building has the ground as drawn above its floor, over a window row or over its roof',
    JSON.stringify({ n: bl.n, f: bl.floorUnder, w: bl.windowsUnder, r: bl.roofUnder, worst: bl.worstUnder, ex: bl.ex.floor }),
  );
  check(
    bl.flat > 3000 && !bl.flatOver && !bl.tooTall,
    'foundations are only as tall as the lot needs (a flat lot shows at most half a metre)',
    JSON.stringify({ flat: bl.flat, over: bl.flatOver || 0, tall: bl.tooTall || 0, bins: bl.fndBins, ex: bl.ex.tall }),
  );
  const wallProps = await ev(() => {
    const w = window.__rr.world,
      P = w.props;
    let n = 0;
    for (let i = 0; i < P.n; i++) if (w.B.collide(P.p[3 * i], P.p[3 * i + 1], 0.35 + 0.95, null)) n++;
    return { against: n, moved: P.offWalls || 0 };
  });
  check(
    wallProps.against === 0,
    'every street lamp, sign and hydrant stands at least a metre clear of a wall',
    JSON.stringify(wallProps),
  );
  check(
    bl.noRoof === 0 && !bl.roofFacesDown,
    'every building has a roof, and every roof face faces up',
    JSON.stringify({ none: bl.noRoof, down: bl.roofFacesDown || 0, ex: bl.ex.roof }),
  );
  check(
    !bl.roofGap && !bl.openEaves,
    'every roof sits on its walls: no gap under it, and pitched roofs closed under the eaves',
    JSON.stringify({ gap: bl.roofGap || 0, open: bl.openEaves || 0, ex: [bl.ex.gap, bl.ex.eaves] }),
  );
  check(
    bl.windowed > 30000 && bl.cutRow === 0,
    'walls end on whole storeys: no window row cut short at the top',
    JSON.stringify({ windowed: bl.windowed, cut: bl.cutRow, ex: bl.ex.cut }),
  );
  check(
    bl.housePairs > 1000 && bl.sameColour < bl.housePairs * 0.01,
    'next-door houses differ in colour',
    JSON.stringify({ pairs: bl.housePairs, same: bl.sameColour }),
  );
  check(
    bl.maxSat > 0 && bl.maxSat <= 0.17,
    'house colours stay subdued (no wall stronger than a soft tint)',
    JSON.stringify({ maxSat: bl.maxSat }),
  );
  // the wall shader builds (a slip in it hides every building) and the car presses the grass flat where it stands
  const wsh = await ev(() => {
    const r = window.__rr;
    r.render(0.05);
    const gl = r.renderer.getContext(),
      m = r.world.mats.building,
      pr = r.renderer.properties.get(m),
      gp = r.renderer.properties.get(r.grass.mesh.material);
    const src = pr.currentProgram
      ? gl
          .getAttachedShaders(pr.currentProgram.program)
          .map((x) => gl.getShaderSource(x))
          .join('')
      : '';
    return {
      grey: /aband\(v, -40\.0/.test(src),
      built: !!(pr.currentProgram && gl.getProgramParameter(pr.currentProgram.program, gl.LINK_STATUS)),
      carX: gp.uniforms && gp.uniforms.uCarX ? Math.abs(gp.uniforms.uCarX.value - r.car.x) < 1 : null,
    };
  });
  check(
    wsh.built && wsh.carX !== false && !wsh.grey,
    "the building wall shader builds (foundations in the walls' own colour), and the grass knows where the car stands",
    JSON.stringify(wsh),
  );
  const TAIL = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'tailcheck.js'), 'utf8');
  const tl = await p.evaluate(`(${pageFn(TAIL)})()`);
  check(
    Object.values(tl).length === 5 && Object.values(tl).every(([s, n]) => s >= 18 && n === 24),
    'from the chase camera the lower half of each rear tyre shows below the tail on every car',
    JSON.stringify(tl),
  );
  // "glass walls": long off-road drives on Low and High; whatever stops the car is drawn right there
  const ORW = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'offroadwalls.js'), 'utf8');
  for (const q of ['low', 'high']) {
    await p.evaluate((qq) => window.__rr.applyQuality(qq), q);
    const ow = await p.evaluate(`(${pageFn(ORW)})()`);
    check(
      ow.routes >= 30 && ow.hits > 100 && ow.ghostCount === 0,
      `off the road on ${q}, nothing stops the car where nothing is drawn`,
      JSON.stringify(ow),
    );
  }
  await p.evaluate(() => window.__rr.applyQuality('auto'));
  // off the road: 30 mph at most on grass, about 10 s from 15 to 30, a smooth slowdown from 60 to 25 when coasting off
  // the road, nitro and slopes held to 30, and a moment on the verge costing little
  const ORS = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'offroadspeed.js'), 'utf8');
  const os2 = await p.evaluate(`(${pageFn(ORS)})()`);
  check(
    os2.t15to30.every((t) => t > 7 && t < 13) &&
      os2.topHeld <= 30.05 &&
      os2.topHeld > 29.4 &&
      os2.topNitro <= 30.05 &&
      os2.throttleFrom60 <= 30.05 &&
      os2.throttleFrom60 > 28,
    'on grass the car tops out at 30 mph (nitro too), taking about 10 s from 15 to 30',
    JSON.stringify(os2),
  );
  check(
    os2.t60to25 > 3.5 &&
      os2.t60to25 < 7.5 &&
      os2.maxDecelG < 0.7 &&
      os2.maxStepChange < 0.5 &&
      os2.coastAfter4s < 24 &&
      os2.coastAfter4s > 5,
    'coasting off the road at 60 mph slows smoothly to 25 in a few seconds, then more gently',
    JSON.stringify(os2),
  );
  check(
    os2.brushLoss < 2 && os2.realRoutes >= 20 && os2.realWorstMph <= 30.3 && os2.road0to60 < 4,
    'a moment on the verge costs under 2 mph; on real grass, downhill or with nitro, never over 30',
    JSON.stringify(os2),
  );
  const COL = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'collisionchecks.js'), 'utf8');
  const co = await p.evaluate(`(${pageFn(COL)})()`);
  check(
    co.worst <= 0.05 && co.cases.every((x) => x.hit > 0 || x.mph <= 10),
    'head-on, rear-end, side and glancing hits from 10 to 90 mph: the cars never overlap by more than 5 cm',
    `worst ${(co.worst * 100).toFixed(1)} cm; ${
      co.cases
        .filter((x) => x.depth > 0.05)
        .map((x) => x.k + ' ' + x.mph)
        .join(', ') || 'none over'
    }`,
  );
  check(co.launch.length === 0, 'no hit launches either car', JSON.stringify(co.launch.slice(0, 3)));
  check(co.spin.player > 0.1 && co.spin.other > 0.3, 'an off-centre side hit spins both cars', JSON.stringify(co.spin));
  check(
    co.push.depth <= 0.05 && co.push.shoved > 3 && co.push.ours < co.push.alone * 0.9,
    'full throttle against a car for 5 s shoves it along, slows ours, and never drives through it',
    JSON.stringify(co.push),
  );

  // top speed: 75 mph for every car, reached slowly; nitro only gets there sooner
  const SPD = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'speedchecks.js'), 'utf8');
  const sp75 = await p.evaluate(`(${pageFn(SPD)})()`);
  check(
    sp75.cars.every((x) => x.top <= 75.01 && x.ntop <= 75.01) && sp75.over.length === 0,
    'no car goes past 75 mph: not at full throttle, with nitro, thrown, in the air or rear-ended',
    `${sp75.cars.map((x) => x.id + ' ' + x.top.toFixed(1) + '/' + x.ntop.toFixed(1)).join(', ')}${sp75.over.length ? '; over: ' + sp75.over.join(', ') : ''}`,
  );
  check(
    sp75.cars.every((x) => x.t !== null && x.t > 15 && x.t < 23 && x.nt !== null && x.nt > 8 && x.nt < x.t * 0.8),
    'the speedometer takes about 19 s from 65 to 75 mph with the throttle held, and less with nitro',
    sp75.cars
      .map((x) => `${x.id} ${x.t === null ? 'never' : x.t.toFixed(1)} s, nitro ${x.nt === null ? 'never' : x.nt.toFixed(1)} s`)
      .join('; '),
  );
  check(
    sp75.cars.every((x) => x.jump < 0.6),
    'the pull fades smoothly through 55 mph, with no jolt',
    sp75.cars.map((x) => `${x.id} ${x.jump}`).join(', '),
  );

  // the detailed car: every body style builds with glass, a roof, four wheels touching the ground, stays within its
  // size, and is light enough to draw (pieces and triangles)
  const cm = await p.evaluate(() => {
    const r = window.__rr,
      THREE = r.THREE;
    const out = [];
    for (const spec of r.CARS) {
      const m = r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape]);
      m.updateMatrixWorld(true);
      let meshes = 0,
        tris = 0,
        glass = 0;
      m.traverse((o) => {
        if (!o.isMesh) return;
        meshes++;
        const g = o.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        if (o.material.color && o.material.color.getHex() === 0x0b1218) glass++;
      });
      const gpm = m.userData.groundPatch;
      if (gpm) m.remove(gpm); // the soft patch on the road under the car is not part of its size
      const box = new THREE.Box3().setFromObject(m),
        low = Math.min(...m.userData.wheels.map((w) => new THREE.Box3().setFromObject(w.piv).min.y));
      out.push({
        id: spec.id,
        meshes,
        tris: Math.round(tris),
        glass,
        wheels: m.userData.wheels.length,
        len: +(box.max.z - box.min.z).toFixed(2),
        wid: +(box.max.x - box.min.x).toFixed(2),
        speclen: spec.len,
        specwid: spec.wid,
        low: +low.toFixed(3),
        bottom: +box.min.y.toFixed(3),
      });
      m.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    return out;
  });
  check(
    cm.length === 5 &&
      cm.every(
        (c) =>
          c.glass >= 1 &&
          c.wheels === 4 &&
          Math.abs(c.low) < 0.02 &&
          c.bottom > -0.02 &&
          c.len < c.speclen + 0.3 &&
          c.wid < c.specwid + 0.35 &&
          c.meshes < 260 &&
          c.tris < 60000,
      ),
    'every car is built in detail: glass, roof, four wheels on the ground, within its size, light to draw',
    cm.map((c) => `${c.id} ${c.meshes} pieces ${c.tris} tris ${c.len}x${c.wid} m`).join('; '),
  );

  // tail pipes: each tucked up under the bumper with its top half behind the body and its lower half showing under it
  // (hanging below the body, an open chrome tube read as a white blob under the car), with a dark bore
  const pipes = await p.evaluate(() => {
    const r = window.__rr,
      THREE = r.THREE,
      out = [];
    for (const spec of r.CARS) {
      const m = r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape]);
      m.updateMatrixWorld(true);
      const body = m.userData.body.children[0],
        ray = new THREE.Raycaster();
      let n = 0,
        tucked = 0,
        shows = 0,
        dark = 0; // shows: the body is right in front of the pipe's lower edge too
      m.traverse((o) => {
        if (!o.userData.tailPipe) return;
        n++;
        const R = o.userData.tailPipe,
          c = new THREE.Vector3();
        o.getWorldPosition(c);
        ray.set(new THREE.Vector3(c.x, c.y + R * 0.8, c.z + 2), new THREE.Vector3(0, 0, -1));
        if (ray.intersectObject(body)[0]) tucked++;
        ray.set(new THREE.Vector3(c.x, c.y - R * 0.8, c.z + 2), new THREE.Vector3(0, 0, -1));
        const h = ray.intersectObject(body)[0];
        if (h && h.point.z > c.z - 0.15) shows++;
        const col = o.material.color;
        if (col.r + col.g + col.b < 1.2) dark++;
      });
      out.push({ id: spec.id, n, tucked, shows, dark });
      m.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    return out;
  });
  check(
    pipes.every((c) => c.n >= 1 && c.tucked === c.n && c.shows === c.n && c.dark === c.n),
    'tail pipes sit tucked under the bumper, the body right in front of their top and bottom (none hanging below it), in dark steel (polished chrome read as a white mark)',
    JSON.stringify(pipes),
  );

  // the player's car is drawn in few pieces: its parts that share a material (and cast a shadow or not alike) are one
  // mesh, with the same shape, size and triangles as the car built part by part
  const merged = await p.evaluate(() => {
    const r = window.__rr,
      THREE = r.THREE,
      out = [];
    for (const spec of r.CARS) {
      const stat = (m) => {
        m.updateMatrixWorld(true);
        let meshes = 0,
          tris = 0,
          cast = 0;
        m.traverse((o) => {
          if (!o.isMesh) return;
          meshes++;
          const g = o.geometry,
            t = (g.index ? g.index.count : g.attributes.position.count) / 3;
          tris += t;
          if (o.castShadow) cast += t;
        });
        const b = new THREE.Box3().setFromObject(m);
        return {
          meshes,
          tris: Math.round(tris),
          cast: Math.round(cast),
          box: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => +v.toFixed(3)).join(','),
        };
      };
      const a = stat(r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape])),
        b = stat(r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape], { merge: true }));
      out.push({
        id: spec.id,
        parts: a.meshes,
        merged: b.meshes,
        sameTris: a.tris === b.tris,
        sameShadow: a.cast === b.cast,
        sameBox: a.box === b.box,
      });
    }
    return out;
  });
  check(
    merged.every((c) => c.merged * 2 < c.parts && c.sameTris && c.sameShadow && c.sameBox),
    'the car is drawn in few pieces, with the same shape, triangles and shadow as part by part',
    merged.map((c) => `${c.id} ${c.parts}->${c.merged}${c.sameTris && c.sameShadow && c.sameBox ? '' : ' DIFFERS'}`).join(', '),
  );

  // the car's surface: lights, grille, plates and trim on the nose and tail lie on the skin (never sunk into it and
  // never more than 2 cm proud of it), the side glass is flat from the beltline to the roof, and no rim shows past
  // the tyre's sidewall
  const skin = await p.evaluate(() => {
    const r = window.__rr,
      THREE = r.THREE,
      out = [];
    for (const spec of r.CARS) {
      const m = r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape]);
      m.updateMatrixWorld(true);
      const body = m.userData.body.children[0],
        ray = new THREE.Raycaster();
      let pieces = 0,
        worstOut = 0,
        worstIn = 0,
        n = 0;
      m.userData.body.traverse((o) => {
        if (!o.isMesh || !o.geometry.userData.skin) return;
        pieces++;
        const { end } = o.geometry.userData.skin,
          P = o.geometry.attributes.position;
        for (let i = 0; i < P.count; i += 3) {
          const v = new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i));
          ray.set(new THREE.Vector3(v.x, v.y, v.z + end * 0.5), new THREE.Vector3(0, 0, -end));
          // distance to the skin measured along the car and across it; the smaller one is the true gap (a ray that runs
          // almost along the skin, at the corners, overstates it)
          let d = Infinity;
          const hit = ray.intersectObject(body)[0];
          if (hit) d = (v.z - hit.point.z) * end;
          const sx = Math.sign(v.x) || 1;
          ray.set(new THREE.Vector3(v.x + sx * 0.6, v.y, v.z), new THREE.Vector3(-sx, 0, 0));
          const h2 = ray.intersectObject(body)[0];
          if (h2) {
            const d2 = Math.abs(v.x) - Math.abs(h2.point.x);
            if (Math.abs(d2) < Math.abs(d)) d = d2;
          }
          if (d === Infinity) continue;
          n++;
          worstOut = Math.max(worstOut, d);
          worstIn = Math.min(worstIn, d);
        }
      });
      // side glass: points across the middle of the glass's height lie on the straight line from its bottom to its top
      let glass = null;
      m.userData.body.traverse((o) => {
        if (
          o.isMesh &&
          o.material.color &&
          o.material.color.getHex() === 0x0b1218 &&
          (!glass || o.geometry.attributes.position.count > glass.geometry.attributes.position.count)
        )
          glass = o;
      });
      const G = glass.geometry.attributes.position,
        M = 28,
        N = (G.count - 2) / M;
      let bulge = 0;
      for (let i = Math.floor(N * 0.25); i < N * 0.55; i++) {
        const ring = [];
        for (let j = 0; j < M; j++) {
          const k = i * M + j;
          if (G.getX(k) > 0) ring.push([G.getX(k), G.getY(k)]);
        }
        const y0 = Math.min(...ring.map((q) => q[1])),
          y1 = Math.max(...ring.map((q) => q[1])),
          mid = ring.filter((q) => q[1] > y0 + 0.2 * (y1 - y0) && q[1] < y1 - 0.2 * (y1 - y0));
        if (mid.length < 2) continue;
        mid.sort((a, b) => a[1] - b[1]);
        const [a, b] = [mid[0], mid[mid.length - 1]];
        for (const q of mid) {
          const t = (q[1] - a[1]) / (b[1] - a[1] || 1);
          bulge = Math.max(bulge, Math.abs(q[0] - (a[0] + (b[0] - a[0]) * t)));
        }
      }
      // wheels: nothing of the rim reaches past the tyre's outer sidewall
      const w = m.userData.wheels[1],
        wb = new THREE.Box3();
      let rimOut = 0;
      w.spin.updateMatrixWorld(true);
      const tyre = new THREE.Box3().setFromObject(w.spin.children[0]);
      w.spin.children.forEach((c) => {
        if (c.isGroup) {
          wb.setFromObject(c);
          rimOut = Math.max(rimOut, wb.max.x - tyre.max.x);
        }
      });
      // the tyre's tread faces outwards (facing in, it is culled and the rim shows through it from behind)
      const tg = w.spin.children[0].geometry,
        tp = tg.attributes.position,
        tn = tg.attributes.normal;
      let inward = 0,
        tread = 0;
      for (let i = 0; i < tp.count; i++) {
        const ry = tp.getY(i),
          rz = tp.getZ(i),
          rr = Math.hypot(ry, rz);
        if (rr < m.userData.wr * 0.95) continue;
        tread++;
        if (tn.getY(i) * ry + tn.getZ(i) * rz < 0) inward++;
      }
      // wheels in arches: the tyre's outer face inside the body's side, a gap between tyre and arch, the underside at a
      // normal ride height, room for each wheel to rise over a bump without showing through the body, and nothing
      // dark hanging below the body
      const U = m.userData,
        bodyBox = new THREE.Box3().setFromObject(body);
      let hang = 0;
      U.body.traverse((o) => {
        if (o.isMesh && o !== body && o.material.color && o.material.color.getHex() < 0x202020) {
          const b = new THREE.Box3().setFromObject(o);
          if (b.min.y < bodyBox.min.y - 0.02) hang++;
        }
      });
      const tyreOut = U.trackX + new THREE.Box3().setFromObject(w.spin.children[0]).getSize(new THREE.Vector3()).x / 2;
      ray.set(new THREE.Vector3(2, U.wr + 0.05, w.piv.position.z + U.arch + 0.08), new THREE.Vector3(-1, 0, 0));
      const sideHit = ray.intersectObject(body)[0];
      ray.set(new THREE.Vector3(w.piv.position.x * 0.5, 0, w.piv.position.z), new THREE.Vector3(0, 1, 0));
      const archHit = ray.intersectObject(body)[0];
      out.push({
        id: spec.id,
        pieces,
        n,
        out: +worstOut.toFixed(3),
        sunk: +(-worstIn).toFixed(3),
        bulge: +bulge.toFixed(3),
        rimOut: +rimOut.toFixed(3),
        tread,
        inward,
        tuck: sideHit ? +(sideHit.point.x - tyreOut).toFixed(3) : null,
        gap: archHit ? +(archHit.point.y - 2 * U.wr).toFixed(3) : null,
        ride: +bodyBox.min.y.toFixed(3),
        room: +Math.min(...U.room).toFixed(3),
        hang,
      });
      m.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    return out;
  });
  check(
    skin.every(
      (c) => c.tuck > 0 && c.tuck < 0.08 && c.gap > 0.02 && c.gap < 0.12 && c.ride < 0.3 && c.room > 0.04 && c.hang === 0,
    ),
    'every car sits at a normal ride height with its wheels tucked into real arches: a small gap over each tyre, room to rise over bumps without showing through the body, nothing hanging below',
    skin
      .map(
        (c) => `${c.id}: ride ${c.ride} m, tyre ${c.tuck} m inside the side, gap ${c.gap} m, room ${c.room} m, ${c.hang} hanging`,
      )
      .join('; '),
  );
  check(
    skin.every(
      (c) =>
        c.pieces >= 10 &&
        c.n > 100 &&
        c.out < 0.02 &&
        c.sunk < 0.004 &&
        c.bulge < 0.01 &&
        c.rimOut <= 0 &&
        c.tread > 0 &&
        c.inward === 0,
    ),
    'lights, grille and plates lie on the skin, side glass is flat, tyres face outwards and no rim shows past them',
    skin
      .map(
        (c) =>
          `${c.id}: ${c.pieces} pieces, out ${c.out} m, sunk ${c.sunk} m, glass bulge ${c.bulge} m, rim past tyre ${c.rimOut} m, tread facing in ${c.inward} of ${c.tread}`,
      )
      .join('; '),
  );
};
