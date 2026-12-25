"""Make parallel roads sit side by side cleanly.

Overture draws a divided road as two one-way centre lines, and sometimes runs a service road or a second
street right beside another. Drawn at full width, such roads overlap or touch. For every vertex of every
road this finds the nearest roughly parallel road on each side that is not the same road, and decides how far
the drawn ribbon may reach on that side:

- If the two ribbons would overlap, both stop where they meet, shared in proportion to their widths.
- If the two are the opposite carriageways of one road with a narrow gap, each ribbon reaches to the middle and
  the strip beyond its yellow edge line is drawn as a median (paint when thin, a kerbed concrete strip when wider).
- Otherwise the ribbon keeps its normal half width.

For each vertex the result is (gL, cL, gR, cR): how far the drawn surface reaches left and right of the centre
line, and where the carriageway (its edge lines) ends on each side. Left is the side facing oncoming traffic.
"""
import math
import numpy as np, shapely

STEP = 10.0          # densify roads so the side widths can follow the neighbour
MEDIAN_MAX = 6.0     # a gap wider than this stays as ground (grass, trees) between the carriageways


def densify(coords):
    out = [coords[0]]
    for (ax, az), (bx, bz) in zip(coords[:-1], coords[1:]):
        L = math.hypot(bx - ax, bz - az); n = max(1, int(math.ceil(L / STEP)))
        for k in range(1, n + 1): out.append((ax + (bx - ax) * k / n, az + (bz - az) * k / n))
    return out


def sides(edges, DRIVE):
    orig = [e[7] for e in edges]
    for e in edges: e[7] = densify(e[7])
    # pieces of every road (edges are lists: na, nb, code, fl, mph, name, width, coords, mk)
    pa, pb, pe = [], [], []
    for i, e in enumerate(edges):
        c = e[7]
        for k in range(len(c) - 1): pa.append(c[k]); pb.append(c[k + 1]); pe.append(i)
    pa = np.array(pa); pb = np.array(pb); pe = np.array(pe)
    lines = shapely.linestrings(np.stack([pa, pb], axis=1))
    tree = shapely.STRtree(lines)
    pd = pb - pa; plen = np.hypot(pd[:, 0], pd[:, 1]) + 1e-9; pdir = pd / plen[:, None]

    # every vertex with its tangent
    vx, vt, ve, vk = [], [], [], []
    for i, e in enumerate(edges):
        c = np.array(e[7]); n = len(c)
        d = np.zeros_like(c)
        d[1:-1] = c[2:] - c[:-2]; d[0] = c[1] - c[0]; d[-1] = c[-1] - c[-2]
        d /= np.hypot(d[:, 0], d[:, 1])[:, None] + 1e-9
        vx.append(c); vt.append(d); ve.append(np.full(n, i)); vk.append(np.arange(n))
    vx = np.concatenate(vx); vt = np.concatenate(vt); ve = np.concatenate(ve); vk = np.concatenate(vk)
    W = np.array([e[6] for e in edges]); ONE = np.array([bool(e[3] & 4) for e in edges]); CODE = np.array([e[2] for e in edges])
    BR = np.array([bool(e[3] & 2) for e in edges])
    hw = W / 2

    qi, qp = tree.query(shapely.points(vx), predicate="dwithin", distance=float(hw.max() * 2 + 2))
    keep = pe[qp] != ve[qi]
    qi, qp = qi[keep], qp[keep]
    # projection of the vertex on the piece
    rel = vx[qi] - pa[qp]
    t = (rel * pdir[qp]).sum(1) / plen[qp]
    interior = (t > -0.02) & (t < 1.02)
    proj = pa[qp] + pdir[qp] * (np.clip(t, 0, 1) * plen[qp])[:, None]
    off = proj - vx[qi]
    d = np.hypot(off[:, 0], off[:, 1])
    dot = (vt[qi] * pdir[qp]).sum(1)
    right = np.stack([-vt[qi][:, 1], vt[qi][:, 0]], 1)
    sgn = (off * right).sum(1)          # > 0: the other road is on the right
    ok = interior & (np.abs(dot) > 0.85) & (d > 1.5) & (BR[pe[qp]] == BR[ve[qi]])
    qi, qp, d, dot, sgn = qi[ok], qp[ok], d[ok], dot[ok], sgn[ok]
    oe = pe[qp]
    own = hw[ve[qi]]; other = hw[oe]
    reach = d < own + other + MEDIAN_MAX + 0.3
    qi, d, dot, sgn, oe, own, other = qi[reach], d[reach], dot[reach], sgn[reach], oe[reach], own[reach], other[reach]

    nv = len(vx)
    gL = hw[ve].copy(); cL = gL.copy(); gR = gL.copy(); cR = gL.copy()
    stats = {"overlapping road sides narrowed": 0, "carriageway pairs given a median": 0, "vertices with a parallel neighbour": 0}
    # nearest neighbour per vertex and side
    order = np.lexsort((d, sgn > 0, qi))
    seen = set()
    pairs = set(); overl = set()
    for j in order:
        key = (qi[j], sgn[j] > 0)
        if key in seen: continue
        seen.add(key)
        i = qi[j]; e1 = ve[i]; e2 = oe[j]
        share = d[j] * own[j] / (own[j] + other[j])
        twin = ONE[e1] and ONE[e2] and dot[j] < -0.85 and sgn[j] < 0 and CODE[e1] <= 4 and CODE[e2] <= 4
        gap = d[j] - own[j] - other[j]
        if gap < 0.3:
            # ribbons would overlap: both stop where they meet
            g = max(0.6, share + 0.02)
            if sgn[j] > 0: gR[i] = min(gR[i], g); cR[i] = min(cR[i], g)
            else: gL[i] = min(gL[i], g); cL[i] = min(cL[i], g)
            overl.add((min(e1, e2), max(e1, e2)))
        elif twin and gap < MEDIAN_MAX:
            gL[i] = max(gL[i], share + 0.12)        # reach to the middle; the strip past the yellow line is the median
            pairs.add((min(e1, e2), max(e1, e2)))
    stats["overlapping road sides narrowed"] = len(overl)
    stats["carriageway pairs given a median"] = len(pairs)
    stats["vertices with a parallel neighbour"] = len({k[0] for k in seen})

    out = []
    o = 0
    for i, e in enumerate(edges):
        n = len(e[7]); sl = slice(o, o + n); o += n
        a = np.stack([gL[sl], cL[sl], gR[sl], cR[sl]], 1)
        # a narrowing never changes abruptly: the smallest of each vertex and its neighbours
        if n > 2:
            for col in (1, 2, 3):
                v = a[:, col].copy(); v[1:-1] = np.minimum(np.minimum(v[:-2], v[1:-1]), v[2:]); a[:, col] = v
        if n > 2:   # where the left edge was narrowed, the drawn edge follows the smoothed carriageway edge
            narrowed = a[:, 0] <= hw[i] + 1e-6
            a[narrowed, 0] = np.minimum(a[narrowed, 0], np.maximum(a[narrowed, 1], 0.6))
        a[:, 0] = np.maximum(a[:, 0], a[:, 1]); a[:, 2] = np.maximum(a[:, 2], a[:, 3])
        if np.abs(a - hw[i]).max() < 0.07:
            out.append(None); e[7] = orig[i]          # a road with no neighbour keeps its own points and no side data
        else: out.append(a.tolist())
    return out, stats
