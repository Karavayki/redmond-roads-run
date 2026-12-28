"""Business signs: the places that may carry a sign on their building, at the place's own point (bake.py stores
places at a point on the road for pickups and drop-offs, which is no good for finding the building).

Same rules as the game's places (placerules.keep: public-facing categories only, no person-like names, no health or
personal-service practitioners, nothing closed or uncertain, a business confirmed by two sources or a brand), and
only kinds of business that have a storefront. Usage: python3 -I tools/signbake.py <raw-dir> <out-dir>
"""
import sys, os, json, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, shapely, pyarrow.parquet as pq
from geo import to_xz, world_extent
from placerules import keep, charities

RAW, OUT = sys.argv[1], sys.argv[2]
X0, Z0, X1, Z1 = world_extent()
WORLD = shapely.box(X0, Z0, X1, Z1)
# no storefront sign: outdoor places, transit, generic buildings
NOSIGN = {"park", "playground", "dog_park", "skate_park", "golf_course", "sport_field", "sport_court", "public_transit_facility_or_service",
          "swimming_pool", "trail", "beach", "lake", "nature_reserve", "garden", "fairgrounds", "food_truck_stand", "amusement_park"}
# businesses with a storefront that the places list for pickups leaves out (never practitioners: no health, personal
# or beauty service, legal, real-estate, financial or home-service categories)
EXTRA = {"automotive_service", "corporate_or_business_office", "sport_or_fitness_facility", "lodging", "storage_facility",
         "shipping_or_delivery_service", "printing_service", "vehicle_dealer", "rental_service", "laundry_service",
         "supplier_or_distributor", "manufacturer", "wholesaler", "travel_service"}
pl = pq.read_table(f"{RAW}/place.parquet", columns=["names", "basic_category", "confidence", "geometry", "operating_status", "brand", "sources", "taxonomy"]).to_pydict()
CHAR = charities(pl["names"], pl["taxonomy"])
out = []; why = collections.Counter(); seen = set(); inbox = 0
for nm, cat, conf, g, osx, brand, srcs in zip(pl["names"], pl["basic_category"], pl["confidence"], pl["geometry"], pl["operating_status"], pl["brand"], pl["sources"]):
    p = shapely.from_wkb(g); x, z = to_xz(np.array([p.x]), np.array([p.y])); x, z = float(x[0]), float(z[0])
    if not (X0 <= x <= X1 and Z0 <= z <= Z1): continue
    inbox += 1
    name, food = keep(nm, cat, conf, osx, brand, srcs, EXTRA, CHAR)
    if name is None: why[food] += 1; continue
    if cat in NOSIGN: why["no storefront (park, transit and the like)"] += 1; continue
    key = (name.lower(), round(x / 30), round(z / 30))
    if key in seen: why["same name a few metres away"] += 1; continue
    seen.add(key); out.append([name, cat, round(x, 1), round(z, 1)])
json.dump(out, open(f"{OUT}/signs.json", "w"), separators=(",", ":"), ensure_ascii=False)
print(json.dumps({"places in the map": inbox, "may carry a sign": len(out), "left out": dict(why)}, indent=1))
