# Redmond Roads Run

**An arcade delivery game on the real streets of Redmond, Washington: pick up takeout, race it across town, beat the clock.**

**[Play it in your browser](https://karavayki.github.io/redmond-roads-run/)**. No install and no sign-up. A desktop with a keyboard or gamepad is best; phones get on-screen controls.

![Evening rain on 166th Avenue Northeast in Redmond, with oncoming cars and their headlights on](docs/screenshot.png)

## Why I built it

I built this for a take-home AI coding assignment, and as a fun game for my friends and family, which I share on [my website](https://karavayki.github.io/). Some of them have already played it, and they liked it.

I chose a delivery game because it gives you a reason to explore a real city. You learn where the restaurants are, which streets connect, and how the hills lie. If you know Redmond, you can drive past places you know: type a street, a park, a shop or a full address on the menu, and the game starts there.

## Where the city comes from

Everything you see and drive on comes from [Overture Maps](https://overturemaps.org/) open data
(release 2026-12-16): the street network with names and speed limits, 45,596 building footprints
with their heights, land use and land cover, lakes, rivers and pools, 9,965 mapped trees and the
outlines of every wood, 6,359 street lamps, 4,325 fire hydrants, traffic signals, bus stops and
benches, 2,958 sidewalk lines and 9,694 footpaths and cycle paths, public places such as
restaurants, shops, schools and parks, and the neighborhood boundaries.

The one exception is the shape of the ground. Overture has no elevation model, only scattered
elevation values (37 of them in this area), so the hills come from the USGS 3D Elevation Program
lidar survey of King County (2021, bare earth, public domain), resampled to an 8 m grid.

The game fetches nothing from anywhere else while you play, and the automated play-test checks
this. The live site only counts visits anonymously, and never sends what you type or where you drive.

## Decisions and trade-offs

- **No server.** The map is prepared once and shipped as about 12 MB of compact files. Hosting is free and nothing can go down, but new map data needs a new build.
- **One city, in detail.** I kept to the Redmond area instead of covering more ground with less in it.
- **Correct the data where it is plainly wrong.** The source gives 983 small houses a height of more than 12 m. In the game they get a normal two-storey height.
- **Privacy first.** Homes are shown only as "a home on" a named street, never as an address. The start search finds an address only when you type it in full, and the address file holds no names. Names that look like a private person's are left out, and a test checks this.
- **What I cut:** people on the streets, a detailed cockpit and a manual clutch, to keep the work on the roads, the city and the driving.

## How I used AI

I wrote this with Claude, and the commits say so. I decided what to build, played the builds, and sent back what was wrong. Examples from the history:

- The first trees looked like toys, so they were rebuilt as [real Northwest species](https://github.com/Karavayki/redmond-roads-run/commit/08e4db8).
- The game froze while driving. The cause was more than 3 million small objects in memory. [Storing them as flat lists](https://github.com/Karavayki/redmond-roads-run/commit/3a43a68) cut memory from about 730 to 390 MB.
- The car hit "glass walls" in the woods, because trees that were not drawn could still stop it. [Now only visible trees do](https://github.com/Karavayki/redmond-roads-run/commit/95e3031).

## How I check it

`npm test` plays the game in a real browser and runs more than 180 checks: deliveries, steering, collisions, traffic, privacy, and about 4 million points where roads meet the ground. It runs on every push, and the site is updated only when it passes.

## Limits

- It needs a graphics chip. On my laptop (Intel Arc B390) it ran at 60 frames per second or more on High in short test drives. Without a graphics chip it starts in a light mode, but only at about 3 to 5 frames per second on my test machine.
- The hills are not from Overture (see above).
- Shops and building heights are only as right as the source data.

## Run it yourself

```sh
npm install
npm run build          # bundles src/ into web/game.js
npx http-server web    # then open the printed address
npm test               # needs: npx playwright install chromium
```

`src/` is the game, `tools/` prepares the map data, `tests/` is the play-test.

More: [how to play and controls](docs/how-to-play.md) · [how it works](docs/how-it-works.md) · [data licences and credits](docs/credits.md)

The code is MIT licensed. The map data is © OpenStreetMap contributors and Overture Maps Foundation, under ODbL and the other licences listed in the credits.
