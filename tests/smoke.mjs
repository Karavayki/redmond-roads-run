// Headless play-test: serves web/ locally, loads the game in Chromium (software WebGL), plays through
// the main rules by stepping the simulation directly, and fails on any page error or broken rule.
// Run with `npm test` after `npm run build`. Set CHROME_PATH to use another Chromium build.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
let pw;
try {
  pw = await import('playwright');
} catch (e) {
  pw = await import('playwright-core');
}
const { chromium } = pw;

const root = path.resolve('web');
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
};
const server = http
  .createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  })
  .listen(0);
const port = server.address().port;
fs.mkdirSync('smoke-shots', { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
p.setDefaultTimeout(300000);
const errors = [],
  foreign = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
p.on('request', (r) => {
  const u = new URL(r.url());
  if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob'))
    foreign.push(r.url());
});

let failed = 0;
// privacy: the shipped place data names no private person and holds no house numbers
{
  const P0 = JSON.parse(fs.readFileSync(path.join(root, 'data/places.json'), 'utf8')),
    S = JSON.parse(fs.readFileSync(path.join(root, 'data/signs.json'), 'utf8'));
  const P = Object.assign({}, P0, { places: [...P0.places, ...S] }); // the places, and the businesses that carry storefront signs
  const cred =
    /(^|[\s,.(])(MD|M\.D|DDS|DMD|DO|DC|ND|NP|PA-C|RN|ARNP|LMHC|LMFT|LICSW|LMT|LAc|PhD|PsyD|CPA|CFP|Esq|Mr|Mrs|Ms|Dr|Realtor)\.?([\s,.)]|$)/;
  const badNames = P.places.filter((p) => cred.test(p[0])).map((p) => p[0]);
  const streets = new Set(JSON.parse(fs.readFileSync(path.join(root, 'data/meta.json'), 'utf8')).roadNames);
  const numbered = (P.homes || []).filter((h) => !streets.has(h[0])); // a home is labelled with a street name and nothing else
  // the public category lists are the bake's own (tools/placerules.py FOOD_CATS and DEST_CATS, and the storefront
  // categories signs may also carry, tools/signbake.py EXTRA): every shipped place must be on one
  const bakeSrc =
    fs.readFileSync(path.join(root, '..', 'tools', 'placerules.py'), 'utf8') +
    fs.readFileSync(path.join(root, '..', 'tools', 'signbake.py'), 'utf8');
  const catSet = (name) => {
    const m = bakeSrc.match(new RegExp(name + '\\s*=\\s*\\{([^}]*)\\}'));
    return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
  };
  const allowed = new Set([...catSet('FOOD_CATS'), ...catSet('DEST_CATS'), ...catSet('EXTRA'), 'building']); // 'building': named buildings, added on their own
  const offList = P.places.filter((p) => !allowed.has(p[1])).map((p) => p[1]);
  const health = P.places.filter((p) =>
    /health|clinic|medical|dental|therap|counsel|chiropract|massage|real_estate|attorney|legal|personal|beauty|home_service|professional_service|financial_service/.test(
      p[1],
    ),
  );
  console.log(
    (badNames.length ? 'FAIL ' : 'ok   ') +
      'no place name carries a personal title or credential' +
      (badNames.length ? `  (${badNames.slice(0, 3).join(', ')})` : ''),
  );
  console.log(
    (numbered.length || P.addresses ? 'FAIL ' : 'ok   ') +
      'home drop-offs name only a street, no house numbers' +
      `  (${(P.homes || []).length} streets points)`,
  );
  console.log((health.length ? 'FAIL ' : 'ok   ') + 'no health, personal-service or practitioner places are shipped');
  console.log(
    (offList.length || allowed.size < 40 ? 'FAIL ' : 'ok   ') +
      'every shipped place is in a category on the public list' +
      `  (${allowed.size} categories${offList.length ? '; not on it: ' + [...new Set(offList)].slice(0, 5).join(', ') : ''})`,
  );
  failed +=
    (badNames.length ? 1 : 0) +
    (numbered.length || P.addresses ? 1 : 0) +
    (health.length ? 1 : 0) +
    (offList.length || allowed.size < 40 ? 1 : 0);
}
const check = (ok, what, extra = '') => {
  console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? `  (${extra})` : ''));
  if (!ok) failed++;
};
const ev = (fn, arg) => p.evaluate(fn, arg);
// a check file from tests/ is one function expression, run in the game page: its source without the comment above it
// and without a closing semicolon
const pageFn = (src) =>
  src
    .replace(/^(\s*\/\/[^\n]*\n)+/, '')
    .trim()
    .replace(/;$/, '');
const shot = async (name) => {
  try {
    await ev(() => window.__rr.render(0.5));
    await p.screenshot({ path: `smoke-shots/${name}.png`, timeout: 60000 });
  } catch (e) {
    console.log(`note screenshot ${name} skipped (${e.name})`);
  }
};

// the loading screen, as the player sees it: each text it shows and the bar's width, read just before every frame is drawn
await p.addInitScript(() => {
  window.__load = { texts: [], widths: [] };
  const look = () => {
    const b = document.querySelector('#loadbar i'),
      t = document.querySelector('#loadtxt');
    if (b && t) {
      const L = window.__load;
      if (L.texts[L.texts.length - 1] !== t.textContent) L.texts.push(t.textContent);
      const w = parseFloat(b.style.width) || 0;
      if (L.widths[L.widths.length - 1] !== w) L.widths.push(w);
    }
    if (!document.querySelector('#menu.show')) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
await p.goto(`http://127.0.0.1:${port}/index.html`);
await p.waitForFunction(() => window.__rr && document.querySelector('#menu.show'));
{
  const L = await p.evaluate(() => ({
    ...window.__load,
    log: window.__rr.loadLog,
    bake: window.__rr.bakeNote,
    used: window.__rr.usedBake,
    loadMs: window.__rr.loadMs,
    city: window.__rr.cityMs,
  }));
  const want = [
    'Downloading the map',
    'Reading the map',
    'Smoothing the bends of',
    'Laying',
    'Setting',
    'Preparing the graphics card',
    'Ready',
  ];
  // every step is named in turn; each one that lasts long enough to read (a fifth of a second) is on screen while it runs
  const missing = want
      .filter((w) => !L.log.some(([t]) => t.startsWith(w)))
      .concat(
        L.log
          .filter(([t, at], i) => i + 1 < L.log.length && L.log[i + 1][1] - at >= 200 && !L.texts.includes(t))
          .map(([t]) => 'not shown: ' + t),
      ),
    back = L.widths.some((w, i) => i && w < L.widths[i - 1]);
  check(
    L.used && L.bake === 'used',
    "the city's slow start-up steps are read back from the stored bake",
    JSON.stringify({ bake: L.bake, loadMs: L.loadMs, city: L.city }),
  );
  const sk = await ev(() => {
    const r = window.__rr,
      w = r.world,
      st = r.skyMapSteps(w.T, w.B, w.trees);
    st.step(Infinity);
    const a = st.result().data,
      b = w.sky.data;
    let off = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) off++;
    return { off, n: a.length };
  });
  check(
    sk.off === 0,
    'the sky light worked out in the background thread is the same as worked out on the page',
    JSON.stringify(sk),
  );
  check(
    !missing.length && !back && L.widths[L.widths.length - 1] === 100,
    'the loading screen names each real step as it runs, and its bar only moves forward, to the end',
    missing.length ? 'missing: ' + missing.join(', ') : `${L.texts.length} steps shown`,
  );
}
await ev(() => {
  window.__rr.paused = true;
});
const counts = await ev(() => {
  const w = window.__rr.world;
  return {
    b: w.B.list.length,
    e: w.R.edges.length,
    props: w.props.n,
    trees: w.trees.real.length / 4,
    water: w.D.water.length,
    places: window.__rr.game.pickups.length,
    dests: window.__rr.game.dests.length,
    hmin: w.D.heights.reduce((a, b) => Math.min(a, b), 1e9),
    hmax: w.D.heights.reduce((a, b) => Math.max(a, b), -1e9),
  };
});
check(
  counts.b > 40000 && counts.e > 30000 && counts.props > 10000,
  'Overture data loaded',
  `${counts.b} buildings, ${counts.e} road pieces, ${counts.props} street props`,
);
check(
  counts.places > 300 && counts.dests > 2000,
  'pickups and destinations snapped to roads',
  `${counts.places} pickups, ${counts.dests} destinations`,
);
// close up (full detail) no ground may cover a road at all; the coarser far ground keeps its real shape, and roads
// are drawn in front of it by a depth offset that grows with distance (about 2 m where level 2 starts, 1.1 km out,
// about 9 m where level 4 starts, 2.2 km out), so there a road is only covered where the ground rises above it by more
const cover = await ev(() => {
  const W = window.__rr.world;
  return { 1: W.coverReport([1], 0.01, true)[1], 2: W.coverReport([2], 2.0)[2], 4: W.coverReport([4], 8.0)[4] };
}); // close up: every metre of every road, 1 cm, banks included
check(
  cover[1].covered <= cover[1].samples * 0.00001 &&
    cover[1].samples > 1e7 &&
    [2, 4].every((l) => cover[l].covered <= cover[l].samples * 0.0002),
  'no ground pokes through any road or sidewalk at any terrain detail level',
  `${cover[1].samples} samples near, ${cover[2].samples} far; covered ${cover[1].covered}/${cover[2].covered}/${cover[4].covered}${cover[1].covered ? ' worst ' + JSON.stringify(cover[1].worst.slice(0, 3)) : ''}`,
);
// roads as drawn: divided roads, overlaps, objects on roads, tyres on the surface, one-way traffic and routes
await ev(async () => {
  await window.__rr.startRun('free');
});
const RC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'roadchecks.js'), 'utf8');
const rc = await p.evaluate(`(${pageFn(RC)})({})`);
check(
  rc.centreLinePairs === 0,
  'no divided road is drawn as two side-by-side roads with centre lines',
  `${rc.centreLinePairs} pairs`,
);
check(
  rc.overlap.inside <= 12,
  'parallel roads do not overlap',
  `${rc.overlap.inside} of ${rc.overlap.samples} edge samples inside another road${rc.overlap.inside ? ', e.g. ' + JSON.stringify(rc.overlap.worst.slice(0, 2)) : ''}`,
);
check(
  rc.onRoad.props === 0 && rc.onRoad.trees === 0,
  'no lamp post, sign, hydrant, bench or tree trunk stands on a road or in a junction',
  `${rc.onRoad.propsChecked} props and ${rc.onRoad.treesChecked} trees checked; on a road: ${rc.onRoad.props} props, ${rc.onRoad.trees} trees`,
);
const MK = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'markingchecks.js'), 'utf8');
const mk = await p.evaluate(`(${pageFn(MK)})()`);
check(
  mk.crossings > 1000 && mk.half === 0 && mk.inJunction === 0 && mk.short === 0,
  'pedestrian crossings run kerb to kerb, through the median opening on a divided road, clear of the junction',
  `${mk.crossings} crossings, ${mk.half} that would stop at a median, ${mk.inJunction} inside a junction, ${mk.short} on roads too short`,
);
check(
  mk.openings > 100 &&
    mk.closedAtStreet === 0 &&
    mk.dividedCrossings > 20 &&
    mk.unpaired <= Math.ceil(mk.dividedCrossings * 0.03),
  'medians open wherever a street meets a divided road from across, and a crossing on one half has its partner on the other',
  `${mk.openings} openings, ${mk.closedAtStreet} streets blocked by a median; ${mk.dividedCrossings} crossings on divided roads, ${mk.unpaired} without a partner found`,
);
check(
  mk.medianSpill < mk.medianPts * 0.01,
  'the concrete of a median stays off the lanes of the carriageway beside it',
  `${mk.medianSpill} of ${mk.medianPts} median points spill onto lanes; ${mk.medianCuts} cut back to the real gap`,
);
// far trees: each far card shows its tree upright, matching the tree's own outline seen from the side (upside down,
// far woods showed as dark blocks under rows of bare trunks): the card's outline and the tree's outline overlap well,
// and much better than the card's outline turned upside down would
const imp = await ev(() => {
  const r = window.__rr,
    T = r.THREE,
    R = r.renderer,
    kit = r.world.kit,
    n = kit.far.length,
    S = 96;
  const t2 = new T.WebGLRenderTarget(S, S),
    px = new Uint8Array(S * S * 4),
    prev = R.getRenderTarget(),
    cc = new T.Color();
  R.getClearColor(cc);
  const ca = R.getClearAlpha();
  const mask = (obj, h) => {
    const sc = new T.Scene();
    sc.add(obj);
    const cam = new T.OrthographicCamera(-h * 0.6, h * 0.6, h + 0.6, -0.6, -50, 50);
    cam.position.set(0, 0, 10);
    R.setRenderTarget(t2);
    R.setClearColor(0x000000, 0);
    R.clear();
    R.render(sc, cam);
    R.readRenderTargetPixels(t2, 0, 0, S, S, px);
    return Array.from({ length: S * S }, (_, i) => px[4 * i + 3] > 0 || px[4 * i] + px[4 * i + 1] + px[4 * i + 2] > 0);
  };
  const iou = (a, b) => {
    let i = 0,
      u = 0;
    for (let k = 0; k < a.length; k++) {
      if (a[k] && b[k]) i++;
      if (a[k] || b[k]) u++;
    }
    return u ? i / u : 0;
  };
  const flip = (a) => a.map((_, k) => a[(S - 1 - Math.floor(k / S)) * S + (k % S)]);
  const basic = new T.MeshBasicMaterial({ map: kit.atlas, vertexColors: true, alphaTest: 0.5, side: T.DoubleSide }),
    cardMat = new T.MeshBasicMaterial({ map: kit.farTex, alphaTest: 0.42, side: T.DoubleSide });
  const res = [];
  for (let i = 0; i < n; i++) {
    const h = kit.dims[i].h;
    const tree = mask(new T.Mesh(kit.near[i], basic), h),
      card = mask(new T.Mesh(kit.far[i], cardMat), h);
    res.push([+iou(tree, card).toFixed(2), +iou(tree, flip(card)).toFixed(2)]);
  }
  R.setRenderTarget(prev);
  R.setClearColor(cc, ca);
  t2.dispose();
  basic.dispose();
  cardMat.dispose();
  return res;
});
check(
  imp.every(([up, down]) => up > 0.35 && up > down + 0.1),
  "far tree cards show their trees upright, matching each tree's outline",
  JSON.stringify(imp),
);

// grass placing: each tile looks once at which roads can reach it, whether a shore crosses it and which buildings
// and building edges are near, then tests its blades against those alone (and asks each road once, with the verge's
// margin); it must give exactly the blades that testing every blade against everything gives, in less time
const gt = await ev(() => {
  const g = window.__rr.grass,
    spots = [
      [-3399, 875],
      [-3000, -600],
      [0, 0],
      [1200, 1800],
      [-1500, 2500],
      [2500, -1500],
      [-3282, 160],
      [500, -2500],
    ];
  const run = (plain) => {
    const keep = g.tiles;
    g.tiles = new Map();
    let h = 0,
      n = 0;
    const t0 = performance.now();
    for (const [sx, sz] of spots)
      for (let a = -3; a <= 3; a++)
        for (let b = -3; b <= 3; b++)
          for (const f of [false, true]) {
            const t = g.tile(Math.floor(sx / 8) + a, Math.floor(sz / 8) + b, f, plain);
            n += t.ks.length;
            for (let i = 0; i < t.mats.length; i++) h = (h * 31 + Math.round(t.mats[i] * 1000)) | 0;
            for (let i = 0; i < t.cols.length; i++) h = (h * 7 + Math.round(t.cols[i] * 1e4)) | 0;
            for (const k of t.ks) h = (h * 17 + k) | 0;
          }
    g.tiles = keep;
    return { h, n, ms: performance.now() - t0 };
  };
  run(false);
  const a = run(true),
    b = run(false);
  return { same: a.h === b.h && a.n === b.n, blades: b.n, plainMs: Math.round(a.ms), fastMs: Math.round(b.ms) };
});
check(
  gt.same && gt.blades > 10000 && gt.fastMs < gt.plainMs,
  'grass tiles give the same blades with one look per tile at nearby roads and shores, in less time',
  JSON.stringify(gt),
);

// road banks: each road looks once at the other roads' pieces near it and tests only the bank points that lie by one;
// the banks must come out exactly as testing every point gives
const bk = await ev(() => {
  const R = window.__rr.world.R,
    E = R.edges,
    pick = [];
  for (let i = 0; i < E.length; i += 9) pick.push(E[i]);
  const run = (plain) => {
    R.plainBanks = plain;
    let h = 0,
      banks = 0;
    const t0 = performance.now();
    for (const e of pick) {
      const keep = e._sk;
      delete e._sk;
      delete e._skS;
      const sk = R.skirt(e);
      if (sk) {
        banks++;
        for (const a of [sk.needL, sk.needR]) for (const v of a) h = (h * 31 + (v ? 1 : 2)) | 0;
        for (const a of [sk.Lo, sk.Ro])
          for (let j = 0; j < a.length; j += 3)
            h = (h * 31 + (a[j] === a[j] ? Math.round(a[j] * 100) + Math.round(a[j + 1] * 100) : 3)) | 0;
      } else h = (h * 31 + 7) | 0;
      if (keep !== undefined && !plain) e._sk = keep;
    }
    R.plainBanks = false;
    return { h, banks, ms: performance.now() - t0 };
  };
  const a = run(true),
    b = run(false);
  return { same: a.h === b.h, banks: b.banks, roads: pick.length, plainMs: Math.round(a.ms), fastMs: Math.round(b.ms) };
});
check(
  bk.same && bk.banks > 500 && bk.fastMs < bk.plainMs,
  'road banks come out the same when only points by another road are tested, in less time',
  JSON.stringify(bk),
);

// Lite (drawing without a graphics chip) swaps surfaces for plain ones and hides a few; switching back shows again only
// what Lite itself hid: a piece the game hid or showed while Lite was on keeps the game's choice
const lt = await ev(() => {
  const r = window.__rr,
    T = r.THREE,
    a = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()),
    b = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  r.scene.add(a, b);
  b.visible = false;
  r.lite.apply(r.scene, true);
  const plain = a.material.type;
  a.visible = false;
  b.visible = true;
  r.lite.apply(r.scene, false);
  const out = { plain, back: a.material.type, a: a.visible, b: b.visible };
  r.scene.remove(a, b);
  return out;
});
check(
  lt.plain !== 'MeshStandardMaterial' && lt.back === 'MeshStandardMaterial' && !lt.a && lt.b,
  "leaving Lite restores each surface and keeps the game's own hiding and showing",
  JSON.stringify(lt),
);
// door seams and handles lie on the body's skin where it curves in towards the windows (a straight bar at the widest
// point stood up to 8 cm off the side, and read as bits floating beside the car)
const sp = await ev(() => {
  const r = window.__rr,
    T = r.THREE,
    out = {},
    rc = new T.Raycaster();
  for (const spec of r.CARS) {
    const m = r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape]);
    m.updateMatrixWorld(true);
    const skin = [];
    let n = 0,
      worst = 0;
    m.userData.body.traverse((o) => {
      if (o.isMesh && o.material === m.userData.bodyMat && !o.userData.sidePart && o.geometry.attributes.position.count > 400)
        skin.push(o);
    });
    m.traverse((o) => {
      if (!o.isMesh || !o.userData.sidePart) return;
      n++;
      const bb = new T.Box3().setFromObject(o),
        c = bb.getCenter(new T.Vector3()),
        sg = Math.sign(c.x),
        inner = sg > 0 ? bb.min.x : bb.max.x;
      rc.set(new T.Vector3(c.x + sg * 0.3, c.y, c.z), new T.Vector3(-sg, 0, 0));
      const h = rc.intersectObjects(skin, false)[0];
      worst = Math.max(worst, h ? Math.abs(inner) - Math.abs(h.point.x) : 9);
    });
    // no seam piece over a wheel arch's opening (black marks at the arch's edge), and the dark wheelhouse liner
    // inside the skin all round the arch (it stood out where the side narrows towards the ends)
    const AR = m.userData.arch,
      wr = m.userData.wr,
      wz = m.userData.wheels.map((w) => w.piv.position.z),
      v = new T.Vector3();
    let overArch = 0,
      linerOut = 0;
    m.traverse((o) => {
      if (!o.isMesh || !o.userData.sidePart) return;
      const P = o.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        if (wz.some((z) => Math.hypot(v.z - z, v.y - wr) < AR + 0.01)) {
          overArch++;
          break;
        }
      }
    });
    m.traverse((o) => {
      if (
        !o.isMesh ||
        !o.material ||
        o.material.color === undefined ||
        o.material.color.getHex() !== 0x0d0e10 ||
        !o.geometry.attributes.position
      )
        return;
      const P = o.geometry.attributes.position;
      for (let i = 0; i < P.count; i += 3) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        if (v.y < wr + 0.05) continue;
        const sg = Math.sign(v.x);
        rc.set(new T.Vector3(sg * 3, v.y, v.z), new T.Vector3(-sg, 0, 0));
        const h = rc.intersectObjects(skin, false)[0];
        if (h && Math.abs(v.x) > Math.abs(h.point.x) + 0.005) linerOut++;
      }
    });
    out[spec.id] = { n, worstCm: +(worst * 100).toFixed(1), overArch, linerOut };
    m.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
  return out;
});
check(
  Object.values(sp).every((c) => c.n >= 6 && c.worstCm < 3.5 && c.overArch === 0 && c.linerOut === 0),
  'door seams and handles lie on the body, none standing off it or over a wheel arch; the wheelhouse liner inside the body',
  JSON.stringify(sp),
);
// a soft dark patch under the player's car keeps it on the ground: full with no shadows drawn (Low), lighter with
// shadows (a low sun throws the car's shadow off to one side, and the car looked as if it hovered); the wheels show only
// darkness through their spokes (no body colour from behind)
const gpatch = await ev(() => {
  const r = window.__rr,
    was = r.qName || null;
  let cm = null;
  r.scene.traverse((o) => {
    if (o.userData && o.userData.wheels && o.userData.groundPatch && o.parent === r.scene) cm = o;
  });
  if (!cm) return { found: false };
  const gp = cm.userData.groundPatch;
  r.applyQuality('low');
  const low = gp.visible && gp.material.opacity;
  r.applyQuality('high');
  const high = gp.visible && gp.material.opacity;
  r.applyQuality(was || 'auto');
  let backs = 0,
    darkBacks = 0;
  for (const w of cm.userData.wheels)
    w.spin.traverse((o) => {
      if (o.isMesh && o.geometry.type === 'CircleGeometry') {
        backs++;
        if (o.material.side === r.THREE.DoubleSide && o.material.color.getHex() < 0x202020) darkBacks++;
      }
    });
  return { found: true, low, high, backs, darkBacks };
});
check(
  gpatch.found && gpatch.low === 1 && gpatch.high > 0.3 && gpatch.high < 0.8 && gpatch.backs === 4 && gpatch.darkBacks === 4,
  'a soft dark patch under the car (lighter where shadows are drawn); only darkness through the wheel spokes',
  JSON.stringify(gpatch),
);
// sidewalks beside a road stay whole: a sidewalk drawn a little too close to the road moves out past its edge rather
// than losing those pieces (some 24,000 pieces of 3 m were missing, the sidewalk broken into short slabs)
const swg = await ev(() => {
  const w = window.__rr.world,
    SW = w.SW,
    R = w.R;
  let hidden = 0,
    beside = 0;
  for (let id = 0; id < SW.list.length; id++) {
    const V = SW.verts(id);
    for (let j = 0; j < V.length / 9; j++) {
      if (V[9 * j + 4]) continue;
      hidden++;
      const x = V[9 * j],
        z = V[9 * j + 1],
        r = R.nearest(x, z, 12, (e) => e.code <= 7 && !(e.fl & 3));
      if (!r || Math.abs(V[9 * j + 5] * r.dirx + V[9 * j + 6] * r.dirz) < 0.8) continue;
      if ([r.e.a, r.e.b].some((ni) => Math.hypot(x - R.nodes[2 * ni], z - R.nodes[2 * ni + 1]) < R.junctionR(ni) + 3)) continue;
      beside++;
    }
  }
  return { moved: SW.nudged, hidden, beside };
});
check(
  swg.moved > 10000 && swg.beside < 2500,
  'sidewalks beside a road stay whole (moved out past the road edge, not left out)',
  JSON.stringify(swg),
);
// every bend is rounded, gentle ones too: no turn of more than 7 degrees between two pieces of a road's line (a bend
// made of many small turns showed its corners in the edge and centre lines)
const bend = await ev(() => {
  const R = window.__rr.world.R;
  let inner = 0,
    sharp = 0,
    worst = 0;
  for (const e of R.edges) {
    const p = e.pts,
      n = p.length / 2;
    for (let k = 1; k < n - 1; k++) {
      const l1 = Math.hypot(p[2 * k] - p[2 * k - 2], p[2 * k + 1] - p[2 * k - 1]),
        l2 = Math.hypot(p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]);
      if (l1 < 0.5 || l2 < 0.5) continue;
      inner++;
      const th = Math.acos(
        Math.max(
          -1,
          Math.min(
            1,
            ((p[2 * k] - p[2 * k - 2]) * (p[2 * k + 2] - p[2 * k]) +
              (p[2 * k + 1] - p[2 * k - 1]) * (p[2 * k + 3] - p[2 * k + 1])) /
              (l1 * l2),
          ),
        ),
      );
      if (th > 2.6) continue;
      if (th > 0.12) sharp++;
      worst = Math.max(worst, th);
    }
  }
  return { inner, sharp, worstDeg: +(worst * 57.3).toFixed(0) };
});
check(
  bend.inner > 100000 && bend.sharp < bend.inner * 0.02 && bend.worstDeg < 20,
  'every bend is rounded, gentle ones too (few turns over 7 degrees, none over 20)',
  JSON.stringify(bend),
);

// the farthest ground is drawn joined, one piece per 4 x 4 blocks: every block of ground is drawn exactly once, by
// its own piece or by its joined piece, with no gaps (also after the car has moved on)
const farG = await ev(() => {
  const r = window.__rr,
    w = r.world,
    out = [];
  for (const [x, z] of [
    [-3399, 876],
    [1200, 1800],
    [-3399, 876],
  ]) {
    for (let i = 0; i < 30; i++) w.update(x, z, 60);
    const inBlock = new Map();
    for (const b of (w.far || new Map()).values())
      if (b.mesh) for (const c of b.members) if (c.lod === 8) inBlock.set(c, (inBlock.get(c) || 0) + 1);
    let missing = 0,
      twice = 0,
      joined = 0;
    for (const c of w.chunks) {
      if (!c.terrain) continue;
      const n = (c.terrain.visible ? 1 : 0) + (inBlock.get(c) || 0);
      if (n === 0) missing++;
      if (n > 1) twice++;
      if (!c.terrain.visible) joined++;
    }
    out.push({
      missing,
      twice,
      joined,
      pieces: w.terrainGroup.children.filter((m) => m.visible).length,
      blocks: w.chunks.filter((c) => c.terrain).length,
    });
  }
  return out;
});
check(
  farG.every((q) => q.missing === 0 && q.twice === 0 && q.joined > 100 && q.pieces < q.blocks / 2),
  'the far ground is drawn in joined pieces, every block once, with no gaps',
  JSON.stringify(farG),
);

// tree shadows: only the trees that can fall in the sun's shadow square are drawn into the shadow map, from batches
// that the player's camera never draws; every tree whose crown can reach into that square must be among them
const ts = await ev(() => {
  const r = window.__rr,
    w = r.world,
    sun = r.sky.sun,
    T = r.THREE,
    x = -3399,
    z = 876; // in the woods, with their blocks built
  const hour = r.sky.hour;
  r.sky.hour = 14; // the sun well up (the menu's clock runs on, and after dusk there are no shadows to test)
  const q0 = r.qName || 'auto';
  r.applyQuality('high'); // a level that draws shadows (drawing in software the game starts on Lite, which has none)
  let calls = 0;
  for (let i = 0; i < 80 && (i < 8 || w.busy); i++) {
    w.update(x, z, 2000);
    calls++;
  }
  r.sky.update(new T.Vector3(x, w.T.H(x, z), z), 0);
  w.treeShadows.at = null;
  w.treeShadows.update(w.chunks, sun, w.treeVer);
  const cam = sun.shadow.camera;
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
  cam.position.copy(sun.position);
  cam.lookAt(sun.target.position);
  cam.updateMatrixWorld();
  const inv = cam.matrixWorldInverse;
  const have = new Set();
  for (const b of w.treeShadows.pool.values()) {
    if (!b.visible) continue;
    const A = b.instanceMatrix.array;
    for (let i = 0; i < b.count; i++) have.add(Math.round(A[16 * i + 12] * 10) + ',' + Math.round(A[16 * i + 14] * 10));
  }
  let inSquare = 0,
    missing = 0,
    castingInScene = 0;
  const v = new T.Vector3();
  for (const c of w.chunks)
    for (const im of c.trees || []) {
      if (im.castShadow) castingInScene++;
      if (!im.userData.treeCast) continue;
      const A = im.instanceMatrix.array;
      for (let i = 0; i < im.count; i++) {
        v.set(A[16 * i + 12], A[16 * i + 13], A[16 * i + 14]).applyMatrix4(inv);
        if (Math.abs(v.x) > cam.right + 20 || Math.abs(v.y) > cam.top + 20) continue;
        inSquare++;
        if (!have.has(Math.round(A[16 * i + 12] * 10) + ',' + Math.round(A[16 * i + 14] * 10))) missing++;
      }
    }
  let shownToPlayer = 0;
  for (const b of w.treeShadows.pool.values()) if (b.layers.test(r.camera.layers)) shownToPlayer++;
  const near = w.chunks.filter((c) => Math.hypot(c.cx - x, c.cz - z) < 800);
  r.sky.hour = hour;
  r.applyQuality(q0);
  return {
    calls,
    busy: w.busy,
    blocks: near.length,
    withTrees: near.filter((c) => c.trees && c.trees.length).length,
    inSquare,
    missing,
    shadowTrees: w.treeShadows.n,
    castingInScene,
    shownToPlayer,
    shadowLayerOn: cam.layers.isEnabled(w.treeShadows.layer),
  };
});
check(
  ts.inSquare > 20 && ts.missing === 0 && ts.castingInScene === 0 && ts.shownToPlayer === 0 && ts.shadowLayerOn,
  "trees cast shadows from their own shadow batches: every tree in the sun's shadow square, none drawn twice for the player",
  JSON.stringify(ts),
);

// the corner map finds room for its names on every fourth drawing; in between they ride along with the map at the
// same names, and the drawings are quick
const mapLay = await ev(() => {
  const r = window.__rr,
    h = r.hud,
    x = -3282,
    z = 160;
  r.car.place(x, z, 0.7);
  h.mapZoom = 0;
  h._lay = null;
  const sets = [],
    t = [];
  for (let i = 0; i < 12; i++) {
    r.car.yaw += 0.01;
    h._mapForce = true;
    const t0 = performance.now();
    h.drawMap(r.car, r.car.yaw, r.game, 0);
    t.push(performance.now() - t0);
    sets.push((h.mapNames || []).join('/'));
  }
  return {
    sets,
    same: sets.slice(1).filter((q, i) => q === sets[i]).length,
    shown: sets.filter((q) => q).length,
    avgMs: +(t.reduce((a, b) => a + b, 0) / t.length).toFixed(2),
  };
});
check(
  mapLay.shown >= 10 && mapLay.same >= 8,
  'the corner map keeps its names steady between the drawings that place them',
  JSON.stringify({ same: mapLay.same, shown: mapLay.shown, avgMs: mapLay.avgMs, first: mapLay.sets[0] }),
);

// map pieces that never move keep the placement they were built with, so the renderer does not work it out again each
// frame; every one sits where its own position says
const stat = await ev(() => {
  const r = window.__rr,
    w = r.world,
    T = r.THREE,
    m = new T.Matrix4();
  let pieces = 0,
    moving = 0,
    off = 0;
  r.scene.updateMatrixWorld();
  const groups = [w.terrainGroup, ...w.chunks.filter((c) => c.group).map((c) => c.group)];
  for (const g of groups) {
    if (g.matrixAutoUpdate) moving++;
    for (const o of g.children) {
      pieces++;
      if (o.matrixAutoUpdate) moving++;
      m.compose(o.position, o.quaternion, o.scale);
      const a = m.elements,
        b = o.matrixWorld.elements;
      for (let i = 0; i < 16; i++)
        if (Math.abs(a[i] - b[i]) > 1e-6) {
          off++;
          break;
        }
    }
  }
  return { groups: groups.length, pieces, moving, off };
});
check(
  stat.pieces > 300 && stat.moving === 0 && stat.off === 0,
  'still map pieces keep their placement and are not worked out again each frame',
  JSON.stringify(stat),
);

const inB = await ev(() => {
  const W = window.__rr.world,
    B = W.B,
    tl = W.trees,
    t = tl.t,
    tmp = [];
  let trees = 0,
    n = 0;
  for (let i = 0; i < t.nz; i += 3)
    for (let j = 0; j < t.nx; j += 3) {
      if (!tl.mask[i * t.nx + j]) continue;
      tmp.length = 0;
      tl.cellTrees(i, j, tmp);
      for (let q = 0; q < tmp.length; q += 4) {
        n++;
        if (B.insideAny(tmp[q], tmp[q + 1], null)) trees++;
      }
    }
  for (let q = 0; q < tl.real.length; q += 4) {
    n++;
    if (B.insideAny(tl.real[q], tl.real[q + 1], null)) trees++;
  }
  const P = W.props.p;
  let props = 0;
  for (let i = 0; i < P.length / 3; i++) if (B.insideAny(P[3 * i], P[3 * i + 1], null)) props++;
  return { trees, props, n };
});
check(
  inB.trees === 0 && inB.props === 0,
  'no tree or street prop stands inside a building',
  `${inB.n} trees sampled; inside: ${inB.trees} trees, ${inB.props} props`,
);
check(
  rc.playerTyres.sunk === 0 && rc.playerTyres.floating === 0,
  "the player's tyres sit on the drawn road on streets, slopes, junctions, bridges and under bridges",
  `${rc.playerTyres.spots} spots ${JSON.stringify(rc.playerTyres.kinds)}; sunk ${rc.playerTyres.sunk}, floating ${rc.playerTyres.floating}, worst ${rc.playerTyres.worstSunk}/${rc.playerTyres.worstFloat} m${rc.playerTyres.bad.length ? ' ' + JSON.stringify(rc.playerTyres.bad.slice(0, 2)) : ''}`,
);
check(
  rc.trafficTyres.sunk === 0 && rc.trafficTyres.floating === 0 && rc.trafficTyres.cars > 20,
  'traffic tyres sit on the drawn road',
  `${rc.trafficTyres.cars} cars; sunk ${rc.trafficTyres.sunk}, floating ${rc.trafficTyres.floating}${rc.trafficTyres.bad.length ? ' ' + JSON.stringify(rc.trafficTyres.bad.slice(0, 2)) : ''}`,
);
check(
  rc.trafficWrongWay.wrong === 0 && rc.routes && rc.routes.against === 0 && rc.routes.routes > 40,
  'traffic and delivery routes follow one-way roads',
  `${rc.trafficWrongWay.oneway} cars on one-way roads, ${rc.trafficWrongWay.wrong} wrong way; ${rc.routes ? rc.routes.routes : 0} routes, ${rc.routes ? rc.routes.against : '?'} legs against the flow`,
);
await ev(() => {
  window.__rr.toMenu && window.__rr.toMenu();
});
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
  skin.every((c) => c.tuck > 0 && c.tuck < 0.08 && c.gap > 0.02 && c.gap < 0.12 && c.ride < 0.3 && c.room > 0.04 && c.hang === 0),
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
        const local = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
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
  o.mute = [r.audio.muted !== was, document.querySelector('#sbtn').textContent === (r.audio.muted ? 'Sound: off' : 'Sound: on')];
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
check(s.far[0] < s.far[1], 'Low and High quality set different view distances through one path (row 30)', JSON.stringify(s.far));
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
  (d) => d.kind === 'address' && d.onRoad && d.dist < 60 && d.sameStreet && !d.link && !d.url && d.minCar >= 60 && d.along > 0.8,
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
// starting without a graphics chip: a clear page with steps when there is no 3D at all, never a blank screen; the
// game still starts when the browser refuses the fast chip, and on software drawing it starts light
{
  const { noGpuChecks } = await import(new URL('./nogpu.mjs', import.meta.url).href);
  const ng = await noGpuChecks(chromium, `http://127.0.0.1:${port}/index.html`, process.env.CHROME_PATH);
  check(
    ng.off.shown &&
      ng.off.steps >= 4 &&
      ng.off.loadingGone &&
      ng.off.retry &&
      ng.off.errors.length === 0 &&
      ng.off.dataRequests === 0 &&
      /enable-unsafe-swiftshader/.test(ng.off.text),
    'with WebGL off, a page explains why and lists exact steps (no blank screen, no map download)',
    JSON.stringify({ ...ng.off, text: ng.off.text.slice(0, 120) }),
  );
  check(
    ng.picky.started && !ng.picky.nogl && ng.picky.errors.length === 0,
    'a browser that refuses the fast-chip and smoothed-edge requests still starts the game',
    JSON.stringify(ng.picky),
  );
  check(
    ng.soft.soft && ng.soft.level === 'lite' && ng.soft.px[0] * ng.soft.px[1] <= 480 * 270 + 1000 && ng.soft.errors.length === 0,
    'drawing in software, the game starts on Lite with the 3D picture at 480 by 270',
    JSON.stringify(ng.soft),
  );
}
await browser.close();
server.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
