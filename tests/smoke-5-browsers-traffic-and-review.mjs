// Play-test, part 5: input while loading, blocked storage, review items, the garage, divided roads, automatic graphics, bushes, bridge walls, traffic on bridges and far away, grass tufts, wheels, traffic round the player, Lite traffic, traffic lamps at night.
// tests/smoke.mjs runs the parts in order on one game page and gives each the shared helpers.
import fs from 'node:fs';
import path from 'node:path';

export default async (t) => {
  const { p, ev, check, browser, port, pageFn } = t;
  let s;
  // keys and clicks during the loading never skip the menu: Enter, Space, W, the arrows and clicks where the Play button
  // appears, all through the loading. Input made while the page is busy reaches it later; none made before the menu
  // could be seen and used (half a second after it shows) may start a run.
  {
    const ctx3 = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const p3 = await ctx3.newPage();
    p3.setDefaultTimeout(300000);
    await p3.addInitScript(() => {
      window.__starts = [];
      addEventListener('click', (e) => {
        const b = e.target && e.target.closest && e.target.closest('#play, #daily, #free');
        if (b) window.__starts.push(e.timeStamp);
      });
    });
    await p3.goto(`http://127.0.0.1:${port}/index.html?start=Nowhere%20Street%20Nine`); // (and a start link that matches nothing)
    let shown = false,
      presses = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 280000) {
      if (await p3.evaluate(() => !!document.querySelector('#menu.show')).catch(() => false)) {
        shown = true;
        break;
      }
      for (const k of ['Enter', 'Space', 'KeyW', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
        await p3.keyboard.press(k).catch(() => {});
        presses++;
      }
      await p3.mouse.click(480, 300).catch(() => {});
      await p3.mouse.click(480, 270).catch(() => {});
    }
    await p3.waitForFunction(() => window.__rr && window.__rr.menuArmedAt > 0, null, { timeout: 6000 }).catch(() => {}); // (by design within 3 s, even with a key held)
    const st = await p3.evaluate(() => {
      const r = window.__rr,
        armed = r && r.menuArmedAt;
      return {
        state: r && r.state,
        armed: Math.round(armed || 0),
        early: window.__starts.filter((t) => !armed || t < armed).length,
        starts: window.__starts.length,
      };
    });
    check(
      shown && st.armed > 0 && st.early === 0,
      'keys and clicks during the loading never start a run (only clicks once the menu can be seen)',
      JSON.stringify({ ...st, presses }),
    );
    const bad = await p3.evaluate(() => ({
      note: document.querySelector('#startnote').textContent,
      chosen: !!window.__rr.chosenStart,
    }));
    check(
      !bad.chosen && /doesn't match a street or place/.test(bad.note),
      'a start link that matches nothing says so, and runs start at the usual spot',
      JSON.stringify(bad),
    );
    await ctx3.close();
  }
  // browsers that block site storage can still play
  {
    // a far-east time zone (UTC+14), where the local date and the UTC date differ for most of the day
    const ctx2 = await browser.newContext({ viewport: { width: 640, height: 360 }, timezoneId: 'Pacific/Kiritimati' });
    const p2 = await ctx2.newPage();
    p2.setDefaultTimeout(300000);
    const err2 = [];
    p2.on('pageerror', (e) => err2.push(e.message));
    await p2.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    await p2.goto(`http://127.0.0.1:${port}/index.html`);
    let ok = false;
    try {
      await p2.waitForFunction(() => window.__rr && document.querySelector('#menu.show'), null, { timeout: 240000 });
      ok = await p2.evaluate(async () => {
        const r = window.__rr;
        r.paused = true;
        await r.startRun('rush');
        r.audio.setMuted(true);
        return r.state === 'play';
      });
    } catch (e) {
      err2.push(String(e.message || e));
    }
    check(ok && err2.length === 0, 'with site storage blocked the game still starts and plays', err2.slice(0, 2).join(' | '));
    // the daily route's seed and its saved best use the same local day
    const d = ok
      ? await p2.evaluate(async () => {
          const r = window.__rr,
            g = r.game;
          await r.startRun('daily');
          g.score = 4321;
          g.time = 0;
          r.sim(0.1, {});
          const local = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
            new Date(),
          );
          return { saved: g.save.daily && g.save.daily.date, local, utc: new Date().toISOString().slice(0, 10) };
        })
      : {};
    check(d.saved === d.local, 'the daily best is saved under the local day the route was seeded from', JSON.stringify(d));
    await ctx2.close();
  }
  // review rows 14 to 21, 29, 30 and the open questions, one check each
  s = await ev(async () => {
    const r = window.__rr,
      g = r.game,
      c = r.car,
      W = r.world,
      o = {};
    // a tow that empties the clock ends the run
    await r.startRun('rush');
    g.time = 2;
    c.inWater = 2;
    g.update(0.05);
    o.towEnd = [g.state, g.time];
    // a new run brings smashed props back and clears the order hint timer
    await r.startRun('free');
    const pi = [...Array(W.props.n).keys()].find((i) => !W.props.broken[i]);
    W.props.smash(pi, 1, 1);
    g._hintT = 99;
    await r.startRun('free');
    o.restored = W.props.broken[pi] === 0 && W.props.debris.length === 0;
    o.hint = g._hintT;
    // km/h on the results card
    const u = r.hud.units;
    r.hud.units = 'km/h';
    r.hud.over({
      score: 1,
      deliveries: 0,
      best: false,
      bestScore: 1,
      rank: 'x',
      stats: { near: 0, smash: 0 },
      air: 0,
      combo: 1,
      speed: 100,
      unlocked: [],
      cash: 0,
      daily: false,
    });
    o.kmh = [...document.querySelectorAll('.ostats div')].map((d) => d.textContent).find((t) => t.startsWith('Top speed'));
    r.hud.units = u;
    // M keeps the menu's sound label true
    const was = r.audio.muted,
      wp = r.paused;
    r.paused = false;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }));
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyM' }));
    r.paused = wp;
    o.mute = [
      r.audio.muted !== was,
      document.querySelector('#sbtn').textContent === (r.audio.muted ? 'Sound: off' : 'Sound: on'),
    ];
    if (r.audio.muted !== was) r.audio.setMuted(was);
    // shake fades even while paused
    r.hud.shakeAmt = 1;
    r.render(0.5);
    o.shake = r.hud.shakeAmt;
    // quality step keeps the view distance in line with the level
    r.applyQuality('low');
    const farLow = r.camera.far;
    r.applyQuality('high');
    o.far = [farLow, r.camera.far];
    // Free roam: a delivery's pay goes into the career total at once
    const cash0 = g.save.cash || 0;
    g.order = { left: 30, promise: 60, len: 1000, dest: { name: 'Test' } };
    g.deliver();
    o.career = (g.save.cash || 0) - cash0;
    const saved = JSON.parse(localStorage.getItem('rrr.save') || 'null');
    o.persisted = saved && saved.cash === g.save.cash;
    return o;
  });
  check(
    s.towEnd[0] === 'over' && s.towEnd[1] === 0,
    'a tow that uses up the last seconds ends the run (row 14)',
    JSON.stringify(s.towEnd),
  );
  check(s.restored, 'a new run brings back everything smashed in the last one (row 15)');
  check(s.hint === 0, 'a new run clears the "slow down" hint timer (row 17)', String(s.hint));
  check(/km\/h/.test(s.kmh || ''), 'the results card shows top speed in km/h when km/h is chosen (row 18)', s.kmh);
  check(s.mute[0] && s.mute[1], 'M mutes and the menu sound label follows (row 19)', JSON.stringify(s.mute));
  check(s.shake < 0.5, 'screen shake dies away even with the game paused (row 20)', s.shake.toFixed(2));
  check(
    s.far[0] < s.far[1],
    'Low and High quality set different view distances through one path (row 30)',
    JSON.stringify(s.far),
  );
  check(
    s.career > 0 && s.persisted,
    'a Free roam delivery adds its pay to the career total and saves it',
    JSON.stringify([s.career, s.persisted]),
  );
  // changing cars in the garage frees the old car's model
  s = await ev(async () => {
    const r = window.__rr;
    r.toMenu();
    const nx = document.querySelector('#next');
    const fr = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    for (let k = 0; k < 8; k++) {
      nx.click();
      await fr();
    }
    const a = r.renderer.info.memory.geometries;
    for (let k = 0; k < 16; k++) {
      nx.click();
      await fr();
    }
    const b = r.renderer.info.memory.geometries;
    return [a, b];
  });
  check(s[1] <= s[0] + 4, 'flipping through cars does not pile up old car models (row 21)', JSON.stringify(s));
  s = await ev(async () => {
    const r = window.__rr;
    await r.startRun('free');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    const st = r.state;
    delete document.hidden;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    return st;
  });
  check(s === 'pause', 'switching to another tab pauses the run (row 16)', s);
  // divided roads: the paved median reaches past its old edge, so no strip of ground shows between the two halves
  s = await ev(() => {
    const R = window.__rr.world.R,
      sd = [0, 0, 0, 0];
    let n = 0,
      bare = 0;
    const ex = [];
    R.edges.forEach((e) => {
      if (e.code > 6 || e.fl & 3 || !e.oneway) return;
      const p = e.pts;
      for (let k = 0; k < p.length / 2 - 1; k++) {
        const ax = p[2 * k],
          az = p[2 * k + 1],
          dx = p[2 * k + 2] - ax,
          dz = p[2 * k + 3] - az,
          L = Math.hypot(dx, dz);
        if (L < 6) continue;
        R.sideAt(e, k, 0.5, sd);
        if (sd[0] - sd[1] < 1.0) continue;
        const ux = dx / L,
          uz = dz / L,
          mx = ax + dx / 2,
          mz = az + dz / 2,
          a = sd[0] + 0.4;
        const x = mx + uz * a,
          z = mz - ux * a;
        n++;
        if (R.drawnY(x, z, Infinity) === null) {
          bare++;
          if (ex.length < 3) ex.push([Math.round(x), Math.round(z)]);
        }
      }
    });
    return { n, bare, ex };
  });
  check(s.n > 100 && s.bare === 0, 'divided roads: the paved median closes the gap between the two halves', JSON.stringify(s));
  // automatic graphics: lowers sharpness before a level, steps up when there is room, undoes a step up that turns slow
  s = await ev(() => {
    const AQ = window.__rr.aq.constructor,
      log = [];
    const a = new AQ(['low', 'med', 'high'], 'high', (l, sc) => log.push(l + ':' + sc.toFixed(2)));
    let t = 0;
    const run = (dt, secs) => {
      const out = [];
      for (let k = 0; k < secs / dt; k++) {
        t += dt;
        const r = a.tick(dt, true, t);
        if (r) out.push(r);
      }
      return out;
    };
    const slow = run(1 / 25, 20),
      afterSlow = { level: a.level, scale: +a.scale.toFixed(2) };
    const fast = run(1 / 90, 60),
      afterFast = { level: a.level, scale: +a.scale.toFixed(2) };
    // now pretend the machine is slow again right after a step up: the step is undone
    a.i = 1;
    a.scale = 1;
    a.top = 1;
    a.trial = null;
    a.cool = 0;
    const up = run(1 / 90, 12);
    const back = run(1 / 25, 4);
    const paused = new AQ(['low', 'med', 'high'], 'high', () => {});
    for (let k = 0; k < 600; k++) paused.tick(1 / 20, false, k / 20);
    return { slow, afterSlow, fast, afterFast, up, back, levelAfterBack: a.level, pausedLevel: paused.level, firstSlow: log[0] };
  });
  check(
    s.slow[0] === 'sharpness down' &&
      s.slow.includes('down') &&
      s.afterSlow.level === 'med' &&
      s.fast.includes('up') &&
      s.afterFast.level === 'high' &&
      s.up.includes('up') &&
      s.back.includes('back') &&
      s.levelAfterBack === 'med' &&
      s.pausedLevel === 'high',
    'automatic graphics: sharpness drops first, levels step up when there is room, a slow step up is undone, menus and pauses are not judged',
    JSON.stringify(s),
  );
  // bushes are dense: many small leaf cards packed through the middle (a few big cards looked like floating plates)
  const bush = await ev(() => {
    const K = window.__rr.world.kit,
      out = {};
    for (const [lv, g] of [
      ['near', K.near[8]],
      ['mid', K.mid[8]],
    ]) {
      const P = g.attributes.position.array,
        n = P.length / 3;
      let maxR = 0;
      for (let i = 0; i < n; i++) maxR = Math.max(maxR, Math.hypot(P[3 * i], P[3 * i + 2]));
      out[lv] = +((g.index ? g.index.count : n) / 3 / (Math.PI * maxR * maxR)).toFixed(1);
    }
    return out;
  });
  check(
    bush.near >= 20 && bush.mid >= 5,
    'bushes are dense leaf clumps, not a few floating cards (leaf triangles per square metre)',
    JSON.stringify(bush),
  );
  // bridge side walls run unbroken along both edges of every bridge: round bends and where two pieces of one bridge
  // meet (they used to leave a wedge-shaped gap on the outside of each bend, up to 3 m wide); only openings where
  // another road joins the bridge are left
  const rails = await ev(async () => {
    const r = window.__rr,
      R = r.world.R,
      E = R.edges;
    const ids = [];
    E.forEach((e, i) => {
      if (e.fl & 2) ids.push(i);
    });
    const g = R.bridgeGeometry(ids),
      P = g.attributes.position.array,
      N = g.attributes.normal.array;
    // parapet faces: quads (4 vertices) with a horizontal normal whose top is 0.9 m above the bottom
    const segs = [];
    for (let q = 0; q < P.length / 12; q++) {
      const o = q * 12;
      if (Math.abs(N[q * 12 + 1]) > 0.1) continue;
      const y0 = P[o + 1],
        y2 = P[o + 10];
      if (Math.abs(y2 - y0 - 0.9) > 0.01) continue;
      segs.push([P[o], P[o + 2], P[o + 3], P[o + 5]]);
    }
    const cell = new Map(),
      key = (x, z) => Math.floor(x / 10) * 100000 + Math.floor(z / 10);
    for (const s of segs)
      for (const [x, z] of [
        [s[0], s[1]],
        [s[2], s[3]],
        [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2],
      ]) {
        const k = key(x, z);
        if (!cell.has(k)) cell.set(k, []);
        cell.get(k).push(s);
      }
    const dseg = (x, z, s) => {
      const dx = s[2] - s[0],
        dz = s[3] - s[1],
        L2 = dx * dx + dz * dz || 1e-9;
      let t = ((x - s[0]) * dx + (z - s[1]) * dz) / L2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t);
    };
    let n = 0,
      gaps = 0,
      worst = 0,
      at = null;
    for (const ei of ids) {
      const e = E[ei],
        hw = e.w / 2 + 0.4;
      for (let s = 0.1; s < e.len - 0.05; s += 0.5) {
        const p = R.pointAt(e, s, 1);
        for (const sg of [-1, 1]) {
          const x = p.x - p.dz * hw * sg,
            z = p.z + p.dx * hw * sg;
          let best = 9;
          for (let cx = -1; cx <= 1; cx++)
            for (let cz = -1; cz <= 1; cz++)
              for (const sgm of cell.get(key(x + cx * 10, z + cz * 10)) || []) best = Math.min(best, dseg(x, z, sgm));
          n++;
          if (best > 0.25) {
            gaps++;
            if (best > worst) {
              worst = best;
              at = [Math.round(x), Math.round(z), R.name(e)];
            }
          }
        }
      }
    }
    return { bridges: ids.length, samples: n, gaps, worst: +worst.toFixed(2), at };
  });
  check(
    rails.samples > 15000 && rails.gaps <= 20,
    'bridge side walls run unbroken round bends and between pieces of a bridge',
    JSON.stringify(rails),
  );
  // traffic on every bridge deck: no tyre drops through where two decks meet (seen at a Redmond Way bridge end)
  s = await ev(() => {
    const W = window.__rr.world,
      R = W.R,
      TR = window.__rr.traffic;
    let n = 0,
      bad = 0;
    const ex = [];
    const road = (x, z, y) => {
      let v = -Infinity;
      const a = R.drawnY(x, z, y + 3, 0, true, true);
      if (a !== null && a > v) v = a;
      const b = R.drawnY(x, z, y + 0.6, 0, false, true);
      if (b !== null && b > v) v = b;
      return v;
    };
    R.edges.forEach((e, ei) => {
      if (!(e.fl & 2) || e.code > 5) return;
      for (const dir of [1, -1])
        for (let s = 0; s <= e.len; s += 2)
          for (const lane of [0.1, 0.9]) {
            const c = { lane, ei, dir, s, v: 5, x: 0, z: 0, y: 0, yaw: 0 };
            TR.place(c, true);
            n++;
            const fx = -Math.sin(c.yaw),
              fz = -Math.cos(c.yaw),
              rx = Math.cos(c.yaw),
              rz = -Math.sin(c.yaw),
              tp = Math.sin(c.pitch || 0),
              tr = Math.sin(c.roll || 0);
            let ts = 0;
            for (const f of [1.4, -1.4])
              for (const q of [-0.8, 0.8]) {
                const x = c.x + fx * f + rx * q,
                  z = c.z + fz * f + rz * q,
                  py = c.y + f * tp + q * tr;
                ts = Math.max(ts, road(x, z, py) - py);
              }
            if (ts > 0.15) {
              bad++;
              if (ex.length < 3) ex.push([Math.round(c.x), Math.round(c.z), +ts.toFixed(2)]);
            }
          }
    });
    return { n, bad, ex };
  });
  check(s.n > 500 && s.bad === 0, 'traffic on bridge decks: no tyre drops through where two decks meet', JSON.stringify(s));
  // cars far from the player (over 300 m) settle on their wheels every fourth frame and follow their slope in
  // between, staying within a few centimetres of where a full settle puts them; cars nearer settle every frame. Counted
  // per car and frame, so it does not hang on how many cars happen to be far.
  s = await ev(() => {
    const r = window.__rr,
      TR = r.traffic,
      car = r.car;
    const sit0 = TR.sit;
    let far = 0,
      near = 0,
      worstFar = 0,
      worstNear = 0,
      farFrames = 0,
      farSits = 0,
      nearFrames = 0,
      nearSits = 0;
    const dist = (c) => Math.hypot(c.x - car.x, c.z - car.z);
    TR.sit = function (c, ...a) {
      if (c && TR.cars.includes(c)) {
        const d = dist(c);
        if (d > 305) farSits++;
        else if (d < 295) nearSits++;
      }
      return sit0.call(this, c, ...a);
    };
    car.place(-2620, 330, 0);
    car.vx = car.vz = 0;
    TR.clear();
    TR.exact = true;
    TR.fill(car.x, car.z);
    r.sim(0.5, {});
    TR.exact = false;
    farSits = nearSits = 0;
    for (let i = 0; i < 180; i++) {
      for (const c of TR.cars) {
        if (c.free) continue;
        const d = dist(c);
        if (d > 305) farFrames++;
        else if (d < 295) nearFrames++;
      }
      r.sim(1 / 60, {});
      if (i % 7 === 3)
        for (const c of TR.cars) {
          if (c.free) continue;
          const t = Object.assign({}, c, { h: [0, 0, 0, 0], sx: undefined });
          const fs0 = farSits,
            ns0 = nearSits;
          TR.exact = true;
          TR.place(t, false, false);
          TR.exact = false;
          farSits = fs0;
          nearSits = ns0;
          const d = Math.abs(t.y - c.y),
            dp = dist(c);
          if (dp > 305) {
            far++;
            worstFar = Math.max(worstFar, d);
          } else if (dp < 295) {
            near++;
            worstNear = Math.max(worstNear, d);
          }
        }
    }
    TR.sit = sit0;
    return {
      cars: TR.cars.length,
      farPerFrame: +(farSits / Math.max(1, farFrames)).toFixed(2),
      nearPerFrame: +(nearSits / Math.max(1, nearFrames)).toFixed(2),
      farFrames,
      far,
      near,
      worstFar: +worstFar.toFixed(3),
      worstNear: +worstNear.toFixed(3),
    };
  });
  check(
    s.farFrames > 300 &&
      s.far > 50 &&
      s.near > 20 &&
      s.worstFar < 0.12 &&
      s.worstNear < 0.02 &&
      s.farPerFrame < 0.6 &&
      s.nearPerFrame >= 1,
    'far traffic settles on its wheels less often and stays on the road; near traffic settles every frame',
    JSON.stringify(s),
  );
  // the inside-a-building test (asked for every grass blade near a building) looks at each building once, by a call
  // number in place of a new set, and at its outline box first: it answers exactly as the plain test over the same grid
  // cells does, for points in, near and around buildings at several heights
  s = await ev(() => {
    const B = window.__rr.world.B;
    let n = 0,
      inside = 0,
      diff = 0;
    const plain = (x, z, y) => {
      const C = 32,
        cx0 = Math.floor((x - B.x0) / C),
        cz0 = Math.floor((z - B.z0) / C),
        seen = new Set(); // the grid cell, as in buildings.js
      for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
        for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
          const l = B.grid.get(cz * B.gw + cx);
          if (!l) continue;
          for (let i = 0; i < l.length; i += 3) {
            const bi = l[i];
            if (seen.has(bi)) continue;
            seen.add(bi);
            const b = B.list[bi];
            if (y !== null && (y > b.base + b.h + 0.3 || (b.mh > 0.5 && y + 1.4 < b.base + b.mh))) continue;
            if (B.pointIn(b, x, z)) return b;
          }
        }
      return null;
    };
    for (let i = 0; i < 20000; i++) {
      const b = B.list[(i * 7919) % B.list.length],
        R = b.rings[0],
        k = 2 * ((i * 31) % (R.length / 2)),
        x = R[k] + Math.sin(i * 1.7) * 9,
        z = R[k + 1] + Math.cos(i * 2.3) * 9;
      for (const y of [null, 2, 40]) {
        n++;
        const a = B.insideAny(x, z, y);
        if (a !== plain(x, z, y)) diff++;
        if (a) inside++;
      }
    }
    return { n, inside, diff };
  });
  check(
    s.n > 50000 && s.inside > 5000 && s.diff === 0,
    'the inside-a-building test answers exactly as the plain test',
    JSON.stringify(s),
  );
  // grass tufts never stand on drawn blacktop, paved medians included
  s = await ev(() => {
    const r = window.__rr,
      W = r.world,
      g = r.grass,
      R = W.R;
    let n = 0,
      bad = 0,
      checked = 0;
    for (const e of R.edges) {
      if (checked >= 40) break;
      const sd = [];
      R.sideAt(e, 0, 0.5, sd);
      if (sd[0] - sd[1] < 1.0 || !e.pts || e.pts.length < 4) continue;
      checked++;
      const x = e.pts[0],
        z = e.pts[1];
      g.on = true;
      g.key = '';
      g.update(x, z);
      const m = g.mesh,
        a = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        const px = a[16 * i + 12],
          pz = a[16 * i + 14];
        if (Math.hypot(px - x, pz - z) > 40) continue;
        n++;
        if (R.drawnY(px, pz, W.T.H(px, pz) + 1.5, 3, false, true) !== null) bad++;
      }
    }
    return { checked, n, bad };
  });
  check(
    s.checked > 5 && s.n > 1000 && s.bad === 0,
    'grass tufts never stand on drawn blacktop, paved medians included',
    JSON.stringify(s),
  );
  // one record per wheel: each wheel knows what it is on and how much it slides
  s = await ev(async () => {
    const r = window.__rr,
      c = r.car,
      R = r.world.R;
    await r.startRun('free');
    const n = R.nearest(-2500, 200, 3000, (e) => e.code <= 4 && e.len > 120);
    c.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
    r.render(0.05);
    const onRoad = (c.wheel || []).map((w) => w.surf);
    // now well off the road, sliding sideways
    let gx = n.px,
      gz = n.pz;
    for (let d = 20; d < 400; d += 5) {
      const x = n.px - n.dirz * d,
        z = n.pz + n.dirx * d;
      const g = r.world.ground(x, z, r.world.T.H(x, z));
      if (!g.onRoad && !g.water && !r.world.B.insideAny(x, z, null) && !R.blocks(x, z, 4)) {
        gx = x;
        gz = z;
        break;
      }
    } // clear of any road by 4 m, so no wheel is on one
    c.place(gx, gz, 0);
    c.vx = 9;
    c.vz = 0;
    r.render(0.05);
    return { onRoad, off: (c.wheel || []).map((w) => [w.surf, Math.round(w.slip)]) };
  });
  check(
    s.onRoad.length === 4 &&
      s.onRoad.every((x) => x === 'road') &&
      s.off.every((w) => w[0] === 'grass' || w[0] === 'dirt') &&
      s.off.some((w) => w[1] > 3),
    'each wheel knows its surface and slide (road, then sliding on grass or dirt)',
    JSON.stringify(s),
  );
  // traffic round the player: about four times as many cars near as before (34 cars gave 3.2 within 150 m on High),
  // none appearing in view, hardly ever touching, all moving
  const TDC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'trafficdense.js'), 'utf8');
  const tdc = await p.evaluate(`(${pageFn(TDC)})()`);
  check(
    tdc.within150 >= 10 && tdc.appearedInView <= 1 && tdc.overlaps <= 3 && tdc.movingShare >= 0.97,
    'busy traffic round the player: about four times the cars near, none appearing in view, cars (almost) never touching, all flowing',
    JSON.stringify(tdc),
  );
  // many of those cars where the player sees them: on the player's own road ahead, main road and side street
  const TAC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'trafficahead.js'), 'utf8');
  const tac = await p.evaluate(`(${pageFn(TAC)})()`);
  check(
    tac.arterial.onOwnRoadAhead200 >= 7 && tac.residential.onOwnRoadAhead200 >= 3,
    "traffic where the player sees it: many cars on the player's own road ahead, main road and side street",
    JSON.stringify(tac),
  );
  // Lite keeps clearly more traffic than it first had (8 cars): 16, about two cars on the road ahead
  const ltc = await ev(() => {
    const r = window.__rr,
      was = r.qName || 'auto';
    r.applyQuality('lite');
    const n = r.traffic.max;
    r.applyQuality(was);
    return { max: n };
  });
  check(ltc.max >= 16, 'Lite keeps 16 traffic cars', JSON.stringify(ltc));
  // traffic lamps at night: headlights in their own warm white with the glow in front of them on every body, tails red
  const HL = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'headlights.js'), 'utf8');
  const hl = await p.evaluate(`(${pageFn(HL)})()`);
  check(
    hl.glow.every((g) => g.ahead > 0.02 && g.ahead < 0.4 && Math.abs(g.high) < 0.03) &&
      hl.tailRed &&
      hl.lamp &&
      hl.lamp[0] > 170 &&
      hl.lamp[1] > 150 &&
      hl.lamp[0] >= hl.lamp[2],
    "oncoming traffic at night: each headlight shows warm white, not the car's paint, with its glow in front of the lamp on every body shape; tail lights red",
    JSON.stringify(hl),
  );
};
