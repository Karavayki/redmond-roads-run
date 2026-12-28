// every building on the map, as drawn: (1) the ground as drawn at any near distance (1, 2 and 4 cells a quad) never
// reaches the ground floor, so no window row and no roof meets the ground; (2) a roof covers the whole footprint;
// (3) no window row is cut short at the top of the wall
async () => {
  const r = window.__rr,
    w = r.world,
    B = w.B,
    T = w.T;
  const out = {
    n: 0,
    floorUnder: 0,
    windowsUnder: 0,
    roofUnder: 0,
    noRoof: 0,
    thinRoof: 0,
    cutRow: 0,
    windowed: 0,
    raisedMax: 0,
    worstUnder: 0,
    ex: { floor: [], roof: [], cut: [] },
  };
  const t0 = performance.now();
  for (let bi = 0; bi < B.list.length; bi++) {
    const b = B.list[bi];
    if (b.h < 1.8 || b.kind === 6) continue;
    out.n++;
    const g = B.buildGeometry([bi]),
      P = g.attributes.position.array,
      A = g.attributes.aB.array,
      I = g.index.array;
    // the footprint's ground, as drawn
    // near ground (the finest, as every building within about a kilometre of the car stands on) along the walls, and
    // the highest ground at any detail under the walls and inside (for roofs seen from afar)
    let gmax = -1e9,
      gall = -1e9,
      glo = 1e9;
    const R0 = b.rings[0],
      m = R0.length / 2;
    const any = (x, z) => {
      for (const s of [1, 2, 4]) gall = Math.max(gall, T.drawnH(x, z, s));
    };
    const at = (x, z) => {
      const g = T.H(x, z);
      gmax = Math.max(gmax, g);
      glo = Math.min(glo, g);
      any(x, z);
    };
    for (let k = 0; k < m; k++) {
      const ax = R0[2 * k],
        az = R0[2 * k + 1],
        bx = R0[(2 * k + 2) % (2 * m)],
        bz = R0[(2 * k + 3) % (2 * m)],
        n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let j = 0; j < n; j++) at(ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n);
    }
    const bb = B.box(b);
    for (let x = bb[0] + 1.5; x < bb[2]; x += 3) for (let z = bb[1] + 1.5; z < bb[3]; z += 3) if (B.pointIn(b, x, z)) any(x, z);
    // the wall's floor level and top, and the roof's covered area, from the drawn shape
    let wallH = 0,
      shop = false,
      roofA = 0,
      roofLo = 1e9,
      roofDown = 0,
      soffit = 0;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t],
        c = I[t + 1],
        d = I[t + 2];
      if (A[4 * a + 2] > 2.5) continue;
      /* steps and door hoods */ if (A[4 * a + 2] > 1.5) {
        const ux = P[3 * c] - P[3 * a],
          uz = P[3 * c + 2] - P[3 * a + 2],
          vx = P[3 * d] - P[3 * a],
          vz = P[3 * d + 2] - P[3 * a + 2];
        soffit += Math.abs(ux * vz - uz * vx) / 2;
      } else if (A[4 * a + 2] > 0.5) {
        const ux = P[3 * c] - P[3 * a],
          uz = P[3 * c + 2] - P[3 * a + 2],
          vx = P[3 * d] - P[3 * a],
          vz = P[3 * d + 2] - P[3 * a + 2];
        const cr = (ux * vz - uz * vx) / 2;
        roofA += Math.abs(cr);
        if (cr > 0) roofDown += cr;
        roofLo = Math.min(roofLo, P[3 * a + 1], P[3 * c + 1], P[3 * d + 1]);
      } else {
        wallH = A[4 * a + 3];
        if (A[4 * a + 2] < -0.5) shop = true;
      }
    }
    if (b.kind === 0) {
      const C = g.attributes.color.array;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t];
        if (A[4 * a + 2] !== 0 && A[4 * a + 2] !== -1) continue;
        const rr = C[3 * a],
          gg = C[3 * a + 1],
          bb2 = C[3 * a + 2],
          mx = Math.max(rr, gg, bb2),
          mn = Math.min(rr, gg, bb2),
          l = (mx + mn) / 2,
          sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
        out.maxSat = Math.max(out.maxSat || 0, sat);
        break;
      }
    }
    g.dispose();
    const under = gmax - b.base;
    out.worstUnder = Math.max(out.worstUnder, under);
    if (under > 0.1) {
      out.floorUnder++;
      if (out.ex.floor.length < 6) out.ex.floor.push([bi, Math.round(b.cx), Math.round(b.cz), +under.toFixed(2)]);
    }
    if (under > 0.8) out.windowsUnder++;
    if (roofLo < 1e9 && gall > roofLo) {
      out.roofUnder++;
      if ((out.ex.ru || (out.ex.ru = [])).length < 6)
        out.ex.ru.push([bi, b.kind, +(gall - roofLo).toFixed(2), +(roofLo - b.base).toFixed(2), b.h, B.roofShape(b, bi).type]);
    }
    // the grey seen under the lowest window: no more than the slope of the lot asks (half a metre on a flat lot)
    {
      const fnd = b.base - glo,
        slope = gmax - glo;
      if (b.mh <= 0.5) {
        if (fnd > slope + 0.15 && b.base - gall > 0.3 && !(gall > b.base + b.h - 3)) {
          out.tooTall = (out.tooTall || 0) + 1;
          if ((out.ex.tall || (out.ex.tall = [])).length < 6)
            out.ex.tall.push([bi, Math.round(b.cx), Math.round(b.cz), +fnd.toFixed(2), +slope.toFixed(2)]);
        }
        const k = fnd < 0.3 ? 0 : fnd < 0.6 ? 1 : fnd < 1 ? 2 : fnd < 2 ? 3 : fnd < 4 ? 4 : 5;
        (out.fndBins || (out.fndBins = [0, 0, 0, 0, 0, 0]))[k]++;
        if (slope < 0.3) {
          out.flat = (out.flat || 0) + 1;
          if (fnd > 0.5) out.flatOver = (out.flatOver || 0) + 1;
        }
      }
    }
    // the roof sits on the walls: its lowest edge no higher than the wall top, and a pitched roof closed underneath
    const rsh = B.roofShape ? B.roofShape(b, bi) : null,
      pitched = rsh && (rsh.type === 1 || rsh.type === 2);
    if (roofLo < 1e9 && roofLo > b.base + wallH + 0.01) {
      out.roofGap = (out.roofGap || 0) + 1;
      if ((out.ex.gap || (out.ex.gap = [])).length < 6)
        out.ex.gap.push([bi, Math.round(b.cx), Math.round(b.cz), +(roofLo - b.base - wallH).toFixed(2)]);
    }
    if (pitched && soffit < 0.98 * b.area) {
      out.openEaves = (out.openEaves || 0) + 1;
      if ((out.ex.eaves || (out.ex.eaves = [])).length < 6)
        out.ex.eaves.push([bi, Math.round(b.cx), Math.round(b.cz), +(soffit / b.area).toFixed(2)]);
    }
    if (roofDown > 0.05 * b.area) {
      out.roofFacesDown = (out.roofFacesDown || 0) + 1;
      if ((out.ex.down || (out.ex.down = [])).length < 6)
        out.ex.down.push([bi, Math.round(b.cx), Math.round(b.cz), b.kind, b.h, +(roofDown / b.area).toFixed(2)]);
    }
    if (roofA < 0.05 * b.area) {
      out.noRoof++;
      if (out.ex.roof.length < 6)
        out.ex.roof.push([bi, Math.round(b.cx), Math.round(b.cz), b.kind, b.rings.length, R0.length / 2]);
    } else if (roofA < 0.9 * b.area) out.thinRoof++;
    // window rows as the wall shader lays them out
    const kind = b.kind === 7 ? 2 : b.kind,
      hs = Math.fround(hashInt(bi, 7)),
      mat = Math.fround(hs * 17.13) % 1;
    if (kind < 4.5 && kind !== 3 && kind !== 6) {
      const oldShop = kind === 2 || (kind === 1 && mat > 0.62) || (kind === 4 && mat > 0.5);
      const isShop = A.some ? shop || (!B.shopFlag && oldShop) : oldShop;
      const fh = kind < 0.5 ? 2.9 : kind < 1.5 ? 3.0 : 3.8,
        g0 = isShop ? 4.3 : 0,
        flatTop = kind >= 1 && kind <= 4;
      const top = wallH - (flatTop ? 1.0 : 0.2),
        rows = (top - g0) / fh;
      if (rows > 0.3) {
        out.windowed++;
        const f = rows - Math.floor(rows),
          full = B.rowsShown ? B.rowsShown(rows) : rows;
        if (!B.rowsShown && f > 0.3 && f < 0.9) {
          out.cutRow++;
          if (out.ex.cut.length < 6) out.ex.cut.push([bi, Math.round(b.cx), Math.round(b.cz), kind, +rows.toFixed(2)]);
        }
        if (B.rowsShown && Math.abs(full - Math.round(full)) > 1e-6) out.cutRow++;
      }
    }
    if (b.raised) out.raisedMax = Math.max(out.raisedMax, b.raised);
  }
  // next-door houses (centres within 20 m) never share a colour
  {
    const G = new Map();
    let pairs = 0,
      same = 0;
    B.list.forEach((b) => {
      if (b.kind !== 0) return;
      const k = Math.floor(b.cx / 20) * 100003 + Math.floor(b.cz / 20);
      let l = G.get(k);
      if (!l) G.set(k, (l = []));
      l.push(b);
    });
    B.list.forEach((b) => {
      if (b.kind !== 0) return;
      const i0 = Math.floor(b.cx / 20),
        j0 = Math.floor(b.cz / 20);
      for (let a = -1; a <= 1; a++)
        for (let c = -1; c <= 1; c++) {
          const l = G.get((i0 + a) * 100003 + j0 + c);
          if (l)
            for (const o of l)
              if (o !== b && Math.hypot(o.cx - b.cx, o.cz - b.cz) < 20) {
                pairs++;
                if (o.ci === b.ci) same++;
              }
        }
    });
    out.housePairs = pairs / 2;
    out.sameColour = same / 2;
  }
  out.ms = Math.round(performance.now() - t0);
  function hashInt(a, c) {
    let h = (a * 374761393 + c * 668265263) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  return out;
};
