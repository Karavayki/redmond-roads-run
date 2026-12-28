"""Bake the street addresses used by the start search: tools/fetch.py addresses address <parquet> first.

Keeps only what the search needs to start a run outside a typed address: the street, the house number and
the point. No unit, postcode, city or source record goes in. Writes web/data/addresses.bin, loaded by the
game only when someone types an address.

File: zlib of b'RRA1', uint32 header length, JSON header {streets: [...], counts: [...]}, then three Int32
arrays of the same length (house number, x, z in metres), each stored as the change from the previous
address of the same street (streets in header order, numbers ascending) and split into 4 byte planes.
"""
import sys, re, json, struct, zlib, os
import pyarrow.parquet as pq
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import to_xz, world_extent

src, out = sys.argv[1], sys.argv[2]
t = pq.read_table(src, columns=['street', 'number', 'geometry'])
X0, Z0, X1, Z1 = world_extent()

def wkb_point(b):            # little- or big-endian WKB point
    le = b[0] == 1
    return struct.unpack('<dd' if le else '>dd', b[5:21])

streets = {}
skipped = 0
for st, num, g in zip(t.column('street').to_pylist(), t.column('number').to_pylist(), t.column('geometry').to_pylist()):
    if not st or not num or not re.fullmatch(r'\d{1,6}', num.strip()):   # "13424 1/2", "3457 A": not typed as a number + street
        skipped += 1; continue
    lon, lat = wkb_point(g); x, z = to_xz(lon, lat)
    if not (X0 <= x <= X1 and Z0 <= z <= Z1): skipped += 1; continue
    street = ' '.join(st.split())
    streets.setdefault(street, {}).setdefault(int(num), []).append((x, z))   # units of one building share a number

names = sorted(streets)
nums, xs, zs, counts = [], [], [], []
for s in names:
    by = streets[s]; counts.append(len(by)); pn = px = pz = 0
    for n in sorted(by):
        pts = by[n]; x = round(sum(p[0] for p in pts) / len(pts)); z = round(sum(p[1] for p in pts) / len(pts))
        nums.append(n - pn); xs.append(x - px); zs.append(z - pz); pn, px, pz = n, x, z

def planes(a):
    raw = struct.pack('<%di' % len(a), *a)
    return b''.join(raw[k::4] for k in range(4))

head = json.dumps({'streets': names, 'counts': counts}, separators=(',', ':')).encode()
body = b'RRA1' + struct.pack('<I', len(head)) + head + planes(nums) + planes(xs) + planes(zs)
open(out, 'wb').write(zlib.compress(body, 9))
print(len(names), 'streets,', sum(counts), 'addresses,', skipped, 'skipped,', os.path.getsize(out), 'bytes')
