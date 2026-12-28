import * as THREE from 'three';
import { patch, hashInt, SNOW_GLSL } from './shared.js';

const CELL = 32;
const WALL = [
  [
    0xb8c4c8,
    0xd8d2c0,
    0x8fa39a,
    0xe9e4d8,
    0x6f7f8a,
    0xc9b79c,
    0x9aa7b3,
    0x5d6b66,
    0xd6c6a8,
    0x7a8a7e, // houses: muted
    0xa89c88,
    0x8e9a7c,
    0xc4b09a,
    0x7d8f9c,
    0xb7a58e,
    0x9c8a7a,
    0xcfc8b4,
    0x6e7a70,
    0xa8b4a0,
    0xbfa898,
  ], // greys, sages, slates, clays and creams
  [0xd8c8a8, 0xc8b8a0, 0xb07860, 0xe0d8c8, 0x9a9488, 0xc0a890], // apartments
  [0x8ea4b4, 0x7a909e, 0xb8bcc0, 0x9fb0b8, 0xc8c4bc, 0x6c8296], // commercial / office
  [0xc0c2c0, 0xa8aaa8, 0xd0ccc0, 0x9ca4a8], // industrial
  [0xb46e58, 0xc89a78, 0xa8806a, 0xd0b898], // civic / school
  [0x9a8670, 0x8c8c88, 0xb8aa90, 0x7c6c5c], // sheds
  [0xe0e0dc, 0xc8ccd0], // canopies
  [0xb0b0aa, 0xa0a4a8, 0xc4beb4], // other
];
const ROOF = [
  [0x3c3e42, 0x4a4440, 0x2e3236, 0x5a4a3e, 0x445058],
  [0x50504c, 0x3e4044],
  [0x6a6c70, 0x585a5e, 0x7c7e80],
  [0x8a8c8e, 0x707274],
  [0x5c5856, 0x6a625a],
  [0x4c4842, 0x5a5650],
  [0xd8d8d4],
  [0x646464],
];

function obb(ring) {
  // minimum-area rectangle from the ring's edge directions
  const n = ring.length / 2;
  let best = null;
  for (let k = 0; k < n; k++) {
    const ax = ring[2 * k],
      az = ring[2 * k + 1],
      bx = ring[(2 * k + 2) % (2 * n)],
      bz = ring[(2 * k + 3) % (2 * n)];
    let ux = bx - ax,
      uz = bz - az;
    const l = Math.hypot(ux, uz);
    if (l < 0.5) continue;
    ux /= l;
    uz /= l;
    let a0 = Infinity,
      a1 = -Infinity,
      b0 = Infinity,
      b1 = -Infinity;
    for (let j = 0; j < n; j++) {
      const x = ring[2 * j],
        z = ring[2 * j + 1];
      const a = x * ux + z * uz,
        b = -x * uz + z * ux;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  return best;
}
function ringArea(r) {
  let s = 0;
  const n = r.length / 2;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    s += r[2 * k] * r[2 * j + 1] - r[2 * j] * r[2 * k + 1];
  }
  return s / 2;
}

// no door on this wall
const NO_DOOR = [-1e4, 0, 0, 0];
export class Buildings {
  constructor(D, terrain) {
    this.list = D.buildings;
    this.T = terrain;
    const [x0, z0, x1] = D.meta.extent;
    this.x0 = x0;
    this.z0 = z0;
    this.gw = Math.ceil((x1 - x0) / CELL) + 1;
    this.grid = new Map();
    for (let bi = 0; bi < this.list.length; bi++) {
      const b = this.list[bi];
      const r = b.rings[0];
      let cx = 0,
        cz = 0;
      const n = r.length / 2;
      for (let k = 0; k < n; k++) {
        cx += r[2 * k];
        cz += r[2 * k + 1];
      }
      b.cx = cx / n;
      b.cz = cz / n;
      b.area = Math.abs(ringArea(r));
      // heights the map gives that no such building has (a 40 m "house" on a 60 m² footprint is almost always a
      // tree or a mast caught in the height survey): a house over 12 m on a footprint under 300 m² takes an ordinary
      // two-storey height and a pitched roof, a bigger one is drawn as flats; sheds and carports stay low
      if (b.kind === 0 && b.h > 12 && b.mh < 0.5) {
        if (b.area < 300) {
          b.h = 7.0;
          if (b.roof === 0) b.roof = 3;
          b.hFixed = 1;
        } else b.kind = 1;
      } // (a big tall one: flats)
      else if (b.kind === 5 && b.h > 8) {
        b.h = 4.5;
        b.hFixed = 1;
      } else if (b.kind === 6 && b.h > 10 && b.mh < 0.5) {
        b.h = 6;
        b.hFixed = 1;
      }
      if (!(b.kind === 6 && b.mh < 8)) b.mh = 0; // parts with a raised base start on the ground (no floating slabs)
      if (b.kind === 6 && b.mh > 2.2) continue; // canopies you can drive under
      if (b.h < 1.8) continue;
      for (let ri = 0; ri < b.rings.length; ri++) {
        const R = b.rings[ri],
          m = R.length / 2;
        for (let k = 0; k < m; k++) {
          const ax = R[2 * k],
            az = R[2 * k + 1],
            bx = R[(2 * k + 2) % (2 * m)],
            bz = R[(2 * k + 3) % (2 * m)];
          const c0 = Math.floor((Math.min(ax, bx) - x0) / CELL),
            c1 = Math.floor((Math.max(ax, bx) - x0) / CELL);
          const r0 = Math.floor((Math.min(az, bz) - z0) / CELL),
            r1 = Math.floor((Math.max(az, bz) - z0) / CELL);
          for (let cz = r0; cz <= r1; cz++)
            for (let cx2 = c0; cx2 <= c1; cx2++) {
              const key = cz * this.gw + cx2;
              let l = this.grid.get(key);
              if (!l) this.grid.set(key, (l = []));
              l.push(bi, ri, k);
            }
        }
      }
    }
  }
  // Every building stands clear of the ground as drawn near the car (1, 2 and 4 cells a quad): its floor is raised
  // to just over the highest ground under its footprint, and its walls reach down past the lowest, so the downhill
  // side shows a plain grey foundation. Walls end on whole storeys (no window row cut short under the roof). Houses
  // get a colour of their own: a muted hue no next-door house shares, shifted a little in shade and lightness.
  // seat() in one go; seatStart() then seatStep(deadline) until it returns true does the same work a slice at a time
  // (deadline: a performance.now() time), in the same order, so the result is the same either way
  seat() {
    this.seatStart();
    this.seatStep(Infinity);
    return this.seatStats;
  }
  // what seat() worked out, as stored by the bake (bake.js): each building's floor, height, lowest wall, how far it was
  // raised, shopfront, parapet and house colour; buildings i0..i1-1 (the roof shapes are worked out as seat() does)
  applySeat(S, i0 = 0, i1 = this.list.length) {
    for (let bi = i0; bi < i1; bi++) {
      const b = this.list[bi];
      this.roofShape(b, bi);
      b.base = S.base[bi];
      b.h = S.h[bi];
      if (S.hasLo[bi]) b.gLo = S.gLo[bi];
      if (S.raised[bi] > 0) b.raised = S.raised[bi];
      b.shop = !!S.shop[bi];
      b.par = S.par[bi] / 10;
      if (S.ci[bi] >= 0) b.ci = S.ci[bi];
    }
    if (i1 >= this.list.length) this.seatStats = S.stats;
  }
  seatStart() {
    this._seat = { bi: 0, raised: 0, maxRaise: 0, snapped: 0, near: new Map(), ms: 0 };
  }
  seatDone() {
    return this._seat ? this._seat.bi / Math.max(1, this.list.length) : 1;
  }
  seatStep(deadline) {
    const T = this.T,
      S = this._seat,
      t0 = performance.now(),
      near = S.near,
      NC = 40; // near: houses already coloured, by 40 m cell
    let { raised, maxRaise, snapped } = S;
    for (let bi = S.bi; bi < this.list.length; bi++) {
      if (((bi - S.bi) & 31) === 31 && performance.now() > deadline) {
        Object.assign(S, { bi, raised, maxRaise, snapped });
        S.ms += performance.now() - t0;
        return false;
      }
      const b = this.list[bi];
      const R0 = b.rings[0],
        m = R0.length / 2;
      let hi = -1e9,
        lo = 1e9;
      // the floor goes just over the highest ground along the walls, as drawn round the car (the finest ground: every
      // building within about a kilometre stands on it); the walls reach down past the lowest ground at any detail
      // (hiAll: the highest ground at any detail, under the walls and inside: no roof edge may sit below it, seen from afar)
      let hiAll = -1e9;
      const all = (x, z) => {
        for (let s = 1; s <= 4; s *= 2) {
          const g = T.drawnH(x, z, s);
          if (g > hiAll) hiAll = g;
          if (g < lo) lo = g;
        }
      };
      const at = (x, z) => {
        const g = T.H(x, z);
        if (g > hi) hi = g;
        all(x, z);
      };
      for (let k = 0; k < m; k++) {
        const ax = R0[2 * k],
          az = R0[2 * k + 1],
          bx = R0[(2 * k + 2) % (2 * m)],
          bz = R0[(2 * k + 3) % (2 * m)],
          n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
        for (let j = 0; j < n; j++) at(ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n);
      }
      const bb = this.box(b);
      for (let x = bb[0] + 1.5; x < bb[2]; x += 3)
        for (let z = bb[1] + 1.5; z < bb[3]; z += 3) if (this.pointIn(b, x, z)) all(x, z);
      const base0 = b.base;
      if (b.mh <= 0.5) b.base = hi + 0.05;
      // roof shape, parapet, shopfront, then the wall cut to whole storeys
      const rs = this.roofShape(b, bi),
        kind = b.kind === 7 ? 2 : b.kind,
        hsh = hashInt(bi, 7),
        mat = (hsh * 17.13) % 1; // 'other' is drawn as commercial
      b.shop = kind === 2 || (kind === 1 && mat > 0.62) || (kind === 4 && mat > 0.5);
      b.par = rs.type === 0 && kind >= 1 && kind <= 4 && b.h > 4.5 ? 0.8 : rs.type === 0 && kind === 0 ? 0.5 : 0; // (a house left flat-topped still shows a roof edge)
      if (kind <= 4 && kind !== 3) {
        const fh = kind === 0 ? 2.9 : kind === 1 ? 3.0 : 3.8,
          g0 = b.shop ? 4.3 : 0,
          cut = kind >= 1 ? 1.0 : 0.2;
        const topS = b.h - rs.roofH + b.par - cut,
          rows = (topS - g0) / fh;
        if (rows > 0.3) {
          const n = Math.max(1, Math.round(rows)),
            h2 = g0 + n * fh - 0.05 + cut - b.par + rs.roofH;
          if (Math.abs(h2 - b.h) > 0.01) snapped++;
          b.h = h2;
        }
      }
      if (b.mh <= 0.5) {
        // (after the storeys: no roof edge below the highest ground at any detail)
        const eave = b.base + b.h - rs.roofH;
        if (eave < hiAll + 0.2) b.base += hiAll + 0.2 - eave;
        const d = b.base - base0;
        if (d > 0) {
          b.raised = d;
          raised++;
          if (d > maxRaise) maxRaise = d;
        }
        b.gLo = Math.min(lo, b.base) - 0.4;
      }
      if (b.kind === 0) {
        // a house colour no house within about 40 m already has, where the palette allows
        const P = WALL[0],
          ci = Math.floor(b.cx / NC),
          cj = Math.floor(b.cz / NC),
          used = new Set();
        for (let a = -1; a <= 1; a++)
          for (let c = -1; c <= 1; c++) {
            const l = near.get((ci + a) * 100003 + cj + c);
            if (l) for (const o of l) if (Math.hypot(o.cx - b.cx, o.cz - b.cz) < 40) used.add(o.ci);
          }
        let k = Math.floor(b.cr * P.length) % P.length;
        for (let t = 0; t < P.length && used.has(k); t++) k = (k + 7) % P.length;
        b.ci = k;
        const key = ci * 100003 + cj;
        let l = near.get(key);
        if (!l) near.set(key, (l = []));
        l.push(b);
      }
    }
    S.ms += performance.now() - t0;
    S.bi = this.list.length;
    this.seatStats = { raised, maxRaise: +maxRaise.toFixed(2), snapped, ms: Math.round(S.ms) };
    return true;
  }
  // the roof a building is drawn with: 1 gable, 2 hip (on footprints within 5% of a rectangle, so no roof hangs past a wall), 4 a low sloped rim with a
  // flat middle (houses of any other shape, so no house ends in a bare flat box), 0 flat; roofH is its rise
  roofShape(b, bi) {
    if (b._rs) return b._rs;
    const hsh = hashInt(bi, 7);
    let type = b.roof,
      ob = null,
      roofH = 0,
      inset = 0;
    if ((type === 3 || type === 1 || type === 2) && b.rings.length === 1) {
      ob = obb(b.rings[0]);
      if (ob && b.area / ob.area > 0.95) {
        const sh = ob.b1 - ob.b0,
          lo = ob.a1 - ob.a0;
        roofH = Math.min(3.2, 0.42 * Math.min(sh, lo), b.h - 2.2);
        if (type === 3) type = hsh < 0.55 ? 1 : 2;
        if (roofH < 0.6) {
          type = 0;
          roofH = 0;
        }
      } else type = 0;
    } else type = 0;
    if (type === 0 && b.kind === 0 && b.rings.length === 1) {
      // a house is never left with a flat top: a low hipped rim, from the widest inset that leaves a clean ring down to
      // 0.45 m; where the walls would come out under 2.2 m the roof sits on top of them instead
      const o = ob || obb(b.rings[0]);
      if (o) {
        const full = Math.min(1.6, 0.18 * Math.min(o.b1 - o.b0, o.a1 - o.a0));
        for (const d of [full, 1.2, 0.9, 0.65, 0.45]) {
          if (d > full + 1e-6 && d !== 0.45) continue;
          if (d < 0.45 || !this.insetRing(b.rings[0], d)) continue;
          inset = d;
          type = 4;
          roofH = d * 0.75;
          if (b.h - roofH < 2.2) b.h = 2.2 + roofH;
          break;
        }
      }
    }
    return (b._rs = { type, ob, roofH, inset });
  }
  // the ring moved inward by d (each corner along its bisector), or null where that folds over (a narrow arm)
  insetRing(R, d) {
    const m = R.length / 2,
      sg = ringArea(R) > 0 ? 1 : -1,
      out = new Array(R.length);
    for (let k = 0; k < m; k++) {
      // neighbours that are not the same point (rings can repeat a corner)
      let p = (k + m - 1) % m,
        q = (k + 1) % m;
      const far = (i) => Math.abs(R[2 * i] - R[2 * k]) + Math.abs(R[2 * i + 1] - R[2 * k + 1]) > 0.05;
      for (let t = 0; t < m && !far(p); t++) p = (p + m - 1) % m;
      for (let t = 0; t < m && !far(q); t++) q = (q + 1) % m;
      let e1x = R[2 * k] - R[2 * p],
        e1z = R[2 * k + 1] - R[2 * p + 1],
        e2x = R[2 * q] - R[2 * k],
        e2z = R[2 * q + 1] - R[2 * k + 1];
      const l1 = Math.hypot(e1x, e1z) || 1,
        l2 = Math.hypot(e2x, e2z) || 1;
      e1x /= l1;
      e1z /= l1;
      e2x /= l2;
      e2z /= l2;
      const n1x = -e1z * sg,
        n1z = e1x * sg,
        n2x = -e2z * sg,
        n2z = e2x * sg,
        dot = n1x * n2x + n1z * n2z;
      if (dot < -0.7) return null; // a spike: no clean rim
      const f = d / (1 + dot);
      out[2 * k] = R[2 * k] + (n1x + n2x) * f;
      out[2 * k + 1] = R[2 * k + 1] + (n1z + n2z) * f;
    }
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      const ox = R[2 * q] - R[2 * k],
        oz = R[2 * q + 1] - R[2 * k + 1],
        ix = out[2 * q] - out[2 * k],
        iz = out[2 * q + 1] - out[2 * k + 1];
      if (ox * ox + oz * oz > 0.0025 && ox * ix + oz * iz <= 0.05 * (ox * ox + oz * oz)) return null;
    }
    const a = ringArea(out);
    if (Math.sign(a) !== sg || Math.abs(a) < 0.25 * Math.abs(ringArea(R))) return null;
    return out;
  }
  // circle vs footprint edges. returns null or {nx, nz, depth, b}
  collide(x, z, r, y = null) {
    let best = null;
    const cx0 = Math.floor((x - this.x0) / CELL),
      cz0 = Math.floor((z - this.z0) / CELL);
    let ins = null; // is the point inside building bi? (asked once per building, used for every edge; made only when an edge is near)
    for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
      for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 3) {
          const bi = l[i],
            ri = l[i + 1],
            k = l[i + 2];
          const b = this.list[bi];
          if (y !== null && (y > b.base + b.h + 0.3 || (b.mh > 0.5 && y + 1.4 < b.base + b.mh))) continue;
          const R = b.rings[ri],
            m = R.length / 2;
          const ax = R[2 * k],
            az = R[2 * k + 1],
            bx = R[(2 * k + 2) % (2 * m)],
            bz = R[(2 * k + 3) % (2 * m)];
          const dx = bx - ax,
            dz = bz - az,
            L2 = dx * dx + dz * dz || 1e-6;
          let t = ((x - ax) * dx + (z - az) * dz) / L2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + dx * t,
            pz = az + dz * t;
          let ddx = x - px,
            ddz = z - pz;
          const d = Math.hypot(ddx, ddz);
          if (d < r) {
            let nx, nz;
            if (d > 1e-4) {
              nx = ddx / d;
              nz = ddz / d;
            } else {
              const L = Math.sqrt(L2);
              nx = dz / L;
              nz = -dx / L;
            }
            // if the centre is inside this building, push out through this edge
            if (!ins) ins = new Map();
            let inside = ins.get(bi);
            if (inside === undefined) {
              inside = this.pointIn(b, x, z);
              ins.set(bi, inside);
            }
            const depth = inside ? r + d : r - d;
            if (inside) {
              nx = -nx;
              nz = -nz;
            }
            if (!best || depth > best.depth) best = { nx, nz, depth, b };
          }
        }
      }
    return best;
  }
  // is (x, z) inside any building at height y?
  // is any building listed in the grid cells that insideAny() and collide() look at for some point of the box
  // [x0, x1] x [z0, z1]? (no: both find nothing anywhere in it, so a caller testing many points there can skip them)
  anyNear(x0, z0, x1, z1) {
    for (let cz = Math.floor((z0 - this.z0) / CELL) - 1; cz <= Math.floor((z1 - this.z0) / CELL) + 1; cz++)
      for (let cx = Math.floor((x0 - this.x0) / CELL) - 1; cx <= Math.floor((x1 - this.x0) / CELL) + 1; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (l && l.length) return true;
      }
    return false;
  }
  insideAny(x, z, y = null) {
    // each building once per call (marked by a call number, no set to make: grass asks this for every blade), and
    // its footprint's box before the full test
    const cx0 = Math.floor((x - this.x0) / CELL),
      cz0 = Math.floor((z - this.z0) / CELL),
      mark = this.mark(),
      stamp = ++this._st;
    for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
      for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 3) {
          const bi = l[i];
          if (mark[bi] === stamp) continue;
          mark[bi] = stamp;
          const b = this.list[bi];
          if (y !== null && (y > b.base + b.h + 0.3 || (b.mh > 0.5 && y + 1.4 < b.base + b.mh))) continue;
          const bb = this.box(b);
          if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
          if (this.pointIn(b, x, z)) return b;
        }
      }
    return null;
  }
  // For grass, which asks both tests below for every blade of an 8 m tile: the building edges within reach of the
  // tile's box, and (per grid cell a blade falls in) the buildings insideAny would look at, found once per tile.
  // nearIn and insideIn then answer exactly as collide(x, z, reach) (any edge closer than reach) and insideAny(x, z)
  // do for points in the box: an edge closer than reach to a point in the box is listed in the cells its own box
  // covers, all within the point's 3 x 3 cells.
  look(x0, z0, x1, z1, reach) {
    const E = [];
    for (let cz = Math.floor((z0 - reach - this.z0) / CELL); cz <= Math.floor((z1 + reach - this.z0) / CELL); cz++)
      for (let cx = Math.floor((x0 - reach - this.x0) / CELL); cx <= Math.floor((x1 + reach - this.x0) / CELL); cx++) {
        const l = this.grid.get(cz * this.gw + cx);
        if (!l) continue;
        for (let i = 0; i < l.length; i += 3) {
          const R = this.list[l[i]].rings[l[i + 1]],
            m = R.length / 2,
            k = l[i + 2];
          const ax = R[2 * k],
            az = R[2 * k + 1],
            bx = R[(2 * k + 2) % (2 * m)],
            bz = R[(2 * k + 3) % (2 * m)];
          if (
            Math.max(ax, bx) < x0 - reach ||
            Math.min(ax, bx) > x1 + reach ||
            Math.max(az, bz) < z0 - reach ||
            Math.min(az, bz) > z1 + reach
          )
            continue;
          E.push(ax, az, bx, bz);
        }
      }
    return { x0, z0, x1, z1, E: new Float64Array(E), cells: new Map() };
  }
  nearIn(L, x, z, r) {
    const E = L.E,
      r2 = r * r;
    for (let i = 0; i < E.length; i += 4) {
      const ax = E[i],
        az = E[i + 1],
        dx = E[i + 2] - ax,
        dz = E[i + 3] - az,
        L2 = dx * dx + dz * dz || 1e-6;
      let t = ((x - ax) * dx + (z - az) * dz) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t,
        ez = z - az - dz * t;
      if (ex * ex + ez * ez < r2) return true;
    }
    return false;
  }
  insideIn(L, x, z) {
    const cx0 = Math.floor((x - this.x0) / CELL),
      cz0 = Math.floor((z - this.z0) / CELL),
      key = cz0 * this.gw + cx0;
    let c = L.cells.get(key);
    if (!c) {
      c = [];
      const seen = new Set();
      for (let cz = cz0 - 1; cz <= cz0 + 1; cz++)
        for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
          const l = this.grid.get(cz * this.gw + cx);
          if (!l) continue;
          for (let i = 0; i < l.length; i += 3) {
            const bi = l[i];
            if (seen.has(bi)) continue;
            seen.add(bi);
            const bb = this.box(this.list[bi]);
            if (bb[2] >= L.x0 && bb[0] <= L.x1 && bb[3] >= L.z0 && bb[1] <= L.z1) c.push(this.list[bi]);
          }
        }
      L.cells.set(key, c);
    }
    for (const b of c) {
      const bb = b._bb;
      if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
      if (this.pointIn(b, x, z)) return b;
    }
    return null;
  }
  mark() {
    if (!this._mark) {
      this._mark = new Uint32Array(this.list.length);
      this._st = 0;
    }
    if (this._st > 4e9) {
      this._mark.fill(0);
      this._st = 0;
    }
    return this._mark;
  }
  box(b) {
    if (!b._bb) {
      let a = Infinity,
        c = Infinity,
        e = -Infinity,
        f = -Infinity;
      const R = b.rings[0];
      for (let k = 0; k < R.length; k += 2) {
        if (R[k] < a) a = R[k];
        if (R[k] > e) e = R[k];
        if (R[k + 1] < c) c = R[k + 1];
        if (R[k + 1] > f) f = R[k + 1];
      }
      b._bb = [a, c, e, f];
    }
    return b._bb;
  }
  pointIn(b, x, z) {
    let c = false;
    for (const R of b.rings) {
      const m = R.length / 2;
      for (let k = 0, j = m - 1; k < m; j = k++) {
        const xi = R[2 * k],
          zi = R[2 * k + 1],
          xj = R[2 * j],
          zj = R[2 * j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
    }
    return c;
  }
  // The front door: on the wall that faces the nearest street (or a parking lot's aisle), long enough to hold it
  // clear of the corners. A house door stands between two window columns at floor level, or at a lower floor's
  // level where the ground in front is a storey down; flats, offices, civic buildings and shops get a wider glass
  // entrance in place of one ground-floor window. Worked out once per building, when it is first built.
  doorFor(b) {
    if (b.door !== undefined) return b.door;
    b.door = null;
    const kind = b.kind;
    if (!this.R || kind === 3 || kind === 5 || kind === 6 || b.mh > 0.5 || !b.rings.length || b.h < 2.6) return null;
    const R0 = b.rings[0],
      m = R0.length / 2;
    let cx = 0,
      cz = 0;
    for (let k = 0; k < m; k++) {
      cx += R0[2 * k];
      cz += R0[2 * k + 1];
    }
    cx /= m;
    cz /= m;
    const nr = this.R.nearest(cx, cz, 90, (e) => e.code <= 8);
    if (!nr) return null;
    const house = kind === 0,
      w = house ? 1.0 : kind === 1 ? 1.9 : 2.2,
      ws = house ? 3.4 : kind === 1 ? 3.1 : 2.4;
    let best = null,
      per = 0;
    for (let k = 0; k < m; k++) {
      const ax = R0[2 * k],
        az = R0[2 * k + 1],
        bx = R0[(2 * k + 2) % (2 * m)],
        bz = R0[(2 * k + 3) % (2 * m)],
        L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      let nx = (bz - az) / L,
        nz = -(bx - ax) / L;
      const mx = (ax + bx) / 2,
        mz = (az + bz) / 2;
      if (this.pointIn(b, mx + nx * 0.4, mz + nz * 0.4)) {
        nx = -nx;
        nz = -nz;
      } // outward
      const dx = nr.px - mx,
        dz = nr.pz - mz,
        d = Math.hypot(dx, dz) || 1,
        face = (dx * nx + dz * nz) / d;
      if (L >= w + 2.4 && face > 0.3) {
        const sc = face * Math.min(1, L / (house ? 8 : 20)) - d / 400;
        /* (a shop or office: its long front, not a short end) */ if (!best || sc > best.sc)
          best = { sc, k, per, L, ax, az, bx, bz };
      }
      per += L;
    }
    if (!best) return null;
    // where along the wall: in the middle of a window column (that column's ground-floor window is left out, so the door
    // has a clear stretch of wall each side); the one nearest the wall's middle that stays 1.2 m clear of both corners
    const mid = best.per + best.L / 2,
      off = 0.5;
    let u = (Math.round(mid / ws - off) + off) * ws;
    for (let t = 0; t < 4 && (u - w / 2 < best.per + 1.2 || u + w / 2 > best.per + best.L - 1.2); t++)
      u += (u < mid ? 1 : -1) * ws;
    if (!house && (u - w / 2 < best.per + 1.2 || u + w / 2 > best.per + best.L - 1.2)) u = mid; // no window column fits: the middle of the wall
    if (u - w / 2 < best.per + 1.2 || u + w / 2 > best.per + best.L - 1.2) return null;
    const t = (u - best.per) / best.L,
      gx = best.ax + (best.bx - best.ax) * t,
      gz = best.az + (best.bz - best.az) * t;
    const gnd =
      Math.max(
        this.T.H(gx, gz),
        this.T.H(gx - (((best.bx - best.ax) / best.L) * w) / 2, gz - (((best.bz - best.az) / best.L) * w) / 2),
        this.T.H(gx + (((best.bx - best.ax) / best.L) * w) / 2, gz + (((best.bz - best.az) / best.L) * w) / 2),
      ) - b.base;
    const fh = house ? 2.9 : kind === 1 ? 3.0 : 3.8;
    // a door at a lower floor's level when the ground in front is about a storey or more below the main floor (a house's
    // daylight basement, or a shop whose shopfront is drawn on the floor that meets the street)
    let v = 0;
    if (house && gnd < -fh + 0.6) v = Math.ceil((gnd + 0.15) / fh) * fh;
    else if (b.shop && gnd < -0.4) v = gnd + 0.1; // a shop: its shopfront and entrance at the street's own level
    if (v - gnd > 2.6) return null; // more than about nine steps up: no front door on this side
    const style = Math.floor(hashInt(b.id !== undefined ? b.id : Math.round(cx * 7 + cz * 13), 41) * 3),
      col = Math.floor(hashInt(Math.round(cx * 3), Math.round(cz * 3)) * 8);
    b.door = {
      k: best.k,
      u,
      v,
      w,
      style: house ? style + col * 4 : kind === 1 ? 32 : b.shop ? 33 : 34,
      rise: Math.max(0, v - gnd),
      gnd,
    };
    return b.door;
  }
  // concrete steps up to a door above the ground: one 18 cm riser and 28 cm tread each, as wide as the door and a
  // little more, down from the sill to the ground in front (a small landing at the top)
  steps(tri0, b, dr, ax, az, bx, bz, L, per, n, kind, hsh) {
    const Z6 = [0, 0, 0, 0, 0, 0],
      T = this.T;
    // every face wound so it faces its own normal (seen from outside), whatever order its corners come in
    const tri = (p, q, r, nn, col) => {
      const ux = q[0] - p[0],
        uy = q[1] - p[1],
        uz = q[2] - p[2],
        vx = r[0] - p[0],
        vy = r[1] - p[1],
        vz = r[2] - p[2];
      const cx = uy * vz - uz * vy,
        cy = uz * vx - ux * vz,
        cz = ux * vy - uy * vx;
      if (cx * nn[0] + cy * nn[1] + cz * nn[2] < 0) tri0(p, r, q, nn, col, Z6, kind, hsh, 3);
      else tri0(p, q, r, nn, col, Z6, kind, hsh, 3);
    }; // (flag 3: fittings, drawn plain like a roof but neither roof nor wall)
    const quad = (p, q, r, s4, nn, col) => {
      tri(p, q, r, nn, col);
      tri(p, r, s4, nn, col);
    };
    const dx = (bx - ax) / L,
      dz = (bz - az) / L;
    let nx = n[0],
      nz = n[2];
    if (this.pointIn(b, (ax + bx) / 2 + nx * 0.4, (az + bz) / 2 + nz * 0.4)) {
      nx = -nx;
      nz = -nz;
    }
    const t = (dr.u - per) / L,
      cx = ax + dx * L * t,
      cz = az + dz * L * t,
      y0 = b.base + dr.v,
      house = kind === 0;
    const P = (sd, hw, d, y) => [cx + dx * sd * hw + nx * d, y, cz + dz * sd * hw + nz * d];
    const G = (sd, hw, d) => {
      const p = P(sd, hw, d, 0);
      return Math.min(T.H(p[0], p[2]), b.base + dr.gnd) - 0.35;
    }; // a little below the ground there
    // a block from d0 to d1 out from the wall, w wide, from its top down into the ground: top, front and both sides
    const block = (hw, d0, d1, yTop, col) => {
      quad(P(-1, hw, d0, yTop), P(1, hw, d0, yTop), P(1, hw, d1, yTop), P(-1, hw, d1, yTop), [0, 1, 0], col);
      quad(P(-1, hw, d1, yTop), P(1, hw, d1, yTop), P(1, hw, d1, G(1, hw, d1)), P(-1, hw, d1, G(-1, hw, d1)), [nx, 0, nz], col);
      for (const sd of [-1, 1])
        quad(
          P(sd, hw, d0, yTop),
          P(sd, hw, d1, yTop),
          P(sd, hw, d1, G(sd, hw, d1)),
          P(sd, hw, d0, G(sd, hw, d0)),
          [dx * sd, 0, dz * sd],
          col,
        );
    };
    if (house) {
      // a small hood over the door: a slab on two brackets' worth of depth, roof-dark
      const hc = new THREE.Color(0x46484b),
        hw = dr.w / 2 + 0.35,
        yh = y0 + 2.1 + 0.09 + 0.2,
        d1 = 0.75,
        th = 0.12;
      quad(P(-1, hw, 0, yh), P(1, hw, 0, yh), P(1, hw, d1, yh - 0.1), P(-1, hw, d1, yh - 0.1), [nx * 0.13, 0.99, nz * 0.13], hc);
      quad(
        P(-1, hw, d1, yh - 0.1),
        P(1, hw, d1, yh - 0.1),
        P(1, hw, d1, yh - 0.1 - th),
        P(-1, hw, d1, yh - 0.1 - th),
        [nx, 0, nz],
        hc,
      );
      quad(
        P(-1, hw, 0, yh - th),
        P(-1, hw, d1, yh - 0.1 - th),
        P(1, hw, d1, yh - 0.1 - th),
        P(1, hw, 0, yh - th),
        [0, -1, 0],
        hc,
      );
      for (const sd of [-1, 1])
        quad(
          P(sd, hw, 0, yh),
          P(sd, hw, d1, yh - 0.1),
          P(sd, hw, d1, yh - 0.1 - th),
          P(sd, hw, 0, yh - th),
          [dx * sd, 0, dz * sd],
          hc,
        );
    }
    const rise = dr.rise;
    if (rise < 0.12) return;
    // concrete steps: a landing, then one solid block per step (18 cm risers, 28 cm treads), closed at the front and both sides
    const N = rise < 0.3 ? 1 : Math.max(2, Math.round(rise / 0.18)),
      h = rise / N,
      hw = dr.w / 2 + 0.25,
      col = new THREE.Color(0x8e8c86);
    block(hw, 0, 1.0, y0, col);
    for (let i = 1; i < N; i++) block(hw, 1.0 + (i - 1) * 0.28, 1.0 + i * 0.28, y0 - i * h, col);
  }
  buildGeometry(ids) {
    const pos = [],
      nor = [],
      col = [],
      uv = [],
      inf = [],
      idx = [];
    let base = 0,
      wallH = 0;
    const c = new THREE.Color(),
      rc = new THREE.Color(),
      boxC = new THREE.Color(0x9a9c9e),
      hsl = { h: 0, s: 0, l: 0 };
    let edgeD = NO_DOOR;
    const drs = []; // edgeD: the door on the wall being drawn (u of its middle, its sill height, style, width), or none
    let edgeG = [0, 0, 0, 0];
    const gnd = []; // edgeG: the ground along the wall being drawn, from the floor, as (at u = 0, rise per metre, highest bump above that line): lower floors' windows stay clear of it; and on a shop wall standing over lower ground, how far its floors drop to the highest ground along it (its window rows start from there, level along the wall)
    const tri = (a, b, cc, n, color, u, kind, hsh, roof) => {
      pos.push(...a, ...b, ...cc);
      for (let i = 0; i < 3; i++) {
        nor.push(...n);
        col.push(color.r, color.g, color.b);
        inf.push(kind, hsh, roof, wallH);
        gnd.push(...(roof > 0.5 ? [0, 0, 0, 0] : edgeG));
        drs.push(...(roof > 0.5 ? NO_DOOR : edgeD));
      }
      uv.push(...u);
      idx.push(base, base + 1, base + 2);
      base += 3;
    };
    const Z0 = [0, 0, 0, 0, 0, 0];
    const nrm = (a, b, cc) => {
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = cc[0] - a[0],
        vy = cc[1] - a[1],
        vz = cc[2] - a[2];
      const x = uy * vz - uz * vy,
        y = uz * vx - ux * vz,
        z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z) || 1;
      return [x / l, y / l, z / l];
    };
    for (const bi of ids) {
      const b = this.list[bi];
      const kind = b.kind;
      const pal = WALL[kind],
        rp = ROOF[kind];
      const hsh = hashInt(bi, 7);
      c.setHex(pal[b.ci !== undefined ? b.ci : Math.floor(b.cr * pal.length) % pal.length]);
      rc.setHex(rp[Math.floor(hsh * rp.length) % rp.length]);
      // each building a touch off its palette colour (fixed by its number): shade, depth and lightness
      if (kind === 0)
        c.offsetHSL((hashInt(bi, 11) - 0.5) * 0.035, (hashInt(bi, 13) - 0.5) * 0.08, (hashInt(bi, 17) - 0.5) * 0.07);
      else c.offsetHSL(0, 0, (hashInt(bi, 17) - 0.5) * 0.05);
      c.getHSL(hsl);
      if (hsl.s > 0.16) c.setHSL(hsl.h, 0.16, hsl.l); // subdued: no wall colour stronger than a soft tint
      rc.offsetHSL(0, 0, (hashInt(bi, 19) - 0.5) * 0.05);
      const wk = b.shop ? -1 : 0; // walls: -1 marks a shopfront ground floor for the wall shader

      // walls reach below the lowest ground under the footprint, so a building on a slope never shows a gap under a wall
      let gLo = b.gLo !== undefined ? b.gLo : b.base - 1.6;
      if (b.mh <= 0.5 && b.gLo === undefined)
        for (const Rg of b.rings) {
          const m = Rg.length / 2;
          for (let k = 0; k < m; k++) {
            const ax = Rg[2 * k],
              az = Rg[2 * k + 1],
              bx = Rg[(2 * k + 2) % (2 * m)],
              bz = Rg[(2 * k + 3) % (2 * m)],
              n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
            for (let j = 0; j < n; j++) gLo = Math.min(gLo, this.T.H(ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n) - 0.4);
          }
        }
      const y0 = b.mh > 0.5 ? b.base + b.mh : gLo,
        top = b.base + b.h;
      const rs = this.roofShape(b, bi);
      let roofType = rs.type;
      const ob = rs.ob,
        roofH = rs.roofH;
      const wallTop = top - roofH;
      const rim = roofType === 4 ? this.insetRing(b.rings[0], rs.inset) : null;
      const parapet = b.par !== undefined ? b.par : roofType === 0 && kind >= 1 && kind <= 4 && b.h > 4.5 ? 0.8 : 0;
      wallH = wallTop + parapet - b.base;
      const door = this.doorFor(b);
      // walls
      for (const R of b.rings) {
        const m = R.length / 2;
        let per = 0;
        for (let k = 0; k < m; k++) {
          const ax = R[2 * k],
            az = R[2 * k + 1],
            bx = R[(2 * k + 2) % (2 * m)],
            bz = R[(2 * k + 3) % (2 * m)];
          const L = Math.hypot(bx - ax, bz - az);
          if (L < 0.05) continue;
          {
            const hA = this.T.H(ax, az),
              hB = this.T.H(bx, bz),
              k = (hB - hA) / L,
              ns = Math.max(1, Math.ceil(L));
            let bump = 0;
            for (let j = 1; j < ns; j++)
              bump = Math.max(bump, this.T.H(ax + ((bx - ax) * j) / ns, az + ((bz - az) * j) / ns) - (hA + ((hB - hA) * j) / ns));
            const gTop = Math.max(hA, hB) - b.base + bump;
            edgeG = [hA - b.base - k * per, k, bump, b.shop && gTop < -0.4 ? -gTop - 0.05 : 0];
          }
          const n = [(bz - az) / L, 0, -(bx - ax) / L];
          const dr = R === b.rings[0] && door && door.k === k ? door : null;
          edgeD = dr ? [dr.u, dr.v, dr.style, dr.w] : NO_DOOR;
          if (dr) this.steps(tri, b, dr, ax, az, bx, bz, L, per, n, kind, hsh);
          const wt = wallTop + parapet;
          const A = [ax, y0, az],
            B = [bx, y0, bz],
            C = [bx, wt, bz],
            Dd = [ax, wt, az];
          const v0 = y0 - b.base,
            v1 = wt - b.base;
          tri(A, C, B, n, c, [per, v0, per + L, v1, per + L, v0], kind, hsh, wk);
          tri(A, Dd, C, n, c, [per, v0, per, v1, per + L, v1], kind, hsh, wk);
          if (parapet) {
            // inner face of the parapet, seen from above
            const ni = [-n[0], 0, -n[2]],
              Bi = [bx, wallTop, bz],
              Ai = [ax, wallTop, az],
              vt = wallTop - b.base;
            tri(Ai, Bi, C, ni, c, [per, vt, per + L, vt, per + L, v1], kind, hsh, wk);
            tri(Ai, C, Dd, ni, c, [per, vt, per + L, v1, per, v1], kind, hsh, wk);
          }
          per += L;
        }
      }
      // roof
      if (roofType === 4) {
        // sloped rim from the eaves up to an inset flat middle
        const R = b.rings[0],
          m = R.length / 2,
          Z6 = [0, 0, 0, 0, 0, 0];
        for (let k = 0; k < m; k++) {
          const q = (k + 1) % m;
          const a = [R[2 * k], wallTop, R[2 * k + 1]],
            bq = [R[2 * q], wallTop, R[2 * q + 1]],
            ci = [rim[2 * q], top, rim[2 * q + 1]],
            di = [rim[2 * k], top, rim[2 * k + 1]];
          let n = nrm(a, bq, ci);
          if (n[1] < 0) {
            tri(
              a,
              ci,
              bq,
              n.map((v) => -v),
              rc,
              Z6,
              kind,
              hsh,
              1,
            );
            tri(
              a,
              di,
              ci,
              n.map((v) => -v),
              rc,
              Z6,
              kind,
              hsh,
              1,
            );
          } else {
            tri(a, bq, ci, n, rc, Z6, kind, hsh, 1);
            tri(a, ci, di, n, rc, Z6, kind, hsh, 1);
          }
        }
        const contour = [];
        for (let k = 0; k < m; k++) contour.push(new THREE.Vector2(rim[2 * k], rim[2 * k + 1]));
        let tris = [];
        try {
          tris = THREE.ShapeUtils.triangulateShape(contour, []);
        } catch (e) {
          tris = [];
        }
        for (const [i, j, k] of tris) {
          const a = [contour[i].x, top, contour[i].y],
            bb = [contour[j].x, top, contour[j].y],
            cc = [contour[k].x, top, contour[k].y];
          if (nrm(a, bb, cc)[1] < 0) tri(a, cc, bb, [0, 1, 0], rc, Z6, kind, hsh, 1);
          else tri(a, bb, cc, [0, 1, 0], rc, Z6, kind, hsh, 1);
        }
      } else if (roofType === 0) {
        const contour = [];
        const R = b.rings[0];
        for (let k = 0; k < R.length / 2; k++) contour.push(new THREE.Vector2(R[2 * k], R[2 * k + 1]));
        const holes = b.rings.slice(1).map((H) => {
          const h = [];
          for (let k = 0; k < H.length / 2; k++) h.push(new THREE.Vector2(H[2 * k], H[2 * k + 1]));
          return h;
        });
        const all = contour.concat(...holes);
        let tris = [];
        try {
          tris = THREE.ShapeUtils.triangulateShape(contour, holes);
        } catch (e) {
          tris = [];
        }
        if (!tris.length) {
          try {
            tris = THREE.ShapeUtils.triangulateShape(contour, []);
          } catch (e) {
            tris = [];
          }
        } // never a building with no roof
        if (!tris.length) for (let k = 1; k < contour.length - 1; k++) tris.push([0, k, k + 1]);
        for (const [i, j, k] of tris) {
          const a = [all[i].x, top, all[i].y],
            bb = [all[j].x, top, all[j].y],
            cc = [all[k].x, top, all[k].y];
          const n = nrm(a, bb, cc);
          if (n[1] < 0) tri(a, cc, bb, [0, 1, 0], rc, [0, 0, 0, 0, 0, 0], kind, hsh, 1);
          else tri(a, bb, cc, [0, 1, 0], rc, [0, 0, 0, 0, 0, 0], kind, hsh, 1);
        }
        if (parapet && b.area > 250 && b.rings.length) {
          const o2 = obb(b.rings[0]);
          const nb = Math.min(5, Math.floor(b.area / 350) + 1);
          for (let q = 0; q < nb && o2; q++) {
            const ra = hashInt(bi, 31 + q),
              rb2 = hashInt(bi, 57 + q),
              rs = hashInt(bi, 83 + q);
            const a = o2.a0 + (o2.a1 - o2.a0) * (0.2 + 0.6 * ra),
              bq = o2.b0 + (o2.b1 - o2.b0) * (0.2 + 0.6 * rb2);
            const x = a * o2.ux - bq * o2.uz,
              z = a * o2.uz + bq * o2.ux;
            if (!this.pointIn(b, x, z)) continue;
            const hx = 0.9 + rs * 1.6,
              hz = 0.8 + (1 - rs) * 1.4,
              hh = 1.0 + rs * 1.1;
            const ex = [o2.ux * hx, o2.uz * hx],
              ez = [-o2.uz * hz, o2.ux * hz];
            const cn = [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ].map(([i, j]) => [x + ex[0] * i + ez[0] * j, z + ex[1] * i + ez[1] * j]);
            for (let k = 0; k < 4; k++) {
              const [p0x, p0z] = cn[k],
                [p1x, p1z] = cn[(k + 1) % 4];
              const L = Math.hypot(p1x - p0x, p1z - p0z) || 1;
              const nn = [(p0z - p1z) / L, 0, (p1x - p0x) / L];
              const a0 = [p0x, top, p0z],
                b0 = [p1x, top, p1z],
                c0 = [p1x, top + hh, p1z],
                d0 = [p0x, top + hh, p0z];
              const cent = nn[0] * (p0x - x) + nn[2] * (p0z - z) < 0;
              const N = cent ? nn.map((v) => -v) : nn;
              if (cent) {
                tri(a0, c0, b0, N, boxC, Z0, kind, hsh, 1);
                tri(a0, d0, c0, N, boxC, Z0, kind, hsh, 1);
              } else {
                tri(a0, b0, c0, N, boxC, Z0, kind, hsh, 1);
                tri(a0, c0, d0, N, boxC, Z0, kind, hsh, 1);
              }
            }
            const t0 = cn.map(([px, pz]) => [px, top + hh, pz]);
            const up = nrm(t0[0], t0[1], t0[2])[1] > 0;
            if (up) {
              tri(t0[0], t0[1], t0[2], [0, 1, 0], boxC, Z0, kind, hsh, 1);
              tri(t0[0], t0[2], t0[3], [0, 1, 0], boxC, Z0, kind, hsh, 1);
            } else {
              tri(t0[0], t0[2], t0[1], [0, 1, 0], boxC, Z0, kind, hsh, 1);
              tri(t0[0], t0[3], t0[2], [0, 1, 0], boxC, Z0, kind, hsh, 1);
            }
          }
        }
      } else {
        const { ux, uz } = ob;
        let { a0, a1, b0, b1 } = ob;
        const ov = 0.35;
        a0 -= ov;
        a1 += ov;
        b0 -= ov;
        b1 += ov;
        const P = (a, bq, y) => [a * ux - bq * uz, y, a * uz + bq * ux];
        const yE = wallTop - 0.05;
        const ctr = [b.cx, wallTop, b.cz];
        const sc = c.clone().multiplyScalar(0.78);
        const Z6 = [0, 0, 0, 0, 0, 0];
        const face = (pts, colr, under = false) => {
          // the face's normal from all its corners (Newell), so a corner shared twice (a hip meeting in a point) can't zero it
          let nx = 0,
            ny = 0,
            nz = 0;
          for (let i = 0; i < pts.length; i++) {
            const u = pts[i],
              w2 = pts[(i + 1) % pts.length];
            nx += (u[1] - w2[1]) * (u[2] + w2[2]);
            ny += (u[2] - w2[2]) * (u[0] + w2[0]);
            nz += (u[0] - w2[0]) * (u[1] + w2[1]);
          }
          const nl = Math.hypot(nx, ny, nz) || 1;
          let n = [nx / nl, ny / nl, nz / nl];
          const m = pts.reduce(
            (s_, v) => [s_[0] + v[0] / pts.length, s_[1] + v[1] / pts.length, s_[2] + v[2] / pts.length],
            [0, 0, 0],
          );
          const flip = under
            ? n[1] > 0
            : colr === rc
              ? n[1] < 0
              : n[0] * (m[0] - ctr[0]) + n[1] * (m[1] - ctr[1]) * 0.2 + n[2] * (m[2] - ctr[2]) < 0; // a roof face always faces up, the soffit down
          if (flip) {
            n = n.map((v) => -v);
            pts = pts.slice().reverse();
          }
          for (let i = 1; i < pts.length - 1; i++) tri(pts[0], pts[i], pts[i + 1], n, colr, Z6, kind, hsh, under ? 2 : 1);
        };
        const c0 = P(a0, b0, yE),
          c1 = P(a1, b0, yE),
          c2 = P(a1, b1, yE),
          c3 = P(a0, b1, yE);
        // the eaves are closed underneath (a soffit over the whole roof, just under the wall top), so the roof sits on
        // the walls as one solid piece: no sky or trees seen up between the eaves and the wall
        face([c0, c1, c2, c3], sc, true);
        if (a1 - a0 >= b1 - b0) {
          const bm = (b0 + b1) / 2,
            inset = roofType === 2 ? (b1 - b0) / 2 : 0;
          const r0 = P(a0 + inset, bm, top),
            r1 = P(a1 - inset, bm, top);
          face([c0, c1, r1, r0], rc);
          face([c2, c3, r0, r1], rc);
          // a gable end stands flush with the end wall, under the roof's overhang
          if (roofType === 2) {
            face([c1, c2, r1], rc);
            face([c3, c0, r0], rc);
          } else {
            const ga = a1 - ov,
              gb = a0 + ov;
            face([P(ga, b0, yE), P(ga, b1, yE), P(ga, bm, top)], c);
            face([P(gb, b1, yE), P(gb, b0, yE), P(gb, bm, top)], c);
          }
        } else {
          const am = (a0 + a1) / 2,
            inset = roofType === 2 ? (a1 - a0) / 2 : 0;
          const r0 = P(am, b0 + inset, top),
            r1 = P(am, b1 - inset, top);
          face([c0, r0, r1, c3], rc);
          face([c1, c2, r1, r0], rc);
          if (roofType === 2) {
            face([c0, c1, r0], rc);
            face([c2, c3, r1], rc);
          } else {
            const gb = b0 + ov,
              gc = b1 - ov;
            face([P(a0, gb, yE), P(a1, gb, yE), P(am, gb, top)], c);
            face([P(a1, gc, yE), P(a0, gc, yE), P(am, gc, top)], c);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(inf, 4));
    g.setAttribute('aG', new THREE.Float32BufferAttribute(gnd, 4));
    g.setAttribute('aD', new THREE.Float32BufferAttribute(drs, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function buildingMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mat = patch(m, {
    vert: 'attribute vec4 aB; attribute vec4 aG; attribute vec4 aD; varying vec4 vB; varying vec2 vBUv; varying vec4 vG; varying vec4 vD;',
    frag: /* glsl */ `varying vec4 vB; varying vec2 vBUv; varying vec4 vG; varying vec4 vD; float gWin; float gLit; float gShop;
      // anti-aliased box pulse on a repeating coordinate (x in cells, edges a..b inside the cell)
      float apulse(float x, float a, float b, float w) { float f = fract(x); return clamp(smoothstep(a - w, a + w, f) - smoothstep(b - w, b + w, f), 0.0, 1.0); }
      float aband(float x, float a, float b, float w) { return clamp(smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x), 0.0, 1.0); }
      vec3 glassCol(float tint) {
        vec3 V = normalize(vWP - cameraPosition);
        float ry = V.y;                                   // walls are vertical: the reflected ray keeps V.y
        vec3 hor = mix(uSkyCol, vec3(0.9, 0.92, 0.95), 0.45);
        vec3 refl = ry > 0.0 ? mix(hor, uSkyCol * 0.8, clamp(ry * 2.5, 0.0, 1.0)) : mix(hor * 0.55, vec3(0.12, 0.13, 0.13), clamp(-ry * 4.0, 0.0, 1.0));
        vec3 deep = mix(vec3(0.05, 0.08, 0.1), vec3(0.08, 0.1, 0.08), tint);
        return mix(deep, refl, 0.55 * (1.0 - uNight * 0.85));
      }`,
    colorFrag: /* glsl */ `
      // hs: one exact number per building (as passed on, it wavers in the last bits across a window, which speckled some)
      float kind = vB.x > 6.5 ? 2.0 : vB.x; float hs = floor(vB.y * 65536.0 + 0.5) / 65536.0; float isRoof = vB.z, wallH = vB.w; // isRoof = vB.z, wallH = vB.w;
      float mat = fract(hs * 17.13);
      gWin = 0.0; gLit = 0.0; gShop = 0.0;
      if (isRoof > 0.5) {
        diffuseColor.rgb *= 0.82 + 0.28 * fbm(vWP.xz * 0.45);
        ${SNOW_GLSL(1.15)}
      } else {
        float u = vBUv.x, v = vBUv.y;
        // a shop on a slope has its shopfront on the floor that meets the ground: bay by bay (3.2 m) where the ground
        // (its highest along the wall over the straight line between the corners) lies over 40 cm below its floor, the
        // shopfront is drawn down at the ground (vShop: height over that ground); the floors above keep their rows, whole and level along the wall
        float gBay = vG.x + vG.y * (floor(u / 3.2) * 3.2 + 1.6) + vG.z, vS = (isRoof < -0.5 && gBay < -0.4) ? -gBay - 0.05 : 0.0, dY = vD.y, vShop = v + vS;
        float fu = fwidth(u), fv = fwidth(v);
        float far = smoothstep(0.06, 0.3, max(fu, fv));           // metres per pixel: blend detail away
        vec3 base = diffuseColor.rgb * (0.92 + 0.12 * vnoise(vec2(u * 0.35, v * 0.35) + hs * 40.0));
        float flatTop = step(0.5, kind) * step(kind, 4.5);
        // material texture
        if (kind < 0.5) {                                          // lap siding
          float lap = apulse(v / 0.24, 0.0, 0.12, fv / 0.24 * 0.8);
          base *= 1.0 - 0.07 * lap * (1.0 - far);
        } else if ((kind < 1.5 && mat < 0.5) || (kind > 3.5 && kind < 4.5)) {      // brick
          float course = floor(v / 0.09); float bx = (u + mod(course, 2.0) * 0.11) / 0.22;
          float mortar = max(apulse(v / 0.09, 0.0, 0.14, fv / 0.09), apulse(bx, 0.0, 0.07, fu / 0.22));
          base = mix(base * mix(vec3(1.05, 0.72, 0.6), vec3(0.95, 0.8, 0.7), mat), base, 0.25);
          base *= 1.0 + (hash12(vec2(floor(bx), course)) - 0.5) * 0.14 * (1.0 - far);
          base = mix(base, vec3(0.7, 0.68, 0.64), mortar * 0.45 * (1.0 - far));
        } else if (kind > 2.5 && kind < 3.5) {                     // corrugated metal
          float rib = 0.5 + 0.5 * sin(u / 0.32 * 6.2832);
          base *= 1.0 - 0.12 * rib * (1.0 - smoothstep(0.02, 0.1, fu));
        }
        // (below the floor the wall carries on in the building's own colour: the foundation matches the walls)
        // floors and windows
        float fh = kind < 0.5 ? 2.9 : kind < 1.5 ? 3.0 : 3.8;
        float g0 = kind < 0.5 ? 0.0 : 4.3;                         // ground floor height (shops) for non-houses
        bool shop = isRoof < -0.5;                                   // the shopfront ground floor (set per building)
        if (!shop) g0 = 0.0;
        float top = wallH - (flatTop > 0.5 ? 1.0 : 0.2);
        vec3 col = base;
        float vU = v + vG.w;                                         // up from the floor that meets the street (a shop over lower ground)
        float availU = top + vG.w - g0, rowsN = floor(availU / fh + 0.08);   // whole window rows only: none cut short under the roof
        // a shop over lower ground: its rows share out the whole height above the shopfront (a little shorter or taller
        // storeys), so no blank storey is left under the roof
        float fhU = fh; if (vG.w > 0.0) { float n2 = floor(availU / fh + 0.45); if (n2 > rowsN && availU >= n2 * fh * 0.75) rowsN = n2; if (rowsN >= 1.0) fhU = availU / rowsN; }
        // lower floors below the main floor where the ground falls away (a daylight basement): whole rows only, each
        // window at least 40 cm clear of the highest ground along that wall
        float wsL = kind < 0.5 ? 3.4 : kind < 1.5 ? 3.1 : 2.4, cu0 = floor(u / wsL) * wsL;
        float gCell = max(vG.x + vG.y * cu0, vG.x + vG.y * (cu0 + wsL)) + vG.z;   // the highest ground under this window's width
        float lowRow = floor(v / fh); bool lower = v < 0.0 && vS < 0.01 && lowRow * fh + 0.3 * fh >= gCell + 0.4;
        bool upper = vU > g0 + 0.2 && v < top && vU < g0 + rowsN * fhU;
        bool inDoor = vD.x > -1e3 && abs(u - vD.x) < (vD.z < 31.5 ? 1.1 : vD.w * 0.5 + 0.45) && v > dY - 0.3 && v < dY + 2.75;   // no window where the door is (on a house: that window and its trim, whole)
        if (kind < 4.5 && kind != 3.0 && (upper || lower) && !inDoor) {
          float ws = kind < 0.5 ? 3.4 : kind < 1.5 ? 3.1 : 2.4;
          float curtain = (kind > 1.5 && kind < 2.5 && mat < 0.55) ? 1.0 : 0.0;
          float ribbon = (kind > 1.5 && kind < 2.5 && mat >= 0.55 && mat < 0.8) ? 1.0 : 0.0;
          float yy = lower ? v / fh : (vU - g0) / fhU, xx = u / ws;
          float wx = fu / ws * 0.9, wy = fv / (lower ? fh : fhU) * 0.9;
          vec2 cellId = vec2(floor(xx), floor(yy));
          float wx0 = curtain > 0.5 ? 0.03 : ribbon > 0.5 ? 0.0 : kind < 0.5 ? 0.27 : 0.22;
          float wy0 = curtain > 0.5 ? 0.26 : kind < 0.5 ? 0.3 : 0.3, wy1 = curtain > 0.5 ? 0.98 : 0.82;
          // across and up the wall fade apart: on a wall seen at a slant (across squeezed into few pixels) the window
          // rows stay as rows instead of washing out into a pale wall
          float farU = smoothstep(0.06, 0.3, fu), farV = smoothstep(0.06, 0.3, fv);
          float pxW = ribbon > 0.5 ? 1.0 : mix(apulse(xx, wx0, 1.0 - wx0, wx), 1.0 - 2.0 * wx0, farU), pyW = mix(apulse(yy, wy0, wy1, wy), wy1 - wy0, farV);
          float win = pxW * pyW;
          float shut = kind < 0.5 ? win * (1.0 - step(0.32, hash12(cellId + hs * 91.0))) : 0.0;   // some house windows have their blinds down
          win -= shut;
          float trimW = kind < 0.5 ? 0.06 : 0.035;                  // window frame / trim
          float frame = (ribbon > 0.5 ? 1.0 : apulse(xx, wx0 - trimW, 1.0 - wx0 + trimW, wx)) * apulse(yy, wy0 - trimW * 1.4, wy1 + trimW, wy) - win - shut;
          float sill = (ribbon > 0.5 ? 0.0 : 1.0) * apulse(xx, wx0 - 0.04, 1.0 - wx0 + 0.04, wx) * apulse(yy, wy0 - 0.07, wy0 - 0.02, wy);
          float avg = curtain > 0.5 ? 0.7 : ribbon > 0.5 ? 0.45 : kind < 0.5 ? 0.2 : 0.28;
          frame = clamp(frame, 0.0, 1.0) * (1.0 - far * 0.85) + far * 0.1 * (1.0 - farV); sill *= 1.0 - farV;
          vec3 trimCol = kind < 0.5 ? vec3(0.92, 0.91, 0.87) : curtain > 0.5 ? vec3(0.32, 0.36, 0.4) : base * 0.72;
          col = mix(col, trimCol, max(frame, sill) * 0.9);
          float tint = hash12(cellId * 0.37 + hs);
          col = mix(col, glassCol(tint) * (0.85 + 0.3 * tint), win);
          float slat = 1.0 - 0.1 * apulse(yy * fh / 0.07, 0.0, 0.25, fv / 0.07) * (1.0 - far);           // closed blinds: pale slats behind the glass
          col = mix(col, mix(vec3(0.78, 0.75, 0.68), vec3(0.62, 0.6, 0.56), tint) * slat, shut * (1.0 - far * 0.5));
          if (curtain > 0.5) col = mix(col, base * 0.55 + vec3(0.03, 0.04, 0.05), (1.0 - win) * 0.6);
          gWin = win;
          float r = hash12(cellId * 1.7 + hs * 133.0);
          gLit = win * mix(step(0.38, r) * (0.6 + 0.6 * hash12(cellId + 3.1)), 0.45, far) + shut * step(0.6, r) * 0.25;   // a lamp behind some blinds
        }
        if (kind > 2.5 && kind < 3.5 && wallH > 4.0) {          // warehouse: high strip windows and roll-up doors
          float strip = aband(v, wallH - 2.2, wallH - 1.3, fv) * apulse(u / 6.0, 0.1, 0.9, fu / 6.0);
          col = mix(col, mix(glassCol(0.5), vec3(0.5), far * 0.5), strip * 0.9);
          float door = aband(v, 0.0, 4.2, fv) * apulse(u / 15.0 + hs, 0.38, 0.62, fu / 15.0) * step(0.4, hash12(vec2(floor(u / 15.0 + hs), hs)));
          float slats = 1.0 - 0.12 * apulse(v / 0.3, 0.0, 0.15, fv / 0.3) * (1.0 - far);
          col = mix(col, vec3(0.62, 0.62, 0.6) * slats, door);
          gLit = strip * 0.3 * step(0.5, hash12(vec2(floor(u / 6.0), hs)));
        }
        if (g0 > 0.0 && vShop > 0.0 && vShop < g0) {               // shopfronts
          float bay = u / 3.2; float wb = fu / 3.2 * 0.9;
          float glass = apulse(bay, 0.05, 0.95, wb) * aband(vShop, 0.45, 3.25, fv);
          float sign = aband(vShop, 3.45, 4.15, fv);
          vec3 signCol = vec3(hash12(vec2(hs, 1.0)), hash12(vec2(hs, 2.0)), hash12(vec2(hs, 3.0)));
          signCol = mix(vec3(0.15), signCol, 0.75) * 0.8;
          col = mix(base * 0.55, vec3(0.2, 0.21, 0.22), 0.5);                   // frames / pillars
          col = mix(col, signCol, sign);
          col = mix(col, glassCol(0.3) * 1.1 + vec3(0.05, 0.04, 0.02), glass);
          col = mix(col, base, far * 0.5);
          gShop = glass; gWin = glass * 0.6;
        }
        if (vD.x > -1e3) {                                            // the front door
          float du = u - vD.x, dv = v - dY, hw = vD.w * 0.5, st = floor(vD.z + 0.5),   /* (rounded: the style comes in as an interpolated float, and 23.9999 picked another door every few pixels) */ isH = step(st, 31.5), H = mix(2.5, 2.1, isH), fr = mix(0.07, 0.09, isH);
          // (aband, not apulse: apulse repeats every metre, which cut the door in two) only right at the door (a wide filter would smear it along the whole wall seen at a slant), fading out with distance
          float outer = step(abs(du), hw + fr + 2.0 * fu) * aband(du, -hw - fr, hw + fr, fu) * aband(dv, 0.0, H + fr, fv) * (1.0 - smoothstep(0.04, 0.2, max(fu, fv)));
          if (outer > 0.0) {
            float inner = aband(du, -hw, hw, fu) * aband(dv, 0.0, H, fv);
            vec3 trimD = isH > 0.5 ? vec3(0.9, 0.89, 0.85) : vec3(0.17, 0.18, 0.19), dc; float glassD = 0.0;
            if (isH > 0.5) {
              const vec3 DOORS[8] = vec3[8](vec3(0.2, 0.3, 0.24), vec3(0.16, 0.2, 0.3), vec3(0.38, 0.15, 0.13), vec3(0.18, 0.18, 0.19), vec3(0.42, 0.3, 0.2), vec3(0.36, 0.42, 0.46), vec3(0.8, 0.78, 0.72), vec3(0.46, 0.41, 0.31));
              float sv = mod(st, 4.0); dc = DOORS[int(floor(st / 4.0))];
              float pan = 0.0;
              if (sv < 0.5) pan = max(aband(du, -hw + 0.13, hw - 0.13, fu) * aband(dv, 0.25, 0.95, fv), aband(du, -hw + 0.13, hw - 0.13, fu) * aband(dv, 1.15, 1.9, fv)) - aband(du, -hw + 0.17, hw - 0.17, fu) * (aband(dv, 0.29, 0.91, fv) + aband(dv, 1.19, 1.86, fv));
              else if (sv < 1.5) glassD = aband(du, -hw + 0.15, hw - 0.15, fu) * aband(dv, 1.2, 1.9, fv);
              else glassD = apulse(fract((du + hw) / (vD.w / 3.0)), 0.18, 0.82, fu / (vD.w / 3.0)) * aband(du, -hw + 0.05, hw - 0.05, fu) * aband(dv, 1.58, 1.82, fv);
              dc *= 1.0 - 0.25 * clamp(pan, 0.0, 1.0);
              dc = mix(dc, glassCol(0.6) * 0.8, glassD);
              float knob = 1.0 - smoothstep(0.03, 0.05, length(vec2(du - (hw - 0.12), dv - 1.0)));
              dc = mix(dc, vec3(0.78, 0.68, 0.42), knob);
            } else {                                                   // glass entrance doors: a dark frame, a bar down the middle
              dc = glassCol(0.35) * 0.9 + vec3(0.02);
              float bar = aband(du, -0.04, 0.04, fu) + aband(dv, 0.95, 1.05, fv) * 0.6;
              dc = mix(dc, trimD, clamp(bar, 0.0, 1.0)); glassD = 1.0 - clamp(bar, 0.0, 1.0);
              float canopy = aband(du, -hw - 0.5, hw + 0.5, fu) * aband(dv, H + fr, H + fr + 0.28, fv) * step(32.5, st);
              col = mix(col, vec3(0.3, 0.31, 0.33), canopy);
            }
            col = mix(col, trimD, outer); col = mix(col, dc, inner);
            gWin = max(gWin * (1.0 - inner), glassD * inner * 0.7); gLit = mix(gLit, glassD * mix(0.35, 0.8, 1.0 - isH), inner);
          }
        }
        if (flatTop > 0.5) {                                          // cornice / parapet cap
          float cap = aband(v, wallH - 0.45, wallH + 1.0, fv);
          float shadowLine = aband(v, wallH - 0.62, wallH - 0.45, fv);
          col = mix(col, base * 1.15 + 0.05, cap);
          col *= 1.0 - 0.35 * shadowLine;
        }
        diffuseColor.rgb = col;
      }`,
    emissive: /* glsl */ `
      vec3 warm = mix(vec3(1.0, 0.72, 0.38), vec3(0.75, 0.85, 1.0), step(0.8, fract(vB.y * 13.0)));
      totalEmissiveRadiance += warm * gLit * uNight * 0.6 + vec3(1.0, 0.8, 0.55) * gShop * uNight * 0.5;
      totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 1.2 * (1.0 - step(0.5, vB.z)) * smoothstep(8.0, 0.0, vBUv.y);`,
  });
  const old = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    old(sh);
    sh.vertexShader = sh.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n vB = aB; vBUv = uv; vG = aG; vD = aD;',
    );
    // walls see less sky near the ground (the street and its neighbours block it), and sit in a soft contact
    // shadow where they meet the ground; roofs are open to the sky
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      if (vB.z < 0.5) { float hh = vBUv.y, street = skyAt(vWP).r;
        float ao = mix(0.32 + 0.4 * street, 1.0, smoothstep(-0.5, 9.0, hh));
        reflectedLight.indirectDiffuse *= mix(1.0, ao, uSkyAmt);
        reflectedLight.directDiffuse *= mix(1.0, mix(0.62, 1.0, smoothstep(0.0, 2.2, hh)), uSkyAmt); }`,
    );
  };
  return mat;
}
