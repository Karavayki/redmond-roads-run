// Rounds the bends of road and sidewalk centre lines. The map gives each line as a few points joined by straight
// pieces, so a road that curves shows hard corners at its edges. At every inner point where a line turns, the corner
// (of more than about 2 degrees) is replaced by a smooth curve that meets both straight pieces at a tangent (a quadratic curve through the corner's
// two cut points, with the corner as its control point). The bend's radius suits the kind of road; a corner is never
// cut back more than 45% of either piece beside it, and the line's ends (the junctions) stay where they are.
// Done once when the map loads, so roads, markings, lane keeping, traffic and the car's surface all use one line.

const RADIUS = [120, 120, 60, 60, 40, 25, 12, 12, 12, 10]; // by road class code (motorway .. path)

// pts: Float32Array [x0, z0, x1, z1, ...]; side: optional per-point values (stride per point), carried along
export function roundLine(pts, R, side = null, stride = 4) {
  const n = pts.length / 2;
  if (n < 3) return null;
  const out = [pts[0], pts[1]],
    so = side ? Array.from(side.subarray(0, stride)) : null;
  let changed = false;
  const lerpSide = (k0, k1, t) => {
    if (!so) return;
    for (let i = 0; i < stride; i++) so.push(side[k0 * stride + i] + (side[k1 * stride + i] - side[k0 * stride + i]) * t);
  };
  for (let k = 1; k < n - 1; k++) {
    const ax = pts[2 * k - 2],
      az = pts[2 * k - 1],
      bx = pts[2 * k],
      bz = pts[2 * k + 1],
      cx = pts[2 * k + 2],
      cz = pts[2 * k + 3];
    const l1 = Math.hypot(bx - ax, bz - az),
      l2 = Math.hypot(cx - bx, cz - bz);
    if (l1 < 0.5 || l2 < 0.5) {
      out.push(bx, bz);
      lerpSide(k, k, 0);
      continue;
    }
    const ux = (bx - ax) / l1,
      uz = (bz - az) / l1,
      vx = (cx - bx) / l2,
      vz = (cz - bz) / l2;
    const th = Math.acos(Math.max(-1, Math.min(1, ux * vx + uz * vz)));
    if (th < 0.03 || th > 2.6) {
      out.push(bx, bz);
      lerpSide(k, k, 0);
      continue;
    } // straight (under 2 degrees), or a hairpin left as it is
    const d = Math.min(R * Math.tan(th / 2), 0.45 * l1, 0.45 * l2);
    const sx = bx - ux * d,
      sz = bz - uz * d,
      ex = bx + vx * d,
      ez = bz + vz * d;
    const m = Math.max(2, Math.ceil(th / 0.1)); // a point every 6 degrees or so (even a gentle bend made of many small turns showed its corners in the edge lines)
    for (let i = 0; i <= m; i++) {
      const t = i / m,
        a = (1 - t) * (1 - t),
        b2 = 2 * (1 - t) * t,
        c2 = t * t;
      out.push(a * sx + b2 * bx + c2 * ex, a * sz + b2 * bz + c2 * ez);
      if (i === 0) lerpSide(k - 1, k, 1 - d / l1);
      else if (i === m) lerpSide(k, k + 1, d / l2);
      else lerpSide(k, k, 0);
    }
    changed = true;
  }
  out.push(pts[2 * n - 2], pts[2 * n - 1]);
  if (so) for (let i = 0; i < stride; i++) so.push(side[(n - 1) * stride + i]);
  return changed ? { pts: new Float32Array(out), side: so ? new Float32Array(so) : null } : null;
}

export function roundRoads(edges) {
  let n = 0;
  for (const e of edges) {
    const r = roundLine(e.pts, RADIUS[Math.min(e.code, RADIUS.length - 1)], e.side, 4);
    if (r) {
      e.pts = r.pts;
      if (e.side) e.side = r.side;
      n++;
    }
  }
  return n;
}

export function roundPaths(list, R = 10) {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const r = roundLine(list[i], R);
    if (r) {
      list[i] = r.pts;
      n++;
    }
  }
  return n;
}
