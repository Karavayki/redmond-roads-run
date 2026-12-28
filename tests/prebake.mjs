// Proves that web/data/prebaked.bin is current and that reading it back gives the same city as working it all out:
//  1. the stored file holds exactly what tools/prebake.mjs makes from the map files and code as they are now
//  2. the city laid out from the stored results matches the city worked out the slow way: the ground, every road
//     ribbon, every sidewalk, every building's foundation and storeys, the sky light, and every lamp and sign
//   node tests/prebake.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA, useLocalData, mod, fakeScene } from '../tools/citynode.mjs';
import { makeBake } from '../tools/prebake.mjs';

let failed = 0;
const check = (ok, what, extra = '') => {
  console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? `  (${extra})` : ''));
  if (!ok) failed++;
};

const { bin } = await makeBake();
const file = zlib.inflateSync(fs.readFileSync(path.join(DATA, 'prebaked.bin')));
check(
  Buffer.compare(Buffer.from(bin), file) === 0,
  'prebaked.bin is current (run node tools/prebake.mjs after changing the map or the layout code)',
  `${(file.length / 1e6).toFixed(1)} MB unpacked`,
);

const { loadAll } = await mod('data.js'),
  { buildCity } = await mod('city.js');
const lay = async (withBake) => {
  useLocalData({ skipBake: !withBake });
  const D = await loadAll('data/');
  const t0 = performance.now();
  const c = await buildCity(D, fakeScene, { bake: D.bake, yieldFn: async () => {} });
  return { D, c, ms: Math.round(performance.now() - t0) };
};
const slow = await lay(false),
  fast = await lay(true);
check(
  !slow.c.usedBake && fast.c.usedBake && fast.D.bakeNote === 'used',
  'the stored results are used when present, and the slow way runs without them',
  `${fast.D.bakeNote}; ${slow.ms} ms the slow way, ${fast.ms} ms with them; steps ${JSON.stringify(fast.c.ms)}`,
);

const maxDiff = (a, b) => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return a.length === b.length ? m : Infinity;
};
check(
  maxDiff(slow.D.heights, fast.D.heights) <= 0.002,
  'the ground is the same (within 2 mm)',
  `largest difference ${(maxDiff(slow.D.heights, fast.D.heights) * 1000).toFixed(2)} mm`,
);

let rib = 0,
  ribMissing = 0;
const E1 = slow.c.R.edges,
  E2 = fast.c.R.edges;
for (let i = 0; i < E1.length; i++) {
  const a = E1[i]._rib,
    b = E2[i]._rib;
  if (!a && !b) continue;
  if (!a || !b) {
    ribMissing++;
    continue;
  }
  rib = Math.max(rib, maxDiff(a.L, b.L), maxDiff(a.Rr, b.Rr));
}
check(
  ribMissing === 0 && rib <= 0.002,
  'every road ribbon is the same (within 2 mm)',
  `largest difference ${(rib * 1000).toFixed(2)} mm, ${ribMissing} missing`,
);

let swPts = 0,
  swV = 0;
const S1 = slow.c.SW,
  S2 = fast.c.SW;
for (let id = 0; id < S1.list.length; id++) {
  swPts = Math.max(swPts, maxDiff(S1.list[id], S2.list[id]));
  swV = Math.max(swV, maxDiff(S1.verts(id), S2.verts(id)));
}
check(
  S1.list.length === S2.list.length && swPts === 0 && swV <= 0.002,
  'every sidewalk is the same: its line exactly, its heights within 2 mm',
  `${S1.list.length} sidewalks, largest height difference ${(swV * 1000).toFixed(2)} mm`,
);

let bd = 0,
  bOff = 0;
const B1 = slow.c.B.list,
  B2 = fast.c.B.list;
for (let i = 0; i < B1.length; i++) {
  const a = B1[i],
    b = B2[i];
  const d = Math.max(
    Math.abs(a.base - b.base),
    Math.abs(a.h - b.h),
    Math.abs((a.gLo || 0) - (b.gLo || 0)),
    Math.abs((a.raised || 0) - (b.raised || 0)),
  );
  bd = Math.max(bd, d);
  if (d > 0.01 || a.shop !== b.shop || a.par !== b.par || a.ci !== b.ci) bOff++;
}
check(
  bOff === 0 && bd <= 0.002,
  'every building stands at the same height with the same storeys and colours',
  `largest difference ${(bd * 1000).toFixed(2)} mm, ${bOff} buildings differ`,
);

const s1 = slow.c.sky.data,
  s2 = fast.c.sky.data;
let skyOff = 0;
for (let i = 0; i < s1.length; i++) if (Math.abs(s1[i] - s2[i]) > 1) skyOff++;
check(skyOff === 0, 'the sky light is the same everywhere (within 1 step of 255)', `${skyOff} points differ`);
check(maxDiff(slow.c.props.p, fast.c.props.p) === 0, 'every lamp, signal, hydrant and sign stands in the same place');

process.exit(failed ? 1 : 0);
