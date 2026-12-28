# How it works

- `tools/bake.py` projects everything onto a local metre grid, splits the roads at Overture
  connectors into a routable graph, simplifies and quantises building footprints to 25 cm, paints
  land use, land cover, water, paths and parking into a 4096 px ground texture, rasterises woods
  into an 8 m tree mask and writes zlib-compressed binary files (about 7.5 MB in total).
- `tools/prebake.mjs` runs the slow first-start steps (seating roads, sidewalks and buildings on
  the ground) once and stores their results (4.4 MB), so the game starts in seconds; a test checks
  they match the slow way to within 2 mm.
- The game streams the city in 512 m chunks around the camera: lidar terrain with distance-based
  detail, road ribbons with lane markings drawn by a shader, raised sidewalks with curbs along
  Overture's sidewalk lines, extruded buildings whose facades are drawn by a shader by building type
  (siding and trim on houses, brick, glass curtain walls, shopfronts with sign bands, warehouse
  doors, cornices and rooftop units), trees, street furniture
  and traffic. The streets have no people on them.
  Street lamps are baked into a light map so thousands of them can light the roads for free.
- Divided roads come from Overture as two one-way carriageways. Each is drawn the way it runs: a yellow
  line on its left edge, a white line on its right, white dashes between its lanes, and a width that fits
  its lanes. Where the two carriageways run close together the gap between them becomes a kerbed median;
  where any two parallel roads would overlap, both stop where they meet. Traffic and delivery routes
  keep to the allowed direction.
- Water: lakes and ponds are one flat surface each. Rivers and creeks from Overture (river areas, and
  stream lines drawn at their width) are water too: level across, falling gently along the valley,
  with small moving ripples. The ground under every water surface is lowered in the bake so the water
  always shows, except under roads, paths and buildings, where a creek passes underneath like a culvert.
  Islands are land. Storm-water basins, which are mostly dry, are not drawn as open water. Driving into
  a river or a lake gets you towed back to the road.
- Bridges: Overture marks a bridge, or a raised level, over part of a road segment; only that part is
  drawn as a deck. A bridge made of several pieces rests on the ground at its two ends, with its deck
  heights spread evenly between them, and never dips under the ground. A road under a bridge stays on
  the ground: the car never jumps up onto the deck above it.
- Street lamps, signals, signs, hydrants, benches and tree trunks never stand on a road or in a junction:
  one that would is moved just past the kerb, or left out. Cars sit on the road surface exactly as it is
  drawn, with each wheel's suspension taking up uneven ground.
- The lidar ground is fitted to the roads when the game starts: ground near a road takes the road's
  height, smoothed along it, and any ground a road crosses is seated just under it, so no hump ever
  covers a road. The far, coarser terrain is built from the lowest nearby ground for the same reason.
  The play-test samples about 4 million points on every road and sidewalk to check this.
- Trees are generated in the browser: Douglas fir, western red cedar, western hemlock, Sitka
  spruce and shore pine, plus bigleaf maple, red alder, small street trees and bushes. Each is built
  branch by branch from foliage and bark pictures that the game draws on a canvas at start-up, with
  a turn, lean, height, width and tint of its own. Overture's leaf type (needleleaved or
  broadleaved) picks conifer or broadleaf where it is mapped. Far woods use pictures rendered from
  the same models.
- Pick-ups and drop-offs only use public places: restaurants, cafés, shops, schools, parks,
  offices of companies and the like; stops other than places to eat need at least two Overture
  sources or a brand. Names that look like a person's name and health or personal-service practitioners are left out,
  and homes are never addresses: a home drop-off is "a home on" a named street. The play-test checks
  this.
- Deliveries are routed with A* over the Overture road graph. Traffic drives the same graph at the
  posted speed limits.

## Rebuilding the map

To rebuild the map from scratch (Python 3 with pyarrow, shapely, numpy, Pillow and rasterio):

```sh
python3 -I tools/fetch.py base water /tmp/ovt/water.parquet      # one call per Overture type, see tools/fetch.py
python3 -I tools/bake.py /tmp/ovt web/data                         # bakes roads, buildings, lidar terrain, trees...
python3 -I tools/addrbake.py /tmp/ovt/address.parquet web/data/addresses.bin   # house numbers for the start search
node tools/prebake.mjs                                             # stores the slow first-start steps
python3 -I tools/sounds.py web/sfx                                 # optional: re-download the CC0 sound takes
```

`tools/fetch.py` reads the Overture GeoParquet straight from its public S3 bucket for the Redmond
box (-122.17, 47.62, -122.00, 47.73). The types used are building, segment, land, land_cover,
land_use, water, infrastructure, place, division_area and address.
