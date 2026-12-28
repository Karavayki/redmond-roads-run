// Sidewalks and paths against the drawn ground beside them, map-wide. For every drawn piece of every sidewalk or
// path: the top of each long edge minus the ground 30 cm outside it. Run in the game page by the play-test; it
// reads only the loaded world, so it measures older builds too (there a slab is level across, so both edges are at
// its centre-line height from the tops() hook).
// This file is one function expression.
() => {
  const W = window.__rr.world,
    T = W.T,
    SW = W.SW,
    res = { pieces: 0, over30: 0, over60: 0, buried: 0, worst: [] };
  const note = (d, x, z) => {
    if (res.worst.length < 6 || d > res.worst[res.worst.length - 1][0]) {
      res.worst.push([+d.toFixed(2), Math.round(x), Math.round(z)]);
      res.worst.sort((a, b) => b[0] - a[0]);
      res.worst.length = Math.min(res.worst.length, 6);
    }
  };
  for (let id = 0; id < SW.list.length; id++) {
    const hw = SW.kinds[id] === 0 ? 0.95 : SW.kinds[id] === 2 ? 1.2 : 0.8;
    const V = SW.verts ? SW.verts(id) : null; // flat, 9 numbers a vertex
    // pieces as [x, z, yCentre, yLeft, yRight, dx, dz]
    const P = [];
    if (V) {
      for (let j = 0; j < V.length / 9 - 1; j++)
        if (V[9 * j + 4] && V[9 * j + 13]) {
          const a = V.subarray(9 * j, 9 * j + 9),
            b = V.subarray(9 * j + 9, 9 * j + 18);
          let dx = b[0] - a[0],
            dz = b[1] - a[1];
          const l = Math.hypot(dx, dz) || 1;
          P.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[3] + b[3]) / 2, (a[7] + b[7]) / 2, (a[8] + b[8]) / 2, dx / l, dz / l]);
        }
    } else
      for (const [A, B] of SW.tops(id)) {
        let dx = B[0] - A[0],
          dz = B[2] - A[2];
        const l = Math.hypot(dx, dz) || 1,
          y = (A[1] + B[1]) / 2;
        P.push([(A[0] + B[0]) / 2, (A[2] + B[2]) / 2, y, y, y, dx / l, dz / l]);
      }
    for (const [x, z, y, yl, yr, dx, dz] of P) {
      if (!T.inside(x, z, 20)) continue;
      res.pieces++;
      let up = -Infinity;
      for (const [sg, ye] of [
        [-1, yl],
        [1, yr],
      ]) {
        const ox = x - dz * sg * (hw + 0.3),
          oz = z + dx * sg * (hw + 0.3);
        if (W.R.blocks(ox, oz, 0)) continue;
        up = Math.max(up, ye - T.H(ox, oz));
      }
      if (up > 0.3) res.over30++;
      if (up > 0.6) res.over60++;
      if (up > -Infinity) note(up, x, z);
      if (T.H(x, z) > y - 0.01) res.buried++;
    }
  }
  return res;
};
