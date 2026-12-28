// Laying out the city from the map data, before anything is drawn: smoothing the road bends, fitting the ground to
// the roads, setting each road on the ground, moving sidewalks off the roads, settling sidewalks and buildings on the
// ground, and working out how much sky each spot sees.
//
// Most of this gives the same answer every time for the same map data, and took about 25 seconds on a fast laptop.
// So tools/prebake.mjs does the slowest steps once when the map is baked and stores their results in
// web/data/prebaked.bin (see bake.js); the game then only reads them back. Without that file, or with ?nobake in the address, the game works
// everything out itself, the slow way, which is also how tests/prebake.mjs proves that the stored results match.
//
// buildCity runs as a list of named steps. Each step reports what it is doing and is split into slices of at most
// a few tens of milliseconds, so the page can redraw the loading bar between slices and never freezes.
import { Terrain } from './terrain.js';
import { Roads } from './roads.js';
import { Buildings } from './buildings.js';
import { Trees, WaterIndex } from './nature.js';
import { Props } from './props.js';
import { Sidewalks } from './sidewalks.js';
import { fitTerrainToRoads, seatRoads } from './roadfit.js';
import { roundRoads, roundPaths } from './bends.js';
import { skyMapSteps, skyMapInWorker } from './skylight.js';

// The steps, each with its plain name for the loading screen and its rough share of the work when the stored results
// are used (weights measured on the start-up profile; they only shape the bar, the step names are always true).
// slow: the share when the game has to work it all out itself.
export const CITY_STEPS = [
  { id: 'round', label: (n) => `Smoothing the bends of ${n.roads.toLocaleString('en-US')} streets`, w: 2, slow: 1 },
  { id: 'ground', label: () => 'Shaping the ground to the streets', w: 4, slow: 18 },
  { id: 'roads', label: (n) => `Laying ${n.roads.toLocaleString('en-US')} streets on the ground`, w: 10, slow: 30 },
  { id: 'buildings', label: (n) => `Placing ${n.buildings.toLocaleString('en-US')} buildings`, w: 6, slow: 2 },
  { id: 'trees', label: () => 'Planting the trees', w: 4, slow: 1 },
  { id: 'props', label: () => 'Putting up lamps, signals and signs', w: 8, slow: 3 },
  { id: 'sidewalks', label: (n) => `Laying ${n.sidewalks.toLocaleString('en-US')} sidewalks and paths`, w: 8, slow: 28 },
  { id: 'settle', label: (n) => `Setting ${n.buildings.toLocaleString('en-US')} buildings on their foundations`, w: 4, slow: 8 },
  { id: 'sky', label: () => 'Working out the light between the buildings', w: 3, slow: 14 },
];

// whether to use the stored results: not when the address asks for raw ground or straight roads (they assume both)
export function useBake(bake, search) {
  return !!bake && !/[?&](nofit|noround|nobake)\b/.test(search);
}

// Builds the city. onStep(stepIndex, fractionOfStep) is called between slices; yieldFn() is awaited between slices
// (on the page: let the browser draw a frame; in the bake tool: nothing); useWorker: work out the sky light in a
// background thread. Returns the pieces World needs.
export async function buildCity(
  D,
  scene,
  { bake = null, search = '', onStep = () => {}, yieldFn = null, sliceMs = 30, useWorker = false } = {},
) {
  const use = useBake(bake, search),
    nofit = /[?&]nofit\b/.test(search),
    c = { usedBake: use, ms: {} };
  const counts = { roads: D.roads.edges.length, buildings: D.buildings.length, sidewalks: (D.sidewalks || []).length };
  let si = -1,
    t0 = performance.now(),
    sliceStart = performance.now();
  // pause between slices: only once this slice has used its time, so short steps run straight through
  const pause = async (force = false, frac = 0) => {
    if (!yieldFn) return;
    if (!force && performance.now() - sliceStart < sliceMs) return;
    onStep(si, frac, counts);
    await yieldFn();
    sliceStart = performance.now();
  };
  const step = async (id) => {
    if (si >= 0) c.ms[CITY_STEPS[si].id] = Math.round(performance.now() - t0);
    si = CITY_STEPS.findIndex((s) => s.id === id);
    t0 = performance.now();
    await pause(true);
  };
  const deadline = () => sliceStart + sliceMs;

  await step('round');
  c.rounded = /[?&]noround\b/.test(search) ? 0 : roundRoads(D.roads.edges) + roundPaths(D.sidewalks || []);

  await step('ground');
  if (use) bake.applyGround(D.heights);
  else c.fitted = nofit ? 0 : fitTerrainToRoads(D.heights, D.meta.terrain, D.roads.edges); // before anything reads the ground (?nofit: raw lidar)
  c.T = new Terrain(D);
  c.R = new Roads(D, c.T);

  await step('roads');
  if (use) {
    const E = c.R.edges;
    for (let k = 0; k < bake.ribE.length; k++) {
      c.R.ribbon(E[bake.ribE[k]], bake.ribbonY(k));
      if ((k & 255) === 0) await pause(false, k / bake.ribE.length);
    }
    c.seated = bake.n.seated;
  } else c.seated = nofit ? 0 : seatRoads(c.T, c.R, D.water || []);

  await step('buildings');
  c.B = new Buildings(D, c.T);

  await step('trees');
  c.trees = new Trees(D, c.T);
  c.trees.setBlock((x, z) => !!c.R.blocks(x, z, 0.9) || !!c.B.insideAny(x, z, null)); // no trunk on a road or inside a building
  c.water = new WaterIndex(D.water);

  await step('props');
  c.props = new Props(D, c.T, c.R, scene, c.B);
  {
    const P = c.props.p,
      xs = [];
    for (let i = 0; i < P.length / 3; i++) if (P[3 * i + 2] === 2) xs.push(P[3 * i], P[3 * i + 1]);
    c.R.setSignals(xs);
  } // traffic signals mark junctions for crossings

  await step('sidewalks');
  c.SW = new Sidewalks(D, c.T, c.R, c.B, use ? bake.sidewalkMoves() : null);
  if (use) {
    const n = c.SW.list.length;
    for (let id = 0; id < n; id++) {
      c.SW.setVerts(id, bake.sidewalkVerts(id));
      if ((id & 63) === 0) await pause(false, id / n);
    }
    bake.applyGroundUnderSidewalks(D.heights);
    c.swSeated = bake.n.swSeated;
  } else c.swSeated = nofit ? 0 : c.SW.seat();

  await step('settle');
  // buildings clear of the ground as drawn, on whole storeys (after the ground is final): a slice at a time
  if (use) {
    const S = bake.buildings(),
      n = c.B.list.length;
    for (let i = 0; i < n; i += 2000) {
      c.B.applySeat(S, i, Math.min(n, i + 2000));
      await pause(false, i / n);
    }
  } else {
    c.B.seatStart();
    while (!c.B.seatStep(deadline())) await pause(true, c.B.seatDone());
  }
  c.bSeated = c.B.seatStats;
  c.B.R = c.R; // the streets, so each building's door faces one

  await step('sky');
  // open sky and tree crowns over every spot: in a background thread where the page has one (c.skyReady resolves when
  // it is done; the caller waits for it before the first picture), else here a slice at a time
  const bg = useWorker ? skyMapInWorker(c.T, c.B, c.trees) : null;
  if (bg) {
    c.sky = bg.map;
    c.skyReady = bg.ready;
  } else {
    const sk = skyMapSteps(c.T, c.B, c.trees);
    while (!sk.step(deadline())) await pause(true, sk.done());
    c.sky = sk.result();
    c.skyReady = Promise.resolve(c.sky);
  }
  c.ms.sky = Math.round(performance.now() - t0);
  onStep(CITY_STEPS.length, 0, counts);
  return c;
}
