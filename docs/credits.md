# Data and credits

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
The game code is MIT licensed, see [LICENSE](../LICENSE).
