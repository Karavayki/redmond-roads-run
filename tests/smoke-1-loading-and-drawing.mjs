// Play-test, part 1: the loading screen; how the city is drawn: ground under roads, roads, far trees, grass, road banks, Lite, the car body and shadow, sidewalks, bends, far ground, tree shadows, the corner map.
// tests/smoke.mjs runs the parts in order on one game page and gives each the shared helpers.
import fs from 'node:fs';
import path from 'node:path';

export default async (t) => {
  const { p, ev, check, port, pageFn } = t;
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
  Object.assign(t, { counts });
};
