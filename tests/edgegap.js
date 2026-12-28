// Road edges against the ground beside them, map-wide, at each detail level of the ground mesh. For every ribbon
// vertex of a road that is not a bridge or tunnel, where nothing else is drawn beside it: the edge height minus the
// drawn ground 0.6 m outside the edge. Run in the game page by the play-test; reads only the loaded world, so it can
// measure an older build too. This file is one function expression.
(levels = [1, 2, 4]) => {
  const W = window.__rr.world,
    T = W.T,
    R = W.R,
    out = {};
  for (const lv of levels) {
    let n = 0,
      above1 = 0,
      above2 = 0,
      below = 0,
      worst = [];
    const push = (g, x, z, nm) => {
      if (worst.length < 6 || g > worst[worst.length - 1][0]) {
        worst.push([+g.toFixed(2), Math.round(x), Math.round(z), nm]);
        worst.sort((a, b) => b[0] - a[0]);
        worst.length = Math.min(worst.length, 6);
      }
    };
    for (const e of R.edges) {
      if (e.code > 7 || e.fl & 3) continue;
      const { L, Rr, D } = R.ribbon(e);
      for (let j = 0; j < L.length / 3; j += 1) {
        for (const [V, sg] of [
          [L.subarray(3 * j, 3 * j + 3), -1],
          [Rr.subarray(3 * j, 3 * j + 3), 1],
        ]) {
          // the ribbon keeps flat [x, y, z, ...] lists
          const dx = D[3 * j + 1],
            dz = D[3 * j + 2],
            rx = -dz * sg,
            rz = dx * sg;
          // only where nothing else is drawn beside the edge (another road, a junction disc, a sidewalk)
          const ox = V[0] + rx * 0.6,
            oz = V[2] + rz * 0.6;
          if (R.blocks(ox, oz, 0) || (W.SW.near && W.SW.near(ox, oz, 0.1, true))) continue;
          if (!T.inside(ox, oz, 20)) continue;
          n++;
          // the drawn surface just outside the edge: the ground, or a bank down or up to it where there is one
          const bank = R.skirtQuads ? R.drawnY(ox, oz, V[1] + 0.5, 0) : null,
            g1 = V[1] - Math.max(T.drawnH(ox, oz, lv), bank === null ? -Infinity : bank);
          if (g1 > 0.35) above1++;
          if (g1 > 1.0) above2++;
          if (g1 < -0.3) below++;
          push(g1, V[0], V[2], e.name || '');
        }
      }
    }
    out[lv] = { edges: n, over35cm: above1, over1m: above2, groundAboveEdge30cm: below, worst };
  }
  return out;
};
