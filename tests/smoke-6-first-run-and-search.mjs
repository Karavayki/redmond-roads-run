// Play-test, part 6: the first seconds of a run, the steering help with only the accelerator, the start search and the shipped names.
// tests/smoke.mjs runs the parts in order on one game page and gives each the shared helpers.
import fs from 'node:fs';
import path from 'node:path';

export default async (t) => {
  const { p, ev, check, root, pageFn, errors, foreign } = t;
  // the first seconds of a run: an empty stretch of road (no car within 60 m), in a lane, facing the way the arrows
  // lead to the nearest order; a new player is told in one line what to do
  const fs0 = await ev(async () => {
    const r = window.__rr,
      g = r.game,
      c = r.car,
      T = r.traffic,
      out = [],
      rnd0 = Math.random,
      d0 = r.game.save.stats.deliveries;
    r.game.save.stats.deliveries = 0;
    for (let run = 0; run < 6; run++) {
      let sd = 4242 + run * 7919;
      Math.random = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      await r.startRun(run % 2 ? 'rush' : 'free');
      r.paused = true;
      r.render(1 / 60);
      const cam = Math.round(Math.hypot(r.camera.position.x - c.x, r.camera.position.z - c.z));
      let minCar = 1e9;
      for (const q of T.cars) minCar = Math.min(minCar, Math.hypot(q.x - c.x, q.z - c.z));
      const s = r.world.R.surface(c.x, c.z),
        toast = [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).pop() || '';
      for (let i = 0; i < 40 && !g.route; i++) {
        g.routeT = 0;
        r.sim(1 / 30, {});
      }
      let ahead = -2;
      if (g.route) {
        const P = g.route.pts;
        let k = 0;
        while (k < P.length - 2 && Math.hypot(P[k] - c.x, P[k + 1] - c.z) < 25) k += 2;
        const dx = P[k] - c.x,
          dz = P[k + 1] - c.z,
          d = Math.hypot(dx, dz) || 1;
        ahead = (dx * -Math.sin(c.yaw) + dz * -Math.cos(c.yaw)) / d;
      }
      out.push({
        minCar: Math.round(minCar),
        onRoad: s.onRoad,
        ahead: +ahead.toFixed(2),
        told: toast.startsWith('Follow the arrows'),
        cam,
      });
      r.paused = false;
    }
    Math.random = rnd0;
    r.game.save.stats.deliveries = d0;
    return out;
  });
  check(
    fs0.every((o) => o.minCar >= 60 && o.onRoad && o.told && o.cam < 25) &&
      fs0.filter((o) => o.ahead > 0.5).length >= 4 &&
      fs0.filter((o) => o.ahead <= 0).length <= 1,
    'a run starts on an empty stretch of road (no car within 60 m), with the arrows leading ahead in most starts, one line for new players, and the camera behind it',
    JSON.stringify(fs0),
  );
  // holding only the accelerator with full steering help, the car keeps to the road and its lane, follows the arrows
  // round corners, and keeps a gap to the car ahead (it used to crash 21 times in these six runs)
  const fs1 = await ev(async () => {
    const r = window.__rr,
      g = r.game,
      c = r.car,
      rnd0 = Math.random,
      a0 = c.assist;
    let crashes = 0,
      off = 0,
      n = 0;
    for (let run = 0; run < 6; run++) {
      let sd = 777 + run * 7919;
      Math.random = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      await r.startRun(run % 2 ? 'rush' : 'free');
      r.paused = true;
      c.assist = 1;
      const c0 = g.runStats.crashes;
      for (let i = 0; i < 20 * 30; i++) {
        r.sim(1 / 30, { throttle: 1 });
        if (!r.world.ground(c.x, c.z, c.y).onRoad) off++;
        n++;
      }
      crashes += g.runStats.crashes - c0;
      r.paused = false;
    }
    Math.random = rnd0;
    c.assist = a0;
    return { crashes, offRoadShare: +(off / n).toFixed(3) };
  });
  check(
    fs1.crashes <= 9 && fs1.offRoadShare < 0.35, // (time off the road varies, 9 to 20%, with how fast the machine searches routes)
    'holding only the accelerator, the steering help keeps the car on the road and clear of the car ahead',
    JSON.stringify(fs1),
  );
  // the menu's start search: streets and public places are suggested; a full street address is matched but never
  // suggested, listed or put in a link; a chosen start is on the road, in a lane, facing along it, with no car near
  const ss = await ev(async () => {
    const r = window.__rr,
      F = r.finder,
      c = r.car,
      R = r.world.R,
      T = r.traffic,
      out = {};
    const qs = ['ne 85', 'redmond', 'park', '160', '16120 ne 85th st', '8000 redmond way', 'marymoor', 'elementary', 'avondale'];
    out.addrSuggested = qs
      .flatMap((q) => F.suggest(q).map((i) => i.label))
      .filter((l) => /^\s*\d+\s+\S/.test(l) && !F.items.some((i) => i.label === l && i.kind !== 'address')).length;
    out.addrInSuggest = F.suggest('16120 ne 85th st').length + F.suggest('16120 Northeast 85th Street, Redmond').length;
    out.streetSug = F.suggest('ne 85').filter((i) => i.kind === 'street').length;
    out.linkRoundTrip = F.items.filter((_, k) => k % 97 === 0).every((i) => F.byName(i.label) === i);
    const drive = async (q) => {
      await r.chooseStart(q);
      const ch = r.chosenStart;
      if (!ch) return { q, err: document.querySelector('#startnote').textContent };
      await r.startRun('free');
      r.paused = true;
      let minCar = 1e9;
      for (const t of T.cars) minCar = Math.min(minCar, Math.hypot(t.x - c.x, t.z - c.z));
      const n = R.nearest(c.x, c.z, 10, R.driveable),
        along = n ? Math.abs(-Math.sin(c.yaw) * n.dirx - Math.cos(c.yaw) * n.dirz) : 0;
      const res = {
        kind: ch.kind,
        onRoad: r.world.R.surface(c.x, c.z).onRoad,
        minCar: Math.round(minCar),
        along: +along.toFixed(2),
        link: !!document.querySelector('#startlink'),
        url: location.search,
        note: ch.note ? 1 : 0,
        street: n ? R.name(n.e) : '',
      };
      r.paused = false;
      return res;
    };
    const st =
      F.items.find((i) => i.kind === 'street' && i.name === 'Northeast 85th Street') || F.items.find((i) => i.kind === 'street');
    out.street = await drive(st.label);
    out.place = await drive(F.items.find((i) => i.kind === 'place').label);
    // a real address (read here, never printed): its number and street typed three ways
    const A = await F.loadAddresses(),
      key = [...A.keys()].find((k) => k === '85 ne st') || [...A.keys()][0],
      a = A.get(key)[Math.floor(A.get(key).length / 2)];
    const road = F.items.find((i) => i.kind === 'street' && i.key === key),
      nm = road ? road.name : 'NE 85th St';
    const forms = [
      `${a[0]} ${nm}`,
      `${a[0]} ${nm.toLowerCase()}, Redmond, WA 98052`,
      `${a[0]} ${nm.replace(/Northeast/i, 'NE').replace(/Street/i, 'St')}`,
    ];
    out.addr = [];
    for (const f of forms) {
      const d = await drive(f);
      d.dist = Math.round(Math.hypot(c.x - a[1], c.z - a[2]));
      d.sameStreet = !road || d.street === road.name;
      d.url = d.url.includes(String(a[0]));
      out.addr.push(d);
    }
    const miss = await drive(`${a[0] + 1} ${nm}`);
    out.near = { note: miss.note, kind: miss.kind };
    out.none = await drive('16120 Nowhere Imaginary Street');
    await r.chooseStart('');
    return out;
  });
  const addrOk = ss.addr.every(
    (d) =>
      d.kind === 'address' && d.onRoad && d.dist < 60 && d.sameStreet && !d.link && !d.url && d.minCar >= 60 && d.along > 0.8,
  );
  check(
    ss.addrSuggested === 0 && ss.addrInSuggest === 0 && ss.streetSug > 0 && ss.linkRoundTrip,
    'start search suggests streets and places but never an address, and every choice can be found again from its link',
    JSON.stringify({ a: ss.addrSuggested, b: ss.addrInSuggest, s: ss.streetSug, l: ss.linkRoundTrip }),
  );
  check(
    [ss.street, ss.place].every((d) => d.onRoad && d.minCar >= 60 && d.along > 0.8 && d.link),
    'a chosen street or place starts on the road, in a lane, facing along it, with no car within 60 m',
    JSON.stringify([ss.street, ss.place]),
  );
  check(
    addrOk && ss.near.kind === 'address' && ss.near.note === 1 && ss.none.err,
    'a typed address (any common spelling, with or without city and zip) starts on the road in front of it and never goes in the link; a missing number starts at the nearest one and says so',
    JSON.stringify({ addr: ss.addr.map((d) => ({ ...d, street: undefined })), near: ss.near, none: !!ss.none.err }),
  );
  // a failed address download is tried again on the next typed address (a fresh search object, so the shared one keeps its list)
  {
    const retry = await ev(async () => {
      const r = window.__rr,
        f0 = window.fetch,
        F = new r.finder.constructor(r.world.D, r.world.R, () => null);
      let fails = 1;
      window.fetch = (u, o) =>
        String(u).includes('addresses.bin') && fails-- > 0 ? Promise.reject(new TypeError('offline')) : f0(u, o);
      try {
        const q = '15670 NE 85th St',
          a = await F.resolve(q),
          b = await F.resolve(q);
        return { first: a.error ? 'error' : a.kind, second: b.error ? 'error' : b.kind };
      } finally {
        window.fetch = f0;
      }
    });
    check(
      retry.first === 'error' && retry.second === 'address',
      'a failed address download shows a message and is tried again on the next typed address',
      JSON.stringify(retry),
    );
  }
  {
    // the shipped address file holds street names, house numbers and points only: no names, units, postcodes or sources
    const zb = (await import('node:zlib')).inflateSync(fs.readFileSync(path.join(root, 'data', 'addresses.bin')));
    const hl = zb.readUInt32LE(4),
      head = JSON.parse(zb.subarray(8, 8 + hl).toString()),
      N = head.counts.reduce((x, y) => x + y, 0);
    const streetLike =
      /^(North|South|East|West|Northeast|Northwest|Southeast|Southwest|[0-9]+[A-Z]*|[A-Z][A-Za-z'-]*)( [A-Za-z0-9'-]+)* (Street|Avenue|Road|Place|Way|Court|Lane|Drive|Terrace|Circle|Alley|Boulevard|Parkway|Route|Crescent|Loop|Trail|Highway|Northeast|Northwest|Southeast|Southwest|North|South|East|West)$/;
    const odd = head.streets.filter((n) => !streetLike.test(n));
    check(
      zb.subarray(0, 4).toString() === 'RRA1' &&
        Object.keys(head).join() === 'streets,counts' &&
        zb.length === 8 + hl + N * 12 &&
        odd.length === 0,
      'the address file holds only street names, house numbers and points',
      JSON.stringify({ keys: Object.keys(head), streets: head.streets.length, addresses: N, odd: odd.slice(0, 5) }),
    );
  }
  {
    // names short enough for a sign or the order line, cut where the name itself breaks: never inside a word, and no
    // note after a bar, colon, slash or bracket ("Cafeteri", "Papa Murphy's | Take 'N' Bake Pizza" before)
    const P = JSON.parse(fs.readFileSync(path.join(root, 'data', 'places.json'), 'utf8')).places,
      S = JSON.parse(fs.readFileSync(path.join(root, 'data', 'signs.json'), 'utf8'));
    const cut = P.map((p) => p[0])
      .concat(S.map((s) => s[0]))
      .filter((n) => n.length > 48 || /\s\|\s|:\s|\s\/\s|\s\(|\b(cafeteri|programmi|redmon|cent)$|\b(and|of|the|&)$/i.test(n));
    check(
      cut.length === 0,
      'place and shop names are whole: at most 48 letters, cut only between words, with no added notes',
      JSON.stringify(cut.slice(0, 6)),
    );
  }
  {
    // shop and restaurant names as people see them on the shop: no company-register suffix, "Dba", register number or
    // all-capitals; charities filed as food are no takeout pickup
    const P = JSON.parse(fs.readFileSync(path.join(root, 'data', 'places.json'), 'utf8')).places,
      S = JSON.parse(fs.readFileSync(path.join(root, 'data', 'signs.json'), 'utf8'));
    const names = P.map((p) => p[0]).concat(S.map((s) => s[0]));
    const bad = names.filter(
      (n) =>
        /\b(llc|inc|corp|corporation|ltd|pllc|dba)\b\.?$|\bdba\b|\d{5,}|^(redmond|bellevue|kirkland|woodinville|sammamish)(,? ?wa)?$/i.test(
          n,
        ) ||
        (/[A-Z]{5,}/.test(n) && n === n.toUpperCase()),
    );
    const charityFood = P.filter((p) => p[4] && /hopelink|food bank/i.test(p[0])).map((p) => p[0]);
    check(
      bad.length === 0 && charityFood.length === 0,
      'shop names read as on the shop (no "LLC", "Dba", register numbers or all capitals), and no charity is a takeout pickup',
      JSON.stringify({ names: names.length, bad: bad.slice(0, 6), charityFood }),
    );
  }
  // the first quality level from the graphics chip's name: every Intel Arc, and the newer ones by number, start on High
  {
    const lv = await ev(() => {
      const f = window.__rr.levelFor;
      return [
        'ANGLE (Intel, Intel(R) Arc(TM) B390 Graphics (0x0000E20B) Direct3D11 vs_5_0 ps_5_0, D3D11)',
        'Mesa Intel(R) Arc(tm) Graphics (MTL)',
        'Intel(R) Arc(TM) A770 Graphics',
        'Intel(R) Arc(TM) 140V GPU (16GB)',
        'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU)',
        'Intel(R) UHD Graphics 620',
        'Mesa Intel(R) Graphics (ADL GT2)',
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
      ].map((r) => f(r, 8, ''));
    });
    check(
      lv.join() === 'high,high,high,high,high,med,med,lite',
      'the first quality level from the chip name: Intel Arc (A, B and newer) and RTX start on High, other Intel chips on Medium, software on Lite',
      lv.join(),
    );
  }
  // a stored graphics setting that is not a level falls back to automatic instead of stopping the game at start
  {
    const qn = await ev(() => ['bogus', 'constructor', 'high', 'lite', 'auto', ''].map((v) => window.__rr.qualityName(v)));
    check(
      qn.join() === 'auto,auto,high,lite,auto,auto',
      'a stored graphics setting that is not a level (edited by hand, or by another page on the site) starts on automatic',
      qn.join(),
    );
  }
  // crossing stripes are averaged over each pixel in both road shaders (High and Lite), so far off or at a slant they fade
  // to grey instead of breaking into scattered white dots
  const cwf = await p.evaluate(async () => {
    const t = await (await fetch('game.js')).text();
    return {
      filtered: t.split('clamp((Fa - Fb) / sw, 0.0, 1.0)').length - 1,
      raw: t.split('step(0.5, fract((across + cL) / 1.2))').length - 1,
    };
  });
  check(
    cwf.filtered >= 2 && cwf.raw === 0,
    'crossing stripes are smoothed per pixel on High and Lite (no scattered dots)',
    JSON.stringify(cwf),
  );
  // traffic sliding over a bridge's end in rain and wet snow never dips into the road
  const BEC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'bridgeend.js'), 'utf8');
  const bec = await p.evaluate(`(${pageFn(BEC)})()`);
  check(
    bec.frames > 100000 && bec.sink === 0,
    'traffic sliding over a bridge end in rain and wet snow never dips into the road',
    JSON.stringify(bec),
  );
  check(foreign.length === 0, 'no requests leave the site (all data is bundled)', foreign.slice(0, 3).join(' '));
  check(errors.length === 0, 'no page errors', errors.slice(0, 3).join(' | '));
};
