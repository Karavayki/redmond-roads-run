"""Bake the Overture Maps extract (raw GeoParquet from fetch.py) into the small static files the game loads.

Every runtime fact about Redmond in the game comes from these files, and every one of them comes from
Overture Maps release data. Usage: python3 -I tools/bake.py <raw-dir> <out-dir>
"""
import sys, os, json, math, struct, zlib, hashlib, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, shapely, shapely.ops, shapely.geometry, pyarrow.parquet as pq
from PIL import Image, ImageDraw
from geo import to_xz, world_extent, Q, LON0, LAT0, KX, KY, BBOX
import lidar

RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
X0, Z0, X1, Z1 = world_extent()
WORLD = shapely.box(X0, Z0, X1, Z1)
stats = {}

def tr(g):
    return shapely.transform(g, lambda c: np.c_[to_xz(c[:, 0], c[:, 1])])

def read(name, cols):
    return pq.read_table(f"{RAW}/{name}.parquet", columns=cols).to_pydict()

def hrand(s, salt=""):
    return int(hashlib.md5((salt + str(s)).encode()).hexdigest()[:8], 16) / 0xFFFFFFFF

def q16(v):
    return int(max(-32767, min(32767, round(v / Q))))

def tags(st):
    return {kv[0] if isinstance(kv, (list, tuple)) else kv.get("key"): kv[1] if isinstance(kv, (list, tuple)) else kv.get("value") for kv in (st or [])}

class Buf:
    def __init__(self): self.b = bytearray()
    def u8(self, v): self.b += struct.pack("<B", v)
    def u16(self, v): self.b += struct.pack("<H", v)
    def i16(self, v): self.b += struct.pack("<h", v)
    def u32(self, v): self.b += struct.pack("<I", v)
    def f32(self, v): self.b += struct.pack("<f", v)
    def pts(self, coords):
        for x, z in coords: self.i16(q16(x)); self.i16(q16(z))
    def save(self, name):
        z = zlib.compress(bytes(self.b), 9)          # all .bin files are zlib streams (DecompressionStream "deflate")
        open(f"{OUT}/{name}", "wb").write(z); stats[name + " bytes"] = len(z)

# ---------------------------------------------------------------- terrain (USGS 3DEP lidar: the one input that is not Overture data)
G, (gx0, gz0, gnx, gnz) = lidar.build()
TQ = 20     # 5 cm steps
def write_terrain():   # written after the water section, which lowers the ground under rivers and lakes
    C = np.round(G * TQ).astype(np.int32)
    D = np.diff(C, axis=1, prepend=0).astype("<i2")
    open(f"{OUT}/terrain.bin", "wb").write(zlib.compress(D.tobytes(), 9))
    stats["terrain grid"] = [gnx, gnz]; stats["terrain.bin bytes"] = os.path.getsize(f"{OUT}/terrain.bin")
class terrain: CELL = lidar.CELL

def H(x, z):
    fx = (x - gx0) / terrain.CELL; fz = (z - gz0) / terrain.CELL
    fx = np.clip(fx, 0, gnx - 1.001); fz = np.clip(fz, 0, gnz - 1.001)
    i = np.floor(fz).astype(int); j = np.floor(fx).astype(int); u = fx - j; v = fz - i
    return (G[i, j] * (1 - u) * (1 - v) + G[i, j + 1] * u * (1 - v) + G[i + 1, j] * (1 - u) * v + G[i + 1, j + 1] * u * v)

# ---------------------------------------------------------------- landmap (ground colours)
IMW = 4096
IMH = int(round(IMW * (Z1 - Z0) / (X1 - X0)))
PX = (X1 - X0) / IMW
PAL = {
    "base": (118, 146, 82), "residential": (112, 140, 80), "urban": (108, 130, 86), "commercial": (120, 128, 104),
    "industrial": (124, 126, 110), "park": (104, 160, 72), "grass": (114, 166, 80), "pitch": (92, 164, 76),
    "golf": (98, 172, 78), "green": (112, 196, 92), "bunker": (226, 210, 160), "sand": (222, 204, 150),
    "wood": (58, 98, 52), "scrub": (102, 124, 64), "wetland": (88, 124, 92), "farm": (168, 168, 96),
    "meadow": (150, 166, 84), "crop": (176, 168, 92), "barren": (170, 156, 126), "parking": (96, 98, 104),
    "path": (198, 186, 160), "cycle": (190, 130, 110), "water": (52, 104, 130), "stream": (64, 118, 140),
    "asphalt": (78, 80, 86), "school": (160, 150, 120), "construction": (176, 152, 116), "cemetery": (110, 150, 90),
    "garden": (110, 158, 84), "playground": (184, 150, 112),
}
palette_names = list(PAL)
img = Image.new("RGB", (IMW, IMH), PAL["base"])
dr = ImageDraw.Draw(img)
rmask = Image.new("L", (IMW, IMH), 255)      # alpha channel: 255 ground, 191 path, 127 road (the game draws roads as 3D ribbons up close)
rdr = ImageDraw.Draw(rmask)

def ip(c):
    return [((x - X0) / PX, (z - Z0) / PX) for x, z in c]

def fill_geom(g, col, width=0, draw=None):
    draw = draw or dr
    if g.is_empty: return
    t = g.geom_type
    if t == "Polygon":
        if len(g.exterior.coords) > 2:
            if len(g.interiors) == 0: draw.polygon(ip(g.exterior.coords), fill=col)
            else:   # holes (islands in a lake) keep what is already painted under them
                im = draw._image; m = Image.new("L", im.size, 0); mdr = ImageDraw.Draw(m)
                mdr.polygon(ip(g.exterior.coords), fill=255)
                for r in g.interiors:
                    if len(r.coords) > 2: mdr.polygon(ip(r.coords), fill=0)
                im.paste(col, mask=m)
    elif t in ("LineString", "LinearRing"):
        draw.line(ip(g.coords), fill=col, width=max(1, int(round(width))))
    elif t == "Point":
        pass
    else:
        for s in g.geoms: fill_geom(s, col, width, draw)

LC = {"urban": "urban", "shrub": "scrub", "forest": "wood", "barren": "barren", "crop": "crop", "wetland": "wetland", "grass": "meadow"}
d = read("land_cover", ["subtype", "geometry"])
esa_forest = []
for st, g in sorted(zip(d["subtype"], d["geometry"]), key=lambda r: r[0] != "urban"):
    if st in LC:
        geom = tr(shapely.from_wkb(g)); fill_geom(geom, PAL[LC[st]])
        if st == "forest": esa_forest.append(("esa", geom.intersection(WORLD)))

LU = {"residential": "residential", "commercial": "commercial", "retail": "commercial", "industrial": "industrial",
      "park": "park", "grass": "grass", "pitch": "pitch", "fairway": "golf", "golf_course": "golf", "green": "green", "tee": "green",
      "bunker": "bunker", "meadow": "meadow", "farmland": "farm", "farmyard": "farm", "orchard": "farm", "vineyard": "farm",
      "recreation_ground": "park", "playground": "playground", "garden": "garden", "school": "school", "college": "school",
      "university": "school", "construction": "construction", "cemetery": "cemetery", "grave_yard": "cemetery",
      "nature_reserve": "park", "village_green": "grass", "flowerbed": "garden", "track": "pitch", "dog_park": "park"}
d = read("land_use", ["class", "subtype", "geometry"])
rows = []
for c, st, g in zip(d["class"], d["subtype"], d["geometry"]):
    k = LU.get(c) or ({"golf": "golf", "park": "park", "recreation": "park", "residential": "residential", "education": "school"}.get(st))
    if k: rows.append((k, tr(shapely.from_wkb(g))))
order = ["residential", "commercial", "industrial", "school", "construction", "farm", "meadow", "cemetery", "park", "golf",
         "grass", "garden", "playground", "pitch", "green", "bunker"]
rows.sort(key=lambda r: (order.index(r[0]) if r[0] in order else 0, -r[1].area))
for k, g in rows: fill_geom(g, PAL[k])

LAND = {"wood": "wood", "forest": "wood", "scrub": "scrub", "shrub": "scrub", "heath": "scrub", "shrubbery": "scrub",
        "wetland": "wetland", "grassland": "meadow", "grass": "grass", "sand": "sand", "beach": "sand", "stone": "barren",
        "bare_rock": "barren", "scree": "barren", "rock": "barren"}
land = read("land", ["class", "subtype", "geometry", "source_tags", "id"])
woods = []
for c, g in zip(land["class"], land["geometry"]):
    if c in LAND:
        geom = tr(shapely.from_wkb(g))
        if geom.geom_type in ("Polygon", "MultiPolygon"):
            fill_geom(geom, PAL[LAND[c]])
            if LAND[c] in ("wood", "scrub"): woods.append((LAND[c], geom))

infra = read("infrastructure", ["class", "subtype", "geometry", "height", "id"])
for c, g in zip(infra["class"], infra["geometry"]):
    if c in ("parking", "parking_space"):
        geom = tr(shapely.from_wkb(g))
        if geom.geom_type in ("Polygon", "MultiPolygon"): fill_geom(geom, PAL["parking"])

water = read("water", ["class", "subtype", "geometry", "names", "is_intermittent"])
water_polys = []; water_lines = []
for c, g, nm, inter in zip(water["class"], water["geometry"], water["names"], water["is_intermittent"]):
    if shapely.from_wkb(g).geom_type in ("LineString", "MultiLineString"): water_lines.append((c, tr(shapely.from_wkb(g)), bool(inter)))
for c, g, nm in zip(water["class"], water["geometry"], water["names"]):
    geom = tr(shapely.from_wkb(g))
    if geom.geom_type in ("Polygon", "MultiPolygon"):
        fill_geom(geom, PAL["water"]); water_polys.append((c, geom, (nm or {}).get("primary")))
for c, g in zip(water["class"], water["geometry"]):
    geom = tr(shapely.from_wkb(g))
    if geom.geom_type in ("LineString", "MultiLineString"):
        w = {"river": 8, "canal": 4, "stream": 2.5, "ditch": 1.5, "drain": 1.5}.get(c, 2) / PX
        fill_geom(geom, PAL["stream"], max(1, w))

# ---------------------------------------------------------------- roads
seg = read("segment", ["id", "subtype", "class", "subclass", "connectors", "road_flags", "level_rules", "speed_limits", "names", "geometry"])
DRIVE = {"motorway": (0, 11.0), "trunk": (1, 11.0), "primary": (2, 12.0), "secondary": (3, 10.5), "tertiary": (4, 9.0),
         "residential": (5, 7.0), "unclassified": (6, 6.5), "living_street": (6, 6.0), "service": (7, 5.0), "unknown": (6, 6.5), "track": (8, 4.0)}
PATHS = {"footway": "path", "path": "path", "steps": "path", "pedestrian": "path", "bridleway": "path", "cycleway": "cycle"}
node_ids = {}
def nid(cid, p):
    if cid not in node_ids: node_ids[cid] = (len(node_ids), p)
    return node_ids[cid][0]
edges = []
names = [""]; name_ix = {"": 0}
def name_index(n):
    n = n or ""
    if n not in name_ix: name_ix[n] = len(names); names.append(n)
    return name_ix[n]
road_lines_for_trees = []
# One-way carriageways: Overture marks them with an access restriction "denied when heading backward" (or forward).
# Each one-way edge is stored pointing the way traffic may go. Lanes are not in this release, so a one-way
# carriageway gets a lane count by road class and a width that fits it.
ONEWAY_LANES = {0: 3, 1: 2, 2: 2, 3: 2, 4: 1}
def oneway_of(ar):
    for r in ar or []:
        w = r.get("when") or {}
        if r.get("access_type") != "denied" or not w.get("heading") or r.get("between"): continue
        if w.get("mode") and not set(w["mode"]) & {"motor_vehicle", "car", "vehicle"}: continue
        if w.get("during") or w.get("using") or w.get("recognized"): continue
        return 1 if w["heading"] == "backward" else -1
    return 0
seg_ar = read("segment", ["access_restrictions"])["access_restrictions"]
oneway_before = collections.Counter()
for sid, sub, cl, subc, cons, flags, lv, spd, nm, g, ar in zip(seg["id"], seg["subtype"], seg["class"], seg["subclass"], seg["connectors"],
                                                          seg["road_flags"], seg["level_rules"], seg["speed_limits"], seg["names"], seg["geometry"], seg_ar):
    if sub != "road": continue
    geom = tr(shapely.from_wkb(g))
    if cl in PATHS:
        fill_geom(geom, 191, max(1, 2.2 / PX), rdr); continue
    if cl not in DRIVE: continue
    code, width = DRIVE[cl]
    ow = oneway_of(ar)
    link = subc == "link" or any("is_link" in f["values"] for f in flags or [])
    minor = subc in ("driveway", "parking_aisle", "alley")
    if subc == "driveway": width = 3.6
    elif subc == "parking_aisle": width = 6.0
    elif subc == "alley": width = 4.0
    lanes = 0
    if ow and code <= 6 and not minor:
        lanes = 1 if link else ONEWAY_LANES.get(code, 1)
        width = lanes * 3.5 + (2.6 if code == 0 else 1.2)
        if code <= 4 or link: oneway_before["one-way pieces drawn as two-way with a centre line"] += 1
    elif link: lanes = 2; width = 7.5
    elif code <= 3: lanes = 4 if width >= 9.5 else 2
    elif code <= 6: lanes = 2
    else: lanes = 1
    # road markings: 0 none, 1 double yellow centre + white edges + lane lines, 2 dashed yellow centre,
    # 3 one-way (yellow left edge, white right edge, dashed white between lanes), 4 white edges only (two-way ramps)
    if ow and (code <= 4 or link) and not minor: mode = 3
    elif link and not minor: mode = 4
    elif code <= 3 and not minor: mode = 1
    elif code == 4 and not minor: mode = 2
    else: mode = 0
    fill_geom(geom, 127, width / PX, rdr)
    road_lines_for_trees.append(geom.buffer(width / 2 + 2.5, quad_segs=2))
    fl = 0
    # bridges, raised levels and tunnels can cover only part of a segment (the rule's "between" range, as
    # fractions of its length): collect those ranges and flag only the pieces inside them
    ranges = []                                   # (start, end, bit)
    for f in flags or []:
        bw = f.get("between") or [0.0, 1.0]
        if "is_tunnel" in f["values"]: ranges.append((bw[0], bw[1], 1))
        if "is_bridge" in f["values"]: ranges.append((bw[0], bw[1], 2))
    for r in lv or []:
        if r.get("value", 0) > 0: bw = r.get("between") or [0.0, 1.0]; ranges.append((bw[0], bw[1], 2))
    if ow: fl |= 4
    if link: fl |= 8
    mph = 0
    for s in spd or []:
        if s.get("max_speed") and not s.get("when"):
            v = s["max_speed"]; mph = v["value"] if v["unit"] == "mph" else int(v["value"] / 1.609)
    if not mph: mph = {0: 60, 1: 50, 2: 40, 3: 35, 4: 30, 5: 25, 6: 25, 7: 15, 8: 15}[code]
    ni = name_index((nm or {}).get("primary"))
    L = geom.length
    cons = sorted(cons or [], key=lambda c: c["at"])
    if len(cons) < 2:
        continue
    # cut points: the connectors, plus the ends of every bridge / tunnel range (new nodes with no connector)
    cuts = [(c["at"], c["connector_id"]) for c in cons]
    for r0, r1, _ in ranges:
        for t in (r0, r1):
            if cons[0]["at"] + 1e-6 < t < cons[-1]["at"] - 1e-6 and all(abs(t - c[0]) * L > 0.5 for c in cuts): cuts.append((t, f"{sid}@{t:.6f}"))
    cuts.sort()
    if ranges: stats["road pieces split at the ends of a bridge or tunnel"] = stats.get("road pieces split at the ends of a bridge or tunnel", 0) + len(cuts) - len(cons)
    for (ta, ca), (tb, cb) in zip(cuts[:-1], cuts[1:]):
        if tb - ta <= 1e-9: continue
        part = shapely.ops.substring(geom, ta * L, tb * L)
        coords = list(part.coords)
        coords = [c for i, c in enumerate(coords) if i == 0 or math.hypot(c[0] - coords[i - 1][0], c[1] - coords[i - 1][1]) > 0.05]   # no zero-length pieces
        if len(coords) < 2: continue
        mid = (ta + tb) / 2; pf = fl
        for r0, r1, bit in ranges:
            if r0 <= mid <= r1: pf |= bit
        if pf & 2:   # bridge decks get a point every 4 m, so the deck can be kept above the ground all along
            dc = [coords[0]]
            for q in coords[1:]:
                p0 = dc[-1]; n_ = max(1, int(math.ceil(math.hypot(q[0] - p0[0], q[1] - p0[1]) / 4.0)))
                dc += [(p0[0] + (q[0] - p0[0]) * k / n_, p0[1] + (q[1] - p0[1]) * k / n_) for k in range(1, n_ + 1)]
            coords = dc
        na = nid(ca, coords[0]); nb = nid(cb, coords[-1])
        if ow < 0: coords = coords[::-1]; na, nb = nb, na
        edges.append([na, nb, code, pf, mph, ni, width, coords, mode | (min(lanes, 31) << 3)])
stats["road edges"] = len(edges); stats["road nodes"] = len(node_ids)
stats["one-way road edges"] = sum(1 for e in edges if e[3] & 4)

import roadclean
side, rc_stats = roadclean.sides(edges, DRIVE)
stats.update(rc_stats); stats.update(oneway_before)
rb = Buf()
nodes = sorted(node_ids.values())
rb.u32(len(nodes)); rb.u32(len(edges))
for i, p in nodes: rb.i16(q16(p[0])); rb.i16(q16(p[1]))
for (na, nb, code, fl, mph, ni, width, coords, mk), sd in zip(edges, side):
    rb.u32(na); rb.u32(nb); rb.u8(code); rb.u8(fl); rb.u8(min(255, mph)); rb.u8(int(round(width * 4))); rb.u8(mk)
    rb.u16(ni); rb.u16(len(coords)); rb.pts(coords); rb.u8(1 if sd else 0)
    for gl, cl_, gr, cr in sd or []: rb.u8(min(255, int(round(gl * 8)))); rb.u8(min(255, int(round(cl_ * 8)))); rb.u8(min(255, int(round(gr * 8)))); rb.u8(min(255, int(round(cr * 8))))
rb.save("roads.bin")

# ---------------------------------------------------------------- sidewalks (Overture footway / sidewalk lines, drawn raised with a curb)
sw = []
for sub, cl, subc, g in zip(seg["subtype"], seg["class"], seg["subclass"], seg["geometry"]):
    if sub != "road" or cl not in PATHS or subc in ("crosswalk", "cycle_crossing"): continue
    kind = 0 if subc == "sidewalk" else 2 if cl == "cycleway" else 1
    geom = tr(shapely.from_wkb(g)).simplify(0.4)
    for part in (geom.geoms if hasattr(geom, "geoms") else [geom]):
        c = list(part.coords)
        if len(c) >= 2 and part.length > 3: sw.append((kind, c))
sb = Buf(); sb.u32(len(sw))
for kind, c in sw: sb.u8(kind); sb.u16(len(c)); sb.pts(c)
stats["sidewalk lines"] = sum(1 for k, _ in sw if k == 0); stats["path lines"] = sum(1 for k, _ in sw if k)
sb.save("sidewalks.bin")

# ---------------------------------------------------------------- buildings
bd = read("building", ["id", "names", "height", "min_height", "num_floors", "subtype", "class", "roof_shape", "roof_color", "facade_color", "geometry", "is_underground"])
KIND = {"house": 0, "detached": 0, "semidetached_house": 0, "residential": 0, "terrace": 1, "apartments": 1, "dormitory": 1,
        "commercial": 2, "retail": 2, "office": 2, "supermarket": 2, "hotel": 2, "industrial": 3, "warehouse": 3, "manufacture": 3,
        "school": 4, "church": 4, "civic": 4, "hospital": 4, "university": 4, "college": 4, "public": 4, "government": 4,
        "kindergarten": 4, "fire_station": 4, "shed": 5, "garage": 5, "garages": 5, "carport": 6, "roof": 6, "greenhouse": 5,
        "barn": 5, "farm_auxiliary": 5, "parking": 7, "static_caravan": 0, "shelter": 6}
SUBK = {"residential": 0, "commercial": 2, "industrial": 3, "education": 4, "civic": 4, "religious": 4, "medical": 4,
        "outbuilding": 5, "agricultural": 5, "transportation": 7, "service": 3, "entertainment": 2}
DEFH = {0: 7.0, 1: 13.0, 2: 9.0, 3: 9.0, 4: 10.0, 5: 3.6, 6: 4.5, 7: 10.0}
bb = Buf(); blist = []; named_buildings = []; bpolys = []
for bid, nm, h, mh, nf, st, cl, rs, rc, fc, g, ug in zip(*[bd[k] for k in ["id", "names", "height", "min_height", "num_floors", "subtype", "class", "roof_shape", "roof_color", "facade_color", "geometry", "is_underground"]]):
    if ug: continue
    geom = tr(shapely.from_wkb(g))
    k = KIND.get(cl, SUBK.get(st, 7 if st is None and cl is None else 0))
    if cl is None and st is None:
        k = 0 if geom.area < 400 else 2
    if h is None:
        h = nf * 3.3 + 1.0 if nf else DEFH[k]
    h = max(2.5, min(float(h), 120.0))
    mh = float(mh) if mh else (h - 1.2 if k == 6 else 0.0)
    if mh >= h - 0.3: mh = 0.0
    roof = {"gabled": 1, "hipped": 2, "half_hipped": 2, "saltbox": 1, "flat": 0}.get(rs, 0)
    if k == 0 and rs is None and geom.area < 450 and h < 12: roof = 3    # small houses: game-made pitched roof
    for p in (geom.geoms if geom.geom_type == "MultiPolygon" else [geom]):
        p = p.simplify(0.35)
        if p.is_empty or p.area < 6 or p.geom_type != "Polygon": continue
        if not WORLD.contains(p.centroid): continue
        p = shapely.geometry.polygon.orient(p, 1.0)
        rings = [list(p.exterior.coords)[:-1]] + [list(r.coords)[:-1] for r in p.interiors if shapely.Polygon(r).area > 4]
        if any(len(r) > 65000 for r in rings): continue
        xs = np.array([c[0] for c in rings[0]]); zs = np.array([c[1] for c in rings[0]])
        base = float(H(xs, zs).min())
        blist.append((k, h, mh, roof, base, rings, hrand(bid, "c")))
        bpolys.append(p)
        if nm and nm.get("primary") and p.area > 300:
            c = p.centroid; named_buildings.append((nm["primary"], c.x, c.y, p.area))
bb.u32(len(blist))
for k, h, mh, roof, base, rings, cr in blist:
    bb.u8(k | (roof << 4)); bb.u16(int(round(h * 10))); bb.u16(int(round(mh * 10))); bb.u16(int(round(base * 10)))
    bb.u8(int(cr * 255)); bb.u8(len(rings))
    for r in rings: bb.u16(len(r)); bb.pts(r)
bb.save("buildings.bin")
stats["buildings"] = len(blist)

# ---------------------------------------------------------------- water: flat lakes, rivers and creeks that fall with the valley
import waterbake
# the ground stays where it is under roads (a creek passes under them like a culvert) and buildings, but
# not under bridges, where the water must show. 8 m is one terrain cell: a lowered cell never tilts a road.
keep_dry = shapely.union_all([shapely.LineString(e[7]).buffer(e[6] / 2 + 8.0, quad_segs=1) for e in edges if not (e[3] & 2)] + [shapely.Point(e[7][k]).buffer(e[6] / 2 + 4.0, quad_segs=2) for e in edges if e[3] & 2 for k in (0, -1)] + [q.buffer(1.5, quad_segs=1) for q in bpolys] + [shapely.LineString(c_).buffer(3.0, quad_segs=1) for _, c_ in sw])   # and paths
shapely.prepare(keep_dry)
wlist = waterbake.build(water_polys, water_lines, H, G, (gx0, gz0, lidar.CELL), keep_dry, stats, WORLD)
wb = Buf()
wb.u32(len(wlist))
for kind, level, ext, holes, nm, levels in wlist:
    wb.u8(kind); wb.f32(level); wb.u8(len(holes)); wb.u16(len(ext)); wb.pts(ext)
    for h in holes: wb.u16(len(h)); wb.pts(h)
    if kind == 3:
        for v in levels: wb.i16(int(round(v * 20)))
wb.save("water.bin")
stats["water polys"] = len(wlist)
write_terrain()

# ---------------------------------------------------------------- trees (real tree points, tree rows, trees scattered inside Overture wood/scrub areas)
trees = []   # (x, z, type, scale)  type 0 conifer, 1 broadleaf, 2 bush
for i, (c, sub, g, st, tid) in enumerate(zip(land["class"], land["subtype"], land["geometry"], land["source_tags"], land["id"])):
    if c not in ("tree", "tree_row"): continue
    t = tags(st); lt = t.get("leaf_type")
    geom = tr(shapely.from_wkb(g))
    typ = 0 if lt == "needleleaved" else 1 if lt == "broadleaved" else (0 if hrand(tid) < 0.55 else 1)
    try: s = max(0.6, min(2.2, float(str(t.get("height", "")).split()[0]) / 16.0))
    except Exception: s = 0.8 + 0.5 * hrand(tid, "s")
    if c == "tree":
        trees.append((geom.x, geom.y, typ, s))
    else:
        if c == "tree_row" and lt is None: typ = 1
        L = geom.length
        for j in range(int(L / 8) + 1):
            p = geom.interpolate(min(L, j * 8 + 2)); trees.append((p.x, p.y, typ, 0.8 + 0.4 * hrand(f"{tid}{j}")))
real_trees = len(trees)
# Forest areas become an 8 m "tree mask" (0 none, 1 scrub, 2 ESA forest, 3 OSM wood); the game scatters trees in it.
mask = Image.new("L", (gnx, gnz), 0); md = ImageDraw.Draw(mask)
def mp(c): return [((x - gx0) / lidar.CELL + 0.5, (z - gz0) / lidar.CELL + 0.5) for x, z in c]
def mfill(g, v, width=0):
    if g.is_empty: return
    if g.geom_type == "Polygon":
        if len(g.exterior.coords) > 2:
            md.polygon(mp(g.exterior.coords), fill=v)
            for r in g.interiors:
                if len(r.coords) > 2: md.polygon(mp(r.coords), fill=0)
    elif g.geom_type == "LineString": md.line(mp(g.coords), fill=v, width=max(1, int(round(width))))
    elif hasattr(g, "geoms"):
        for s_ in g.geoms: mfill(s_, v, width)
for kind, geom in esa_forest: mfill(geom, 2)
for kind, geom in woods: mfill(geom, 3 if kind == "wood" else 1)
for g in road_lines_for_trees: mfill(g, 0)
for p in bpolys: mfill(p.buffer(2.0, quad_segs=1), 0)
for _, g, _ in water_polys: mfill(g, 0)
M = np.asarray(mask, np.uint8)
open(f"{OUT}/treemask.bin", "wb").write(zlib.compress(M.tobytes(), 9))
stats["treemask cells"] = {int(k): int(v) for k, v in zip(*np.unique(M, return_counts=True))}
stats["treemask.bin bytes"] = os.path.getsize(f"{OUT}/treemask.bin")
T = np.array(trees)
keep = np.ones(len(T), bool)
keep &= shapely.contains_xy(WORLD, T[:, 0], T[:, 1])
T = T[keep]
T = T[np.lexsort((T[:, 0], np.floor((T[:, 1] - Z0) / 256), np.floor((T[:, 0] - X0) / 256)))]
stats["trees"] = int(len(T)); stats["trees real points"] = real_trees
tb = Buf(); tb.u32(len(T))
for x, z, typ, s in T: tb.i16(q16(x)); tb.i16(q16(z)); tb.u8(int(typ)); tb.u8(int(min(255, s * 100)))
tb.save("trees.bin")

# ---------------------------------------------------------------- street furniture (smashable props)
PROP = {"street_lamp": 0, "fire_hydrant": 1, "traffic_signals": 2, "bus_stop": 3, "power_pole": 4, "bench": 5, "stop": 6,
        "waste_basket": 7, "bollard": 8, "utility_pole": 4, "post_box": 9}
props = []
for c, g in zip(infra["class"], infra["geometry"]):
    if c in PROP:
        geom = tr(shapely.from_wkb(g))
        if geom.geom_type == "Point" and WORLD.contains(geom): props.append((geom.x, geom.y, PROP[c]))
pb = Buf(); pb.u32(len(props))
for x, z, k in props: pb.i16(q16(x)); pb.i16(q16(z)); pb.u8(k)
pb.save("props.bin")
stats["props"] = dict(collections.Counter(p[2] for p in props))

# ---------------------------------------------------------------- places (pickups and drop-offs), neighbourhoods
# Only public-facing places go into the game, and nothing that names a private person:
#  - named stops come from an allow-list of categories (food for pickups; parks, schools, shops, venues, company
#    offices and the like for drop-offs). Health, personal-service, legal, real-estate and other practitioners are left out.
#  - names that look like a person's name, or carry a credential or title, are dropped.
#  - homes are never addresses: a home drop-off is "a home on <street>", at a point on that street.
#  - every stop is stored at a point on the road, not at the building.
FOOD_CATS = {"restaurant", "casual_eatery", "coffee_shop", "cafe", "fast_food_restaurant", "bar", "brewery", "winery",
             "food_and_beverage_store", "convenience_store", "non_alcoholic_beverage_venue", "smoothie_juice_bar",
             "food_truck_stand", "food_court", "food_service", "food_and_drink", "farmers_market"}
DEST_CATS = {"park", "playground", "dog_park", "skate_park", "golf_course", "sport_field", "sport_court", "stadium_arena",
             "sports_complex", "community_center", "library", "museum", "art_gallery", "movie_theater", "performing_arts_venue",
             "theatre_venue", "music_venue", "event_venue", "elementary_school", "middle_school", "high_school",
             "college_university", "campus_building", "hotel", "shopping_mall", "shopping", "department_store",
             "warehouse_club_store", "discount_store", "electronics_store", "sporting_goods_store", "hardware_home_and_garden_store",
             "books_music_and_video_store", "toys_and_games_store", "arts_crafts_and_hobby_store", "flowers_and_gifts_store",
             "office_supply_store", "fashion_and_apparel_store", "animal_and_pet_store", "gym", "fitness_studio",
             "government_office", "fire_station", "police_station", "train_station",
             "public_transit_facility_or_service", "hospital", "arcade", "amusement_park", "auto_dealer", "gas_station",
             "bank_or_credit_union", "pharmacy_and_drug_store", "cultural_center", "fairgrounds", "beach", "nature_reserve",
             "sport_or_recreation_club", "swimming_pool", "skating_rink", "gaming_venue", "makerspace", "courthouse",
             "vehicle_parts_store", "second_hand_store", "specialty_store", "musical_instrument_and_pro_audio_store"}
import re
CRED = re.compile(r"(^|[\s,.(])(md|m\.d|dds|dmd|do|dc|nd|np|pa|pa-c|rn|arnp|lmhc|lmft|licsw|lmt|lac|l\.ac|phd|psyd|cpa|cfp|esq|jd|"
                  r"mr|mrs|ms|dr|miss|realtor|broker|agent|insurance|attorney|lawyer|dentist|counsel+ing|therap\w*|coach|consult\w*|"
                  r"photography|tutor\w*|massage|chiropract\w*|acupunct\w*|psych\w*|clinic|dds|ccc-slp|slp)([\s,.)]|$)", re.I)
BIZ = set("""cafe café coffee espresso tea pizza pizzeria grill kitchen bistro deli bakery bagel donut doughnut burger burgers
taco tacos taqueria sushi ramen pho noodle noodles thai indian chinese japanese korean mexican italian greek
restaurant bar pub tavern brewery winery market foods food mart store shop shoppe park school elementary middle high
academy college library center centre museum theater theatre cinema gallery hall field fields court pool club gym
fitness studio hotel inn suites mall plaza station church temple bank credit union pharmacy drug dealer motors auto
cars company co inc llc corporation corp group systems software technologies technology labs lab services solutions
games express house garden gardens farm farms creamery smoothie juice kebab bbq barbecue steakhouse seafood
cuisine eatery diner cantina chocolate cookies cookie cake cakes dumpling dumplings wok curry biryani boba poke
""".split())
def personish(name):
    if CRED.search(name): return True
    toks = re.findall(r"[A-Za-zÀ-ÿ'’.-]+", name)
    if any(ch.isdigit() for ch in name) or "&" in name: return False
    if 2 <= len(toks) <= 4 and all(t[0].isupper() for t in toks) and not any(t.lower().strip(".'’") in BIZ for t in toks):
        return True
    return False

drive_lines = []; drive_names = []
for sub, cl, nm, g in zip(seg["subtype"], seg["class"], seg["names"], seg["geometry"]):
    if sub == "road" and cl in DRIVE and DRIVE[cl][0] <= 6:
        drive_lines.append(tr(shapely.from_wkb(g))); drive_names.append(((nm or {}).get("primary") or "", DRIVE[cl][0]))
dtree = shapely.STRtree(drive_lines)
def on_road(x, z, maxd=70):
    i = dtree.query_nearest(shapely.Point(x, z), max_distance=maxd)
    if len(i) == 0: return None
    L = drive_lines[i[0]]; p = L.interpolate(L.project(shapely.Point(x, z)))
    return round(p.x, 1), round(p.y, 1)

pl = read("place", ["names", "basic_category", "confidence", "geometry", "operating_status", "brand", "sources"])
CIVIC = {"park", "playground", "dog_park", "skate_park", "golf_course", "sport_field", "sport_court", "stadium_arena", "sports_complex", "community_center", "library", "museum", "elementary_school", "middle_school", "high_school", "college_university", "fire_station", "police_station", "train_station", "government_office", "courthouse", "beach", "nature_reserve", "fairgrounds", "shopping_mall", "hospital", "public_transit_facility_or_service", "cultural_center", "swimming_pool"}
places = []; dropped = collections.Counter(); seen = set()
for nm, cat, conf, g, osx, brand, srcs in zip(pl["names"], pl["basic_category"], pl["confidence"], pl["geometry"], pl["operating_status"], pl["brand"], pl["sources"]):
    if not nm or not nm.get("primary") or (conf or 0) < 0.6 or osx in ("permanently_closed", "temporarily_closed"): dropped["no name / low confidence / closed"] += 1; continue
    name = nm["primary"].strip()[:48]
    food = cat in FOOD_CATS
    if not food and cat not in DEST_CATS: dropped["category not on the public list"] += 1; continue
    if re.search(r"cigar|tobacco|vape|vapor|smoke|hookah|cannabis|marijuana|dispensary|liquor", name, re.I): dropped["tobacco, cannabis or liquor shop"] += 1; continue
    has_brand = bool(brand and (brand.get("names") or {}).get("primary"))
    if personish(name) and not has_brand: dropped["looks like a person's name"] += 1; continue
    # a shop or business must be confirmed by two sources or be a known brand (business registries alone can list home offices)
    nsrc = len({s_["dataset"] for s_ in (srcs or []) if not s_["dataset"].lower().startswith("overture")})
    if not food and cat not in CIVIC and not has_brand and nsrc < 2: dropped["only one source and no brand"] += 1; continue
    p = tr(shapely.from_wkb(g))
    if not WORLD.contains(p): continue
    r = on_road(p.x, p.y)
    if not r: dropped["no road nearby"] += 1; continue
    key = (name.lower(), round(r[0] / 50), round(r[1] / 50))
    if key in seen: continue
    seen.add(key)
    places.append([name, cat, r[0], r[1], 1 if food else 0])
for n, x, z, a in named_buildings:
    if personish(n) or len(n.split()) < 2 or not re.search(r"[A-Za-z]{3}", n) or re.search(r"medic|dental|health|clinic|care|wellness|orthodont|pediatr|hospice|counsel|therap", n, re.I): continue
    r = on_road(x, z)
    if r: places.append([n[:48], "building", r[0], r[1], 0])
# homes: points along named residential streets, labelled by street only
homes = []
for (name, code), L in zip(drive_names, drive_lines):
    if code not in (5, 6) or not name or L.length < 60: continue
    n = int(L.length // 160) + 1
    for k in range(n):
        p = L.interpolate((k + 0.5) / n, normalized=True)
        if WORLD.contains(p) and hrand(f"{name}{k}{p.x:.0f}", "h") < 0.5:
            homes.append([name[:40], round(p.x, 1), round(p.y, 1)])
stats["places dropped"] = dict(dropped)
dv = read("division_area", ["subtype", "class", "names", "geometry"])
hoods = []
for st, cl, nm, g in zip(dv["subtype"], dv["class"], dv["names"], dv["geometry"]):
    if cl != "land" or st not in ("locality", "macrohood", "neighborhood") or not nm: continue
    geom = tr(shapely.from_wkb(g)).intersection(WORLD.buffer(500)).simplify(25)
    if geom.is_empty: continue
    polys = []
    for p in (geom.geoms if geom.geom_type in ("MultiPolygon", "GeometryCollection") else [geom]):
        if p.geom_type == "Polygon" and p.area > 20000:
            polys.append([[round(x), round(z)] for x, z in p.exterior.coords])
    if polys: hoods.append({"name": nm["primary"], "level": {"locality": 0, "macrohood": 1, "neighborhood": 2}[st], "polys": polys})

# ---------------------------------------------------------------- write image + meta
img = img.convert("RGBA"); img.putalpha(rmask)
img.save(f"{OUT}/landmap.png", optimize=True)
stats["landmap px"] = [IMW, IMH]; stats["landmap bytes"] = os.path.getsize(f"{OUT}/landmap.png")
meta = {
    "release": "2026-12-16.0", "bbox": BBOX, "origin": [LON0, LAT0], "kx": KX, "ky": KY, "q": Q,
    "extent": [X0, Z0, X1, Z1], "terrain": {"x0": gx0, "z0": gz0, "nx": gnx, "nz": gnz, "cell": lidar.CELL, "scale": 1 / TQ, "encoding": "zlib int16 row deltas", "source": lidar.SOURCE}, "landmap": {"w": IMW, "h": IMH}, "roadNames": names,
}
json.dump(meta, open(f"{OUT}/meta.json", "w"), separators=(",", ":"))
json.dump({"places": places, "homes": homes, "hoods": hoods}, open(f"{OUT}/places.json", "w"), separators=(",", ":"), ensure_ascii=False)
stats["places"] = len(places); stats["food places"] = sum(p[4] for p in places); stats["homes"] = len(homes); stats["hoods"] = len(hoods)
stats["places.json bytes"] = os.path.getsize(f"{OUT}/places.json")
print(json.dumps(stats, indent=1))
