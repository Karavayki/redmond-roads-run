// Loads and parses the baked files in web/data. Everything here came from Overture Maps (terrain: USGS 3DEP lidar).
import { BAKE_INPUTS, readBake, sha256hex } from './bake.js';
const FILES = [
  'meta.json',
  'terrain.bin',
  'roads.bin',
  'buildings.bin',
  'water.bin',
  'trees.bin',
  'treemask.bin',
  'props.bin',
  'sidewalks.bin',
  'places.json',
  'signs.json',
];

async function inflate(buf) {
  const ds = new DecompressionStream('deflate');
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  return await new Response(stream).arrayBuffer();
}

async function fetchProgress(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  if (!res.body || !res.body.getReader) {
    const b = await res.arrayBuffer();
    onBytes(b.byteLength);
    return b;
  }
  const reader = res.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out.buffer;
}

class Reader {
  constructor(buf, q) {
    this.v = new DataView(buf);
    this.o = 0;
    this.q = q;
  }
  u8() {
    return this.v.getUint8(this.o++);
  }
  u16() {
    const x = this.v.getUint16(this.o, true);
    this.o += 2;
    return x;
  }
  i16() {
    const x = this.v.getInt16(this.o, true);
    this.o += 2;
    return x;
  }
  u32() {
    const x = this.v.getUint32(this.o, true);
    this.o += 4;
    return x;
  }
  f32() {
    const x = this.v.getFloat32(this.o, true);
    this.o += 4;
    return x;
  }
  pts(n) {
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n * 2; i++) a[i] = this.i16() * this.q;
    return a;
  }
}

export async function loadAll(base, onProgress) {
  const totalGuess = 10.5e6;
  let got = 0;
  const tick = (b) => {
    got += b;
    onProgress && onProgress(Math.min(0.99, got / totalGuess), got, 'download');
  };
  const raw = {};
  // with the stored results of the slow start-up steps (bake.js), when this copy of the map has them
  let bakeRaw = null;
  await Promise.all([
    ...FILES.map(async (f) => {
      raw[f] = await fetchProgress(base + f, tick);
    }),
    fetchProgress(base + 'prebaked.bin', tick).then(
      (b) => {
        bakeRaw = b;
      },
      () => {
        bakeRaw = null;
      },
    ),
  ]);
  onProgress && onProgress(1, got, 'read');
  const meta = JSON.parse(new TextDecoder().decode(raw['meta.json']));
  const q = meta.q;
  const D = { meta };
  // terrain: zlib int16 deltas along rows
  {
    const t = meta.terrain;
    const a = new Int16Array(await inflate(raw['terrain.bin']));
    const h = new Float32Array(t.nx * t.nz);
    for (let r = 0; r < t.nz; r++) {
      let acc = 0;
      for (let c = 0; c < t.nx; c++) {
        acc += a[r * t.nx + c];
        h[r * t.nx + c] = acc * t.scale;
      }
    }
    D.heights = h;
  }
  D.treemask = new Uint8Array(await inflate(raw['treemask.bin']));
  {
    const R = new Reader(await inflate(raw['roads.bin']), q);
    const nn = R.u32(),
      ne = R.u32();
    const nodes = new Float32Array(nn * 2);
    for (let i = 0; i < nn * 2; i++) nodes[i] = R.i16() * q;
    const edges = new Array(ne);
    for (let i = 0; i < ne; i++) {
      const a = R.u32(),
        b = R.u32(),
        code = R.u8(),
        fl = R.u8(),
        mph = R.u8(),
        w = R.u8() / 4,
        mk = R.u8(),
        name = R.u16(),
        n = R.u16();
      const pts = R.pts(n);
      // side widths per point (left/right drawn edge, left/right carriageway edge), only for roads beside another road
      let side = null;
      if (R.u8()) {
        side = new Float32Array(n * 4);
        for (let k = 0; k < n * 4; k++) side[k] = R.u8() / 8;
      }
      edges[i] = {
        a,
        b,
        code,
        fl,
        mph,
        w,
        name,
        pts,
        mode: mk & 7,
        lanes: mk >> 3,
        side,
        oneway: (fl & 4) !== 0,
        link: (fl & 8) !== 0,
      };
    }
    D.roads = { nodes, edges };
  }
  {
    const R = new Reader(await inflate(raw['buildings.bin']), q);
    const n = R.u32();
    const list = new Array(n);
    for (let i = 0; i < n; i++) {
      const kr = R.u8();
      const h = R.u16() / 10,
        mh = R.u16() / 10,
        base = R.u16() / 10,
        cr = R.u8() / 255,
        nr = R.u8();
      const rings = [];
      for (let k = 0; k < nr; k++) rings.push(R.pts(R.u16()));
      list[i] = { kind: kr & 15, roof: kr >> 4, h, mh, base, cr, rings };
    }
    D.buildings = list;
  }
  {
    const R = new Reader(await inflate(raw['water.bin']), q);
    const n = R.u32();
    const list = [];
    for (let i = 0; i < n; i++) {
      const kind = R.u8(),
        level = R.f32(),
        nh = R.u8();
      const ext = R.pts(R.u16());
      const holes = [];
      for (let k = 0; k < nh; k++) holes.push(R.pts(R.u16()));
      let levels = null; // flowing water (kind 3): a surface level for every vertex, outline first, then holes
      if (kind === 3) {
        const nv = (ext.length + holes.reduce((a, h) => a + h.length, 0)) / 2;
        levels = new Float32Array(nv);
        for (let k = 0; k < nv; k++) levels[k] = R.i16() / 20;
      }
      list.push({ kind, level, ext, holes, levels });
    }
    D.water = list;
  }
  {
    const R = new Reader(await inflate(raw['trees.bin']), q);
    const n = R.u32();
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      a[i * 4] = R.i16() * q;
      a[i * 4 + 1] = R.i16() * q;
      a[i * 4 + 2] = R.u8();
      a[i * 4 + 3] = R.u8() / 100;
    }
    D.trees = a;
  }
  {
    const R = new Reader(await inflate(raw['props.bin']), q);
    const n = R.u32();
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[i * 3] = R.i16() * q;
      a[i * 3 + 1] = R.i16() * q;
      a[i * 3 + 2] = R.u8();
    }
    D.props = a;
  }
  {
    const R = new Reader(await inflate(raw['sidewalks.bin']), q);
    const n = R.u32();
    const list = new Array(n),
      kinds = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      kinds[i] = R.u8();
      list[i] = R.pts(R.u16());
    }
    D.sidewalks = list;
    D.sidewalkKinds = kinds;
  }
  D.places = JSON.parse(new TextDecoder().decode(raw['places.json']));
  D.signs = JSON.parse(new TextDecoder().decode(raw['signs.json'])); // businesses at their own spot, for storefront signs

  // use them only for exactly the map files they were worked out from
  D.bake = null;
  D.bakeNote = 'none';
  if (bakeRaw && globalThis.crypto && crypto.subtle) {
    try {
      const inputs = {};
      for (const f of BAKE_INPUTS) inputs[f] = await sha256hex(raw[f]);
      const b = readBake(await inflate(bakeRaw), inputs);
      if (b.stale) D.bakeNote = 'stale: ' + b.stale;
      else {
        D.bake = b;
        D.bakeNote = 'used';
      }
    } catch (e) {
      D.bakeNote = 'unreadable: ' + e.message;
    }
  }
  return D;
}
