"""Water surfaces for the game, and the terrain carved under them.

Lakes and ponds are one flat surface each. Rivers and creeks follow the valley: across the water the
surface is level, along it the level falls gently, never rising above the ground beside it. The lidar
grid is lowered under every water surface so the water is always seen on top (bridges and roads are
left alone, so a creek runs under a road like a culvert).

Kinds written to water.bin: 0 water (flat), 1 pool, 2 lake (flat), 3 flowing (a level per vertex).
"""
import math
import numpy as np
import shapely
from shapely.geometry import Polygon

LINE_WIDTH = {"river": 8.0, "canal": 5.0, "stream": 3.0}     # drawn width in metres; ditches and drains stay paint
DEPTH = 0.75          # how far the ground under the water is lowered below the surface
SHORE = 0.12          # a flat surface sits this far above the low ground it covers


def _minfilter(a, r):
    """2D minimum over a (2r+1) square window (NaN = outside, ignored)."""
    b = np.where(np.isnan(a), np.inf, a)
    for axis in (0, 1):
        out = b.copy()
        for s in range(1, r + 1):
            out = np.minimum(out, np.roll(b, s, axis)); out = np.minimum(out, np.roll(b, -s, axis))
        b = out
    return np.where(np.isinf(b), np.nan, b)


def _densify(coords, step):
    out = []
    for (x0, z0), (x1, z1) in zip(coords, coords[1:] + coords[:1]):
        n = max(1, int(math.ceil(math.hypot(x1 - x0, z1 - z0) / step)))
        for k in range(n): out.append((x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n))
    return out


def build(polys, lines, H, G, grid, keep_dry, stats, world):
    """polys: [(class, polygon, name)]; lines: [(class, linestring, intermittent)];
    H(xs, zs): ground height; G: lidar grid (changed in place); grid: (gx0, gz0, cell);
    keep_dry: a shapely geometry where the ground must not be carved (roads, buildings).
    Returns the list of water shapes [(kind, level, ext, holes, name, levels or None)]."""
    gx0, gz0, cell = grid
    nz, nx = G.shape
    out = []
    carved = 0

    def carve(shape, level_at):
        """lower grid cells whose centre lies in `shape` to below the water level there"""
        nonlocal carved
        mnx, mnz, mxx, mxz = shape.bounds
        j0, j1 = max(0, int((mnx - gx0) / cell)), min(nx - 1, int((mxx - gx0) / cell) + 1)
        i0, i1 = max(0, int((mnz - gz0) / cell)), min(nz - 1, int((mxz - gz0) / cell) + 1)
        if j1 < j0 or i1 < i0: return
        jj, ii = np.meshgrid(np.arange(j0, j1 + 1), np.arange(i0, i1 + 1))
        xs, zs = gx0 + jj.ravel() * cell, gz0 + ii.ravel() * cell
        ins = shapely.contains_xy(shape, xs, zs)
        if not ins.any(): return
        xs, zs, jj, ii = xs[ins], zs[ins], jj.ravel()[ins], ii.ravel()[ins]
        if keep_dry is not None:
            wet = ~shapely.contains_xy(keep_dry, xs, zs)
            xs, zs, jj, ii = xs[wet], zs[wet], jj[wet], ii[wet]
        if not len(xs): return
        lv = level_at(xs, zs) - DEPTH
        before = G[ii, jj].copy()
        G[ii, jj] = np.minimum(G[ii, jj], lv)
        carved += int((G[ii, jj] < before - 1e-3).sum())

    def samples(shape, step):
        mnx, mnz, mxx, mxz = shape.bounds
        gx_, gz_ = np.meshgrid(np.arange(mnx, mxx + step, step), np.arange(mnz, mxz + step, step))
        gx_, gz_ = gx_.ravel(), gz_.ravel()
        ins = shapely.contains_xy(shape, gx_, gz_)
        return gx_[ins], gz_[ins]

    def flowing(shape, name):
        """a level that is flat across the water and falls along it: the lowest ground within a radius"""
        mnx, mnz, mxx, mxz = shape.bounds
        st = 3.0 if max(mxx - mnx, mxz - mnz) < 1500 else 5.0
        xs_ = np.arange(mnx - st, mxx + 2 * st, st); zs_ = np.arange(mnz - st, mxz + 2 * st, st)
        GX, GZ = np.meshgrid(xs_, zs_)
        ins = shapely.contains_xy(shape, GX.ravel(), GZ.ravel()).reshape(GX.shape)
        h = np.where(ins, H(GX.ravel(), GZ.ravel()).reshape(GX.shape), np.nan)
        r = max(3, int(round(16.0 / st)))
        lv = _minfilter(h, r)
        lv = _minfilter(np.where(ins, lv, np.nan), 1)          # a little more, so the edges never stand up
        fill = lv.copy()
        for _ in range(4):                                     # carry values just outside the shape, for edge vertices
            m = np.isnan(fill); fill2 = _minfilter(fill, 1); fill[m] = fill2[m]
        def level_at(px, pz):
            j = np.clip(np.round((np.asarray(px) - xs_[0]) / st).astype(int), 0, len(xs_) - 1)
            i = np.clip(np.round((np.asarray(pz) - zs_[0]) / st).astype(int), 0, len(zs_) - 1)
            v = fill[i, j]
            return np.where(np.isnan(v), H(np.asarray(px), np.asarray(pz)) - 0.3, v) + SHORE
        return level_at

    def flat_level(shape):
        mnx, mnz, mxx, mxz = shape.bounds
        st = max(4.0, math.sqrt((mxx - mnx) * (mxz - mnz) / 6000))
        sx, sz = samples(shape, st)
        ring = np.array(shape.exterior.coords)
        hs = H(np.r_[ring[:, 0], sx], np.r_[ring[:, 1], sz])
        return float(np.percentile(hs, 25)) + SHORE, float(np.percentile(hs, 90) - np.percentile(hs, 10))

    n_flat = n_flow = n_line = 0
    for c, geom, nm in polys:
        kind = 1 if c == "swimming_pool" else 2 if c == "lake" else 0
        for p in (geom.geoms if geom.geom_type == "MultiPolygon" else [geom]):
            p = p.simplify(0.6).intersection(world)
            if p.is_empty or p.area < 15 or p.geom_type != "Polygon": continue
            ext = list(p.exterior.coords)[:-1]
            holes = [list(r.coords)[:-1] for r in p.interiors]
            label = nm if p.area > 20000 else None
            if kind == 1:
                hs = H(np.array([q[0] for q in ext]), np.array([q[1] for q in ext]))
                out.append((1, float(hs.max()) + 0.05, ext, holes, label, None)); continue
            if c == "basin":                                   # storm-water basins are mostly dry grass: as before, a low flat
                hs = H(np.array([q[0] for q in ext]), np.array([q[1] for q in ext]))   # surface the ground mostly covers
                out.append((0, float(hs.min()) + 0.18, ext, holes, None, None)); continue
            level, relief = flat_level(p)
            if kind == 2 or relief < 2.0:                      # a lake or pond: one flat surface
                carve(p, lambda xs, zs, L=level: np.full(len(xs), L))
                out.append((kind, level, ext, holes, label, None)); n_flat += 1
            else:                                              # a river: level per vertex
                la = flowing(p, nm)
                ext = _densify(ext, 8.0); holes = [_densify(h_, 8.0) for h_ in holes]
                allv = ext + [q for h_ in holes for q in h_]
                lv = la(np.array([q[0] for q in allv]), np.array([q[1] for q in allv]))
                carve(p, la)
                out.append((3, float(lv.min()), ext, holes, label, [float(v) for v in lv])); n_flow += 1
    for c, geom, intermittent in lines:
        w = LINE_WIDTH.get(c)
        if not w or intermittent: continue
        for ln in (geom.geoms if hasattr(geom, "geoms") else [geom]):
            if ln.length < 20: continue
            p = ln.simplify(0.8).buffer(w / 2, quad_segs=2, cap_style="flat").intersection(world.buffer(-2))
            for pp in (p.geoms if hasattr(p, "geoms") else [p]):
                if pp.geom_type != "Polygon" or pp.area < 20: continue
                la = flowing(pp.buffer(2.0, quad_segs=1), None)   # sample the valley floor a little wider than the water
                ext = _densify(list(pp.exterior.coords)[:-1], 6.0)
                lv = la(np.array([q[0] for q in ext]), np.array([q[1] for q in ext]))
                carve(ln.buffer(w / 2 + 6.0, quad_segs=2), la)
                out.append((3, float(lv.min()), ext, [], None, [float(v) for v in lv])); n_line += 1
    stats["water: flat lakes and ponds"] = n_flat
    stats["water: rivers with a falling level"] = n_flow
    stats["water: creeks and streams drawn as water"] = n_line
    stats["water: ground cells lowered under water"] = carved
    return out
