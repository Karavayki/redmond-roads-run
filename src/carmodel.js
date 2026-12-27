import * as THREE from 'three';

// The player's car, built from smooth lofted shapes: the body and the glasshouse are each a run of rounded cross
// sections along the car (wider at the bottom than the top, tapering into a rounded nose and tail), following the
// side profile of the model. On top of that: pillars, roof skin, flared wheel arches, light clusters, grille, mirrors,
// door seams and handles, plates, wipers, and wheels with a rounded tyre, five-spoke rim, brake disc and caliper.
// userData matches what the game reads: wheels (piv, spin, front), tailMat, headMat, wr, bodyMat, body.

// a point on a rounded cross section: angle th around it, half widths at the bottom and top, bottom and top heights
function sect(th, hwB, hwT, y0, y1, n) {
  const c = Math.cos(th), s = Math.sin(th);
  const ex = Math.sign(c) * Math.abs(c) ** (2 / n), ey = Math.sign(s) * Math.abs(s) ** (2 / n);
  const t = (ey + 1) / 2, hw = hwB + (hwT - hwB) * t * t;
  return [ex * hw, y0 + t * (y1 - y0)];
}

// height of a profile line at z (points sorted by z), clamped at the ends
function lineAt(chain, z) {
  if (z <= chain[0][0]) return chain[0][1];
  for (let i = 1; i < chain.length; i++) if (z <= chain[i][0]) { const a = chain[i - 1], b = chain[i], t = (z - a[0]) / (b[0] - a[0] || 1); return a[1] + (b[1] - a[1]) * t; }
  return chain[chain.length - 1][1];
}

// a smooth tube of cross sections; at(z) gives { hwB, hwT, y0, y1 } for each station
function loft(z0, z1, at, N = 44, M = 28, n = 3.4, endR = 0) {
  const pos = [], idx = [];
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1), z = z0 + (z1 - z0) * (1 - Math.cos(Math.PI * u)) / 2;   // closer stations at the ends
    let { hwB, hwT, y0, y1 } = at(z);
    if (endR > 0) {                                                                 // round off the nose and tail
      const d = Math.min(z - z0, z1 - z); if (d < endR) { const f = Math.sqrt(Math.max(0, 1 - ((endR - d) / endR) ** 2)), m = (y0 + y1) / 2;
        hwB *= 0.35 + 0.65 * f; hwT *= 0.35 + 0.65 * f; y0 = m - (m - y0) * (0.3 + 0.7 * f); y1 = m + (y1 - m) * (0.3 + 0.7 * f); }
    }
    for (let j = 0; j < M; j++) { const [x, y] = sect(-Math.PI / 2 + (2 * Math.PI * j) / M, hwB, hwT, y0, y1, n); pos.push(x, y, z); }
  }
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + (j + 1) % M, c = a + M, d = b + M;
    idx.push(a, b, c, b, d, c);   // outward facing
  }
  // close the two ends with a fan to their centres
  for (const [i, flip] of [[0, true], [N - 1, false]]) {
    const ci = pos.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < M; j++) { cx += pos[3 * (i * M + j)]; cy += pos[3 * (i * M + j) + 1]; cz += pos[3 * (i * M + j) + 2]; }
    pos.push(cx / M, cy / M, cz / M);
    for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M; if (flip) idx.push(ci, b, a); else idx.push(ci, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// a flat rounded rectangle facing +z (lamps, plates, grille)
function plate(w, h, r, depth) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2; r = Math.min(r, x, y);
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 4 });
}

const SHAPE = {   // plan-view and section feel for each body style
  hatch: { tumble: 0.9, cabW: 0.86, n: 5, endR: 0.2, roofT: 0.82 },
  van: { tumble: 0.95, cabW: 0.93, n: 6, endR: 0.16, roofT: 0.9 },
  pickup: { tumble: 0.93, cabW: 0.88, n: 6, endR: 0.16, roofT: 0.86 },
  gt: { tumble: 0.86, cabW: 0.82, n: 4, endR: 0.26, roofT: 0.76 },
};

export function buildCarModel(spec, paint, P) {
  const root = new THREE.Group(), sh = SHAPE[spec.shape] || SHAPE.hatch;
  const lift = 0.14, W = spec.wid / 2, L = spec.len / 2;
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: paint ?? spec.color, roughness: 0.32, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.06 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1218, roughness: 0.04, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.02 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.75, metalness: 0.1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.45, metalness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.12, metalness: 1.0 });
  const seam = new THREE.MeshBasicMaterial({ color: 0x0a0a0c });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d8, emissiveIntensity: 0.6, roughness: 0.15 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x500000, emissive: 0xff1a10, emissiveIntensity: 1.1, roughness: 0.3 });
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transmission: 0, transparent: true, opacity: 0.35, clearcoat: 1 });
  const bodyG = new THREE.Group(); root.add(bodyG);   // leans on the springs; the wheels stay on the road
  const add = (geo, mat, x, y, z, shadow = false, parent = bodyG) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; parent.add(m); return m; };

  // ---- body ----
  const top = P.body.slice(1, -1).slice().sort((a, b) => a[0] - b[0]).map(([z, y]) => [z, y + lift]);
  const base = P.body[0][1] + lift;
  const bodyAt = (z) => {
    const u = Math.abs(z) / L, end = Math.max(0, (u - 0.72) / 0.28);
    const hw = W * (1 - 0.06 * end * end);                                  // a little narrower into the nose and tail
    return { hwB: hw, hwT: hw * sh.tumble, y0: base + 0.1 * end * end, y1: lineAt(top, z) };
  };
  add(loft(-L, L, bodyAt, 56, 32, sh.n, sh.endR), bodyMat, 0, 0, 0, true);

  // ---- glasshouse: tinted glass under a body-coloured roof, with pillars ----
  const cab = P.cab.map(([z, y]) => [z, y + lift]), cz0 = cab[0][0], cz1 = cab[cab.length - 1][0];
  const roofY = Math.max(...cab.map((p) => p[1]));
  const cabHW = (z) => bodyAt(z).hwT * sh.cabW / sh.tumble * 0.98;
  const cabAt = (z) => { const hw = cabHW(z), belt = lineAt(top, z) - 0.04; return { hwB: hw, hwT: hw * sh.roofT, y0: belt, y1: Math.max(belt + 0.01, lineAt(cab, z)) }; };
  // a van has windows only in the cab; the load area behind it is panelled in body colour
  const glassEnd = spec.shape === 'van' ? cz0 + 1.25 : cz1;
  add(loft(cz0, glassEnd, cabAt, 40, 28, 3.2), glass, 0, 0, 0, true);
  if (glassEnd < cz1) add(loft(glassEnd - 0.01, cz1, (z) => { const c = cabAt(z); return { hwB: c.hwB * 1.01, hwT: c.hwT * 1.01, y0: c.y0, y1: c.y1 + 0.01 }; }, 30, 28, 5), bodyMat, 0, 0, 0, true);
  // roof skin over the flat part of the cab top
  const flat = cab.filter((p) => p[1] > roofY - 0.08).map((p) => p[0]), rz0 = Math.min(...flat) - 0.04, rz1 = Math.max(...flat) + 0.02;
  add(loft(rz0, rz1, (z) => { const c = cabAt(z); return { hwB: c.hwT * 1.03, hwT: c.hwT * 0.97, y0: c.y1 - 0.05, y1: c.y1 + 0.022 }; }, 20, 24, 4, 0.1), bodyMat, 0, 0, 0, true);
  // pillars: thin tubes along the cab's upper corners (front, middle and rear) and a frame along the beltline
  const corner = (z, t) => { const c = cabAt(z), hw = c.hwB + (c.hwT - c.hwB) * t * t; return new THREE.Vector3(hw * 0.985, c.y0 + t * (c.y1 - c.y0), z); };
  const pillarMat = trim;   // blacked-out pillars, so the glass reads as one band under the body-coloured roof
  const tube = (pts, r, mat) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 6, false), mat);
  const zTop0 = cab[1][0], zTop1 = Math.min(cab[cab.length - 2][0], glassEnd - 0.02), hasC = glassEnd >= cz1;
  for (const sx of [-1, 1]) {
    const flipX = (v) => new THREE.Vector3(v.x * sx, v.y, v.z);
    const a = [], cPts = [], belt = [], roofE = [];
    for (let k = 0; k <= 6; k++) { const u = k / 6; a.push(flipX(corner(cz0 + 0.06 + (zTop0 - cz0 - 0.06) * u, 0.08 + 0.86 * u))); cPts.push(flipX(corner(zTop1 + (cz1 - 0.08 - zTop1) * u, 0.94 - 0.86 * u))); }
    for (let k = 0; k <= 10; k++) { const z = cz0 + 0.05 + (Math.min(cz1, glassEnd) - cz0 - 0.1) * k / 10; belt.push(flipX(corner(z, 0.03))); roofE.push(flipX(corner(zTop0 + (zTop1 - zTop0) * k / 10, 0.97))); }
    for (const [pts, r, m] of [[a, 0.028, pillarMat], ...(hasC ? [[cPts, 0.04, pillarMat]] : []), [belt, 0.014, chrome], [roofE, 0.022, pillarMat]]) { const t = tube(pts, r, m); t.castShadow = true; bodyG.add(t); }
    const bz = hasC ? cz0 + (cz1 - cz0) * 0.52 : glassEnd - 0.04, b0 = corner(bz, 0.03), b1 = corner(bz, 0.97);
    add(new THREE.BoxGeometry(0.035, b1.y - b0.y, 0.12), pillarMat, sx * (b0.x + b1.x) / 2, (b0.y + b1.y) / 2, bz).rotation.z = sx * Math.atan2(b0.x - b1.x, b1.y - b0.y);
  }

  // ---- wheels: arches, tyres, rims, brakes ----
  const wr = spec.shape === 'gt' ? 0.35 : spec.shape === 'hatch' ? 0.34 : 0.4, ww = spec.shape === 'gt' ? 0.3 : 0.26;
  const prof = [];   // tyre cross-section, rounded shoulders, turned about the axle
  for (let k = 0; k <= 12; k++) { const a = (k / 12) * Math.PI; prof.push(new THREE.Vector2(wr * 0.66 + (wr * 0.34) * Math.sin(a) ** 0.35, (ww / 2) * Math.cos(a))); }
  const tireGeo = new THREE.LatheGeometry(prof, 36).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wr * 0.64, wr * 0.64, ww * 0.6, 28, 1, true).rotateZ(Math.PI / 2);
  const lipGeo = new THREE.TorusGeometry(wr * 0.64, 0.018, 6, 28).rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.05, wr * 0.58, 0.075).translate(0, wr * 0.3, 0);
  const capGeo = new THREE.CylinderGeometry(wr * 0.16, wr * 0.16, 0.05, 14).rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(wr * 0.5, wr * 0.5, 0.03, 24).rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.07, wr * 0.32, wr * 0.22);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: spec.shape === 'gt' ? 0x2b2c30 : 0xc2c6cc, roughness: 0.22, metalness: 0.95 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x77797d, roughness: 0.5, metalness: 0.8 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: spec.shape === 'gt' ? 0xd8261c : 0x3a3c40, roughness: 0.4, metalness: 0.4 });
  const wheels = [], wz = L - (spec.shape === 'van' ? 0.78 : 0.72);
  for (const [x, z, front] of [[-1, -wz, 1], [1, -wz, 1], [-1, wz, 0], [1, wz, 0]]) {
    const piv = new THREE.Group(); piv.position.set(x * (W - ww / 2 + 0.06), wr, z);
    const spin = new THREE.Group();
    const t = new THREE.Mesh(tireGeo, tireMat); t.castShadow = true; spin.add(t);
    const face = new THREE.Group(); face.position.x = x * ww * 0.22; spin.add(face);
    face.add(new THREE.Mesh(rimGeo, rimMat)); const lip = new THREE.Mesh(lipGeo, rimMat); lip.position.x = x * ww * 0.08; face.add(lip);
    for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(spokeGeo, rimMat); sp.rotation.x = (k / 5) * Math.PI * 2; sp.position.x = x * ww * 0.06; face.add(sp); }
    const cap = new THREE.Mesh(capGeo, chrome); cap.position.x = x * ww * 0.08; face.add(cap);
    const disc = new THREE.Mesh(discGeo, discMat); disc.position.x = -x * 0.02; spin.add(disc);
    piv.add(spin);
    const cal = new THREE.Mesh(caliperGeo, caliperMat); cal.position.set(x * 0.02, wr * 0.28, front ? wr * 0.25 : -wr * 0.25); piv.add(cal);   // the caliper turns with the steering, not with the wheel
    root.add(piv); wheels.push({ piv, spin, front });
    // flared arch in body colour with a dark liner under it
    // the wheel opening: a dark arch on the body side over the tyre, edged with a thin lip
    const sideX = bodyAt(z).hwB * 1.003;
    const well = add(new THREE.CircleGeometry(wr + 0.06, 24, 0, Math.PI), dark, x * sideX, wr, z); well.rotation.y = x * Math.PI / 2;
    add(new THREE.TorusGeometry(wr + 0.06, 0.016, 5, 24, Math.PI).rotateY(Math.PI / 2), trim, x * sideX, wr, z);
    add(new THREE.CylinderGeometry(wr + 0.06, wr + 0.06, 0.4, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), dark, x * (sideX - 0.2), wr, z).material.side = THREE.DoubleSide;
  }

  // ---- front: headlights, daytime strip, grille, intake, splitter, plate ----
  const noseTop = lineAt(top, -L + 0.2), hy = noseTop - 0.14, tailTop = lineAt(top, L - 0.2), ty = tailTop - 0.13, lz = sh.endR * 0.5 + 0.02;
  for (const sx of [-1, 1]) {
    const hl = add(plate(0.5, 0.15, 0.05, 0.06), trim, sx * W * 0.6, hy, -L + lz); hl.rotation.set(0, Math.PI + sx * 0.32, 0);
    const lamp = add(plate(0.42, 0.095, 0.04, 0.07), headMat, sx * W * 0.6, hy, -L + lz - 0.01); lamp.rotation.copy(hl.rotation);
    const cover = add(plate(0.51, 0.16, 0.055, 0.075), lens, sx * W * 0.6, hy, -L + lz + 0.005); cover.rotation.copy(hl.rotation);
    const drl = add(new THREE.BoxGeometry(0.34, 0.016, 0.02), headMat, sx * W * 0.6, hy - 0.085, -L + lz - 0.03); drl.rotation.y = sx * 0.32;
    // rear lights: wrap-around cluster each side
    const tl = add(plate(0.42, 0.12, 0.04, 0.06), tailMat, sx * W * 0.62, ty, L - lz); tl.rotation.y = -sx * 0.3;
    add(plate(0.43, 0.13, 0.045, 0.07), lens, sx * W * 0.62, ty, L - lz - 0.005).rotation.y = -sx * 0.3;
    // mirrors on short arms at the front of the side glass
    const mz = cz0 + 0.18, my = lineAt(top, mz) + 0.07;
    add(new THREE.BoxGeometry(0.12, 0.03, 0.05), trim, sx * (cabHW(mz) + 0.06), my, mz);
    const mir = add(plate(0.17, 0.11, 0.04, 0.09), bodyMat, sx * (cabHW(mz) + 0.16), my + 0.03, mz - 0.04); mir.rotation.y = sx * 0.12;
    add(new THREE.BoxGeometry(0.004, 0.08, 0.13), glass, sx * (cabHW(mz) + 0.16), my + 0.03, mz + 0.06);
    // door seams and handles on the sides
    const sideX = sx * (W + 0.002);
    const doorZ = spec.shape === 'van' ? [cz0 + 0.05, (cz0 + cz1) / 2 + 0.3] : [cz0 + 0.05, cz0 + (cz1 - cz0) * 0.52, Math.min(cz1 - 0.05, L - 0.9)];
    for (const dz of doorZ) add(new THREE.BoxGeometry(0.006, lineAt(top, dz) - base - 0.14, 0.012), seam, sideX, (lineAt(top, dz) + base) / 2 + 0.02, dz);
    for (let k = 0; k < doorZ.length - 1; k++) { const hz = doorZ[k + 1] - 0.22; add(new THREE.BoxGeometry(0.02, 0.025, 0.12), chrome, sx * (W + 0.008), lineAt(top, hz) - 0.12, hz); }
    // side sill in dark trim
    add(new THREE.BoxGeometry(0.03, 0.13, 2 * wz - 2 * wr - 0.16), trim, sx * (W - 0.004), base + 0.07, 0);
  }
  const grille = add(plate(W * 0.8, 0.15, 0.05, 0.05), dark, 0, hy - 0.03, -L + 0.04); grille.rotation.y = Math.PI;
  for (let k = 0; k < 3; k++) add(new THREE.BoxGeometry(W * 0.74, 0.012, 0.02), chrome, 0, hy - 0.075 + k * 0.045, -L - 0.015);
  const intake = add(plate(W * 1.1, 0.09, 0.04, 0.05), dark, 0, base + 0.14, -L + 0.05); intake.rotation.y = Math.PI;
  add(new THREE.BoxGeometry(W * 1.6, 0.025, 0.12), trim, 0, base + 0.04, -L + 0.12);                       // splitter
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xece9e0, roughness: 0.6 });
  add(plate(0.46, 0.11, 0.015, 0.01), plateMat, 0, base + 0.26, -L + 0.03).rotation.y = Math.PI;
  // rear: light bar, plate, diffuser, exhaust tips
  add(new THREE.BoxGeometry(W * 0.62, 0.035, 0.02), tailMat, 0, ty + 0.02, L - 0.02);
  add(plate(0.46, 0.11, 0.015, 0.01), plateMat, 0, base + 0.25, L - 0.02);
  add(new THREE.BoxGeometry(W * 1.2, 0.07, 0.14), dark, 0, base + 0.03, L - 0.1);
  for (const sx of spec.shape === 'gt' ? [-1, 1] : [1]) add(new THREE.CylinderGeometry(0.045, 0.05, 0.14, 12, 1, true).rotateX(Math.PI / 2), chrome, sx * W * 0.55, base + 0.02, L - 0.02).material.side = THREE.DoubleSide;
  // windscreen wipers
  const wzp = cz0 + 0.12;
  for (const sx of [-0.45, 0.25]) { const wp = add(new THREE.BoxGeometry(0.5, 0.012, 0.02), dark, sx * W, lineAt(top, wzp) + 0.02, wzp); wp.rotation.set(-0.5, 0, 0.12); }

  // ---- per-model extras ----
  if (spec.shape === 'pickup') {   // an open bed with side walls behind the cab
    const bz0 = cz1 + 0.06, bz1 = L - 0.08, bl = bz1 - bz0, by = lineAt(top, (bz0 + bz1) / 2);
    add(new THREE.BoxGeometry(W * 1.76, 0.04, bl), dark, 0, by - 0.36, (bz0 + bz1) / 2);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.4, bl), bodyMat, sx * (W - 0.06), by - 0.17, (bz0 + bz1) / 2, true);
    add(new THREE.BoxGeometry(W * 1.8, 0.4, 0.06), bodyMat, 0, by - 0.17, bz1, true);
    add(new THREE.BoxGeometry(W * 1.8, 0.03, 0.06), chrome, 0, by + 0.03, bz1);
  }
  if (spec.shape === 'van') for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.01, 0.2, spec.len * 0.62), new THREE.MeshStandardMaterial({ color: 0xe8552c, roughness: 0.4 }), sx * (W + 0.004), lift + 0.9, 0.5);
  if (spec.id === 'hatch') {   // the courier's roof box on bars
    const rz = (rz0 + rz1) / 2;
    for (const dz of [-0.32, 0.32]) add(new THREE.BoxGeometry(W * 1.5, 0.03, 0.05), trim, 0, roofY + 0.05, rz + dz);
    add(loft(rz - 0.45, rz + 0.5, () => ({ hwB: W * 0.56, hwT: W * 0.53, y0: roofY + 0.07, y1: roofY + 0.32 }), 24, 32, 9, 0.08), new THREE.MeshPhysicalMaterial({ color: 0xff8a2a, roughness: 0.4, clearcoat: 0.6 }), 0, 0, 0, true);
  }
  if (spec.shape === 'gt') {   // a low wing on the boot lid
    const sz = L - 0.25, sy = lineAt(top, sz);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.12, 0.08), trim, sx * W * 0.6, sy + 0.05, sz - 0.02);
    add(new THREE.BoxGeometry(W * 1.5, 0.035, 0.26), trim, 0, sy + 0.12, sz - 0.02).rotation.x = 0.1;
  }
  // a soft dark patch on the road under the car, so it sits on the ground in any light (it tilts with the car)
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cx = cv.getContext('2d'), gr = cx.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(spec.wid + 0.7, spec.len + 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -40 }));
  blob.position.y = 0.03; blob.renderOrder = 1; root.add(blob);
  bodyG.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  root.userData = { wheels, tailMat, headMat, wr, bodyMat, body: bodyG };
  return root;
}
