import * as THREE from 'three';
import { patch, mulberry } from './shared.js';

// Procedural Pacific Northwest trees. Every texture is drawn on a canvas by the game itself and every
// model is generated from a few numbers per species: no downloaded assets.
//   Conifers: Douglas fir, western red cedar, western hemlock, Sitka spruce, shore pine.
//   Broadleaf: bigleaf maple, red alder, small street tree. Plus a bush.
// Three detail levels: branch-level foliage cards (near), fewer bigger cards (mid), and an impostor
// (three crossed cards showing a picture rendered from the near model at start-up) for the far woods.

export const SPECIES = ['fir', 'cedar', 'hemlock', 'spruce', 'pine', 'maple', 'alder', 'street', 'bush'];
const TILE = 256,
  AW = 1024,
  AH = 512; // atlas: 4 x 2 tiles
const T = { spray: 0, lace: 1, tuft: 2, leaves: 3, barkRed: 4, barkGrey: 5, maple: 6, bushL: 7 };
const tileUV = (t) => [(t % 4) / 4, Math.floor(t / 4) / 2]; // u0, v0 (texture is not flipped: v0 = top row)

// ---------------------------------------------------------------- foliage and bark atlas
function drawAtlas() {
  const cv = document.createElement('canvas');
  cv.width = AW;
  cv.height = AH;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, AW, AH);
  const R = mulberry(7);
  const at = (t, fn) => {
    g.save();
    g.translate((t % 4) * TILE, Math.floor(t / 4) * TILE);
    g.beginPath();
    g.rect(1, 1, TILE - 2, TILE - 2);
    g.clip();
    fn();
    g.restore();
  };
  const col = (r, gg, b, v = 0.18) => {
    const k = 1 - v / 2 + R() * v;
    return `rgb(${Math.round(r * k)},${Math.round(gg * k)},${Math.round(b * k)})`;
  };
  const line = (x0, y0, x1, y1, w, c) => {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  // 0: fir / spruce frond: a branch seen from above, side shoots tapering to the tip, dense needles, light new growth at the ends
  at(T.spray, () => {
    const y0 = 128;
    const needles = (x0, y0_, x1, y1, len, dark) => {
      const n = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0_) / 3.4));
      const ang = Math.atan2(y1 - y0_, x1 - x0);
      for (let k = 0; k < n; k++) {
        const t = k / n,
          px = x0 + (x1 - x0) * t,
          py = y0_ + (y1 - y0_) * t,
          tip = t > 0.7;
        for (const sd of [-1, 1]) {
          const a = ang + sd * (1.0 + R() * 0.25);
          const l = len * (0.8 + R() * 0.4) * (1 - t * 0.3);
          line(
            px,
            py,
            px + Math.cos(a) * l,
            py + Math.sin(a) * l,
            2.3,
            tip ? col(88, 140, 70, 0.25) : col(dark ? 34 : 44, dark ? 70 : 88, dark ? 40 : 48, 0.25),
          );
        }
      }
    };
    for (let k = 0; k < 13; k++) {
      const x = 10 + k * 18,
        L = 112 * Math.pow(1 - k / 14, 0.75) * (0.6 + R() * 0.55);
      for (const sd of [-1, 1]) {
        if (R() < 0.18) continue; // missing shoots leave sky holes, like a real spray
        const ex = x + L * 0.55,
          ey = y0 + sd * L * 0.8;
        line(x, y0, ex, ey, 2, col(84, 66, 44));
        needles(x, y0, ex, ey, 7.5, k < 6);
        for (let j = 1; j < 3; j++) {
          const t = j / 3,
            px = x + (ex - x) * t,
            py = y0 + (ey - y0) * t,
            l2 = L * 0.35 * (1 - t * 0.4);
          needles(px, py, px + l2 * 0.8, py + sd * l2 * 0.35, 7, true);
        }
      }
    }
    line(4, y0, 252, y0, 3.2, col(84, 66, 44));
    needles(4, y0, 252, y0, 10, true);
  });
  // 2: pine tufts (drawn here so 1 can stay below)
  // 1: cedar / hemlock lace: drooping, branching fronds of tiny scale leaves
  at(T.lace, () => {
    const frond = (x, y, ang, len, depth) => {
      const ex = x + Math.cos(ang) * len,
        ey = y + Math.sin(ang) * len;
      g.strokeStyle = col(depth ? 96 : 84, depth ? 132 : 118, depth ? 52 : 46, 0.25);
      g.lineWidth = depth === 0 ? 5 : depth === 1 ? 4 : 3.2;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo((x + ex) / 2, (y + ey) / 2 + len * 0.12, ex, ey);
      g.stroke();
      if (depth < 3) {
        const n = depth === 0 ? 7 : 4;
        for (let k = 1; k <= n; k++) {
          const t = k / (n + 1);
          const px = x + (ex - x) * t,
            py = y + (ey - y) * t + len * 0.06;
          frond(
            px,
            py,
            ang + (k % 2 ? 0.75 : -0.75) + (R() - 0.5) * 0.25,
            len * (0.3 - depth * 0.05) * (1.1 - t * 0.5),
            depth + 1,
          );
        }
      }
    };
    frond(6, 80, 0.2, 230, 0);
    frond(10, 128, 0.04, 236, 0);
    frond(4, 176, -0.12, 214, 0);
  });
  // 2: pine: long needles in round tufts at the ends of forking twigs
  at(T.tuft, () => {
    line(4, 128, 150, 122, 6, col(96, 72, 50));
    const tufts = [
      [150, 122, 46],
      [205, 80, 40],
      [212, 168, 40],
      [96, 86, 34],
      [100, 172, 34],
      [236, 124, 30],
    ];
    for (const [cx, cy] of tufts) {
      line(150, 122, cx, cy, 3.5, col(96, 72, 50));
    }
    for (const [cx, cy, r] of tufts)
      for (let k = 0; k < 110; k++) {
        const a = R() * Math.PI * 2,
          l = r * (0.55 + R() * 0.55);
        line(cx, cy, cx + Math.cos(a) * l, cy + Math.sin(a) * l, 1.8, col(58, 98, 54, 0.32));
      }
  });
  // 3: alder / street leaves: a dense clump of oval leaves
  const leafClump = (cx, cy, rad, n, base, sz) => {
    for (let k = 0; k < n; k++) {
      const a = R() * Math.PI * 2,
        d = Math.sqrt(R()) * rad,
        x = cx + Math.cos(a) * d,
        y = cy + Math.sin(a) * d * 0.85;
      g.save();
      g.translate(x, y);
      g.rotate(R() * Math.PI * 2);
      g.fillStyle = col(base[0], base[1], base[2], 0.35);
      g.beginPath();
      g.ellipse(0, 0, sz * (0.8 + R() * 0.5), sz * 0.48, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(30,50,20,0.35)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-sz, 0);
      g.lineTo(sz, 0);
      g.stroke();
      g.restore();
    }
  };
  at(T.leaves, () => {
    leafClump(128, 128, 112, 260, [70, 112, 48], 13);
  });
  // 4, 5: bark (red-brown furrowed for cedar / fir / pine; grey smooth for alder and maple)
  at(T.barkRed, () => {
    g.fillStyle = '#5a3a28';
    g.fillRect(0, 0, TILE, TILE);
    for (let k = 0; k < 140; k++) {
      const x = R() * TILE;
      line(x, 0, x + (R() - 0.5) * 20, TILE, 2 + R() * 5, R() < 0.5 ? 'rgba(30,18,12,0.55)' : 'rgba(140,90,60,0.35)');
    }
  });
  at(T.barkGrey, () => {
    // smooth grey bark with soft lichen patches and faint vertical streaks (alder, maple, spruce)
    g.fillStyle = '#7a776e';
    g.fillRect(0, 0, TILE, TILE);
    for (let k = 0; k < 160; k++) {
      const x = R() * TILE,
        y = R() * TILE,
        r = 6 + R() * 22;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const lt = R() < 0.5;
      gr.addColorStop(0, lt ? 'rgba(170,170,155,0.22)' : 'rgba(70,72,64,0.18)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let k = 0; k < 40; k++) {
      const x = R() * TILE;
      line(x, 0, x + (R() - 0.5) * 8, TILE, 1 + R() * 1.5, 'rgba(50,50,45,0.12)');
    }
  });
  // 6: bigleaf maple: big lobed leaves
  at(T.maple, () => {
    for (let k = 0; k < 70; k++) {
      const a = R() * Math.PI * 2,
        d = Math.sqrt(R()) * 108,
        x = 128 + Math.cos(a) * d,
        y = 128 + Math.sin(a) * d * 0.85,
        s = 15 + R() * 9;
      g.save();
      g.translate(x, y);
      g.rotate(R() * Math.PI * 2);
      g.fillStyle = col(84, 124, 44, 0.35);
      g.beginPath();
      for (let i = 0; i <= 10; i++) {
        const t = (i / 10) * Math.PI * 2,
          r = s * (i % 2 ? 0.5 : 1);
        g.lineTo(Math.cos(t) * r, Math.sin(t) * r);
      }
      g.fill();
      g.restore();
    }
  });
  // 7: bush leaves: small and dense
  at(T.bushL, () => {
    leafClump(128, 128, 116, 420, [78, 110, 50], 8);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

// ---------------------------------------------------------------- geometry builder
class Geo {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
  }
  v(p, n, u, c) {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.uv.push(u[0], u[1]);
    this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

function trunk(G, h, r0, r1, tile, tint, flare = 0, bend = 0) {
  const [u0, v0] = tileUV(tile);
  const S = 7,
    rows = 6;
  const base = G.pos.length / 3;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows,
      y = -0.6 + (h + 0.6) * t,
      r = r0 + (r1 - r0) * t + flare * Math.max(0, 0.25 - t) * 4 * r0;
    const ox = bend * t * t * h * 0.06;
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * Math.PI * 2,
        n = [Math.cos(a), 0.15, Math.sin(a)];
      G.v([ox + Math.cos(a) * r, y, Math.sin(a) * r], norm(n), [u0 + (k / S) * 0.25 * 0.98, v0 + t * 0.5 * 0.98], tint);
    }
  }
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < S; k++) {
      const a = base + i * (S + 1) + k,
        b = a + 1,
        c = a + S + 1,
        d = c + 1;
      G.tri(a, c, b);
      G.tri(b, c, d);
    }
}

// one foliage card bent along a curve: pts = [[x,y,z]...] spine, side = unit vector across the card, w = half width
function card(G, spine, side, w, tile, crownC, color, flipU = false) {
  const [u0, v0] = tileUV(tile);
  const n = spine.length;
  const base = G.pos.length / 3;
  for (let i = 0; i < n; i++) {
    const p = spine[i],
      t = i / (n - 1);
    for (const s of [-1, 1]) {
      const q = add(p, side, s * w * (1 - 0.35 * t));
      // soft crown normal: away from the crown axis, biased up, so the whole crown shades as one mass
      const nn = norm([q[0] - crownC[0] * 0, (q[1] - crownC[1]) * 0.45 + 0.9, q[2] - crownC[2] * 0]);
      const out = norm([q[0], 0, q[2]]);
      const N = norm([nn[0] * 0.3 + out[0] * 0.7, nn[1], nn[2] * 0.3 + out[2] * 0.7]);
      G.v(q, N, [u0 + (flipU ? 1 - t : t) * 0.25 * 0.97 + 0.003, v0 + (s < 0 ? 0.004 : 0.496)], color(q));
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + 2 * i;
    G.tri(a, a + 2, a + 1);
    G.tri(a + 1, a + 2, a + 3);
  }
}

// ---------------------------------------------------------------- conifers
const CONIFER = {
  //        height, crown start (fraction), max radius, profile exponent, whorl spacing, branches per whorl, pitch at trunk, pitch at tip, tile, foliage rgb, bark tile, trunk radius
  fir: {
    H: 25,
    base: 0.28,
    R: 6.2,
    ex: 0.9,
    sp: 0.8,
    per: 6.5,
    p0: -0.3,
    p1: 0.5,
    tile: T.spray,
    rgb: [0.74, 0.94, 0.66],
    bark: T.barkRed,
    tr: 0.42,
    gap: 0.16,
    droop: 0.0,
  },
  cedar: {
    H: 21,
    base: 0.05,
    R: 6.4,
    ex: 0.8,
    sp: 0.75,
    per: 6.5,
    p0: -0.75,
    p1: 0.45,
    tile: T.lace,
    rgb: [0.8, 0.92, 0.58],
    bark: T.barkRed,
    tr: 0.5,
    gap: 0.08,
    droop: 1.0,
    flare: 0.7,
  },
  hemlock: {
    H: 23,
    base: 0.1,
    R: 5.4,
    ex: 0.75,
    sp: 0.75,
    per: 6.5,
    p0: -0.25,
    p1: -0.55,
    tile: T.lace,
    rgb: [0.66, 0.84, 0.6],
    bark: T.barkRed,
    tr: 0.38,
    gap: 0.08,
    droop: 0.5,
    nod: 1,
  },
  spruce: {
    H: 21,
    base: 0.04,
    R: 4.8,
    ex: 1.0,
    sp: 0.6,
    per: 7,
    p0: -0.45,
    p1: 0.4,
    tile: T.spray,
    rgb: [0.62, 0.86, 0.8],
    bark: T.barkGrey,
    tr: 0.36,
    gap: 0.1,
    droop: 0.2,
  },
  pine: {
    H: 17,
    base: 0.4,
    R: 5.2,
    ex: -1,
    sp: 0.55,
    per: 8,
    p0: 0.32,
    p1: 0.15,
    tile: T.tuft,
    rgb: [0.72, 0.9, 0.6],
    bark: T.barkRed,
    tr: 0.34,
    gap: 0.15,
    droop: 0.0,
    bend: 1,
  },
};
function conifer(name, detail) {
  const S = CONIFER[name],
    G = new Geo(),
    R = mulberry(name.length * 977 + detail * 13);
  const H = S.H,
    yb = H * S.base,
    top = H * 0.985;
  const barkTint = name === 'cedar' ? [1.05, 0.9, 0.85] : name === 'pine' ? [1.1, 0.95, 0.85] : [0.9, 0.86, 0.84];
  trunk(G, H * 0.93, S.tr, S.tr * 0.12, S.bark, barkTint, S.flare || 0, S.bend ? 1 : 0);
  const prof = (t) =>
    S.ex < 0 ? Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)), 0.6) * (1 - 0.25 * t) : Math.pow(1 - t, S.ex);
  const cC = [0, (yb + top) / 2, 0];
  const color = (q) => {
    const t = (q[1] - yb) / (top - yb),
      rr = Math.hypot(q[0], q[2]) / S.R;
    const k = (0.5 + 0.32 * Math.min(1, Math.max(0, t)) + 0.32 * Math.min(1, rr)) * (0.9 + 0.2 * R());
    return [S.rgb[0] * k, S.rgb[1] * k, S.rgb[2] * k];
  };
  const sp = S.sp * (detail ? 1.32 : 1),
    per = S.per * (detail ? 0.9 : 1),
    wMul = detail ? 1.5 : 1;
  let az = R() * 6.28;
  for (let y = yb; y < top - 0.6; y += sp * (0.85 + R() * 0.3)) {
    const t = (y - yb) / (top - yb);
    const rad = S.R * prof(t) * (0.9 + 0.2 * R());
    const n = Math.max(2, Math.round(per * (0.8 + R() * 0.4) * (0.55 + 0.45 * Math.min(1, rad / 1.5))));
    for (let b = 0; b < n; b++) {
      az += 2.39996 + (R() - 0.5) * 0.5;
      if (R() < S.gap * (1 - t * 0.5)) continue; // gaps make the crown irregular
      const L = Math.max(0.7, rad * (0.6 + 0.6 * R()) * (R() < 0.12 ? 1.25 : 1));
      const yj = y + (R() - 0.5) * sp * 1.1; // branches are not in neat tiers
      const dx = Math.cos(az),
        dz = Math.sin(az);
      const segs = detail ? 2 : 3;
      const pitch0 = S.p0 + (R() - 0.5) * 0.15,
        pitch1 = S.p1 + (R() - 0.5) * 0.2;
      const spine = [];
      const startS = name === 'pine' ? 0.25 : 0.08;
      for (let i = 0; i <= segs; i++) {
        const s = startS + ((1 - startS) * i) / segs,
          h = L * s;
        const yy = yj + L * (pitch0 * s + (pitch1 - pitch0) * s * s * 0.5);
        spine.push([dx * h, yy, dz * h]);
      }
      const sideFlat = [-dz, 0, dx];
      const roll = (R() - 0.5) * 0.6;
      const w = (name === 'pine' ? 0.8 : 0.5) * Math.min(2.6, 0.5 + L * 0.45) * wMul;
      // two cards crossed in an X along the branch, so it never shows edge-on as a thin plate
      for (const rr of detail ? [R() < 0.5 ? -0.75 : 0.75] : [-0.75, 0.75]) {
        const a = rr + roll;
        card(
          G,
          spine,
          norm([sideFlat[0] * Math.cos(a), Math.sin(a), sideFlat[2] * Math.cos(a)]),
          w,
          S.tile,
          cC,
          color,
          R() < 0.5,
        );
      } // upright card so branches never vanish edge-on
      if (S.droop > 0.5 && !detail) {
        // cedar: hanging sprays along the branch
        for (let k = 1; k < spine.length - 1; k += 1) {
          const p = spine[k];
          card(
            G,
            [p, [p[0] + dx * 0.1, p[1] - 0.5, p[2] + dz * 0.1], [p[0] + dx * 0.18, p[1] - 0.95, p[2] + dz * 0.18]],
            sideFlat,
            w * 0.6,
            T.lace,
            cC,
            color,
          );
        }
      }
    }
  }
  // a dark inner fill: crossed cards of shaded foliage round the trunk, three tiers up the crown, so the gaps between
  // branches show deep green, not sky (a dozen triangles a tree)
  const dark = (q) => color(q).map((v) => v * 0.5);
  for (let k = 0; k < 3; k++) {
    const t0 = 0.06 + k * 0.28,
      t1 = t0 + 0.34,
      y0 = yb + (top - yb) * t0,
      y1 = yb + (top - yb) * Math.min(0.92, t1);
    const w = 0.5 * S.R * prof((t0 + t1) / 2),
      a0 = R() * 3.14;
    for (const da of [0, 1.5708]) {
      const a = a0 + da;
      card(
        G,
        [
          [0, y0, 0],
          [0, y1, 0],
        ],
        [Math.cos(a), 0, Math.sin(a)],
        w,
        S.tile,
        cC,
        dark,
      );
    }
  }
  // leader: a slim spire (hemlock's nods over)
  const lean = S.nod ? 0.9 : 0.06;
  const spire = [
    [0, top - 2.6, 0],
    [0.05 * lean, top - 1.2, 0],
    [0.5 * lean, top + 0.2, 0.1 * lean],
  ];
  card(G, spire, [1, 0, 0], 0.45, S.tile, cC, color);
  card(G, spire, [0, 0, 1], 0.45, S.tile, cC, color);
  return G.build();
}

// ---------------------------------------------------------------- broadleaf trees and bushes
const BROAD = {
  maple: {
    H: 15,
    cy: 8.5,
    rx: 5.6,
    ry: 4.4,
    n: 110,
    tile: T.maple,
    rgb: [0.86, 0.98, 0.58],
    bark: T.barkGrey,
    tr: 0.36,
    limbs: 4,
    w: 1.6,
  },
  alder: {
    H: 14,
    cy: 8.8,
    rx: 3.6,
    ry: 4.6,
    n: 85,
    tile: T.leaves,
    rgb: [0.74, 0.92, 0.6],
    bark: T.barkGrey,
    tr: 0.26,
    limbs: 3,
    w: 1.35,
  },
  street: {
    H: 8,
    cy: 5.0,
    rx: 3.0,
    ry: 2.6,
    n: 60,
    tile: T.leaves,
    rgb: [0.84, 1.0, 0.6],
    bark: T.barkGrey,
    tr: 0.18,
    limbs: 3,
    w: 1.1,
  },
  bush: { H: 1.6, cy: 0.8, rx: 1.4, ry: 0.85, n: 54, tile: T.bushL, rgb: [0.8, 0.95, 0.6], bark: -1, tr: 0, limbs: 0, w: 0.62 }, // many small cards, packed through the middle: a few big ones looked like floating plates
};
function broadleaf(name, detail) {
  const S = BROAD[name],
    G = new Geo(),
    R = mulberry(name.length * 331 + detail * 7);
  if (S.bark >= 0) {
    trunk(G, S.cy, S.tr, S.tr * 0.55, S.bark, [0.95, 0.95, 0.92]);
    for (let l = 0; l < S.limbs; l++) {
      // main limbs fork into the crown
      const a = (l / S.limbs) * 6.28 + R(),
        L = S.rx * 0.75,
        base = G.pos.length / 3;
      const [u0, v0] = tileUV(S.bark);
      const p0 = [0, S.cy - 1.6, 0],
        p1 = [Math.cos(a) * L, S.cy + S.ry * 0.35, Math.sin(a) * L];
      const r0 = S.tr * 0.5;
      for (let i = 0; i <= 1; i++)
        for (let k = 0; k <= 5; k++) {
          const ang = (k / 5) * 6.28,
            c = i ? p1 : p0,
            r = i ? r0 * 0.3 : r0;
          G.v(
            [c[0] + Math.cos(ang) * r, c[1], c[2] + Math.sin(ang) * r],
            [Math.cos(ang), 0.2, Math.sin(ang)],
            [u0 + (k / 5) * 0.24, v0 + i * 0.45],
            [0.95, 0.95, 0.92],
          );
        }
      for (let k = 0; k < 5; k++) {
        const a0 = base + k,
          b0 = a0 + 1,
          c0 = a0 + 6,
          d0 = c0 + 1;
        G.tri(a0, c0, b0);
        G.tri(b0, c0, d0);
      }
    }
  }
  const cC = [0, S.cy + (name === 'bush' ? 0 : S.ry * 0.25), 0];
  const color = (q) => {
    const t = (q[1] - (cC[1] - S.ry)) / (2 * S.ry),
      rr = Math.hypot(q[0], q[2]) / S.rx;
    const k = (0.48 + 0.4 * Math.min(1, Math.max(0, t)) + 0.25 * Math.min(1, rr)) * (0.88 + 0.24 * R());
    return [S.rgb[0] * k, S.rgb[1] * k, S.rgb[2] * k];
  };
  const n = Math.round(S.n * (detail ? (name === 'bush' ? 0.6 : 0.45) : 1)),
    w = S.w * (detail ? (name === 'bush' ? 1.3 : 1.45) : 1);
  for (let i = 0; i < n; i++) {
    // points on a lumpy ellipsoid shell, biased outward so the silhouette is leafy, not a ball
    const u = R() * 2 - 1,
      a = R() * 6.28,
      s = Math.sqrt(1 - u * u),
      shell = name === 'bush' ? 0.3 + 0.7 * Math.sqrt(R()) : 0.62 + 0.38 * Math.sqrt(R());
    const lump = 1 + 0.18 * Math.sin(a * 3 + u * 4);
    const c = [
      Math.cos(a) * s * S.rx * shell * lump,
      cC[1] + u * S.ry * shell * (name === 'bush' ? 0.8 : 1),
      Math.sin(a) * s * S.rx * shell * lump,
    ];
    if (name === 'bush' && c[1] < 0.15) c[1] = 0.15 + R() * 0.3;
    const ang = R() * 6.28,
      tilt = (R() - 0.5) * 1.2;
    const d = norm([Math.cos(ang), tilt * 0.4, Math.sin(ang)]);
    const spine = [add(c, d, -w), c, add(c, d, w)];
    const side = norm([-d[2], 0.5 + R() * 0.5, d[0]]);
    card(G, spine, side, w * 0.8, S.tile, cC, color, R() < 0.5);
    if (!detail)
      card(G, spine, norm([side[1] * 0.3, -side[0] - side[2] * 0.2, side[0] * 0.3 + 0.6]), w * 0.65, S.tile, cC, color);
  }
  return G.build();
}

// ---------------------------------------------------------------- materials
const SHADER_NORMAL = THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''); // keep the soft crown normal on both faces
export function treeMaterial(atlas, opts = {}) {
  const m = new THREE.MeshLambertMaterial({
    map: atlas,
    vertexColors: true,
    alphaTest: opts.alphaTest ?? 0.5,
    side: THREE.DoubleSide,
    alphaToCoverage: !!opts.a2c,
  });
  const mat = patch(m, {
    vertMain: /* glsl */ `
      #ifdef USE_INSTANCING
      vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      float sway = sin(uTime * 1.1 + ip.x * 0.05 + ip.z * 0.07) * 0.6 + sin(uTime * 2.3 + ip.x * 0.11) * 0.3;
      float hgt = max(transformed.y, 0.0);
      transformed.x += sway * 0.0009 * hgt * hgt;
      transformed.z += sway * 0.0006 * hgt * hgt;
      float fl = sin(uTime * 3.7 + position.x * 1.7 + position.z * 1.3 + ip.x) * 0.04 * smoothstep(1.0, 3.0, length(position.xz));
      transformed.y += fl;
      #endif`,
    emissive: 'totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 1.0;',
  });
  const old = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    old(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', SHADER_NORMAL);
  };
  mat.customProgramCacheKey = () => 'tree' + (opts.tag || '');
  return mat;
}

// ---------------------------------------------------------------- impostors (pictures of the near models)
function impostorGeo(h, r, sIndex) {
  const G = new Geo();
  const u0 = sIndex / SPECIES.length,
    du = 1 / SPECIES.length;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI,
      dx = Math.cos(a) * r,
      dz = Math.sin(a) * r,
      b = G.pos.length / 3;
    const nr = norm([0, 0.6, 0]);
    // the baked picture's row 0 is its bottom (a render target is not flipped), so v runs up the card, and the card
    // spans the same height as the picture (-0.4 to h + 0.5); upside down, far woods showed as dark blocks under bare trunks
    G.v([-dx, -0.4, -dz], nr, [u0, 0], [1, 1, 1]);
    G.v([dx, -0.4, dz], nr, [u0 + du, 0], [1, 1, 1]);
    G.v([dx, h + 0.5, dz], nr, [u0 + du, 1], [1, 1, 1]);
    G.v([-dx, h + 0.5, -dz], nr, [u0, 1], [1, 1, 1]);
    G.tri(b, b + 1, b + 2);
    G.tri(b, b + 2, b + 3);
  }
  return G.build();
}

export class TreeKit {
  constructor() {
    this.atlas = drawAtlas();
    this.near = SPECIES.map((s) => (CONIFER[s] ? conifer(s, 0) : broadleaf(s, 0)));
    this.mid = SPECIES.map((s) => (CONIFER[s] ? conifer(s, 1) : broadleaf(s, 1)));
    this.dims = this.near.map((g) => {
      g.computeBoundingBox();
      const b = g.boundingBox;
      return { h: b.max.y, r: Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z) };
    });
    this.mat = treeMaterial(this.atlas, { tag: 'n' });
    this.tris = { near: this.near.map((g) => g.index.count / 3), mid: this.mid.map((g) => g.index.count / 3) };
    this.far = null;
    this.farMat = null;
  }
  setA2C(on) {
    this.mat.alphaToCoverage = on;
    this.mat.needsUpdate = true;
  }
  // renders each near model from the side into one texture strip, for the far woods
  bakeImpostors(renderer) {
    const W = 256,
      Hh = 512,
      n = SPECIES.length;
    const rt = new THREE.WebGLRenderTarget(W * n, Hh, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    const scene = new THREE.Scene();
    const mat = new THREE.MeshBasicMaterial({ map: this.atlas, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
    // each species goes in its own slot, set on the target itself in real pixels (the renderer's own viewport is in
    // screen units scaled by the pixel ratio, which stretched every picture past its slot on Low and Lite)
    const prevTarget = renderer.getRenderTarget(),
      prevClear = new THREE.Color();
    renderer.getClearColor(prevClear);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x1c2e18, 0);
    renderer.clear();
    for (let i = 0; i < n; i++) {
      const { h, r } = this.dims[i];
      const mesh = new THREE.Mesh(this.near[i], mat);
      scene.add(mesh);
      const cam = new THREE.OrthographicCamera(-r, r, h + 0.5, -0.4, -50, 50);
      cam.position.set(0, 0, 10);
      cam.lookAt(0, 0, 0);
      rt.viewport.set(i * W, 0, W, Hh);
      rt.scissor.set(i * W, 0, W, Hh);
      rt.scissorTest = true;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      scene.remove(mesh);
    }
    rt.viewport.set(0, 0, W * n, Hh);
    rt.scissor.set(0, 0, W * n, Hh);
    rt.scissorTest = false;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    mat.dispose();
    this.farTex = rt.texture;
    this.farRT = rt; // kept so a check can read how full each tree's picture is
    this.far = SPECIES.map((s, i) => impostorGeo(this.dims[i].h, this.dims[i].r, i));
    const fm = new THREE.MeshLambertMaterial({ map: rt.texture, color: 0xb0b8a2, alphaTest: 0.42, side: THREE.DoubleSide }); // darker: the picture is unlit, the card's normal points up into the sun
    this.farMat = patch(fm, { emissive: 'totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 1.0;' });
    const old = this.farMat.onBeforeCompile;
    this.farMat.onBeforeCompile = (sh) => {
      old(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', SHADER_NORMAL);
    };
    this.farMat.customProgramCacheKey = () => 'treefar';
  }
}

// species for a tree of data type 0 conifer, 1 broadleaf, 2 bush (Overture's leaf type), picked by a stable hash
export function pickSpecies(type, h) {
  if (type === 2) return 8;
  if (type === 1) return h < 0.45 ? 5 : h < 0.8 ? 6 : 7;
  return h < 0.42 ? 0 : h < 0.64 ? 1 : h < 0.82 ? 2 : h < 0.91 ? 3 : 4;
}

// instanced meshes for a chunk's trees. list = [x, z, type, scale, ...]; lod 0 near, 1 mid, 2 impostor
export function buildTreeMeshes(list, kit, lod, terrain, hashInt) {
  const b = treeBuilder(list, kit, lod, terrain, hashInt);
  b.step(Infinity);
  return b.meshes;
}
// the same, a slice at a time: step(deadline) fills trees until the deadline (a performance.now() time) and returns
// true once every species' mesh is complete; a chunk keeps showing its old trees until then
export function treeBuilder(list, kit, lod, terrain, hashInt) {
  const n = SPECIES.length,
    meshes = [],
    m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    s = new THREE.Vector3(),
    p = new THREE.Vector3(),
    c = new THREE.Color(),
    e = new THREE.Euler();
  const far = lod === 2 && kit.far;
  let groups = null,
    sp = 0,
    i = 0,
    im = null;
  return {
    meshes,
    lod,
    step(deadline) {
      if (!groups) {
        groups = Array.from({ length: n }, () => []);
        for (let k = 0; k < list.length; k += 4)
          groups[pickSpecies(list[k + 2], hashInt(Math.round(list[k] * 5), Math.round(list[k + 1] * 5)))].push(k);
      }
      for (; sp < n; sp++) {
        const g = groups[sp];
        if (!g.length) continue;
        if (!im) {
          const geo = far ? kit.far[sp] : lod === 0 ? kit.near[sp] : kit.mid[sp];
          im = new THREE.InstancedMesh(geo, far ? kit.farMat : kit.mat, g.length);
          i = 0;
        }
        for (; i < g.length; i++) {
          if ((i & 63) === 63 && performance.now() > deadline) return false;
          const k = g[i],
            x = list[k],
            z = list[k + 1],
            sc = list[k + 3];
          const h1 = hashInt(Math.round(x * 3), Math.round(z * 3)),
            h2 = hashInt(Math.round(z * 7), Math.round(x * 7)),
            h3 = hashInt(Math.round(x + z), 11);
          // random turn, slight lean (not for impostors, which must stay upright), height and width per tree
          e.set(far ? 0 : (h2 - 0.5) * 0.07, h1 * 6.283, far ? 0 : (h3 - 0.5) * 0.07);
          q.setFromEuler(e);
          const wide = 0.85 + 0.3 * h3,
            tall = 0.9 + 0.25 * h2;
          s.set(sc * wide, sc * tall, sc * wide);
          p.set(x, terrain.H(x, z) - 0.2, z);
          m4.compose(p, q, s);
          im.setMatrixAt(i, m4);
          const v = 0.86 + 0.28 * h2;
          c.setRGB(v * (0.96 + 0.08 * h1), v, v * (0.94 + 0.1 * h3));
          im.setColorAt(i, c);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        // the woods' shadows are cast by TreeShadows, from only the trees that can fall in the sun's shadow box
        im.castShadow = false;
        im.userData.treeCast = lod < 2;
        im.receiveShadow = false;
        im.computeBoundingSphere();
        meshes.push(im);
        im = null;
      }
      return true;
    },
  };
}

// Shadows of the woods. The sun's shadow map covers a square about 220 m across around the car, but each block's trees
// are one batch 512 m across, and a batch that touches the square was drawn into the shadow map whole: on High that
// was most of the triangles of every frame. Here the trees that can fall in the square (with room to spare) are
// copied into shadow-only batches, one per tree shape, seen by the sun's shadow camera and not by the player's camera,
// and refreshed when the car or the sun has moved on. Their shadows are the very same; the rest cast none, as before,
// since they lie outside the square.
export class TreeShadows {
  constructor(scene, kit, layer = 1) {
    this.scene = scene;
    this.kit = kit;
    this.layer = layer;
    this.pool = new Map();
    this.at = null;
    this.ver = -1;
    this.n = 0;
    this.m4 = new THREE.Matrix4();
    this.p = new THREE.Vector3();
  }
  // world: its blocks' trees; sun: the shadow-casting light; ver: changes whenever any block's trees are rebuilt
  update(chunks, sun, ver, reach = 110 * Math.SQRT2 + 40) {
    const c = sun.target.position,
      L = this.p.copy(sun.position).sub(c).normalize();
    const moved = !this.at || Math.hypot(c.x - this.at[0], c.z - this.at[2]) > 25 || L.dot(this.at[3]) < 0.9995;
    if (!moved && ver === this.ver) return false;
    this.at = [c.x, c.y, c.z, L.clone()];
    this.ver = ver;
    sun.shadow.camera.layers.enable(this.layer);
    const sel = new Map();
    for (const ch of chunks) {
      if (!ch.trees || !ch.trees.length || Math.hypot(ch.cx - c.x, ch.cz - c.z) > reach + 380) continue;
      for (const im of ch.trees) {
        if (!im.userData.treeCast) continue;
        const A = im.instanceMatrix.array;
        let list = null;
        for (let i = 0; i < im.count; i++) {
          const dx = A[16 * i + 12] - c.x,
            dy = A[16 * i + 13] - c.y,
            dz = A[16 * i + 14] - c.z,
            along = dx * L.x + dy * L.y + dz * L.z;
          const px = dx - along * L.x,
            py = dy - along * L.y,
            pz = dz - along * L.z; // across the sun's direction
          if (px * px + py * py + pz * pz > reach * reach) continue;
          if (!list) {
            list = sel.get(im.geometry);
            if (!list) sel.set(im.geometry, (list = { mat: im.material, A: [] }));
          }
          for (let k = 0; k < 16; k++) list.A.push(A[16 * i + k]);
        }
      }
    }
    for (const [geo, b] of this.pool)
      if (!sel.has(geo)) {
        b.count = 0;
        b.visible = false;
      }
    this.n = 0;
    for (const [geo, { mat, A }] of sel) {
      const n = A.length / 16;
      let b = this.pool.get(geo);
      if (!b || b.instanceMatrix.count < n) {
        if (b) {
          this.scene.remove(b);
          b.dispose();
        }
        b = new THREE.InstancedMesh(geo, mat, Math.ceil(n * 1.5) + 16);
        b.layers.set(this.layer);
        b.castShadow = true;
        b.receiveShadow = false;
        b.frustumCulled = false;
        b.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.pool.set(geo, b);
        this.scene.add(b);
      }
      b.instanceMatrix.array.set(A);
      b.count = n;
      b.instanceMatrix.needsUpdate = true;
      b.visible = true;
      this.n += n;
    }
    return true;
  }
}
