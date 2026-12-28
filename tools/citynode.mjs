// Runs the game's city layout (src/city.js) in Node, for tools/prebake.mjs and tests/prebake.mjs: reads the map files
// from web/data the way the page downloads them, with just enough of the browser (a canvas that draws nothing) for
// the modules that make small textures while they load.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'web', 'data');

const ctx = new Proxy(
  {},
  {
    get: (o, k) =>
      k === 'createLinearGradient' || k === 'createRadialGradient'
        ? () => ({ addColorStop() {} })
        : k === 'getImageData'
          ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
          : k === 'measureText'
            ? () => ({ width: 10 })
            : () => {},
    set: () => true,
  },
);
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx }) };
globalThis.location ??= { search: '' };
// fetch('data/x') reads web/data/x; with skipBake, the stored results are left out (as a missing file)
export function useLocalData({ skipBake = false } = {}) {
  globalThis.fetch = async (u) => {
    const f = path.join(DATA, String(u).replace(/^.*\//, ''));
    if ((skipBake && f.endsWith('prebaked.bin')) || !fs.existsSync(f)) return new Response(null, { status: 404 });
    return new Response(fs.readFileSync(f));
  };
}
export const mod = (name) => import(path.join(ROOT, 'src', name));
// a stand-in for the 3D scene: the city adds one small effect mesh to it
export const fakeScene = { add() {}, remove() {} };
