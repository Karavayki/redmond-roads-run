// Works out the slow start-up steps of the city once (src/city.js) and stores the results in web/data/prebaked.bin,
// so the game reads them back in a moment instead of spending about 25 seconds on them. Run it after any change to
// the map files or to the code of those steps; tests/prebake.mjs fails until it has been run.
//   node tools/prebake.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DATA, useLocalData, mod, fakeScene } from './citynode.mjs';

const { loadAll } = await mod('data.js'),
  { buildCity } = await mod('city.js'),
  { Terrain } = await mod('terrain.js'),
  { packBake, sha256hex, BAKE_INPUTS } = await mod('bake.js');
// the stored results, unpacked, worked out from the map files in web/data as they are now
export async function makeBake() {
  useLocalData({ skipBake: true });
  const D = await loadAll('data/');
  const raw = Float32Array.from(D.heights);
  let h1 = null,
    h2 = null;
  const c = await buildCity(D, fakeScene, {
    yieldFn: async () => {},
    onStep: (i) => {
      if (i === 3 && !h1) h1 = Float32Array.from(D.heights);
      if (i === 7 && !h2) h2 = Float32Array.from(D.heights);
    },
  });
  for (let k = 0; k < D.heights.length; k++)
    if (D.heights[k] !== h2[k]) throw new Error('the ground changed after the sidewalks were settled: the bake would miss it');
  const T1 = new Terrain({ meta: D.meta, heights: h1 }),
    N = raw.length,
    mm = (v) => {
      const r = Math.round(v * 1000);
      if (!Number.isFinite(r) || Math.abs(r) > 2e9) throw new Error('value out of range');
      return r;
    };

  const d1 = new Int32Array(N);
  for (let k = 0; k < N; k++) d1[k] = mm(h1[k] - raw[k]);
  const d2i = [],
    d2v = [];
  for (let k = 0; k < N; k++) {
    const v = mm(h2[k] - h1[k]);
    if (v) {
      d2i.push(k);
      d2v.push(v);
    }
  }
  // every ribbon worked out during the layout, as heights above the ground the game will have when it reads them back
  const ribE = [],
    ribN = [],
    ribY = [];
  c.R.edges.forEach((e, i) => {
    const r = e._rib;
    if (!r) return;
    ribE.push(i);
    ribN.push(r.n);
    for (let j = 0; j < r.n; j++) {
      ribY.push(mm(r.L[3 * j + 1] - T1.H(r.L[3 * j], r.L[3 * j + 2])), mm(r.Rr[3 * j + 1] - T1.H(r.Rr[3 * j], r.Rr[3 * j + 2])));
    }
  });
  // the sidewalk points keepBeside moved (exact), and each sidewalk vertex: drawn or not, and its edge heights
  const mv = c.SW.moves,
    mvId = [],
    mvK = [],
    mvXZ = [];
  for (let i = 0; i < mv.length; i += 4) {
    mvId.push(mv[i]);
    mvK.push(mv[i + 1]);
    mvXZ.push(mv[i + 2], mv[i + 3]);
  }
  const swVN = [],
    swOk = [],
    swYL = [],
    swYR = [];
  c.SW.list.forEach((p, id) => {
    const V = c.SW.verts(id),
      n = V.length / 9;
    swVN.push(n);
    for (let j = 0; j < n; j++) {
      const g = T1.H(V[9 * j], V[9 * j + 1]);
      swOk.push(V[9 * j + 4]);
      swYL.push(mm(V[9 * j + 7] - g));
      swYR.push(mm(V[9 * j + 8] - g));
    }
  });

  // each building as seat() left it
  const BL = c.B.list,
    nb = BL.length,
    bBase = new Int32Array(nb),
    bH = new Int32Array(nb),
    bLo = new Int32Array(nb),
    bHasLo = new Uint8Array(nb),
    bRaised = new Int32Array(nb),
    bShop = new Uint8Array(nb),
    bPar = new Uint8Array(nb),
    bCi = new Int32Array(nb);
  BL.forEach((b, i) => {
    bBase[i] = mm(b.base);
    bH[i] = mm(b.h);
    if (b.gLo !== undefined) {
      bHasLo[i] = 1;
      bLo[i] = mm(b.gLo);
    }
    bRaised[i] = b.raised ? mm(b.raised) : 0;
    bShop[i] = b.shop ? 1 : 0;
    bPar[i] = Math.round(b.par * 10);
    if (Math.abs(b.par * 10 - bPar[i]) > 1e-9) throw new Error('parapet not a tenth');
    bCi[i] = b.ci === undefined ? -1 : b.ci;
  });
  const inputs = {};
  for (const f of BAKE_INPUTS) inputs[f] = await sha256hex(fs.readFileSync(path.join(DATA, f)));
  const header = {
    v: 1,
    inputs,
    n: { seated: c.seated, swSeated: c.swSeated, nudged: c.SW.nudged, bSeat: { ...c.bSeated, ms: 0 } },
  };
  const bin = packBake(header, {
    d1: [d1, 1],
    d2i: [Uint32Array.from(d2i), 1],
    d2v: Int32Array.from(d2v),
    ribE: [Uint32Array.from(ribE), 1],
    ribN: Uint32Array.from(ribN),
    ribY: [Int32Array.from(ribY), 2],
    mvId: [Uint32Array.from(mvId), 1],
    mvK: Uint32Array.from(mvK),
    mvXZ: Float32Array.from(mvXZ),
    swVN: Uint32Array.from(swVN),
    swOk: Uint8Array.from(swOk),
    swYL: [Int32Array.from(swYL), 1],
    swYR: [Int32Array.from(swYR), 1],
    bBase: [bBase, 1],
    bH: [bH, 1],
    bLo: [bLo, 1],
    bHasLo,
    bRaised,
    bShop,
    bPar,
    bCi,
  });
  return {
    bin,
    info: `${ribE.length} road ribbons, ${swVN.length} sidewalks, ${mvId.length} sidewalk points moved, ${d2i.length} ground points under sidewalks`,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = performance.now(),
    { bin, info } = await makeBake();
  const out = zlib.deflateSync(bin, { level: 9 });
  fs.writeFileSync(path.join(DATA, 'prebaked.bin'), out);
  console.log(
    `prebaked.bin: ${(out.length / 1e6).toFixed(2)} MB (${(bin.length / 1e6).toFixed(1)} MB unpacked), ${info}; ${((performance.now() - t0) / 1000).toFixed(1)} s`,
  );
}
