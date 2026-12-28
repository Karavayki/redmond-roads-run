// web/data/prebaked.bin: the results of the slow start-up steps in city.js, worked out once by tools/prebake.mjs.
//
// Layout (all little-endian, the whole file zlib-deflated): 'RRB2', a u32 length and a JSON header, then the arrays
// the header lists by name, each packed as encode() below describes. Heights and offsets are
// stored in millimetres, so the game reads back within half a millimetre of what the slow steps give.
// The header also holds a SHA-256 of each map file the steps read: when any of them changes, the stored results no
// longer apply and the game works everything out itself (and the tests ask for a new bake).
export const BAKE_INPUTS = [
  'meta.json',
  'terrain.bin',
  'roads.bin',
  'buildings.bin',
  'water.bin',
  'trees.bin',
  'treemask.bin',
  'props.bin',
  'sidewalks.bin',
];
const TYPES = { i32: Int32Array, u32: Uint32Array, u8: Uint8Array, f32: Float32Array };

export async function sha256hex(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Each array is stored so that it packs small: whole numbers as the change from the value `delta` places before
// (neighbours along a row or a line are close), signs folded into the lowest bit, then split into byte planes (all
// low bytes, then all next bytes...), which deflate packs far better than whole numbers side by side. Floats are
// stored exactly, as their bit patterns.
function encode(a, delta) {
  const t = Object.keys(TYPES).find((n) => a instanceof TYPES[n]),
    n = a.length,
    u = new Uint32Array(n);
  if (t === 'f32') u.set(new Uint32Array(a.buffer, a.byteOffset, n));
  else if (t === 'i32' || delta)
    for (let i = 0; i < n; i++) {
      const v = a[i] - (delta && i >= delta ? a[i - delta] : 0);
      u[i] = (v << 1) ^ (v >> 31);
    }
  else u.set(a);
  let mx = 0;
  for (let i = 0; i < n; i++) if (u[i] > mx) mx = u[i];
  const nb = t === 'f32' ? 4 : mx < 256 ? 1 : mx < 65536 ? 2 : mx < 16777216 ? 3 : 4,
    out = new Uint8Array(n * nb);
  for (let b = 0; b < nb; b++) {
    const sh = 8 * b;
    for (let i = 0; i < n; i++) out[b * n + i] = (u[i] >>> sh) & 255;
  }
  return { t, nb, bytes: out };
}
function decode(t, n, delta, nb, bytes) {
  const u = new Uint32Array(n);
  for (let b = 0; b < nb; b++) {
    const sh = 8 * b;
    for (let i = 0; i < n; i++) u[i] |= bytes[b * n + i] << sh;
  }
  if (t === 'f32') return new Float32Array(u.buffer);
  const a = new TYPES[t](n);
  if (t === 'i32' || delta) {
    for (let i = 0; i < n; i++) {
      const v = (u[i] >>> 1) ^ -(u[i] & 1);
      a[i] = v + (delta && i >= delta ? a[i - delta] : 0);
    }
  } else a.set(u);
  return a;
}

// header: plain JSON; arrays: { name: typed array, or [typed array, delta] }. Returns the uncompressed bytes.
export function packBake(header, arrays) {
  const layout = {},
    parts = [];
  let off = 0;
  for (const [k, v] of Object.entries(arrays)) {
    const [a, delta = 0] = Array.isArray(v) ? v : [v];
    const e = encode(a, delta);
    layout[k] = [e.t, off, a.length, delta, e.nb];
    parts.push([off, e.bytes]);
    off += e.bytes.length;
  }
  const json = new TextEncoder().encode(JSON.stringify({ ...header, layout })),
    head = 8 + json.length;
  const out = new Uint8Array(head + off),
    dv = new DataView(out.buffer);
  out.set([82, 82, 66, 50]);
  dv.setUint32(4, json.length, true);
  out.set(json, 8);
  for (const [o, b] of parts) out.set(b, head + o);
  return out;
}

export function unpackBake(buf) {
  const u8 = new Uint8Array(buf),
    dv = new DataView(buf);
  if (u8[0] !== 82 || u8[1] !== 82 || u8[2] !== 66 || u8[3] !== 50) throw new Error('not a prebaked file of this version');
  const n = dv.getUint32(4, true),
    header = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n))),
    head = 8 + n,
    A = {};
  for (const [k, [t, off, len, delta, nb]] of Object.entries(header.layout))
    A[k] = decode(t, len, delta, nb, u8.subarray(head + off, head + off + len * nb));
  return { header, A };
}

// The stored results with the readers city.js uses. inputs: { file: sha256 } of the map files as downloaded.
export function readBake(buf, inputs) {
  const { header, A } = unpackBake(buf);
  for (const f of BAKE_INPUTS) if (header.inputs[f] !== inputs[f]) return { stale: f };
  const ribO = new Uint32Array(A.ribN.length + 1);
  for (let k = 0; k < A.ribN.length; k++) ribO[k + 1] = ribO[k] + 2 * A.ribN[k];
  const swVO = new Uint32Array(A.swVN.length + 1);
  for (let k = 0; k < A.swVN.length; k++) swVO[k + 1] = swVO[k] + A.swVN[k];
  return {
    header,
    n: header.n,
    ribE: A.ribE,
    applyGround(h) {
      const d = A.d1;
      for (let k = 0; k < h.length; k++) if (d[k]) h[k] += d[k] / 1000;
    },
    ribbonY(k) {
      const o = ribO[k],
        y = A.ribY;
      return (j, side) => y[o + 2 * j + side] / 1000;
    },
    sidewalkMoves() {
      return { id: A.mvId, k: A.mvK, xz: A.mvXZ, nudged: header.n.nudged };
    },
    sidewalkVerts(id) {
      const a = swVO[id],
        b = swVO[id + 1];
      return { ok: A.swOk.subarray(a, b), yl: mm(A.swYL.subarray(a, b)), yr: mm(A.swYR.subarray(a, b)) };
    },
    buildings() {
      return {
        base: mm(A.bBase),
        h: mm(A.bH),
        gLo: mm(A.bLo),
        hasLo: A.bHasLo,
        raised: mm(A.bRaised),
        shop: A.bShop,
        par: A.bPar,
        ci: A.bCi,
        stats: header.n.bSeat,
      };
    },
    applyGroundUnderSidewalks(h) {
      const I = A.d2i,
        V = A.d2v;
      for (let k = 0; k < I.length; k++) h[I[k]] += V[k] / 1000;
    },
  };
}
const mm = (a) => {
  const f = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) f[i] = a[i] / 1000;
  return f;
};
