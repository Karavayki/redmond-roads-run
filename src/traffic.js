import * as THREE from 'three';
import { PROFILES, profileGeo } from './car.js';

// what each part of a traffic car is, for its colour and light (see carMaterial): the body takes the car's paint,
// the rest keeps its own colour, and the lamps light up at night
const PAINT = 0,
  FIXED = 1,
  HEAD = 2,
  TAIL = 3;
function carGeo() {
  const parts = [];
  const add = (g, hex, kind = FIXED) => {
    g = g.index ? g.toNonIndexed() : g;
    const n = g.attributes.position.count;
    const c = new THREE.Color(hex);
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[3 * i] = c.r;
      a[3 * i + 1] = c.g;
      a[3 * i + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
    parts.push(g);
  };
  const P = PROFILES.hatch,
    lift = 0.14,
    sx = 2.15 / 1.95; // stretch the hatch to a 4.3 m sedan
  const body = profileGeo(
    P.body.map(([z, y]) => [z * sx, y]),
    1.8,
    0.1,
    0.22,
  ).translate(0, lift, 0);
  const cab = profileGeo(
    P.cab.map(([z, y]) => [z * sx * 0.95, y]),
    1.52,
    0.08,
    0.2,
  ).translate(0, lift, 0);
  add(body, 0xffffff, PAINT);
  add(cab, 0x10161c);
  add(new THREE.BoxGeometry(1.84, 0.2, 2.6).translate(0, lift + 0.42, 0), 0x18191c); // sills
  for (const [x, z] of [
    [-0.8, -1.4],
    [0.8, -1.4],
    [-0.8, 1.4],
    [0.8, 1.4],
  ]) {
    add(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).rotateZ(Math.PI / 2).translate(x, 0.33, z), 0x0c0c0d);
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.25, 8).rotateZ(Math.PI / 2).translate(x * 1.01, 0.33, z), 0x9a9ea4);
  }
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.42, 0.12, 0.06).translate(s * LAMP_X, LAMP_Y, -LAMP_Z), 0xfff6e0, HEAD);
    add(new THREE.BoxGeometry(0.44, 0.12, 0.06).translate(s * LAMP_X, TAIL_Y, LAMP_Z), 0xb01010, TAIL);
  }
  return mergeParts(parts);
}
// where the lamps sit on the sedan (before a car's own length and height are applied)
const LAMP_X = 0.55,
  LAMP_Y = 0.8,
  TAIL_Y = 0.84,
  LAMP_Z = 2.28;
// the traffic cars' surface: the body in each car's own paint, glass, tyres, trim and lamps in their own colours, and
// headlights and tail lights that glow at night (lamp.value, 0 by day to 1 at night). The same change is made to the
// plain surface Lite draws with.
function carMaterial(mat, lamp) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = lamp;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aK;\nvarying float vK;')
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        vK = aK;
        #if defined( USE_INSTANCING_COLOR ) && defined( USE_COLOR )
        if (aK > 0.5) vColor.rgb = color.rgb;
        #endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vK;\nuniform float uLamp;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vK > 1.5 && vK < 2.5) totalEmissiveRadiance += vec3(1.0, 0.93, 0.78) * (0.3 + 2.4 * uLamp);
        else if (vK > 2.5) totalEmissiveRadiance += vec3(0.62, 0.02, 0.01) * (0.3 + 0.9 * uLamp);`,
      );
  };
  mat.customProgramCacheKey = () => 'traffic-car';
  return mat;
}
// the same car seen from far off (over 130 m): a body, a dark cabin and dark wheel blocks, about 40 triangles
function farCarGeo() {
  const parts = [],
    add = (g, hex, kind = FIXED) => {
      g = g.toNonIndexed();
      const n = g.attributes.position.count,
        c = new THREE.Color(hex),
        a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
      g.deleteAttribute('uv');
      parts.push(g);
    };
  add(new THREE.BoxGeometry(1.8, 0.62, 4.3).translate(0, 0.66, 0), 0xffffff, PAINT);
  add(new THREE.BoxGeometry(1.5, 0.5, 2.2).translate(0, 1.2, 0.15), 0x10161c);
  add(new THREE.BoxGeometry(1.86, 0.5, 3.4).translate(0, 0.33, 0), 0x0c0c0d);
  return mergeParts(parts);
}
function mergeParts(parts) {
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3),
    nor = new Float32Array(n * 3),
    col = new Float32Array(n * 3);
  const kind = new Float32Array(n);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    kind.set(g.attributes.aK.array, o);
    o += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aK', new THREE.BufferAttribute(kind, 1));
  g.computeBoundingSphere();
  return g;
}
const TL = 2.25,
  TW = 0.92,
  V75 = 75 * 0.44704; // a traffic car's half length and half width, from its drawn body
const COLS = [
  0xd8d8d8, 0x1c1c20, 0x8a9098, 0x6a1a1a, 0x1e3a6a, 0xf0f0f0, 0x405040, 0xb0a080, 0x2a2a2a, 0xc0c4c8, 0x7a3424, 0x34506e,
  0x5c6a4c, 0x9c8c6c, 0x3c4048, 0x8c2a2a, 0x4a5a6a, 0xe0dccc,
];
// body shapes: length and height against the sedan (a hatchback, the sedan, an estate, a crossover, a tall SUV)
const SHAPES = [
  [0.9, 1],
  [1, 1],
  [1.08, 1],
  [1, 1.1],
  [1.04, 1.18],
];
const AHEAD = 0.8; // share of new cars put on the road ahead of the player (on main roads and side streets alike)
const CULL = 360; // a car out of sight is taken away past this distance, making room for cars where the player sees them

export class Traffic {
  constructor(scene, roads, terrain, max) {
    this.R = roads;
    this.T = terrain;
    this.scene = scene;
    this.max = max;
    this.cars = [];
    this.wet = 0;
    this.snow = 0;
    this.spins = 0;
    this.recovered = 0;
    this.spinning = 0;
    this.clock = 0;
    this.rand = Math.random; // set from the weather; rand swapped in tests
    this.lamp = { value: 0 }; // how brightly the lamps glow: 0 by day, 1 at night (set with the sky)
    const mat = carMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15 }), this.lamp);
    mat.userData.liteForm = carMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), this.lamp);
    this.mesh = new THREE.InstancedMesh(carGeo(), mat, 160);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(160 * 3), 3);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.far = new THREE.InstancedMesh(farCarGeo(), this.mesh.material, 160);
    this.far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(160 * 3), 3);
    this.far.count = 0;
    this.far.frustumCulled = false;
    scene.add(this.far);
    this.pv = new THREE.Vector3();
    this.sv = new THREE.Vector3();
    this.farD = 130;
    const lg = new THREE.BufferGeometry();
    this.lpos = new Float32Array(160 * 4 * 3);
    this.lcol = new Float32Array(160 * 4 * 3);
    lg.setAttribute('position', new THREE.BufferAttribute(this.lpos, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(this.lcol, 3));
    const cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    const cx = cv.getContext('2d');
    const gr = cx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, '#fff');
    gr.addColorStop(0.3, 'rgba(255,255,255,0.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = gr;
    cx.fillRect(0, 0, 32, 32);
    this.lights = new THREE.Points(
      lg,
      new THREE.PointsMaterial({
        size: 1.3,
        map: new THREE.CanvasTexture(cv),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.lights.frustumCulled = false;
    scene.add(this.lights);
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.c = new THREE.Color();
    this.spawnTimer = 0;
  }
  clear() {
    this.cars.length = 0;
    this.mesh.count = 0;
    if (this.far) this.far.count = 0;
  }
  sy(x, z, hint, above = 0.6, noDecks = false) {
    const g = this.T.H(x, z),
      r = this.R.drawnY(x, z, hint, above, noDecks);
    return r !== null && r > g - 0.5 ? Math.max(r, g) : g;
  }
  // at the start of a run the screen is new, so cars may appear anywhere around the player
  // clear: no car within that many metres of (px, pz), so a run starts on an empty stretch of road
  fill(px, pz, fx, fz, clear = 0) {
    this.anyView = true;
    if (fx !== undefined)
      for (let i = 0; i < this.max && this.cars.length < this.max * 0.25; i++)
        this.spawnAhead(px, pz, fx, fz, Math.max(30, clear + 10) + Math.random() * 400);
    for (let i = 0; i < this.max * 4 && this.cars.length < this.max * 0.8; i++) this.trySpawn(px, pz, i % 4 !== 0);
    this.anyView = false;
    if (clear)
      for (let i = this.cars.length - 1; i >= 0; i--) {
        const c = this.cars[i];
        if (Math.hypot(c.x - px, c.z - pz) < clear) this.cars.splice(i, 1);
      }
  }
  // would a point be on screen? (the chase camera looks along the player's heading; about 50 degrees either side)
  inView(x, z) {
    const V = this.view;
    if (!V) return true;
    const dx = x - V.x,
      dz = z - V.z,
      d = Math.hypot(dx, dz) || 1;
    return (dx * V.fx + dz * V.fz) / d > 0.45 && d < 700;
  }
  // most cars are put near the player (60 to 230 m), never where the player can see them appear: behind, to the side,
  // or far ahead; busier roads take more of them
  trySpawn(px, pz, near = false) {
    const a = Math.random() * Math.PI * 2,
      d = near ? 60 + Math.random() * 170 : 230 + Math.random() * 230;
    const n = this.R.nearest(px + Math.cos(a) * d, pz + Math.sin(a) * d, 45, (e) => e.code <= 5 && e.len > 25);
    if (!n) return false;
    if (Math.random() > (n.e.code <= 2 ? 1 : n.e.code <= 4 ? 0.7 : 0.42)) return false;
    if (!this.anyView && this.inView(n.px, n.pz) && Math.hypot(n.px - px, n.pz - pz) < 330) return false;
    if (this.near(n.px, n.pz, 18)) return false;
    const dir = n.e.oneway || Math.random() < 0.5 ? 1 : -1;
    const sh = SHAPES[Math.floor(Math.random() * SHAPES.length)],
      car = {
        lane: Math.random(),
        len: sh[0],
        tall: sh[1],
        ei: n.ei,
        dir,
        s: dir > 0 ? n.s : n.e.len - n.s,
        v: 0,
        vt: 0,
        x: n.px,
        z: n.pz,
        y: 0,
        yaw: 0,
        color: COLS[Math.floor(Math.random() * COLS.length)],
        free: false,
        ft: 0,
        rest: 0,
        kvx: 0,
        kvz: 0,
        kw: 0,
        prevD: 999,
        near: false,
        hitCool: 0,
      };
    car.vt = Math.max(9, n.e.mph * 0.447 * (0.85 + Math.random() * 0.25));
    car.v = car.vt * 0.8;
    this.place(car, true);
    this.cars.push(car);
    return true;
  }
  // the point D metres on along the road the player is on, in the way the player faces, keeping straight on at joins
  // (the most nearly straight road of a similar size): { ei, sa (from the piece's start), fwd (1: start to end) }
  along(px, pz, fx, fz, D) {
    const R = this.R,
      n = R.nearest(px, pz, 14, (e) => e.code <= 6);
    if (!n) return null;
    let ei = n.ei,
      e = n.e,
      fwd = n.dirx * fx + n.dirz * fz >= 0 ? 1 : -1,
      sa = n.s,
      rem = D;
    for (let k = 0; k < 14; k++) {
      const left = fwd > 0 ? e.len - sa : sa;
      if (rem <= left) return { ei, e, sa: fwd > 0 ? sa + rem : sa - rem, fwd };
      rem -= left;
      const node = fwd > 0 ? e.b : e.a,
        p = e.pts,
        m = p.length;
      let dx = fwd > 0 ? p[m - 2] - p[m - 4] : p[0] - p[2],
        dz = fwd > 0 ? p[m - 1] - p[m - 3] : p[1] - p[3];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      let best = -1,
        bd = 0.7;
      for (const oi of R.adj[node]) {
        if (oi === ei) continue;
        const E = R.edges[oi];
        if (E.code > 6 || Math.abs(E.code - e.code) > 1) continue;
        const q = E.pts,
          Q = q.length,
          st = E.a === node;
        let ex = st ? q[2] - q[0] : q[Q - 4] - q[Q - 2],
          ez = st ? q[3] - q[1] : q[Q - 3] - q[Q - 1];
        const el = Math.hypot(ex, ez) || 1,
          dt = (ex * dx + ez * dz) / el;
        if (dt > bd) {
          bd = dt;
          best = oi;
        }
      }
      if (best < 0) return { ei, e, sa: fwd > 0 ? Math.max(0, e.len - 5) : Math.min(e.len, 5), fwd, short: D - rem }; // the road ends (or turns off): as far as it goes
      ei = best;
      e = R.edges[ei];
      fwd = e.a === node ? 1 : -1;
      sa = fwd > 0 ? 0 : e.len;
    }
    return null;
  }
  // a car on the player's own road, ahead: mostly coming the other way (they pass in view), some going the same way
  // (caught up with); out of sight when it appears (over 330 m on), but in view at the start of a run
  spawnAhead(px, pz, fx, fz, D) {
    for (const k of [1, 0.7, 0.45]) if (this.spawnAt(px, pz, fx, fz, D * k)) return true; // nearer where the road bends out of sight
    return false;
  }
  spawnAt(px, pz, fx, fz, D) {
    const a = this.along(px, pz, fx, fz, D);
    if (!a || (a.short !== undefined && a.short < 40)) return false;
    if (a.e.code >= 5 && Math.random() > 0.3) return false;
    /* fewer on small streets */ let e = a.e,
      ei = a.ei,
      sa = a.sa;
    let dir = e.oneway ? 1 : Math.random() < 0.65 ? -a.fwd : a.fwd;
    if (e.oneway && a.fwd < 0) return false;
    if (e.oneway && Math.random() < 0.65) {
      // a divided road: mostly on the other carriageway, coming towards the player
      const p = e.pts,
        cum = e.cum;
      let k = 0;
      while (k < cum.length - 2 && cum[k + 1] < sa) k++;
      const t = Math.min(1, (sa - cum[k]) / (cum[k + 1] - cum[k] || 1)),
        x = p[2 * k] + (p[2 * k + 2] - p[2 * k]) * t,
        z = p[2 * k + 1] + (p[2 * k + 3] - p[2 * k + 1]) * t;
      const o = this.R.nearest(x + fz * 14, z - fx * 14, 16, (E) => E !== e && E.oneway && E.code <= 6);
      /* looked for to the left of it */ if (!o || o.dirx * fx + o.dirz * fz > -0.7) return false;
      e = o.e;
      ei = o.ei;
      sa = o.s;
      dir = 1;
    }
    const sh = SHAPES[Math.floor(Math.random() * SHAPES.length)],
      car = {
        lane: Math.random(),
        len: sh[0],
        tall: sh[1],
        ei,
        dir,
        s: dir > 0 ? sa : e.len - sa,
        v: 0,
        vt: 0,
        x: 0,
        z: 0,
        y: 0,
        yaw: 0,
        color: COLS[Math.floor(Math.random() * COLS.length)],
        free: false,
        ft: 0,
        rest: 0,
        kvx: 0,
        kvz: 0,
        kw: 0,
        prevD: 999,
        near: false,
        hitCool: 0,
      };
    this.place(car, true);
    if (!this.anyView && this.inView(car.x, car.z) && Math.hypot(car.x - px, car.z - pz) < 330) return false;
    if (this.near(car.x, car.z, 18)) return false;
    car.vt = Math.max(9, e.mph * 0.447 * (0.85 + Math.random() * 0.25));
    car.v = car.vt * 0.8;
    this.place(car, true);
    this.cars.push(car);
    return true;
  }
  // which lane of its road piece a car keeps to
  slot(c, e) {
    const lane = c.lane === undefined ? 0.5 : c.lane;
    return Math.floor(lane * this.nLanes(e));
  }
  // lanes each way a car may keep to: only as many as the road is wide enough for side by side (about 3.4 m each)
  nLanes(e) {
    return e.oneway ? Math.max(1, Math.min(e.lanes, Math.floor(e.w / 3.4))) : e.mode === 1 && e.lanes >= 4 && e.w >= 13.6 ? 2 : 1;
  }
  // where roads join: a car about to go through waits while another car is still in the junction, or is about to reach it on a bigger road
  // (or on as big a road, if it came first): two cars never go into one road at the same moment
  giveWay(c, e, i, G) {
    const node = c.dir > 0 ? e.b : e.a,
      gx0 = Math.floor(c.x / 24),
      gz0 = Math.floor(c.z / 24);
    for (let gx = gx0 - 1; gx <= gx0 + 1; gx++)
      for (let gz = gz0 - 1; gz <= gz0 + 1; gz++) {
        const cell = G.get(gx * 4096 + gz);
        if (!cell) continue;
        for (const o of cell) {
          if (o === c || o.free || o.ei === c.ei) continue;
          const eo = this.R.edges[o.ei];
          if ((o.dir > 0 ? eo.a : eo.b) === node && o.s < (o.len + c.len) / 2 + 1) return true; // still in the junction, just gone through it
          if ((o.dir > 0 ? eo.b : eo.a) === node) {
            const rem = eo.len - o.s;
            if (rem < 14 && (eo.code < e.code || (eo.code === e.code && rem < 6 && this.cars.indexOf(o) > i))) return true;
          }
        }
      }
    return false;
  }
  // any car within r of (x, z)? (uses the grid of the last frame, plus cars added since)
  near(x, z, r) {
    for (const c of this.cars)
      if (Math.abs(c.x - x) < r && Math.abs(c.z - z) < r && Math.hypot(c.x - x, c.z - z) < r) return true;
    return false;
  }
  // cars by 24 m cell, rebuilt once a frame, so each car looks only at the cars around it
  grid() {
    const G = this._g || (this._g = new Map());
    for (const v of G.values()) v.length = 0;
    for (const c of this.cars) {
      const k = Math.floor(c.x / 24) * 4096 + Math.floor(c.z / 24);
      let v = G.get(k);
      if (!v) G.set(k, (v = []));
      v.push(c);
    }
    return G;
  }
  // the car's height, pitch and roll from its four wheels on the drawn surface (hint: about where it is now)
  // floor: on a bridge deck, the lowest a wheel may sit (where two decks meet at an angle a wheel can be over the gap
  // between their ends, and must not drop to the ground far below)
  sit(c, hint, floor = -Infinity, loose = false) {
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw),
      rx = Math.cos(c.yaw),
      rz = -Math.sin(c.yaw),
      h = c.h || (c.h = [0, 0, 0, 0]);
    let q = 0;
    for (const f of [1.4, -1.4])
      for (const r of [-0.8, 0.8]) {
        const x = c.x + fx * f + rx * r,
          z = c.z + fz * f + rz * r;
        let y = this.sy(x, z, hint);
        // as for the player's car: a road surface above a wheel that is not a bridge deck lifts the wheel onto it
        const up = this.R.drawnY(x, z, hint + (loose ? 1.2 : 6), 0, true, true);
        if (up !== null && up > y) y = up;
        h[q++] = Math.max(y, floor);
      }
    c.y = (h[0] + h[1] + h[2] + h[3]) / 4 + Math.abs(h[0] - h[1] - h[2] + h[3]) / 4 + 0.01;
    c.pitch = Math.asin(Math.max(-0.9, Math.min(0.9, (h[0] + h[1] - h[2] - h[3]) / (4 * 1.4))));
    c.roll = Math.asin(Math.max(-0.9, Math.min(0.9, (h[1] + h[3] - h[0] - h[2]) / (4 * 0.8 * Math.cos(c.pitch))))); // no tyre below the road, even on a twisted surface
    {
      const sp = Math.sin(c.pitch) * 1.4,
        sr = Math.sin(c.roll) * 0.8; // where the tilt is limited (a very steep step), lift the car so no tyre is below its surface
      c.y = Math.max(c.y, h[0] - sp + sr + 0.01, h[1] - sp - sr + 0.01, h[2] + sp + sr + 0.01, h[3] + sp - sr + 0.01);
    }
  }
  place(c, snap = false, far = false) {
    const e = this.R.edges[c.ei];
    const s = c.dir > 0 ? c.s : e.len - c.s;
    const p = e.pts,
      cum = e.cum;
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const L = cum[k + 1] - cum[k] || 1,
      t = Math.min(1, Math.max(0, (s - cum[k]) / L));
    let dx = p[2 * k + 2] - p[2 * k],
      dz = p[2 * k + 3] - p[2 * k + 1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (c.dir < 0) {
      dx = -dx;
      dz = -dz;
    }
    // lane centre, to the right of the centre line on two-way roads; any lane of a one-way carriageway
    const sd = this.R.sideAt(e, k, t, this._sd || (this._sd = [0, 0, 0, 0]));
    let off;
    const lane = c.lane === undefined ? 0.5 : c.lane;
    const n = this.nLanes(e);
    if (e.oneway) {
      const lw = (sd[1] + sd[3]) / n;
      off = -sd[1] + lw * (Math.floor(lane * n) + 0.5);
    } else {
      const half = c.dir > 0 ? sd[3] : sd[1];
      off = Math.min((half * (Math.floor(lane * n) + 0.5)) / n, 2.6 + (n - 1) * 3.2);
    }
    c.x = p[2 * k] + (p[2 * k + 2] - p[2 * k]) * t - dz * off;
    c.z = p[2 * k + 1] + (p[2 * k + 3] - p[2 * k + 1]) * t + dx * off;
    const ty = Math.atan2(-dx, -dz);
    let dy = ty - c.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    c.yaw = snap ? ty : c.yaw + dy * Math.min(1, 0.25 + c.v * 0.02);
    // all four tyres on the drawn surface (on a bridge, its deck; under one, the road below)
    // the deck, or the road itself (it can stand on a low embankment), never a deck high overhead; like the player's car,
    // a tyre steps at most about a metre up
    // the car's own road where it is (a deck, an embankment or a road cut), never another surface above or below
    // a car away from the player settles on its four wheels only every fourth frame (over 40 m; every eighth over 300 m) while it stays on the
    // same road piece, off bridges; in between it keeps its tilt and follows the slope it last found (at that
    // distance a few centimetres do not show)
    if (far && c.sx !== undefined && c.sei === c.ei && !(e.fl & 2) && !this.exact && ++c.sk & (far === true ? 3 : far)) {
      c.y = c.sy0 + ((c.x - c.sx) * -Math.sin(c.yaw) + (c.z - c.sz) * -Math.cos(c.yaw)) * Math.tan(c.pitch);
      return;
    }
    const base = e.fl & 2 ? this.R.edgeY(e, s) : Math.max(this.T.H(c.x, c.z), this.R.ribbonY(e, s)),
      hint = base + 0.6;
    this.sit(c, hint, e.fl & 2 ? base - 0.3 : -Infinity);
    c.sx = c.x;
    c.sz = c.z;
    c.sy0 = c.y;
    c.sei = c.ei;
    if (c.sk === undefined) c.sk = (Math.random() * 4) | 0;
  }

  // ---------------- contacts
  // Every car is an oriented box the size of its drawn body. On every physics step (1/120 s, so even a 90 mph
  // head-on moves less than the narrowest half-width between steps) each touching pair is pushed fully apart,
  // shared by mass, and gets an impulse at the contact point: an off-centre hit spins both cars, and friction
  // along the touching sides makes a scrape drag. Pushing on keeps shoving the other car and slows ours.
  box(o, x, z, yaw, hl, hw) {
    o.x = x;
    o.z = z;
    o.fx = -Math.sin(yaw);
    o.fz = -Math.cos(yaw);
    o.rx = -o.fz;
    o.rz = o.fx;
    o.hl = hl;
    o.hw = hw;
    return o;
  }
  // separating axes: null, or the least overlap, its normal (from A towards B) and the contact point
  sat(A, B, out) {
    const dx = B.x - A.x,
      dz = B.z - A.z;
    let best = Infinity,
      nx = 0,
      nz = 0,
      own = 0;
    const axes = [A.fx, A.fz, A.rx, A.rz, B.fx, B.fz, B.rx, B.rz];
    for (let k = 0; k < 4; k++) {
      const ax = axes[2 * k],
        az = axes[2 * k + 1];
      const ra = A.hl * Math.abs(A.fx * ax + A.fz * az) + A.hw * Math.abs(A.rx * ax + A.rz * az);
      const rb = B.hl * Math.abs(B.fx * ax + B.fz * az) + B.hw * Math.abs(B.rx * ax + B.rz * az);
      const dd = dx * ax + dz * az,
        ov = ra + rb - Math.abs(dd);
      if (ov <= 0) return null;
      if (ov < best - 1e-6) {
        best = ov;
        const sg = dd >= 0 ? 1 : -1;
        nx = ax * sg;
        nz = az * sg;
        own = k < 2 ? 0 : 1;
      }
    }
    // contact point: the corners of the other box that reach deepest across the face (two of them for a square hit)
    const I = own === 0 ? B : A,
      sg = own === 0 ? -1 : 1;
    let dmax = -Infinity,
      cx = 0,
      cz = 0,
      cn = 0;
    const cs = this._cs || (this._cs = new Float32Array(8));
    for (let q = 0; q < 4; q++) {
      const a = q & 1 ? 1 : -1,
        b = q & 2 ? 1 : -1;
      cs[2 * q] = I.x + I.fx * I.hl * a + I.rx * I.hw * b;
      cs[2 * q + 1] = I.z + I.fz * I.hl * a + I.rz * I.hw * b;
      const v = (cs[2 * q] * nx + cs[2 * q + 1] * nz) * sg;
      if (v > dmax) dmax = v;
    }
    for (let q = 0; q < 4; q++) {
      const v = (cs[2 * q] * nx + cs[2 * q + 1] * nz) * sg;
      if (v > dmax - 0.05) {
        cx += cs[2 * q];
        cz += cs[2 * q + 1];
        cn++;
      }
    }
    out.depth = best;
    out.nx = nx;
    out.nz = nz;
    out.px = cx / cn;
    out.pz = cz / cn;
    return out;
  }
  // A and B: { m, I, x, z, vx, vz, w } (w: turn rate, a point r from the middle moves at v + w (r.z, -r.x))
  resolve(A, B, C, e = 0.25, mu = 0.3) {
    const iA = 1 / A.m,
      iB = 1 / B.m,
      iS = iA + iB,
      nx = C.nx,
      nz = C.nz;
    A.x -= (nx * C.depth * iA) / iS;
    A.z -= (nz * C.depth * iA) / iS;
    B.x += (nx * C.depth * iB) / iS;
    B.z += (nz * C.depth * iB) / iS;
    const rax = C.px - A.x,
      raz = C.pz - A.z,
      rbx = C.px - B.x,
      rbz = C.pz - B.z;
    const rvx = B.vx + B.w * rbz - (A.vx + A.w * raz),
      rvz = B.vz - B.w * rbx - (A.vz - A.w * rax);
    const vn = rvx * nx + rvz * nz;
    if (vn >= 0) return 0;
    const kA = raz * nx - rax * nz,
      kB = rbz * nx - rbx * nz;
    const jn = (-(1 + e) * vn) / (iS + (kA * kA) / A.I + (kB * kB) / B.I);
    const tx = -nz,
      tz = nx,
      vt = rvx * tx + rvz * tz,
      tA = raz * tx - rax * tz,
      tB = rbz * tx - rbx * tz;
    let jt = -vt / (iS + (tA * tA) / A.I + (tB * tB) / B.I);
    jt = Math.max(-mu * jn, Math.min(mu * jn, jt));
    const jx = nx * jn + tx * jt,
      jz = nz * jn + tz * jt,
      kjA = raz * jx - rax * jz,
      kjB = rbz * jx - rbx * jz;
    A.vx -= jx * iA;
    A.vz -= jz * iA;
    A.w -= kjA / A.I;
    B.vx += jx * iB;
    B.vz += jz * iB;
    B.w += kjB / B.I;
    return -vn;
  }
  // a traffic car as a body; one that is still driving is knocked loose by its first contact
  body(c, o) {
    if (!c.free) {
      c.free = true;
      c.ft = 0;
      c.rest = 0;
      c.kvx = -Math.sin(c.yaw) * c.v;
      c.kvz = -Math.cos(c.yaw) * c.v;
      c.kw = 0;
    }
    o.m = 1;
    o.I = (1 * (4.5 * 4.5 + 1.84 * 1.84)) / 12;
    o.x = c.x;
    o.z = c.z;
    o.vx = c.kvx;
    o.vz = c.kvz;
    o.w = c.kw;
    return o;
  }
  unbody(c, o) {
    c.x = o.x;
    c.z = o.z;
    c.kvx = o.vx;
    c.kvz = o.vz;
    c.kw = o.w;
  }
  // the depth by which the player's car and traffic car c overlap (0 when apart)
  overlap(c, player) {
    const S = player.spec;
    const C = this.sat(
      this.box(this._bA || (this._bA = {}), player.x, player.z, player.yaw, S.len / 2, S.wid / 2),
      this.box(this._bB || (this._bB = {}), c.x, c.z, c.yaw, TL, TW),
      {},
    );
    return C ? C.depth : 0;
  }
  step(dt, player) {
    const S = player.spec,
      cars = this.cars,
      C = this._C || (this._C = {});
    const A = this._bA || (this._bA = {}),
      B = this._bB || (this._bB = {}),
      PA = this._pA || (this._pA = {}),
      PB = this._pB || (this._pB = {});
    // driving cars move on between frames (their road position is worked out once a frame); knocked cars roll, slide and stop
    for (const c of cars) {
      if (!c.free) {
        const fx = -Math.sin(c.yaw),
          fz = -Math.cos(c.yaw);
        c.x += fx * c.v * dt;
        c.z += fz * c.v * dt;
        continue;
      }
      const fx = -Math.sin(c.yaw),
        fz = -Math.cos(c.yaw);
      let vf = c.kvx * fx + c.kvz * fz,
        vl = c.kvx * fz - c.kvz * fx;
      const muW = 1 - 0.4 * this.wet - 0.25 * this.snow;
      const mk = Math.pow(muW, 0.9);
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), (c.spun ? 9 : 4.5) * mk * dt); // the driver brakes (hard, once it has spun)
      vl -= Math.sign(vl) * Math.min(Math.abs(vl), (c.spun ? 12 : 8) * mk * dt); // tyres sliding sideways (less on a slippery road)
      c.kvx = fx * vf + fz * vl;
      c.kvz = fz * vf - fx * vl;
      if (c.spun) {
        const sp = Math.hypot(c.kvx, c.kvz);
        c.kw = Math.sign(c.kw) * Math.min(Math.abs(c.kw), sp * 0.16);
      } // a spinning car keeps turning while it slides
      else {
        c.kw -= Math.sign(c.kw) * Math.min(Math.abs(c.kw), 3 * dt);
        c.kw *= Math.exp(-dt * 1.5);
      }
      {
        const sp = Math.hypot(c.kvx, c.kvz);
        if (sp > V75) {
          c.kvx *= V75 / sp;
          c.kvz *= V75 / sp;
        }
      } // no car goes past 75 mph, even knocked
      c.x += c.kvx * dt;
      c.z += c.kvz * dt;
      c.yaw += c.kw * dt;
      // knocked cars bounce off buildings and never end up inside one
      if (this.B && (c.kvx || c.kvz))
        for (const off of [1.35, -1.35]) {
          const hit = this.B.collide(c.x + fx * off, c.z + fz * off, 0.95, c.y);
          if (!hit) continue;
          c.x += hit.nx * hit.depth;
          c.z += hit.nz * hit.depth;
          const vn = c.kvx * hit.nx + c.kvz * hit.nz;
          if (vn < 0) {
            c.kvx -= 1.2 * vn * hit.nx;
            c.kvz -= 1.2 * vn * hit.nz;
            c.kvx *= 0.8;
            c.kvz *= 0.8;
            c.kw += off * vn * 0.12 * Math.sign(fx * hit.nz - fz * hit.nx);
          }
        } // a sliding car is set down on every step (a few cars at most), so it never slides into a slope or off a bridge's end
      if (Math.abs(c.kvx) + Math.abs(c.kvz) > 0.5) this.sit(c, c.y + 1.0, -Infinity, true);
    }
    // the player's car against each traffic car near it
    PA.m = S.mass;
    PA.I = (S.mass * (S.len * S.len + S.wid * S.wid)) / 12;
    let pushed = false;
    for (const c of cars) {
      if (Math.abs(c.x - player.x) > 7 || Math.abs(c.z - player.z) > 7 || Math.abs(c.y - player.y) > 2.2) continue;
      for (let it = 0; it < 2; it++) {
        if (!this.sat(this.box(A, player.x, player.z, player.yaw, S.len / 2, S.wid / 2), this.box(B, c.x, c.z, c.yaw, TL, TW), C))
          break;
        PA.x = player.x;
        PA.z = player.z;
        PA.vx = player.vx;
        PA.vz = player.vz;
        PA.w = player.w;
        this.body(c, PB);
        const sp = this.resolve(PA, PB, C);
        player.x = PA.x;
        player.z = PA.z;
        player.vx = PA.vx;
        player.vz = PA.vz;
        player.w = PA.w;
        this.unbody(c, PB);
        pushed = true;
        if (sp > 1.5 && c.hitCool <= 0) {
          c.hitCool = 0.6;
          player.events.push({ type: 'hitcar', speed: sp });
        } // the cooldown only spaces out sound, damage and score
      }
    }
    // a push moves our car sideways: it settles onto the surface where it now stands, so no part of it is left in a kerb
    // or a bank until the next step
    if (pushed && player.grounded && player.wheels) player.y = player.wheels(player.y + 0.6);
    // knocked cars against every other car near them (driving cars never touch each other: they keep to their lanes)
    const fr = this._fr || (this._fr = []);
    fr.length = 0;
    for (let i = 0; i < cars.length; i++) if (cars[i].free) fr.push(i);
    for (const i of fr) {
      const a = cars[i];
      for (let j = 0; j < cars.length; j++) {
        const b = cars[j];
        if (j === i || (b.free && j < i)) continue;
        if (Math.abs(a.x - b.x) > 5.5 || Math.abs(a.z - b.z) > 5.5 || Math.abs(a.y - b.y) > 2.2) continue;
        if (!this.sat(this.box(A, a.x, a.z, a.yaw, TL, TW), this.box(B, b.x, b.z, b.yaw, TL, TW), C)) continue;
        this.body(a, PA);
        this.body(b, PB);
        this.resolve(PA, PB, C);
        this.unbody(a, PA);
        this.unbody(b, PB);
      }
    }
  }
  // a knocked car at rest drives off again if it stopped in a lane facing the way that lane goes
  rejoin(c) {
    const n = this.R.nearest(c.x, c.z, 5, (e) => e.code <= 5 && e.len > 25);
    if (!n) return false;
    for (const dir of [1, -1]) {
      if (dir < 0 && n.e.oneway) continue;
      const t = Object.assign({}, c, { ei: n.ei, dir, s: dir > 0 ? n.s : n.e.len - n.s, h: [0, 0, 0, 0] });
      this.place(t, true);
      let dy = t.yaw - c.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (Math.hypot(t.x - c.x, t.z - c.z) < 1.0 && Math.abs(dy) < 0.45) {
        c.ei = n.ei;
        c.dir = dir;
        c.s = t.s;
        c.free = false;
        c.sx = undefined;
        c.v = 0;
        c.kvx = c.kvz = c.kw = 0;
        c.rest = 0;
        c.vt = Math.max(9, n.e.mph * 0.447 * 0.9);
        return true;
      }
    }
    return false;
  }
  // how slippery the road is (0 dry, about 0.3 fully wet, about 0.6 in wet snow), from wet and snow set by the weather
  slick() {
    const mu = 1 - 0.4 * this.wet - 0.25 * this.snow;
    return Math.max(0, 0.85 - mu) / 0.85;
  }
  // a driving car spins: it carries on as a loose body, turning, its tyres barely holding sideways, until it stops
  spinOut(c) {
    const dir = this.rand() < 0.5 ? -1 : 1;
    c.free = true;
    c.ft = 0;
    c.rest = 0;
    c.spun = true;
    c.spunAt = this.clock;
    this.spins++;
    c.kvx = -Math.sin(c.yaw) * c.v;
    c.kvz = -Math.cos(c.yaw) * c.v;
    c.kw = dir * (1.6 + 0.8 * this.rand());
  }
  // a car that stopped facing the wrong way (after a spin, or knocked and left there): the driver turns it back into
  // its lane over about two seconds, then drives off
  startRecover(c) {
    const n = this.R.nearest(c.x, c.z, 40, (e) => e.code <= 5 && e.len > 25);
    if (!n) {
      c.rest = 0;
      return;
    }
    let best = null;
    for (const dir of [1, -1]) {
      if (dir < 0 && n.e.oneway) continue;
      const t = Object.assign({}, c, { ei: n.ei, dir, s: dir > 0 ? n.s : n.e.len - n.s, h: [0, 0, 0, 0] });
      this.place(t, true);
      let dy = t.yaw - c.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (!best || Math.abs(dy) < Math.abs(best.dy)) best = { t, dy, dir };
    }
    if (!best) {
      c.rest = 0;
      return;
    }
    c.recover = {
      t: 0,
      x0: c.x,
      z0: c.z,
      y0: c.yaw,
      dy: best.dy,
      tx: best.t.x,
      tz: best.t.z,
      ei: n.ei,
      dir: best.dir,
      s: best.t.s,
      len: 1.2 + (1.2 * Math.abs(best.dy)) / Math.PI,
    };
  }
  recoverStep(c, dt) {
    const R = c.recover;
    R.t += dt;
    const k = Math.min(1, R.t / R.len),
      e = k * k * (3 - 2 * k);
    c.x = R.x0 + (R.tx - R.x0) * e;
    c.z = R.z0 + (R.tz - R.z0) * e;
    c.yaw = R.y0 + R.dy * e;
    c.kvx = c.kvz = c.kw = 0;
    if (k >= 1) {
      c.ei = R.ei;
      c.dir = R.dir;
      c.s = R.s;
      c.free = false;
      c.recover = null;
      c.spun = false;
      c.sx = undefined;
      c.v = 0;
      c.rest = 0;
      c.vt = Math.max(9, this.R.edges[R.ei].mph * 0.447 * 0.9);
      this.recovered++;
    }
  }
  update(dt, player, events) {
    const px = player.x,
      pz = player.z;
    this.clock = (this.clock || 0) + dt;
    this.spinning = 0;
    for (const c of this.cars) if (c.free && c.spun) this.spinning++;
    this.spawnTimer -= dt;
    const pfx = -Math.sin(player.yaw),
      pfz = -Math.cos(player.yaw);
    const V = this.view || (this.view = {});
    V.x = px - pfx * 8;
    V.z = pz - pfz * 8;
    V.fx = pfx;
    V.fz = pfz; // the camera sits a little behind the car
    if (this.cars.length < this.max && this.spawnTimer <= 0) {
      for (let t = 0; t < 4 && this.cars.length < this.max; t++) {
        if (Math.random() < AHEAD) this.spawnAhead(px, pz, pfx, pfz, 335 + Math.random() * 130);
        else this.trySpawn(px, pz, Math.random() < 0.8);
      }
      this.spawnTimer = 0.1;
    } // some on the player's own road ahead, where they are seen
    const G = this.grid();
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const dP = Math.hypot(c.x - px, c.z - pz);
      // a knocked car that has come to rest goes only where nobody sees it go: far away, or behind the player
      const hidden = dP > 260 || (dP > 90 && (c.x - px) * pfx + (c.z - pz) * pfz < 0);
      // cars drift away from the player and are taken away once out of sight, so the traffic stays around the player
      if (dP > 750 || (dP > CULL && !this.inView(c.x, c.z)) || (c.free && hidden && (c.rest > 1.5 || dP > 260))) {
        this.cars.splice(i, 1);
        continue;
      }
      c.hitCool -= dt;
      if (c.free) {
        // knocked loose: the contact steps move it; here it comes to rest on its four wheels and, if it stopped
        // in its lane facing the right way, drives off again
        c.ft += dt;
        if (Math.hypot(c.kvx, c.kvz) < 0.3 && Math.abs(c.kw) < 0.15) c.rest += dt;
        else c.rest = 0;
        this.sit(c, c.y + 1.0, -Infinity, true); // a loose car steps at most about a metre up, like the player's car
        if (c.recover) {
          this.recoverStep(c, dt);
          this.sit(c, c.y + 1.0, -Infinity, true);
        } // set down again where the turn moved it
        else if (c.rest > 1.5 && !this.rejoin(c) && (c.spun || c.rest > 6)) this.startRecover(c); // facing the wrong way: turn back into the lane
      } else {
        // slow down behind the player or another car; on a slippery road drivers go a little slower, keep longer gaps
        // and start braking further back, and the brakes stop them less hard
        const sl = this.slick(),
          muW = 1 - 0.4 * this.wet - 0.25 * this.snow;
        let vt = c.vt * (1 - 0.12 * this.wet - 0.15 * this.snow);
        const e = this.R.edges[c.ei];
        const fx = -Math.sin(c.yaw),
          fz = -Math.cos(c.yaw),
          gap = 6 + 6 * sl,
          look = 1 + 0.9 * sl;
        const ax = px - c.x,
          az = pz - c.z,
          ahead = ax * fx + az * fz,
          side = Math.abs(ax * fz - az * fx);
        {
          const bk = 8 * Math.pow(muW, 0.9),
            lk = Math.max(22 * look, (c.v * c.v) / (2 * bk) + gap + 6); // the player ahead: seen from as far as this car needs to stop
          if (ahead > 0 && ahead < lk && side < 2.6)
            vt = Math.min(
              vt,
              Math.max(0, Math.min((ahead - gap) * 0.8, Math.sqrt(Math.max(0, 2 * bk * 0.8 * (ahead - gap)))) * muW),
            );
        }
        // the car ahead: looked for at least as far as this car needs to stop from its speed (with many cars about, a
        // fixed 16 m let a fast car run into a slow one); two cars that have come to stand in one place: the later yields
        {
          const brk0 = 8 * Math.pow(muW, 0.9),
            lookD = Math.max(16 * look, (c.v * c.v) / (2 * brk0) + gap + 4),
            mid = Math.min(lookD * 0.5, 30);
          const cx = Math.floor((c.x + fx * mid) / 24),
            cz = Math.floor((c.z + fz * mid) / 24);
          for (let gx = cx - 1; gx <= cx + 1; gx++)
            for (let gz = cz - 1; gz <= cz + 1; gz++) {
              const cell = G.get(gx * 4096 + gz);
              if (!cell) continue;
              for (const o of cell) {
                if (o === c) continue;
                const bx = o.x - c.x,
                  bz = o.z - c.z;
                let ah = bx * fx + bz * fz,
                  sd = Math.abs(bx * fz - bz * fx);
                // on the same road piece, the same way, in the same lane: the distance along the road (on a bend the car ahead
                // is off to the side of this car's heading, and was missed)
                if (o.ei === c.ei && o.dir === c.dir && !o.free && this.slot(o, e) === this.slot(c, e)) {
                  ah = o.s - c.s;
                  sd = 0;
                } else if (!o.free && fx * -Math.sin(o.yaw) + fz * -Math.cos(o.yaw) < 0.3)
                  continue; // a car across its way (at a junction: the give-way there decides)
                else if (!o.free && sd < 2.2 && Math.abs(ah) < (c.len + o.len) / 2 + 0.5 && this.cars.indexOf(o) < i) {
                  vt = 0;
                  continue;
                } // alongside on another road piece drawn on top of this one (a ramp by a freeway): the later one holds back
                if (sd >= 2.2) continue;
                if (ah > 0 && ah < lookD)
                  vt = Math.min(
                    vt,
                    Math.max(0, Math.min((ah - gap) * 0.9, Math.sqrt(Math.max(0, 2 * brk0 * 0.8 * (ah - gap)))) * muW),
                  );
                else if (ah > -1.5 && ah <= 0 && Math.abs(ah) < 1.5 && this.cars.indexOf(o) < i) vt = 0;
              }
            }
          // a join it must give way at: slow down to stop at it, so the cars behind can follow it down
          const rem = e.len - Math.min(c.len / 2 + 1.5, e.len * 0.3) - c.s;
          if (rem < lookD && this.giveWay(c, e, i, G))
            vt = Math.min(vt, Math.sqrt(Math.max(0, 2 * brk0 * 0.8 * (rem - 0.3))) * muW);
        }
        const want = vt - c.v,
          brk = 8 * Math.pow(muW, 0.9);
        c.v += Math.max(-brk, Math.min(3 * muW, want)) * dt;
        // braking as hard as the tyres allow on a slippery road can lock the rear and spin the car round
        if (sl > 0 && want < -brk * 0.9 && c.v > 9 && this.spinning < 2 && !(c.spunAt > this.clock - 20)) {
          const hazard = 1.6 * sl * sl * Math.min(2.5, (c.v / 20) ** 2);
          if (this.rand() < hazard * dt) {
            this.spinOut(c);
            continue;
          }
        }
        c.s += c.v * dt;
        const stopAt = e.len - Math.min(c.len / 2 + 1.5, e.len * 0.3); // where it waits at a join: its nose short of the junction
        if (c.s > stopAt && this.giveWay(c, e, i, G)) {
          c.s = Math.min(c.s, Math.max(stopAt, c.s - c.v * dt));
          c.v = Math.min(c.v, 2);
        } // waits at the join (the cars behind keep their distance from it)
        else if (c.s > e.len) {
          const node = c.dir > 0 ? e.b : e.a;
          const opts = this.R.adj[node].filter(
            (ei) => ei !== c.ei && this.R.edges[ei].code <= 6 && this.R.allowed(this.R.edges[ei], node),
          );
          if (!opts.length) {
            if (e.oneway) {
              this.cars.splice(i, 1);
              continue;
            }
            c.dir = -c.dir;
            c.s = 0;
          } else {
            const pick = opts.filter((ei) => Math.abs(this.R.edges[ei].code - e.code) <= 1);
            const pool = pick.length && Math.random() < 0.75 ? pick : opts;
            const ne = pool[Math.floor(Math.random() * pool.length)],
              E = this.R.edges[ne],
              ndir = E.a === node ? 1 : -1;
            c.s -= e.len;
            c.ei = ne;
            c.dir = ndir;
            c.vt = Math.max(9, E.mph * 0.447 * (0.85 + Math.random() * 0.25));
            if (c.s > E.len) c.s = 0;
          }
        }
        this.place(c, false, dP > 600 ? 7 : dP > 300 ? 3 : 0); // set on the ground every frame within 300 m (on the road surface to the centimetre)
      }
      // near misses (contacts are handled on every physics step, in step())
      const dx = c.x - px,
        dz = c.z - pz,
        d = Math.hypot(dx, dz);
      if (Math.abs(c.y - player.y) < 2.5 && !c.free) {
        const relSp = Math.hypot(player.vx + Math.sin(c.yaw) * c.v, player.vz + Math.cos(c.yaw) * c.v);
        if (d > 4.6) c.nearScored = false; // clear of the car again: the next pass can score
        if (d < 4.6 && relSp > 13 && !c.nearScored) c.near = true;
        if (c.near && d > c.prevD && d > 2.6) {
          c.near = false;
          if (c.prevD < 4.6) {
            c.nearScored = true;
            events.push({ type: 'near', d: c.prevD, speed: relSp });
          }
        } // one pass, one near miss
      }
      c.prevD = d;
    }
    // never closer than bumper to bumper (and a metre) on the same road piece, way and lane: whatever else happens, two
    // driving cars on one road never overlap (in order along the road, front first; one that came in on top of another
    // at the start of a piece moves the one ahead on)
    {
      const groups = this._grp || (this._grp = new Map());
      for (const v of groups.values()) v.length = 0;
      for (const c of this.cars) {
        if (c.free) continue;
        const e = this.R.edges[c.ei],
          k = (c.ei * 2 + (c.dir > 0 ? 1 : 0)) * 8 + this.slot(c, e);
        let v = groups.get(k);
        if (!v) groups.set(k, (v = []));
        v.push(c);
      }
      for (const v of groups.values()) {
        if (v.length < 2) continue;
        v.sort((a, b) => b.s - a.s);
        for (let j = 1; j < v.length; j++) {
          const lead = v[j - 1],
            c = v[j],
            m = (c.len + lead.len) / 2 + 1;
          if (lead.s - c.s >= m) continue;
          if (lead.s - m >= 0) {
            c.s = lead.s - m;
            c.v = Math.min(c.v, lead.v);
          } else {
            lead.s = c.s + m;
            this.place(lead, false, 0);
          }
          this.place(c, false, 0);
        }
      }
    }
    this.draw(px, pz);
  }
  // near cars in full, far ones (over farD m) as simple blocks: two instanced draws, and the lamp glows
  draw(px, pz) {
    const n = this.cars.length;
    let nn = 0,
      nf = 0;
    for (let i = 0; i < n; i++) {
      const c = this.cars[i];
      this.e.set(c.pitch || 0, c.yaw, (c.roll || 0) + (c.free && c.ft < 0.5 ? Math.sin(c.ft * 40) * 0.08 * (0.5 - c.ft) : 0));
      this.q.setFromEuler(this.e);
      this.m4.compose(this.pv.set(c.x, c.y, c.z), this.q, this.sv.set(1, c.tall, c.len || 1));
      this.c.setHex(c.color);
      if (Math.abs(c.x - px) + Math.abs(c.z - pz) > this.farD * 1.3) {
        this.far.setMatrixAt(nf, this.m4);
        this.far.setColorAt(nf, this.c);
        nf++;
      } else {
        this.mesh.setMatrixAt(nn, this.m4);
        this.mesh.setColorAt(nn, this.c);
        nn++;
      }
      const fx = -Math.sin(c.yaw),
        fz = -Math.cos(c.yaw),
        rx = Math.cos(c.yaw),
        rz = -Math.sin(c.yaw);
      // each glow a little in front of its lamp, at the lamp's own height on this car's body, so the body never hides it
      const len = c.len || 1,
        tall = c.tall || 1;
      for (let k = 0; k < 4; k++) {
        const front = k < 2,
          s = (k % 2 ? 1 : -1) * LAMP_X,
          f = (LAMP_Z * len + 0.15) * (front ? 1 : -1);
        const j = (i * 4 + k) * 3;
        this.lpos[j] = c.x + fx * f + rx * s;
        this.lpos[j + 1] = c.y + (front ? LAMP_Y : TAIL_Y) * tall;
        this.lpos[j + 2] = c.z + fz * f + rz * s;
        if (front) {
          this.lcol[j] = 1;
          this.lcol[j + 1] = 0.95;
          this.lcol[j + 2] = 0.8;
        } else {
          this.lcol[j] = 0.75;
          this.lcol[j + 1] = 0.03;
          this.lcol[j + 2] = 0.02;
        }
      }
    }
    for (let j = n * 12; j < this.lpos.length; j++) this.lpos[j] = 0;
    for (let j = n * 4; j < 640; j++) this.lpos[j * 3 + 1] = -999;
    this.mesh.count = nn;
    this.far.count = nf;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.far.instanceMatrix.needsUpdate = true;
    if (this.far.instanceColor) this.far.instanceColor.needsUpdate = true;
    this.lights.geometry.attributes.position.needsUpdate = true;
    this.lights.geometry.attributes.color.needsUpdate = true;
  }
}
