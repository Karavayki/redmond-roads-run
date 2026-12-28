// Map-wide checks of roads as they are drawn, run inside the game page by the play-test (tests/smoke.mjs).
// This file is one function expression, evaluated in the page. It reads only the loaded world, so it can also
// count the same things on an older build of the game for a before/after comparison.
async (opts = {}) => {
  const r = window.__rr,
    W = r.world,
    R = W.R,
    T = W.T,
    E = R.edges,
    N = R.nodes;
  const sides = (e, k, t) => {
    if (e.side) {
      const n = e.pts.length / 2,
        a = Math.min(k, n - 1),
        b = Math.min(k + 1, n - 1),
        s = e.side;
      return [0, 1, 2, 3].map((i) => s[4 * a + i] + (s[4 * b + i] - s[4 * a + i]) * t);
    }
    const h = e.w / 2;
    return [h, h, h, h];
  };
  const centre = (e) => (e.mode !== undefined ? e.mode === 1 || e.mode === 2 : e.code <= 4) && !(e.fl & 2);
  const out = {};
  // every piece of every drivable road, in a coarse grid
  const C = 24,
    grid = new Map(),
    key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  const gridAll = new Map(); // every drawn road (tracks too), for surface heights
  E.forEach((e, ei) => {
    const p = e.pts;
    for (let k = 0; k < p.length / 2 - 1; k++) {
      if (Math.hypot(p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]) < 0.05) continue;
      const Lp = Math.hypot(p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]),
        ns = Math.ceil(Lp / (C / 2)),
        keys = new Set();
      for (let q = 0; q <= ns; q++)
        keys.add(key(p[2 * k] + ((p[2 * k + 2] - p[2 * k]) * q) / ns, p[2 * k + 1] + ((p[2 * k + 3] - p[2 * k + 1]) * q) / ns));
      for (const kk of keys)
        for (const g of e.code <= 7 ? [grid, gridAll] : [gridAll]) {
          let l = g.get(kk);
          if (!l) g.set(kk, (l = []));
          l.push(ei, k);
        }
    }
  }); // long pieces go in every cell they cross
  const near = (x, z, rad, f, g = grid) => {
    const c = Math.ceil(rad / C) + 1;
    for (let a = -c; a <= c; a++)
      for (let b = -c; b <= c; b++) {
        const l = g.get(key(x, z) + a * 100003 + b);
        if (l) for (let i = 0; i < l.length; i += 2) f(l[i], l[i + 1]);
      }
  };
  const proj = (e, k, x, z) => {
    const p = e.pts,
      ax = p[2 * k],
      az = p[2 * k + 1],
      dx = p[2 * k + 2] - ax,
      dz = p[2 * k + 3] - az,
      L = Math.max(Math.hypot(dx, dz), 1e-6),
      ux = dx / L,
      uz = dz / L;
    const al = (x - ax) * ux + (z - az) * uz;
    return { t: al / L, al, L, ux, uz, across: (x - ax) * -uz + (z - az) * ux };
  };
  const adjacent = (a, b) => a.a === b.a || a.a === b.b || a.b === b.a || a.b === b.b;

  // 1. parallel roads that both carry a yellow centre line, side by side (a divided road drawn as two two-way roads)
  {
    const pairs = new Set();
    E.forEach((e, ei) => {
      if (!centre(e)) return;
      const p = e.pts;
      for (let k = 0; k < p.length / 2 - 1; k++) {
        const x = (p[2 * k] + p[2 * k + 2]) / 2,
          z = (p[2 * k + 1] + p[2 * k + 3]) / 2,
          me = proj(e, k, x, z);
        near(x, z, 30, (oj, ok) => {
          if (oj === ei) return;
          const o = E[oj];
          if (!centre(o) || adjacent(e, o)) return;
          const q = proj(o, ok, x, z);
          if (q.t < 0 || q.t > 1) return;
          if (Math.abs(me.ux * q.ux + me.uz * q.uz) < 0.9) return;
          const d = Math.abs(q.across);
          if (d > 1.5 && d < 25) pairs.add(Math.min(ei, oj) + ':' + Math.max(ei, oj));
        });
      }
    });
    out.centreLinePairs = pairs.size;
  }
  // 2. drawn road surface lying inside another, parallel road that is not connected to it (overlapping ribbons)
  {
    let n = 0,
      bad = 0;
    const worst = [];
    E.forEach((e, ei) => {
      if (e.code > 6 || e.fl & 2) return;
      const p = e.pts;
      for (let k = 0; k < p.length / 2 - 1; k++)
        for (const t of [0.25, 0.75]) {
          const sd = sides(e, k, t),
            ax = p[2 * k],
            az = p[2 * k + 1],
            dx = p[2 * k + 2] - ax,
            dz = p[2 * k + 3] - az,
            L = Math.hypot(dx, dz) || 1e-6;
          if (L < 3) continue;
          for (const s of [-sd[0] * 0.8, sd[2] * 0.8]) {
            const x = ax + dx * t + (-dz / L) * s,
              z = az + dz * t + (dx / L) * s;
            n++;
            let hit = false;
            near(x, z, 20, (oj, ok) => {
              if (hit || oj === ei) return;
              const o = E[oj];
              if (o.code > 6 || o.fl & 2 || adjacent(e, o)) return;
              const q = proj(o, ok, x, z);
              if (q.t < 0.05 || q.t > 0.95) return;
              if (Math.abs((dx * q.ux + dz * q.uz) / L) < 0.85) return;
              const so = sides(o, ok, q.t);
              if (q.across > -so[0] + 0.25 && q.across < so[2] - 0.25) hit = true;
            });
            if (hit) {
              bad++;
              if (worst.length < 6) worst.push([Math.round(x), Math.round(z)]);
            }
          }
        }
    });
    out.overlap = { samples: n, inside: bad, worst };
  }
  // drivable surface test, written out here so it matches what is drawn in any build
  const jr = new Map();
  const junction = (ni) => {
    if (jr.has(ni)) return jr.get(ni);
    let w = 0,
      br = false;
    if (R.deg[ni] >= 3 || R.deg[ni] === 1)
      for (const ei of R.adj[ni]) {
        const e = E[ei];
        if (e.code > 7) continue;
        w = Math.max(w, e.w);
        if (e.fl & 2) br = true;
      }
    const v = br ? 0 : w * 0.55;
    jr.set(ni, v);
    return v;
  };
  const onRoad = (x, z, m) => {
    let hit = false;
    near(x, z, 20, (ei, k) => {
      if (hit) return;
      const e = E[ei];
      const q = proj(e, k, x, z);
      if (q.al < 0 || q.al > q.L) return;
      const sd = sides(e, k, q.t),
        mL = sd[0] - sd[1] >= 1.6 ? sd[1] : sd[0],
        mR = sd[2] - sd[3] >= 1.6 ? sd[3] : sd[2];
      if (q.across > -mL - m && q.across < mR + m) hit = true;
      for (const ni of [e.a, e.b]) {
        const rr = junction(ni);
        if (rr > 0 && Math.hypot(x - N[2 * ni], z - N[2 * ni + 1]) < rr + m) hit = true;
      }
    });
    return hit;
  };
  // 3. street props and tree trunks standing on a road or in a junction
  {
    const P = W.props.p,
      info = [0.35, 0.4, 0.4, 1.4, 0.4, 0.9, 0.3, 0.4, 0.25, 0.5];
    let props = 0;
    const kinds = {};
    const worst = [];
    for (let i = 0; i < P.length / 3; i++)
      if (onRoad(P[3 * i], P[3 * i + 1], info[P[3 * i + 2]])) {
        props++;
        kinds[P[3 * i + 2]] = (kinds[P[3 * i + 2]] || 0) + 1;
        if (worst.length < 6) worst.push([Math.round(P[3 * i]), Math.round(P[3 * i + 1]), P[3 * i + 2]]);
      }
    let trees = 0,
      treeN = 0;
    const tl = W.trees,
      t = tl.t,
      tmp = [];
    for (let i = 0; i < t.nz; i++)
      for (let j = 0; j < t.nx; j++) {
        if (!tl.mask[i * t.nx + j]) continue;
        tmp.length = 0;
        tl.cellTrees(i, j, tmp);
        for (let q = 0; q < tmp.length; q += 4) {
          treeN++;
          if (tmp[q + 2] !== 2 && onRoad(tmp[q], tmp[q + 1], 0.3)) trees++;
        }
      }
    for (let q = 0; q < tl.real.length; q += 4) {
      treeN++;
      if (tl.real[q + 2] !== 2 && onRoad(tl.real[q], tl.real[q + 1], 0.3)) trees++;
    }
    out.onRoad = { props, kinds, worst, trees, treesChecked: treeN, propsChecked: P.length / 3 };
  }
  // 4. tyres on the drawn surface: the player's car at many road spots (slopes, junctions, bridges, under bridges)
  //    and every traffic car, compared with the road triangles and junction discs as drawn
  if (opts.cars !== false) {
    const tri = (x, z, a, b, c) => {
      const v0x = b[0] - a[0],
        v0z = b[2] - a[2],
        v1x = c[0] - a[0],
        v1z = c[2] - a[2],
        v2x = x - a[0],
        v2z = z - a[2];
      const den = v0x * v1z - v1x * v0z;
      if (Math.abs(den) < 1e-9) return NaN;
      const u = (v2x * v1z - v1x * v2z) / den,
        v = (v0x * v2z - v2x * v0z) / den;
      if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) return NaN;
      return a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v;
    };
    const drawn = (x, z, lim) => {
      let best = T.H(x, z);
      const seen = new Set();
      near(
        x,
        z,
        20,
        (ei) => {
          if (seen.has(ei)) return;
          seen.add(ei);
          const e = E[ei];
          const { L, Rr } = R.ribbon(e);
          const V = (A, j) => A.subarray(3 * j, 3 * j + 3); // the ribbon keeps flat [x, y, z, ...] lists
          for (let j = 0; j < L.length / 3 - 1; j++) {
            let y = tri(x, z, V(L, j), V(Rr, j), V(L, j + 1));
            if (y !== y) y = tri(x, z, V(L, j + 1), V(Rr, j), V(Rr, j + 1));
            if (y === y && y <= lim && y > best) best = y;
          }
          for (const ni of [e.a, e.b]) {
            const rr = junction(ni);
            if (rr <= 0) continue;
            const nx = N[2 * ni],
              nz = N[2 * ni + 1];
            if (Math.hypot(x - nx, z - nz) >= rr) continue;
            const S = 14,
              hc = R.junctionY(ni),
              ang = (Math.atan2(z - nz, x - nx) + Math.PI * 2) % (Math.PI * 2),
              kk = Math.floor((ang / (Math.PI * 2)) * S) % S;
            const vt = (q) => {
              const a2 = (q / S) * Math.PI * 2,
                vx = nx + Math.cos(a2) * rr,
                vz = nz + Math.sin(a2) * rr;
              return [vx, Math.max(T.H(vx, vz), hc - 0.3) + 0.09, vz];
            };
            const y = tri(x, z, [nx, hc + 0.09, nz], vt(kk), vt((kk + 1) % S));
            if (y === y && y <= lim && y > best) best = y;
          }
        },
        gridAll,
      );
      return best;
    };
    const contact = (cx, cy, cz, yaw, pitch, roll, lx, lz) => {
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw),
        rx = Math.cos(yaw),
        rz = -Math.sin(yaw);
      return [cx + rx * lx - fx * lz, cy + lx * Math.sin(roll) * Math.cos(pitch) - lz * Math.sin(pitch), cz + rz * lx - fz * lz];
    };
    // spots: random roads of each class, junctions, the steepest roads, bridges, and roads under bridges
    let seed = 12345;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const spots = [];
    const at = (e, s) => {
      const p = e.pts;
      let k = 0;
      while (k < e.cum.length - 2 && e.cum[k + 1] < s) k++;
      const L = e.cum[k + 1] - e.cum[k] || 1,
        t = Math.min(1, (s - e.cum[k]) / L);
      const dx = p[2 * k + 2] - p[2 * k],
        dz = p[2 * k + 3] - p[2 * k + 1];
      return [p[2 * k] + dx * t, p[2 * k + 1] + dz * t, Math.atan2(-dx, -dz)];
    };
    const drive = E.map((e, i) => i).filter((i) => E[i].code <= 6 && E[i].len > 20);
    for (let n = 0; n < (opts.spots || 160); n++) {
      const e = E[drive[Math.floor(rnd() * drive.length)]];
      spots.push([...at(e, e.len * (0.2 + 0.6 * rnd())), 'road']);
    }
    const grade = drive
      .filter((i) => !(E[i].fl & 2))
      .map((i) => {
        const e = E[i],
          p = e.pts,
          n = p.length / 2;
        return [Math.abs(T.H(p[0], p[1]) - T.H(p[2 * n - 2], p[2 * n - 1])) / e.len, i];
      })
      .sort((a, b) => b[0] - a[0]);
    for (const [, i] of grade.slice(0, 40)) spots.push([...at(E[i], E[i].len / 2), 'slope']);
    const jn = [];
    for (let i = 0; i < R.deg.length; i++) if (R.deg[i] >= 3 && junction(i) > 4) jn.push(i);
    for (let n = 0; n < 40; n++) {
      const ni = jn[Math.floor(rnd() * jn.length)];
      const e = E[R.adj[ni][0]];
      const s = e.a === ni ? Math.min(e.len, 2.5) : Math.max(0, e.len - 2.5);
      spots.push([...at(e, s), 'junction']);
    }
    const bridges = drive.filter((i) => E[i].fl & 2);
    for (let n = 0; n < Math.min(30, bridges.length); n++) {
      const e = E[bridges[Math.floor(rnd() * bridges.length)]];
      spots.push([...at(e, e.len / 2), 'bridge']);
    }
    // under a bridge: a road point whose nearest bridge deck is overhead
    let under = 0;
    for (const i of drive) {
      if (under >= 20) break;
      const e = E[i];
      if (e.fl & 2) continue;
      const [x, z, yaw] = at(e, e.len / 2);
      let over = false;
      near(x, z, 12, (oj, ok) => {
        const o = E[oj];
        if (!(o.fl & 2)) return;
        const q = proj(o, ok, x, z);
        if (q.t < 0 || q.t > 1 || Math.abs(q.across) > o.w / 2) return;
        if (R.edgeY(o, o.cum[ok] + q.al) > T.H(x, z) + 4) over = true;
      });
      if (over) {
        spots.push([x, z, yaw, 'under']);
        under++;
      }
    }
    const car = r.car,
      sp = car.spec,
      ww = sp.shape === 'gt' ? 0.3 : 0.26,
      tw = sp.wid / 2 - ww / 2 + 0.06,
      wz = sp.len / 2 - (sp.shape === 'van' ? 0.78 : 0.72);
    let worstSunk = 0,
      worstFloat = 0,
      sunk = 0,
      floating = 0;
    const bad = [];
    const byKind = {};
    for (const [x, z, yaw, kind] of spots) {
      car.place(x, z, yaw);
      r.sim(0.25, {});
      car.pose(1);
      let wi = 0;
      for (const [lx, lz] of [
        [-tw, -wz],
        [tw, -wz],
        [-tw, wz],
        [tw, wz],
      ]) {
        const [px, py0, pz] = contact(car.x, car.y, car.z, car.yaw, car.pitch, car.roll, lx, lz);
        const py = py0 + (car.whRes ? Math.max(-0.25, Math.min(0.25, car.whRes[wi])) : 0);
        wi++;
        const d = py - drawn(px, pz, car.y + 1.1); // the highest surface the car itself can step onto
        if (d < worstSunk) worstSunk = d;
        if (d > worstFloat) worstFloat = d;
        if (d < -0.03 || d > 0.15) {
          d < 0 ? sunk++ : floating++;
          byKind[kind] = (byKind[kind] || 0) + 1;
          if (bad.length < 12)
            bad.push([
              kind,
              Math.round(px),
              Math.round(pz),
              +d.toFixed(2),
              car.grounded ? 1 : 0,
              car.wh ? car.wh.map((v) => +(v - car.y).toFixed(2)) : null,
              car.whRes ? +car.whRes[0].toFixed(2) : null,
              +car.speed.toFixed(1),
            ]);
        }
      }
    }
    out.playerTyres = {
      spots: spots.length,
      kinds: spots.reduce((a, s) => ((a[s[3]] = (a[s[3]] || 0) + 1), a), {}),
      sunk,
      floating,
      worstSunk: +worstSunk.toFixed(3),
      worstFloat: +worstFloat.toFixed(3),
      byKind,
      bad,
    };
    // traffic around a few places
    let tc = 0,
      tSunk = 0,
      tFloat = 0,
      tw2 = 0;
    const tbad = [];
    for (const [x, z] of [
      [-2620, 330],
      [-4349, 608],
      [-1199, -725],
      [-3553, 3738],
      [-856, 1398],
    ]) {
      car.place(x, z, 0);
      r.traffic.clear();
      r.traffic.exact = true;
      r.traffic.fill(car.x, car.z);
      r.sim(1.5, {});
      r.traffic.exact = false; // every car settled this frame (far ones otherwise every fourth)
      for (const c of r.traffic.cars) {
        if (c.knock > 0) continue;
        tc++;
        for (const [lx, lz] of [
          [-0.8, -1.4],
          [0.8, -1.4],
          [-0.8, 1.4],
          [0.8, 1.4],
        ]) {
          const [px, py, pz] = contact(c.x, c.y, c.z, c.yaw, c.pitch || 0, c.roll || 0, lx, lz);
          const d = py - drawn(px, pz, c.y + 1.2);
          if (d < tw2) tw2 = d;
          if (d < -0.03) {
            tSunk++;
            if (tbad.length < 6)
              tbad.push([
                Math.round(px),
                Math.round(pz),
                +d.toFixed(2),
                c.h ? c.h.map((v) => +(v - c.y).toFixed(2)) : null,
                +c.v.toFixed(1),
                E[c.ei].fl,
                W.surfaceY ? +(W.surfaceY(px, pz, c.y + 1.6) - c.y).toFixed(2) : null,
                +(drawn(px, pz, c.y + 1.6) - c.y).toFixed(2),
                +(py - c.y).toFixed(2),
              ]);
          } else if (d > 0.3) {
            tFloat++;
            if (tbad.length < 6)
              tbad.push([
                'float',
                Math.round(px),
                Math.round(pz),
                +d.toFixed(2),
                c.h ? c.h.map((v) => +(v - c.y).toFixed(2)) : null,
                +c.v.toFixed(1),
                E[c.ei].fl,
                c.ei,
                +(c.pitch || 0).toFixed(2),
                +(c.roll || 0).toFixed(2),
              ]);
          } // a rigid car body on a twisted surface lifts one diagonal pair a little
        }
      }
    }
    out.trafficTyres = { cars: tc, sunk: tSunk, floating: tFloat, worst: +tw2.toFixed(3), bad: tbad };
  }
  // 5. traffic never drives the wrong way down a one-way road (nothing to check in a build without one-way roads)
  {
    let wrong = 0,
      oneway = 0;
    for (const c of r.traffic.cars) {
      const e = E[c.ei];
      if (e.oneway) {
        oneway++;
        if (c.dir < 0) wrong++;
      }
    }
    out.trafficWrongWay = { oneway, wrong };
  }
  // 6. delivery routes keep to the allowed direction of one-way roads
  if (R.allowed) {
    let seed2 = 99;
    const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
    let routes = 0,
      against = 0,
      legs = 0;
    const dn = [];
    for (let i = 0; i < R.deg.length; i++) if (R.adj[i].some((ei) => E[ei].code <= 6)) dn.push(i); // nodes on drivable roads
    for (let n = 0; n < 60; n++) {
      const a = dn[Math.floor(rnd2() * dn.length)],
        b = dn[Math.floor(rnd2() * dn.length)];
      const rt = R.route(a, b);
      if (!rt || rt.againstFlow) continue;
      routes++; // when the map data leaves no legal way, the router may go against the flow
      let u = a;
      for (const ei of rt.edges) {
        const e = E[ei];
        legs++;
        if (e.oneway && e.a !== u) against++;
        u = e.a === u ? e.b : e.a;
      }
    }
    out.routes = { routes, legs, against };
  }
  return out;
};
