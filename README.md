# Redmond Roads Run

**Play it at https://karavayki.github.io/redmond-roads-run/** (keyboard or gamepad on a desktop is best;
phones and tablets get on-screen controls).

Grab takeout from real Redmond restaurants and race it across town to offices, schools, parks and homes before the clock runs out.
Drift, jump and near-miss your way through downtown, Overlake, Education Hill and the Sammamish
Valley for combo points. Every delivery buys you more time.

![Dusk on Cleveland Street in downtown Redmond: the orange courier hatchback between brick and glass buildings, with sidewalks, street lamps and the route chevrons glowing ahead](docs/screenshot.png)

An arcade driving game written with [three.js](https://threejs.org/). It is a static site with no
server: the map of Redmond is baked into a few compact files that the page loads once.

## Where the city comes from

Everything you see and drive on comes from [Overture Maps](https://overturemaps.org/) open data
(release 2026-12-16): the street network with names and speed limits, 45,596 building footprints
with their heights, land use and land cover, lakes, rivers and pools, 9,973 mapped trees and the
outlines of every wood, 6,359 street lamps, 4,325 fire hydrants, traffic signals, bus stops and
benches, 2,958 sidewalk lines and 9,694 footpaths and cycle paths, public places such as
restaurants, shops, schools and parks, and the neighborhood boundaries.

The one exception is the shape of the ground. Overture has no elevation model, only scattered
elevation values (37 of them in this area), so the hills come from the USGS 3D Elevation Program
lidar survey of King County (2021, bare earth, public domain), resampled to an 8 m grid.

Nothing is fetched from anywhere else while you play. The automated play-test checks that every
request stays on the site.

## How to play

- **Pick up.** Orange beacons are restaurants and cafés with an order waiting (real Overture
  places). Slow down inside the ring to grab the bag.
- **Deliver.** A green beacon marks the customer: an office, school, park or shop, or a home on a
  named Redmond street.
  Follow the glowing chevrons on the road, the arrow at the top of the screen or the minimap. Slow
  down inside the ring to hand it over.
- **Beat the promise.** Each order has its own countdown. Deliver early for a big tip and lots of
  extra time on the clock. Late deliveries still pay the fare but no tip.
- **Keep it in one piece.** Crashes, big landings and smashing things shake the order up and shrink
  the tip. The bar under the order shows its condition.
- **Style points.** Drifts, near misses with traffic, big air and knocking over street furniture all
  score, and doing them back to back builds a combo multiplier up to x10. Crashing resets it.
  Fire hydrants burst into a geyser.
- **Coffee.** Glowing coffee cups along the streets add 1.5 seconds and top up your nitro. Drifting
  refills nitro too.
- **Run out of time** and your shift is over. Your score adds to your career total, which unlocks
  new cars: a van that customers give extra time, a heavy pickup that smashes for more points, a
  very fast GT and an electric coupe with instant torque.
- **Daily route** gives everyone the same start, orders and time of day each day. **Free roam** has
  no clock: explore Redmond and press T to move the time of day along. Deliveries there still pay
  into your career total, saved after each one, since a free roam never ends.

Twelve achievements, a rank for your best run, and time of day that moves on as your shift goes:
start in the afternoon and you finish under street lamps with lit office windows.

### Controls

Every key except the arrows is shown at the edges of the screen while you drive, with the setting it is on now.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Drive / brake and reverse | W S or arrow keys | right / left trigger |
| Steer | A D or arrow keys | left stick |
| Handbrake drift | Space | X or right bumper |
| Nitro | Shift | B or left bumper |
| Horn | H | |
| Back onto the road | R | Y |
| Camera (chase, far, bonnet) | C | Back |
| Map (close, wide, whole city) | Z, or click the map | |
| Time of day (1.5 hours on) | T | |
| Weather (changing, clear, cloudy, drizzle, rain, storm, wet snow, fog) | E | |
| Headlights (auto, off, low beam, high beam) | L | |
| Sound on / off | M | |
| Graphics (auto, high, medium, low) | G | |
| Resolution (auto, 720p, 1080p, 1440p, full) | V | |
| Units (mph, km/h) | U | |
| Steering help (full, light, off) | X | |
| Driving aids (on, off) | I | |
| Pause | Esc or P | Start |

**Steering help** (main menu and pause menu) has Full, Light and Off, and remembers your choice. On
Full, when the car points roughly along the road and you are not steering, it keeps to the centre of
its lane by itself, through curves too, and eases off the throttle before a bend that is too fast to
follow. On a two-way road it keeps to the lanes on the right. Press left or right and you are in
control at once: turn off at a junction, change lanes or drive off the road whenever you like. The
help comes back smoothly in whatever lane you are in when you let go. The steering keys are
progressive: a short tap from straight moves the car a little, repeated taps and a held key turn
harder, and a press while already in a deep turn tightens it more. Light helps half as much; Off
leaves the steering to you.

**Graphics** has Auto, High, Medium and Low. Auto starts from a guess about your graphics card and
steps down by itself if the game runs slowly. Low renders at a lower resolution, turns shadows off,
shortens the view distance and thins out trees and traffic, for older laptops.

## Data and credits

**Map data:** Overture Maps Foundation, release 2026-12-16, used under the licences of each theme:

- Transportation, buildings, base (land, land use, water, infrastructure) and divisions: Open
  Database License (ODbL 1.0). These contain data © OpenStreetMap contributors, plus Esri Community
  Maps and Microsoft ML Buildings footprints and TomTom road segments as distributed by Overture.
- Land cover: ESA WorldCover © ESA, CC BY 4.0.
- Places: CDLA Permissive 2.0 (sources include Meta, Microsoft, Foursquare, BrightQuery and
  AllThePlaces).
- Addresses (used only by the start search): U.S. National Address Database, public domain, as
  distributed by Overture.

The files in `web/data/` are a derived database made from that data and are released under the
**ODbL 1.0** (with the place names under CDLA Permissive 2.0 and the land-cover colours under
CC BY 4.0). `tools/` contains everything needed to rebuild them from the Overture release.

**Terrain:** U.S. Geological Survey, 3D Elevation Program, 1 m lidar DEM, project
WA_KingCounty_2021_B21 (public domain).

**Sounds:** the engine, wind, chimes and some effects are synthesised in the browser and vary every
time. These recorded takes come from [Freesound](https://freesound.org/) and are CC0 (public
domain dedication); most effects have several takes, and every take plays at a random pitch and volume, so repeats never
sound identical:

| File | Recording | Licence |
| --- | --- | --- |
| `crash0.mp3` | [car crash long 1 by Logicogonist](https://freesound.org/people/Logicogonist/sounds/807437/) | CC0 1.0 |
| `crash1.mp3` | [Car Crash (with Glass) by magnuswaker](https://freesound.org/people/magnuswaker/sounds/592388/) | CC0 1.0 |
| `crash2.mp3` | [Crash.wav by CogFireStudios](https://freesound.org/people/CogFireStudios/sounds/420356/) | CC0 1.0 |
| `crash3.mp3` | [Clank Car Crash Collision by qubodup](https://freesound.org/people/qubodup/sounds/151624/) | CC0 1.0 |
| `crash4.mp3` | [crash by Feed_](https://freesound.org/people/Feed_/sounds/545692/) | CC0 1.0 |
| `smash0.mp3` | [MetalHit1.wav by ajanhallinta](https://freesound.org/people/ajanhallinta/sounds/650701/) | CC0 1.0 |
| `smash1.mp3` | [MetalImpactAgainstRock07 by falcospizaetus](https://freesound.org/people/falcospizaetus/sounds/489924/) | CC0 1.0 |
| `smash2.mp3` | [bicycle impact floor or ground fall metal hit rattly.flac by kyles](https://freesound.org/people/kyles/sounds/453764/) | CC0 1.0 |
| `smash3.mp3` | [METLImpt_Metal Resonant Scrape Impact_SDFY_Metal Resonant.wav by SoundDesignForYou](https://freesound.org/people/SoundDesignForYou/sounds/697758/) | CC0 1.0 |
| `glass0.mp3` | [Glass Break by unfa](https://freesound.org/people/unfa/sounds/221528/) | CC0 1.0 |
| `glass1.mp3` | [Glass Breaking by AlterKartoffelsack](https://freesound.org/people/AlterKartoffelsack/sounds/465946/) | CC0 1.0 |
| `horn0.mp3` | [Car Horn.wav by DuranBurrus](https://freesound.org/people/DuranBurrus/sounds/547667/) | CC0 1.0 |
| `horn1.mp3` | [car horn honking.wav by 99021905683](https://freesound.org/people/99021905683/sounds/571348/) | CC0 1.0 |
| `horn2.mp3` | [Car Horn Skoda Fabia by innov8_Music](https://freesound.org/people/innov8_Music/sounds/871628/) | CC0 1.0 |
| `splash0.mp3` | [Waboba Moon Ball Water Splash 2 by qubodup](https://freesound.org/people/qubodup/sounds/867457/) | CC0 1.0 |
| `splash1.mp3` | [Water Splash 1.mp3 by Bricklover](https://freesound.org/people/Bricklover/sounds/532888/) | CC0 1.0 |
| `hydrant0.mp3` | [WATRFlow_ Fire Hydrant Flushing to street MS RAW 01.wav by jdr3productions](https://freesound.org/people/jdr3productions/sounds/637125/) | CC0 1.0 |
| `screech0.mp3` | [Chrysler LHS tire squeal 01 (04-25-2009).wav by audible-edge](https://freesound.org/people/audible-edge/sounds/71736/) | CC0 1.0 |

**Code:** [three.js](https://threejs.org/) (MIT) and [esbuild](https://esbuild.github.io/) (MIT).
The game code is MIT licensed, see [LICENSE](LICENSE).

## Building it yourself

```sh
npm install
npm run build          # bundles src/ into web/game.js
npx http-server web    # or any static server; open the printed address
npm test               # headless play-test (needs: npx playwright install chromium)
```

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

## How it works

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
