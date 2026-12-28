// needle trees: how full each conifer's crown looks, read from its baked side picture (share of the crown's outline
// that is foliage, row by row between its lowest and highest foliage), and the triangles of each detail level
async () => {
  const r = window.__rr,
    kit = r.world.kit,
    rt = kit.farRT,
    out = { fill: {}, tris: {} };
  const SP = ['fir', 'cedar', 'hemlock', 'spruce', 'pine', 'maple', 'alder', 'street', 'bush'],
    CON = ['fir', 'cedar', 'hemlock', 'spruce', 'pine'];
  if (!rt) return { error: 'no impostor target' };
  const W = rt.width / SP.length,
    H = rt.height,
    px = new Uint8Array(rt.width * H * 4);
  r.renderer.readRenderTargetPixels(rt, 0, 0, rt.width, H, px);
  for (const s of CON) {
    const i = SP.indexOf(s);
    let filled = 0,
      hull = 0;
    for (let y = Math.floor(H * 0.12); y < H; y++) {
      let a = -1,
        b = -1,
        n = 0;
      for (let x = 0; x < W; x++) {
        const k = (y * rt.width + i * W + x) * 4 + 3;
        if (px[k] > 127) {
          if (a < 0) a = x;
          b = x;
          n++;
        }
      }
      if (b - a > 6) {
        hull += b - a + 1;
        filled += n;
      }
    }
    out.fill[s] = +(filled / Math.max(1, hull)).toFixed(3);
    out.tris[s] = [kit.tris.near[i], kit.tris.mid[i]];
  }
  return out;
};
