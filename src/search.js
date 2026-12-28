// "Start at a street or place": the menu's search box.
// Suggestions come only from street names and public places (parks, schools, shops). A typed street address
// is matched only when it is complete (house number and street) and is never suggested, listed or put in a
// link; the address file is downloaded only the first time someone types one, and nothing typed leaves the page.

const DIR = { northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw', north: 'n', south: 's', east: 'e', west: 'w' };
const TYPE = {
  street: 'st',
  str: 'st',
  avenue: 'ave',
  av: 'ave',
  road: 'rd',
  place: 'pl',
  court: 'ct',
  drive: 'dr',
  lane: 'ln',
  boulevard: 'blvd',
  parkway: 'pkwy',
  pky: 'pkwy',
  circle: 'cir',
  terrace: 'ter',
  highway: 'hwy',
  trail: 'trl',
  square: 'sq',
  point: 'pt',
  loop: 'loop',
  way: 'way',
  alley: 'aly',
  route: 'rte',
  crescent: 'cres',
};
const CITIES = new Set([
  'redmond',
  'bellevue',
  'kirkland',
  'woodinville',
  'sammamish',
  'duvall',
  'carnation',
  'wa',
  'washington',
  'usa',
  'us',
]);

const words = (s) =>
  s
    .toLowerCase()
    .replace(/[.,#'’()&/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
const tok = (w) => DIR[w] || TYPE[w] || w.replace(/^(\d+)(st|nd|rd|th)$/, '$1');
// the same street however it is written: "16120 NE 85th St" and "Northeast 85TH Street" give "85 ne st"
export const streetKey = (s) => words(s).map(tok).sort().join(' ');

// "16120 NE 85th St, Redmond, WA 98052" -> { num: 16120, keys: ['85 ne st', ...] } (keys to try, most likely first)
export function parseAddress(q) {
  const m = /^\s*(\d{1,6})\s+(.+)$/.exec(q);
  if (!m) return null;
  const w = words(m[2].split(',')[0]).map(tok);
  if (!w.length || w.every((t) => /^\d+$/.test(t))) return null;
  const keys = [w.slice().sort().join(' ')];
  const t = w.slice();
  while (t.length > 1 && (/^\d{5}$/.test(t[t.length - 1]) || CITIES.has(t[t.length - 1]))) {
    t.pop();
    keys.push(t.slice().sort().join(' '));
  }
  return { num: +m[1], keys };
}

export class StartSearch {
  constructor(D, R, hoodAt) {
    this.R = R;
    this.items = [];
    this.addr = null;
    this.addrLoading = null;
    const names = D.meta.roadNames,
      byName = new Map();
    R.edges.forEach((e, i) => {
      if (!e.name || !names[e.name] || e.code > 7 || !R.driveable(e)) return;
      let l = byName.get(e.name);
      if (!l) byName.set(e.name, (l = []));
      l.push(i);
    });
    // a name can belong to streets far apart (two "NE 85th St"s): each group of pieces within 700 m of each other is one
    // choice, named by its neighbourhood; short stray pieces beside a longer street of the same name are left out
    for (const [ni, ids] of byName) {
      const mid = ids.map((i) => {
        const p = R.edges[i].pts,
          k = (p.length >> 2) << 1;
        return [p[k], p[k + 1]];
      });
      const grp = ids.map((_, k) => k);
      const find = (a) => (grp[a] === a ? a : (grp[a] = find(grp[a])));
      for (let a = 0; a < ids.length; a++)
        for (let b = a + 1; b < ids.length; b++)
          if (Math.abs(mid[a][0] - mid[b][0]) < 700 && Math.abs(mid[a][1] - mid[b][1]) < 700) grp[find(a)] = find(b);
      const groups = new Map();
      ids.forEach((id, k) => {
        const g = find(k);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(id);
      });
      const list = [...groups.values()]
        .map((g) => {
          let L = 0,
            cx = 0,
            cz = 0;
          for (const i of g) {
            const e = R.edges[i],
              p = e.pts,
              k = (p.length >> 2) << 1;
            L += e.len;
            cx += p[k] * e.len;
            cz += p[k + 1] * e.len;
          }
          cx /= L;
          cz /= L;
          let best = g[0],
            bd = Infinity; // the piece nearest the middle of the street, preferring two-way, open-air ones
          for (const i of g) {
            const e = R.edges[i],
              p = e.pts,
              k = (p.length >> 2) << 1,
              d = Math.hypot(p[k] - cx, p[k + 1] - cz) + (e.oneway ? 150 : 0) + (e.fl & 3 ? 400 : 0) + (e.len < 40 ? 100 : 0);
            if (d < bd) {
              bd = d;
              best = i;
            }
          }
          return { len: L, edge: best, x: cx, z: cz };
        })
        .filter((g) => g.len > 50)
        .sort((a, b) => b.len - a.len)
        .filter((g, k, all) => k === 0 || g.len > 250 || g.len > all[0].len * 0.3);
      const name = names[ni];
      list.forEach((g, k) => {
        let label = name;
        if (list.length > 1) {
          const h = hoodAt(g.x, g.z);
          label = h ? `${name}, ${h}` : `${name} (${k + 1})`;
        } // (made unique below)
        this.items.push({
          kind: 'street',
          label,
          name,
          key: streetKey(name),
          edge: g.edge,
          nameIdx: ni,
          x: g.x,
          z: g.z,
          w: words(name).map(tok),
        });
      });
    }
    // labels must be unique, so a link names one place
    const seen = new Map();
    for (const it of this.items) seen.set(it.label, (seen.get(it.label) || 0) + 1);
    const dup = new Map();
    for (const it of this.items)
      if (seen.get(it.label) > 1) {
        const n = (dup.get(it.label) || 0) + 1;
        dup.set(it.label, n);
        it.label += ` (${n})`;
      }
    const placed = new Set(this.items.map((i) => i.label.toLowerCase()));
    const addPlace = (name, x, z) => {
      const label = name.trim();
      const lk = label.toLowerCase();
      if (!label || placed.has(lk)) return;
      placed.add(lk);
      this.items.push({ kind: 'place', label, x, z, w: words(label).map(tok) });
    };
    for (const p of D.places.places) addPlace(p[0], p[2], p[3]);
    for (const s of D.signs) addPlace(s[0], s[2], s[3]);
    this.byLabel = new Map(this.items.map((i) => [i.label.toLowerCase(), i]));
  }

  // up to n suggestions: every typed word starts a word of the name. Addresses are never suggested.
  suggest(q, n = 6) {
    const qw = words(q).map(tok);
    if (!qw.length) return [];
    if (/^\s*\d{1,6}\s+\S/.test(q) && !this.items.some((i) => i.w[0] === qw[0])) return []; // starts like a house number
    const out = [];
    for (const it of this.items) {
      let ok = true;
      for (const t of qw)
        if (!it.w.some((w) => w.startsWith(t))) {
          ok = false;
          break;
        }
      if (!ok) continue;
      const lw = it.label.toLowerCase(),
        ql = q.trim().toLowerCase();
      const score = (lw.startsWith(ql) ? 0 : 10) + (it.kind === 'street' ? 0 : 3) + it.label.length / 100;
      out.push([score, it]);
    }
    return out
      .sort((a, b) => a[0] - b[0])
      .slice(0, n)
      .map((o) => o[1]);
  }

  // a street or place by its exact label (as in a link), else null
  byName(label) {
    return (
      this.byLabel.get(
        String(label || '')
          .trim()
          .toLowerCase(),
      ) || null
    );
  }

  loadAddresses() {
    if (!this.addrLoading)
      this.addrLoading = (async () => {
        const res = await fetch('data/addresses.bin');
        if (!res.ok) throw new Error('address file ' + res.status);
        const ds = new DecompressionStream('deflate'),
          buf = new Uint8Array(await new Response(res.body.pipeThrough(ds)).arrayBuffer());
        if (String.fromCharCode(...buf.subarray(0, 4)) !== 'RRA1') throw new Error('address file: wrong format');
        const hl = new DataView(buf.buffer).getUint32(4, true),
          head = JSON.parse(new TextDecoder().decode(buf.subarray(8, 8 + hl)));
        const N = head.counts.reduce((a, b) => a + b, 0),
          off = 8 + hl;
        const plane = (j) => {
          const a = new Int32Array(N),
            b = buf.subarray(off + j * N * 4, off + (j + 1) * N * 4);
          for (let i = 0; i < N; i++) a[i] = b[i] | (b[N + i] << 8) | (b[2 * N + i] << 16) | (b[3 * N + i] << 24);
          return a;
        };
        const nums = plane(0),
          xs = plane(1),
          zs = plane(2),
          streets = new Map();
        let i = 0;
        head.streets.forEach((s, k) => {
          const c = head.counts[k],
            a = [];
          let n = 0,
            x = 0,
            z = 0;
          for (let j = 0; j < c; j++, i++) {
            n += nums[i];
            x += xs[i];
            z += zs[i];
            a.push([n, x, z]);
          }
          const key = streetKey(s);
          streets.set(
            key,
            (streets.get(key) || []).concat(a).sort((p, q) => p[0] - q[0]),
          );
        });
        this.addr = streets;
        return streets;
      })();
    // a failed download is tried again the next time an address is typed, not remembered until the page reloads
    this.addrLoading.catch(() => {
      this.addrLoading = null;
    });
    return this.addrLoading;
  }

  // what was typed -> { kind, label, x, z, edge?, nameIdx?, side?, note? } or { error }
  async resolve(q) {
    const s = String(q || '').trim();
    if (!s) return { error: 'Type a street or place.' };
    const it = this.byName(s);
    if (it) return it;
    const a = parseAddress(s);
    if (a) {
      let streets;
      try {
        streets = await this.loadAddresses();
      } catch (e) {
        return { error: "The address list couldn't be loaded. Try a street name instead." };
      }
      let key = a.keys.find((k) => streets.has(k));
      if (!key) {
        const qs = a.keys[a.keys.length - 1].split(' ');
        const fits = [...streets.keys()].filter((k) => qs.every((t) => k.split(' ').includes(t)));
        if (fits.length === 1) key = fits[0];
      }
      if (key) {
        const list = streets.get(key);
        let best = null,
          bd = Infinity;
        for (const p of list) {
          const d = Math.abs(p[0] - a.num);
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
        const road = this.items.find((i) => i.kind === 'street' && i.key === key);
        return {
          kind: 'address',
          label: 'the address you typed',
          x: best[1],
          z: best[2],
          key,
          nameIdx: road ? road.nameIdx : -1,
          exact: bd === 0,
          note: bd === 0 ? '' : 'That house number isn’t on the map, so you start at the nearest one on that street.',
        };
      }
    }
    const sug = this.suggest(s, 2); // "148 ave ne" is a street, not house 148
    if (sug.length === 1) return sug[0];
    if (sug.length) return { error: 'More than one street or place fits. Pick one from the list.' };
    return {
      error: a
        ? "I couldn't find that street. Check the spelling, or pick a street from the list."
        : "I couldn't find that street or place.",
    };
  }

  // the road to start on for a resolved choice: { e, ei, s, px, pz, dirx, dirz, k, t, sideSign? }
  roadFor(c) {
    const R = this.R,
      ok = (e) => R.driveable(e) && e.code <= 7 && !(e.fl & 3);
    if (c.kind === 'street') {
      const e = R.edges[c.edge],
        p = R.pointAt(e, e.len * 0.5, 1);
      return R.nearest(p.x, p.z, 30, (o) => o === e) || R.nearest(p.x, p.z, 200, ok);
    }
    // a place or an address: the nearest road, preferring the named street of an address, then the side the address is on
    const n =
      (c.nameIdx >= 0 && R.nearest(c.x, c.z, 150, (e) => ok(e) && e.name === c.nameIdx)) ||
      R.nearest(c.x, c.z, 250, ok) ||
      R.nearest(c.x, c.z, 600, R.driveable);
    if (n && c.kind === 'address') n.sideSign = (c.x - n.px) * -n.dirz + (c.z - n.pz) * n.dirx >= 0 ? 1 : -1;
    return n;
  }
}
