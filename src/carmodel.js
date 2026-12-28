import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The player's car, built from smooth lofted shapes: the body and the glasshouse are each a run of rounded cross
// sections along the car (wider at the bottom than the top, tapering into a rounded nose and tail), following the
// side profile of the model. On top of that: pillars, roof skin, flared wheel arches, light clusters, grille, mirrors,
// door seams and handles, plates, wipers, and wheels with a rounded tyre, five-spoke rim, brake disc and caliper.
// userData matches what the game reads: wheels (piv, spin, front), tailMat, headMat, wr, bodyMat, body.

// a point on a rounded cross section: angle th around it, half widths at the bottom and top, bottom and top heights
function sect(th, hwB, hwT, y0, y1, n) {
  const c = Math.cos(th),
    s = Math.sin(th);
  const ex = Math.sign(c) * Math.abs(c) ** (2 / n),
    ey = Math.sign(s) * Math.abs(s) ** (2 / n);
  const t = (ey + 1) / 2,
    hw = hwB + (hwT - hwB) * t * t;
  return [ex * hw, y0 + t * (y1 - y0)];
}

// height of a profile line at z (points sorted by z), clamped at the ends
function lineAt(chain, z) {
  if (z <= chain[0][0]) return chain[0][1];
  for (let i = 1; i < chain.length; i++)
    if (z <= chain[i][0]) {
      const a = chain[i - 1],
        b = chain[i],
        t = (z - a[0]) / (b[0] - a[0] || 1);
      return a[1] + (b[1] - a[1]) * t;
    }
  return chain[chain.length - 1][1];
}

// a smooth tube of cross sections; at(z) gives { hwB, hwT, y0, y1 } for each station
function loft(z0, z1, at, N = 44, M = 28, n = 3.4, endR = 0) {
  const pos = [],
    idx = [];
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1),
      z = z0 + ((z1 - z0) * (1 - Math.cos(Math.PI * u))) / 2; // closer stations at the ends
    let { hwB, hwT, y0, y1 } = at(z);
    if (endR > 0) {
      // round off the nose and tail
      const d = Math.min(z - z0, z1 - z);
      if (d < endR) {
        const f = Math.sqrt(Math.max(0, 1 - ((endR - d) / endR) ** 2)),
          m = (y0 + y1) / 2;
        hwB *= 0.35 + 0.65 * f;
        hwT *= 0.35 + 0.65 * f;
        y0 = m - (m - y0) * (0.3 + 0.7 * f);
        y1 = m + (y1 - m) * (0.3 + 0.7 * f);
      }
    }
    const nz = typeof n === 'function' ? n(z) : n; // the section's squareness may change along the loft
    for (let j = 0; j < M; j++) {
      const [x, y] = sect(-Math.PI / 2 + (2 * Math.PI * j) / M, hwB, hwT, y0, y1, nz);
      pos.push(x, y, z);
    }
  }
  for (let i = 0; i < N - 1; i++)
    for (let j = 0; j < M; j++) {
      const a = i * M + j,
        b = i * M + ((j + 1) % M),
        c = a + M,
        d = b + M;
      idx.push(a, b, c, b, d, c); // outward facing
    }
  // close the two ends with a fan to their centres
  for (const [i, flip] of [
    [0, true],
    [N - 1, false],
  ]) {
    const ci = pos.length / 3;
    let cx = 0,
      cy = 0,
      cz = 0;
    for (let j = 0; j < M; j++) {
      cx += pos[3 * (i * M + j)];
      cy += pos[3 * (i * M + j) + 1];
      cz += pos[3 * (i * M + j) + 2];
    }
    pos.push(cx / M, cy / M, cz / M);
    for (let j = 0; j < M; j++) {
      const a = i * M + j,
        b = i * M + ((j + 1) % M);
      if (flip) idx.push(ci, b, a);
      else idx.push(ci, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// a flat rounded rectangle facing +z (lamps, plates, grille)
function plate(w, h, r, depth) {
  const s = new THREE.Shape(),
    x = w / 2,
    y = h / 2;
  r = Math.min(r, x, y);
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 4 });
}

// half width of a loft (same shape as loft() builds) at station z and height y; 0 above or below it
function loftHalf(z0, z1, at, n, endR, z, y) {
  let { hwB, hwT, y0, y1 } = at(z);
  if (endR > 0) {
    const d = Math.min(z - z0, z1 - z);
    if (d < endR) {
      const f = Math.sqrt(Math.max(0, 1 - ((endR - Math.max(0, d)) / endR) ** 2)),
        m = (y0 + y1) / 2;
      hwB *= 0.35 + 0.65 * f;
      hwT *= 0.35 + 0.65 * f;
      y0 = m - (m - y0) * (0.3 + 0.7 * f);
      y1 = m + (y1 - m) * (0.3 + 0.7 * f);
    }
  }
  if (y <= y0 || y >= y1) return 0;
  const t = (y - y0) / (y1 - y0),
    ey = Math.abs(2 * t - 1),
    hw = hwB + (hwT - hwB) * t * t;
  return hw * Math.max(0, 1 - ey ** n) ** (1 / n);
}

const SHAPE = {
  // plan-view and section feel for each body style
  hatch: { tumble: 0.9, cabW: 0.86, n: 5, endR: 0.2, roofT: 0.82 },
  van: { tumble: 0.95, cabW: 0.93, n: 6, endR: 0.16, roofT: 0.9 },
  pickup: { tumble: 0.93, cabW: 0.88, n: 6, endR: 0.16, roofT: 0.86 },
  gt: { tumble: 0.86, cabW: 0.82, n: 4, endR: 0.26, roofT: 0.76 },
};

export function buildCarModel(spec, paint, P, opts = {}) {
  const root = new THREE.Group(),
    sh = SHAPE[spec.shape] || SHAPE.hatch;
  const lift = 0.14,
    W = spec.wid / 2,
    L = spec.len / 2;
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: paint ?? spec.color,
    roughness: 0.32,
    metalness: 0.4,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0b1218,
    roughness: 0.04,
    metalness: 0.6,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
  });
  glass.userData.liteColor = 0x4a5764; // the plain level has no reflections, so it shows glass as a mid blue-grey that the sky lights from above, not black
  const dark = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.75, metalness: 0.1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.45, metalness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.12, metalness: 1.0 });
  const seamS = new THREE.MeshBasicMaterial({
    color: 0x0a0a0c,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff4d8,
    emissiveIntensity: 0.6,
    roughness: 0.15,
  });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x500000, emissive: 0xff1a10, emissiveIntensity: 1.1, roughness: 0.3 });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.02,
    metalness: 0,
    transmission: 0,
    transparent: true,
    opacity: 0.35,
    clearcoat: 1,
  });
  const bodyG = new THREE.Group();
  root.add(bodyG); // leans on the springs; the wheels stay on the road
  const add = (geo, mat, x, y, z, shadow = false, parent = bodyG) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    parent.add(m);
    return m;
  };

  // ---- body ----
  const top = P.body
    .slice(1, -1)
    .slice()
    .sort((a, b) => a[0] - b[0])
    .map(([z, y]) => [z, y + lift]);
  // wheels: size, track and wheelbase (the body's arches are cut round them)
  const wr = spec.shape === 'gt' ? 0.35 : spec.shape === 'hatch' ? 0.34 : 0.4,
    ww = spec.shape === 'gt' ? 0.3 : 0.26;
  const wz = L - (spec.shape === 'van' ? 0.78 : 0.72),
    AR = wr + 0.06; // AR: radius of the wheel arch, a small gap over the tyre
  // the body's underside sits at a normal ride height (a little higher for the van and pickup) and its sides come
  // down round the wheels; only the roofline comes from the profile
  const base = { hatch: 0.17, gt: 0.13, van: 0.24, pickup: 0.27 }[spec.shape] ?? 0.17;
  const plainAt = (z) => {
    const u = Math.abs(z) / L,
      end = Math.max(0, (u - 0.72) / 0.28);
    const hw = W * (1 - (z > 0 ? 0.1 : 0.06) * end * end); // a little narrower into the nose and the tail
    // the nose lifts underneath towards its end; the tail lifts right from behind the rear arch, so from the chase
    // camera the lower half of each rear tyre shows under the bumper
    const tl = z > 0 ? Math.max(0, Math.min(1, (z - (wz + AR * 0.2)) / Math.max(0.1, L - wz - AR * 0.2))) : 0;
    return {
      hwB: hw,
      hwT: hw * sh.tumble,
      y0: base + (z > 0 ? 0.38 * Math.sqrt(tl) + 0.04 * end * end : 0.2 * end * end),
      y1: lineAt(top, z),
    };
  };
  // the arches: over each axle the underside follows a circle round the wheel, so from the side the body has a
  // proper wheel opening with the tyre inside it
  const archY = (z) => {
    let y = -Infinity;
    for (const c of [-wz, wz]) {
      const d = Math.abs(z - c);
      if (d < AR) y = Math.max(y, wr + Math.sqrt(AR * AR - d * d));
    }
    return y;
  };
  const bodyAt = (z) => {
    const b = plainAt(z),
      a = archY(z);
    if (a > b.y0) b.y0 = Math.min(a, b.y1 - 0.06);
    return b;
  };
  add(loft(-L, L, bodyAt, 120, 32, sh.n, sh.endR), bodyMat, 0, 0, 0, true);
  const half = (z, y) => loftHalf(-L, L, bodyAt, sh.n, sh.endR, z, y);
  // z of the body's skin at (x, y), at the nose (end -1) or the tail (end 1): the first station from that end
  // whose section reaches out to x at height y
  // (searched only between the end and its wheel arch, where the skin is a plain nose or tail)
  const surfZ = (x, y, end) => {
    const ax = Math.abs(x) + 1e-5;
    let a = end * L,
      b = end * Math.min(L - 0.05, wz + AR + 0.02);
    if (half(a, y) > ax) return a;
    if (half(b, y) <= ax) {
      // the skin at mid-car is lower here (a falling deck or bonnet): walk in from the end
      let found = false;
      for (let z = a; Math.abs(z) > Math.abs(b); z -= end * 0.01) {
        const h = half(z, y);
        if (h > ax) {
          b = z;
          found = true;
          break;
        }
        a = z;
      }
      if (!found) return null;
    }
    for (let i = 0; i < 26; i++) {
      const m = (a + b) / 2;
      if (half(m, y) > ax) b = m;
      else a = m;
    }
    return b;
  };
  // a piece that lies on the nose or tail skin (lamp, grille, plate, lens): a fine grid over a rounded rectangle,
  // each point moved onto the skin and out by `off`, so it follows the curves instead of sticking out at its corners
  const onSkin = (w, h, r, xc, yc, end, off) => {
    const g = new THREE.PlaneGeometry(w, h, 18, 6),
      P = g.attributes.position,
      hw = w / 2,
      hh = h / 2;
    r = Math.min(r, hw, hh);
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i),
        y = P.getY(i);
      const cx = Math.max(Math.abs(x) - (hw - r), 0),
        cy = Math.max(Math.abs(y) - (hh - r), 0);
      if (cx > 0 && cy > 0) {
        const d = Math.hypot(cx, cy);
        if (d > r) {
          x = Math.sign(x) * (hw - r + (cx * r) / d);
          y = Math.sign(y) * (hh - r + (cy * r) / d);
        }
      }
      // a corner past the edge of the skin (where the nose or tail rounds off) is drawn in to the edge
      let X = xc + x;
      const Y = yc + y;
      let Z = surfZ(X, Y, end);
      for (let t = 0; Z === null && t < 40; t++) {
        X -= Math.sign(X) * 0.01;
        Z = surfZ(X, Y, end);
      }
      if (Z === null) Z = end * (L - 0.3);
      P.setXYZ(i, X, Y, Z + end * off);
    }
    if (end < 0) {
      const ix = g.index.array;
      for (let i = 0; i < ix.length; i += 3) {
        const t = ix[i];
        ix[i] = ix[i + 1];
        ix[i + 1] = t;
      }
    }
    g.computeVertexNormals();
    g.userData.skin = { end, off };
    return g;
  };
  // a lip that follows the body's outline in plan, at height y: from `out` outside the skin to `back` inside it
  const skinLip = (y, end, xFrac, out, back, th) => {
    const xm = half(end * (L - 0.6), y) * xFrac,
      s = new THREE.Shape(),
      N = 20,
      fr = [],
      bk = [];
    for (let k = 0; k <= N; k++) {
      const x = -xm + (2 * xm * k) / N;
      const z = surfZ(x, y, end);
      fr.push([x, z === null ? end * (L - 0.6) : z]);
    }
    for (const [x, z] of fr) bk.push([x, z - end * back]);
    s.moveTo(fr[0][0], -(fr[0][1] + end * out));
    for (const [x, z] of fr) s.lineTo(x, -(z + end * out));
    for (let k = bk.length - 1; k >= 0; k--) s.lineTo(bk[k][0], -bk[k][1]);
    const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y - th / 2, 0);
    return g;
  };

  // ---- glasshouse: tinted glass under a body-coloured roof, with pillars ----
  const cab = P.cab.map(([z, y]) => [z, y + lift]),
    cz0 = cab[0][0],
    cz1 = cab[cab.length - 1][0];
  const roofY = Math.max(...cab.map((p) => p[1]));
  const cabHW = (z) => ((bodyAt(z).hwT * sh.cabW) / sh.tumble) * 0.98;
  const cabAt = (z) => {
    const hw = cabHW(z),
      belt = lineAt(top, z) - 0.04;
    return { hwB: hw, hwT: hw * sh.roofT, y0: belt, y1: Math.max(belt + 0.01, lineAt(cab, z)) };
  };
  const NG0 = 14; // a near-square section: the side glass runs straight from the beltline to the roof, not bulging out
  // a van has windows only in the cab; the load area behind it is panelled in body colour
  const glassEnd = spec.shape === 'van' ? cz0 + 1.25 : cz1;
  const zTop0 = cab[1][0],
    zTop1 = Math.min(cab[cab.length - 2][0], glassEnd - 0.02),
    hasC = glassEnd >= cz1;
  // on the two sport cars the long rear window rounds off into the tail (a fastback), instead of standing as two
  // flat walls that meet the roof in a sharp edge
  const NG =
    spec.shape === 'gt'
      ? (z) => (z <= zTop1 - 0.25 ? NG0 : NG0 + (3.2 - NG0) * Math.min(1, (z - zTop1 + 0.25) / 0.5))
      : () => NG0;
  add(loft(cz0, glassEnd, cabAt, 40, 28, NG), glass, 0, 0, 0, true);
  if (glassEnd < cz1)
    add(
      loft(
        glassEnd - 0.01,
        cz1,
        (z) => {
          const c = cabAt(z);
          return { hwB: c.hwB * 1.01, hwT: c.hwT * 1.01, y0: c.y0, y1: c.y1 + 0.01 };
        },
        30,
        28,
        NG,
      ),
      bodyMat,
      0,
      0,
      0,
      true,
    );
  // roof skin over the flat part of the cab top
  // the roof skin runs from the top of the windscreen to the top of the rear window, so the pillars meet it
  const flat = cab.filter((p) => p[1] > roofY - 0.08).map((p) => p[0]),
    rz0 = Math.min(zTop0, Math.min(...flat)) - 0.03,
    rz1 = Math.max(hasC ? zTop1 : cz1 - 0.04, Math.max(...flat)) + 0.03;
  add(
    loft(
      rz0,
      rz1,
      (z) => {
        const c = cabAt(z);
        return { hwB: c.hwT * 1.03, hwT: c.hwT * 0.97, y0: c.y1 - 0.05, y1: c.y1 + 0.022 };
      },
      20,
      24,
      4,
      0.1,
    ),
    bodyMat,
    0,
    0,
    0,
    true,
  );
  // pillars: thin tubes along the cab's upper corners (front, middle and rear) and a frame along the beltline
  // a point on the glass skin itself (same section as the glass), so a pillar sits on the glass along its whole run
  const corner = (z, t) => {
    const c = cabAt(z),
      hw = c.hwB + (c.hwT - c.hwB) * t * t,
      ey = Math.abs(2 * t - 1);
    const ng = NG(z);
    return new THREE.Vector3(hw * Math.max(0, 1 - ey ** ng) ** (1 / ng) + 0.004, c.y0 + t * (c.y1 - c.y0), z);
  };
  const pillarMat = bodyMat; // body-coloured pillars, so each window reads as its own pane framed by the body
  const tube = (pts, r, mat) =>
    new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 24, r, 6, false), mat); // (centripetal: no overshoot humps between points)
  for (const sx of [-1, 1]) {
    const flipX = (v) => new THREE.Vector3(v.x * sx, v.y, v.z);
    const a = [],
      cPts = [],
      belt = [],
      roofE = [];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      a.push(flipX(corner(cz0 + 0.06 + (zTop0 - cz0 - 0.06) * u, 0.08 + 0.89 * u)));
      cPts.push(flipX(corner(zTop1 + (cz1 - 0.08 - zTop1) * u, 0.97 - 0.89 * u)));
    }
    for (let k = 0; k <= 10; k++) {
      const z = cz0 + 0.05 + ((Math.min(cz1, glassEnd) - cz0 - 0.1) * k) / 10;
      belt.push(flipX(corner(z, 0.03)));
      roofE.push(flipX(corner(zTop0 + ((zTop1 - zTop0) * k) / 10, 0.97)));
    }
    for (const [pts, r, m] of [
      [a, 0.028, pillarMat],
      ...(hasC ? [[cPts, 0.04, pillarMat]] : []),
      [belt, 0.014, chrome],
      [roofE, 0.022, pillarMat],
    ]) {
      const t = tube(pts, r, m);
      t.castShadow = true;
      bodyG.add(t);
    }
    const bz = hasC ? cz0 + (cz1 - cz0) * 0.52 : glassEnd - 0.04,
      b0 = corner(bz, 0.03),
      b1 = corner(bz, 0.97);
    add(new THREE.BoxGeometry(0.04, b1.y - b0.y, 0.17), pillarMat, (sx * (b0.x + b1.x)) / 2, (b0.y + b1.y) / 2, bz).rotation.z =
      sx * Math.atan2(b0.x - b1.x, b1.y - b0.y);
  }

  // ---- wheels: tyres, rims, brakes, tucked inside the arches ----
  const prof = []; // tyre cross-section, rounded shoulders, turned about the axle
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI;
    prof.push(new THREE.Vector2(wr * 0.66 + wr * 0.34 * Math.sin(a) ** 0.35, (ww / 2) * Math.cos(a)));
  }
  // (profile from the inner edge on the car side round to the outer edge, so the tyre's faces point outwards: the
  // other way round the tread was culled and a wheel seen from behind showed only the pale rim through it)
  prof.reverse();
  const tireGeo = new THREE.LatheGeometry(prof, 36).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wr * 0.64, wr * 0.64, ww * 0.5, 28, 1, true).rotateZ(Math.PI / 2);
  const lipGeo = new THREE.TorusGeometry(wr * 0.64, 0.018, 6, 28).rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.05, wr * 0.58, 0.075).translate(0, wr * 0.3, 0);
  const capGeo = new THREE.CylinderGeometry(wr * 0.16, wr * 0.16, 0.05, 14).rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(wr * 0.5, wr * 0.5, 0.03, 24).rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.07, wr * 0.32, wr * 0.22);
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.9, side: THREE.DoubleSide });
  const backGeo = new THREE.CircleGeometry(wr * 0.7, 24); // closes the inner side of the tyre
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: spec.shape === 'gt' ? 0x2b2c30 : 0xc2c6cc,
    roughness: 0.22,
    metalness: 0.95,
  });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x77797d, roughness: 0.5, metalness: 0.8 });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: spec.shape === 'gt' ? 0xd8261c : 0x3a3c40,
    roughness: 0.4,
    metalness: 0.4,
  });
  const wheels = [];
  // the tyre's outer face a little inside the body's side at that point
  const sideAt = (z) => loftHalf(-L, L, plainAt, sh.n, sh.endR, z, wr + 0.05),
    trackX = Math.min(sideAt(-wz), sideAt(wz)) - ww / 2 - 0.03;
  for (const [x, z, front] of [
    [-1, -wz, 1],
    [1, -wz, 1],
    [-1, wz, 0],
    [1, wz, 0],
  ]) {
    const piv = new THREE.Group();
    piv.position.set(x * trackX, wr, z);
    const spin = new THREE.Group();
    const t = new THREE.Mesh(tireGeo, tireMat);
    t.castShadow = true;
    spin.add(t);
    const face = new THREE.Group();
    face.position.x = x * ww * 0.1;
    spin.add(face); // the rim sits inside the tyre's sidewall, so no metal shows past it
    face.add(new THREE.Mesh(rimGeo, rimMat));
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = x * ww * 0.08;
    face.add(lip);
    for (let k = 0; k < 5; k++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.rotation.x = (k / 5) * Math.PI * 2;
      sp.position.x = x * ww * 0.06;
      face.add(sp);
    }
    const cap = new THREE.Mesh(capGeo, chrome);
    cap.position.x = x * ww * 0.08;
    face.add(cap);
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = -x * 0.02;
    spin.add(disc);
    const back = new THREE.Mesh(backGeo, linerMat);
    /* dark from both sides: through the spokes only darkness, never the body behind */ back.position.x = -x * ww * 0.42;
    back.rotation.y = (-x * Math.PI) / 2;
    spin.add(back);
    piv.add(spin);
    const cal = new THREE.Mesh(caliperGeo, caliperMat);
    cal.position.set(x * 0.02, wr * 0.28, front ? wr * 0.25 : -wr * 0.25);
    piv.add(cal); // the caliper turns with the steering, not with the wheel
    root.add(piv);
    wheels.push({ piv, spin, front });
    // the wheelhouse: a dark liner just inside the arch, seen only through the gap over the tyre
    let sx0 = sideAt(z);
    for (let t = -1; t <= 1; t += 0.25) sx0 = Math.min(sx0, sideAt(z + t * AR)); // inside the skin all along the arch (it narrows towards the ends)
    const lw = sx0 - 0.03 - (trackX - ww / 2 - 0.08);
    const liner = add(
      new THREE.CylinderGeometry(AR - 0.008, AR - 0.008, lw, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2),
      dark,
      x * (sx0 - 0.03 - lw / 2),
      wr,
      z,
    );
    liner.material = linerMat;
  }

  // ---- front: headlights, daytime strip, grille, intake, splitter, plate ----
  const noseTop = lineAt(top, -L + 0.2),
    hy = noseTop - 0.14,
    tailTop = lineAt(top, L - 0.2),
    ty = tailTop - 0.13;
  for (const sx of [-1, 1]) {
    // lights set into the skin: a dark housing, the lamp a few millimetres out from it, a clear cover over both
    // each light kept clear of where the nose or tail rounds off at its height, so its corner never folds over the edge
    const hx = sx * Math.min(W * 0.6, half(-L + 0.12, hy) - 0.25 - 0.03),
      tx = sx * Math.min(W * 0.62, half(L - 0.12, ty) - 0.215 - 0.03);
    add(onSkin(0.5, 0.15, 0.05, hx, hy, -1, 0.003), trim, 0, 0, 0);
    add(onSkin(0.42, 0.095, 0.04, hx, hy, -1, 0.006), headMat, 0, 0, 0);
    add(onSkin(0.51, 0.16, 0.055, hx, hy, -1, 0.01), lens, 0, 0, 0);
    add(onSkin(0.34, 0.018, 0.009, hx, hy - 0.085, -1, 0.004), headMat, 0, 0, 0);
    // rear lights: a cluster each side, wrapping round the corner with the skin
    add(onSkin(0.42, 0.12, 0.04, tx, ty, 1, 0.004), tailMat, 0, 0, 0);
    add(onSkin(0.43, 0.13, 0.045, tx, ty, 1, 0.008), lens, 0, 0, 0);
    // mirrors on short arms at the front of the side glass
    const mz = cz0 + 0.18,
      my = lineAt(top, mz) + 0.07;
    add(new THREE.BoxGeometry(0.12, 0.03, 0.05), trim, sx * (cabHW(mz) + 0.06), my, mz);
    const mir = add(plate(0.17, 0.11, 0.04, 0.09), bodyMat, sx * (cabHW(mz) + 0.16), my + 0.03, mz - 0.04);
    mir.rotation.y = sx * 0.12;
    add(new THREE.BoxGeometry(0.004, 0.08, 0.13), glass, sx * (cabHW(mz) + 0.16), my + 0.03, mz + 0.06);
    // door seams and handles on the sides
    const doorZ =
      spec.shape === 'van'
        ? [cz0 + 0.05, (cz0 + cz1) / 2 + 0.3]
        : [cz0 + 0.05, cz0 + (cz1 - cz0) * 0.52, Math.min(cz1 - 0.05, L - 0.9)];
    // each seam follows the skin as the side curves in towards the windows, and each handle sits on the skin at its own height
    // (one smooth strip on the skin, from just above the wheel arch where the seam meets it, never over the arch's opening)
    for (const dz of doorZ) {
      const y0 = Math.max(base + 0.09, archY(dz) + 0.04, archY(dz - 0.006) + 0.04, archY(dz + 0.006) + 0.04),
        y1 = lineAt(top, dz) - 0.12;
      if (!(y1 > y0 + 0.1)) continue;
      const m = Math.max(2, Math.round((y1 - y0) / 0.025)),
        P = [],
        I = [];
      for (let q = 0; q <= m; q++) {
        const y = y0 + ((y1 - y0) * q) / m;
        for (const e of [-0.006, 0.006]) {
          const hx = half(dz + e, y);
          P.push(sx * ((hx > 0 ? hx : 0) + 0.0025), y, dz + e);
        }
        if (q) {
          const a = 2 * q - 2;
          I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setIndex(I);
      add(g, seamS, 0, 0, 0).userData.sidePart = 1;
    }
    for (let k = 0; k < doorZ.length - 1; k++) {
      const hz = doorZ[k + 1] - 0.22,
        hy = lineAt(top, hz) - 0.12;
      add(new THREE.BoxGeometry(0.02, 0.025, 0.12), chrome, sx * (half(hz, hy) + 0.008), hy, hz).userData.sidePart = 1;
    }
    // side sill in dark trim, its outer face just proud of the skin at that height
    {
      const sy = base + 0.07,
        sxw = half(0, sy);
      add(new THREE.BoxGeometry(0.03, 0.1, 2 * wz - 2 * AR - 0.08), trim, sx * (sxw - 0.012), sy, 0);
    }
  }
  add(onSkin(W * 0.8, 0.15, 0.05, 0, hy - 0.03, -1, 0.003), dark, 0, 0, 0); // grille
  for (let k = 0; k < 3; k++) add(onSkin(W * 0.74, 0.012, 0.006, 0, hy - 0.075 + k * 0.045, -1, 0.007), chrome, 0, 0, 0);
  add(onSkin(W * 1.1, 0.09, 0.04, 0, base + 0.2, -1, 0.003), dark, 0, 0, 0); // lower intake
  add(skinLip(base + 0.11, -1, 0.92, 0.02, 0.12, 0.025), trim, 0, 0, 0); // splitter lip, following the nose
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xece9e0, roughness: 0.6 });
  add(onSkin(0.5, 0.145, 0.02, 0, base + 0.27, -1, 0.005), dark, 0, 0, 0); // plates sit in a dark frame, so they show on a white body too
  add(onSkin(0.46, 0.11, 0.015, 0, base + 0.27, -1, 0.008), plateMat, 0, 0, 0); // in the bumper, over the intake
  // rear: light bar, plate, diffuser, exhaust tips
  add(onSkin(W * 0.62, 0.035, 0.015, 0, ty + 0.02, 1, 0.005), tailMat, 0, 0, 0);
  add(onSkin(0.5, 0.145, 0.02, 0, base + 0.53, 1, 0.004), dark, 0, 0, 0); // (up on the tail, which lifts underneath so the tyres show)
  add(onSkin(0.46, 0.11, 0.015, 0, base + 0.53, 1, 0.007), plateMat, 0, 0, 0);
  add(skinLip(base + 0.43, 1, 0.8, 0.015, 0.16, 0.07), dark, 0, 0, 0); // diffuser, following the tail
  // tail pipes tucked up under the bumper: the centre just above the body's lowest edge there, so only the lower half
  // shows below it, with a dark bore (an open chrome tube seen end-on read as a white blob hanging under the car)
  // in dark brushed steel: polished chrome mirrored the bright sky and read as a white mark under the bumper
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.45, metalness: 0.7, side: THREE.DoubleSide });
  for (const sx of spec.shape === 'gt' ? [-1, 1] : [1]) {
    const px = sx * W * 0.55;
    let yb = base;
    while (yb < base + 0.55 && surfZ(px, yb, 1) == null) yb += 0.01;
    const ey = yb + 0.035,
      ez = surfZ(px, ey, 1) ?? L - 0.2;
    const pipe = add(new THREE.CylinderGeometry(0.04, 0.04, 0.14, 14, 1, true).rotateX(Math.PI / 2), pipeMat, px, ey, ez - 0.05);
    pipe.userData.tailPipe = 0.04;
    add(new THREE.CircleGeometry(0.034, 14), dark, px, ey, ez); // the bore, 2 cm inside the tip
  }
  // windscreen wipers
  const wzp = cz0 + 0.12;
  for (const sx of [-0.45, 0.25]) {
    const wp = add(new THREE.BoxGeometry(0.5, 0.012, 0.02), dark, sx * W, lineAt(top, wzp) + 0.02, wzp);
    wp.rotation.set(-0.5, 0, 0.12);
  }

  // ---- per-model extras ----
  if (spec.shape === 'pickup') {
    // an open bed with side walls behind the cab
    const bz0 = cz1 + 0.06,
      bz1 = L - 0.08,
      bl = bz1 - bz0,
      by = lineAt(top, (bz0 + bz1) / 2);
    add(new THREE.BoxGeometry(W * 1.76, 0.04, bl), dark, 0, by - 0.36, (bz0 + bz1) / 2);
    for (const sx of [-1, 1])
      add(new THREE.BoxGeometry(0.06, 0.4, bl), bodyMat, sx * (W - 0.06), by - 0.17, (bz0 + bz1) / 2, true);
    add(new THREE.BoxGeometry(W * 1.8, 0.4, 0.06), bodyMat, 0, by - 0.17, bz1, true);
    add(new THREE.BoxGeometry(W * 1.8, 0.03, 0.06), chrome, 0, by + 0.03, bz1);
  }
  if (spec.shape === 'van')
    for (const sx of [-1, 1])
      add(
        new THREE.BoxGeometry(0.01, 0.2, spec.len * 0.62),
        new THREE.MeshStandardMaterial({ color: 0xe8552c, roughness: 0.4 }),
        sx * (W + 0.004),
        lift + 0.9,
        0.5,
      );
  if (spec.id === 'hatch') {
    // the courier's roof box on bars
    const rz = (rz0 + rz1) / 2;
    // two cross bars on four feet standing on the roof, the bars wider than the box so they show either side
    const rt = roofY + 0.022,
      bw = Math.min(W * 1.5, cabAt(rz).hwT * 2 * 0.98),
      by = rt + 0.06;
    for (const dz of [-0.32, 0.32]) {
      add(new THREE.BoxGeometry(bw, 0.03, 0.05), trim, 0, by, rz + dz, true);
      for (const sx of [-1, 1])
        add(new THREE.BoxGeometry(0.06, by - rt + 0.01, 0.07), trim, sx * (bw / 2 - 0.05), (rt + by) / 2 - 0.005, rz + dz);
    }
    add(
      loft(
        rz - 0.45,
        rz + 0.5,
        () => ({ hwB: Math.min(W * 0.56, bw * 0.4), hwT: Math.min(W * 0.53, bw * 0.38), y0: by + 0.015, y1: by + 0.26 }),
        24,
        32,
        9,
        0.08,
      ),
      new THREE.MeshPhysicalMaterial({ color: 0xff8a2a, roughness: 0.4, clearcoat: 0.6 }),
      0,
      0,
      0,
      true,
    );
  }
  if (spec.shape === 'gt') {
    // a low wing on the boot lid
    const sz = L - 0.25,
      sy = lineAt(top, sz);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.12, 0.08), trim, sx * W * 0.6, sy + 0.05, sz - 0.02);
    add(new THREE.BoxGeometry(W * 1.5, 0.035, 0.26), trim, 0, sy + 0.12, sz - 0.02).rotation.x = 0.1;
  }
  // a soft dark patch on the road under the car (shown where no shadows are drawn; see main.js), tilting with the car
  // (the car's own outline, softened: dark right to the body's edge and fading just outside it)
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 128;
  const cx = cv.getContext('2d');
  cx.filter = 'blur(5px)';
  cx.fillStyle = 'rgba(0,0,0,0.85)';
  cx.fillRect(12, 14, 40, 100);
  const patchMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(((spec.wid + 0.1) * 64) / 40, ((spec.len + 0.1) * 128) / 100).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(cv),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -40,
    }),
  );
  patchMesh.position.y = 0.03;
  patchMesh.renderOrder = 1;
  patchMesh.visible = false;
  patchMesh.userData.groundPatch = 1;
  bodyG.traverse((o) => {
    if (o.isMesh) o.receiveShadow = false;
  });
  // how far each wheel may rise (relative to the body at rest) before its tyre would reach the body's top surface
  const room = [-wz, wz].map(
    (z) => Math.min(lineAt(top, z - wr * 0.6), lineAt(top, z), lineAt(top, z + wr * 0.6)) - 0.03 - 2 * wr,
  );
  root.add(patchMesh);
  root.userData = {
    wheels,
    tailMat,
    headMat,
    wr,
    bodyMat,
    body: bodyG,
    room: [room[0], room[0], room[1], room[1]],
    arch: AR,
    trackX,
    groundPatch: patchMesh,
  };
  if (opts.merge) {
    mergeByMaterial(bodyG);
    for (const w of wheels) mergeByMaterial(w.spin);
  }

  return root;
}

// Fewer, larger pieces for drawing: the meshes directly under a group that share a material become one mesh (their
// positions baked in). The car has over a hundred small parts, and each one costs a draw call every frame, which a
// browser drawing without a graphics chip feels most, and the car is drawn again for its shadow.
export function mergeByMaterial(group) {
  // a group inside that holds only plain pieces and never moves on its own (a wheel's spokes) gives them up first,
  // with its own placement baked into theirs
  for (const sub of [...group.children])
    if (
      !sub.isMesh &&
      sub.children.length &&
      sub.children.every((o) => o.isMesh && !o.isInstancedMesh && o.children.length === 0)
    ) {
      sub.updateMatrix();
      for (const o of [...sub.children]) {
        o.updateMatrix();
        o.matrix.premultiply(sub.matrix);
        o.matrix.decompose(o.position, o.quaternion, o.scale);
        group.add(o);
      }
      group.remove(sub);
    }
  const by = new Map();
  // grouped by material and by whether the piece casts a shadow, so the shadows stay exactly as they were
  for (const o of group.children)
    if (o.isMesh && !o.isInstancedMesh && o.children.length === 0) {
      const key = o.material.uuid + (o.castShadow ? '+' : '-');
      let l = by.get(key);
      if (!l) by.set(key, (l = []));
      l.push(o);
    }
  for (const list of by.values()) {
    const mat = list[0].material;
    if (list.length < 2) continue;
    const geos = list.map((o) => {
      o.updateMatrix();
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrix);
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.morphAttributes = {};
      return g;
    });
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = list[0].castShadow;
    m.receiveShadow = list[0].receiveShadow;
    for (const o of list) {
      group.remove(o);
      o.geometry.dispose();
    }
    group.add(m);
  }
}
