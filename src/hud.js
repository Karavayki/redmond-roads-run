import { store } from './store.js';
const $ = (s) => document.querySelector(s);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

// street names the way maps print them, so they fit on a small map: Northeast 85th Street becomes NE 85th St
const ABBR = [
  ['Northeast', 'NE'],
  ['Northwest', 'NW'],
  ['Southeast', 'SE'],
  ['Southwest', 'SW'],
  ['North', 'N'],
  ['South', 'S'],
  ['East', 'E'],
  ['West', 'W'],
  ['Avenue', 'Ave'],
  ['Street', 'St'],
  ['Place', 'Pl'],
  ['Parkway', 'Pkwy'],
  ['Road', 'Rd'],
  ['Boulevard', 'Blvd'],
  ['Drive', 'Dr'],
  ['Court', 'Ct'],
  ['Lane', 'Ln'],
  ['Way', 'Way'],
  ['Highway', 'Hwy'],
];
export const shortName = (n) => {
  let w = n.split(' ');
  if (w.length < 2) return n;
  w = w.map((x) => {
    const a = ABBR.find((p) => p[0] === x);
    return a ? a[1] : x;
  });
  return w.join(' ');
};

export class Hud {
  constructor() {
    this.el = {
      score: $('#score'),
      mult: $('#mult'),
      timer: $('#timer'),
      order: $('#order'),
      speed: $('#speed'),
      unit: $('#unit'),
      nitro: $('#nitrow i'),
      street: $('#street'),
      hood: $('#hood'),
      toasts: $('#toasts'),
      pops: $('#pops'),
      arrow: $('#arrow'),
      dist: $('#dist'),
      map: $('#minimap'),
      hud: $('#hud'),
      cond: $('#cond'),
    };
    this.mctx = this.el.map.getContext('2d');
    this.shakeAmt = 0;
    this.units = store.get('rrr.units', 'mph');
  }
  // the map is drawn once at load into three pictures, 5 m to a pixel, north up: the ground (land cover, water,
  // roads) and the buildings twice (their walls and their roofs), so a tilted view can lift the buildings up
  // the corner map's pictures, drawn once from the map data; between() is awaited between the parts (the page draws a
  // frame there), so drawing them never holds the page up. The map stays blank until they are done.
  async prerenderMap(world, landImg, between = async () => {}) {
    const [x0, z0, x1, z1] = world.ext;
    const S = 5;
    const W = Math.ceil((x1 - x0) / S),
      H = Math.ceil((z1 - z0) / S);
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      return [c, c.getContext('2d')];
    };
    const [c, x] = mk();
    x.fillStyle = '#1b2620';
    x.fillRect(0, 0, W, H);
    // parks, playing fields and woods from the land cover picture (the same one the ground is painted from)
    if (landImg && landImg.width)
      try {
        const lw = Math.ceil(W / 2),
          lh = Math.ceil(H / 2),
          lc = document.createElement('canvas');
        lc.width = lw;
        lc.height = lh;
        const lx = lc.getContext('2d');
        lx.imageSmoothingEnabled = false;
        lx.drawImage(landImg, 0, 0, lw, lh);
        const id = lx.getImageData(0, 0, lw, lh),
          d = id.data;
        const key = (r, g, b) => (r << 16) | (g << 8) | b;
        const park = new Set(
          [
            [104, 160, 72],
            [114, 166, 80],
            [92, 164, 76],
            [98, 172, 78],
            [112, 196, 92],
            [110, 150, 90],
            [110, 158, 84],
            [150, 166, 84],
            [184, 150, 112],
          ].map((v) => key(...v)),
        );
        const wood = new Set(
          [
            [58, 98, 52],
            [102, 124, 64],
            [88, 124, 92],
          ].map((v) => key(...v)),
        );
        for (let k = 0; k < d.length; k += 4) {
          const q = key(d[k], d[k + 1], d[k + 2]);
          if (park.has(q)) {
            d[k] = 0x2a;
            d[k + 1] = 0x4a;
            d[k + 2] = 0x30;
            d[k + 3] = 255;
          } else if (wood.has(q)) {
            d[k] = 0x22;
            d[k + 1] = 0x3c;
            d[k + 2] = 0x28;
            d[k + 3] = 255;
          } else d[k + 3] = 0;
        }
        lx.putImageData(id, 0, 0);
        x.imageSmoothingEnabled = true;
        x.drawImage(lc, 0, 0, W, H);
        this._park = lc;
      } catch (e) {
        /* a picture the browser will not read back: the map simply has no parks */
      }
    await between();
    x.fillStyle = '#2c5a78';
    for (const w of world.D.water) {
      if (w.kind === 1) continue; // pools are too small to show; lakes (2) and rivers (0) are drawn
      x.beginPath();
      for (let k = 0; k < w.ext.length; k += 2) {
        const px = (w.ext[k] - x0) / S,
          pz = (w.ext[k + 1] - z0) / S;
        k ? x.lineTo(px, pz) : x.moveTo(px, pz);
      }
      x.closePath();
      x.fill();
    }
    await between();
    this.mapRoads(x, world.R.edges, x0, z0, S);
    const [wc, wx] = mk(),
      [rc, rx] = mk();
    for (let i = 0; i < world.B.list.length; i += 4000) {
      await between();
      this.mapBuildings(wx, rx, world.B.list.slice(i, i + 4000), x0, z0, S);
    }
    await between();
    // sharper tiles for the close view, drawn a piece at a time as they come into view; what each tile holds is
    // sorted out here, once
    const TM = 409.6,
      tiles = new Map(),
      put = (k, kind, item) => {
        let t = tiles.get(k);
        if (!t) tiles.set(k, (t = { roads: [], bld: [], water: [] }));
        t[kind].push(item);
      };
    const spread = (kind, item, ax, az, bx, bz) => {
      for (let tz = Math.floor((az - z0) / TM); tz <= Math.floor((bz - z0) / TM); tz++)
        for (let tx = Math.floor((ax - x0) / TM); tx <= Math.floor((bx - x0) / TM); tx++) put(tz * 1000 + tx, kind, item);
    };
    const bbox = (p, pad) => {
      let ax = Infinity,
        az = Infinity,
        bx = -Infinity,
        bz = -Infinity;
      for (let k = 0; k < p.length; k += 2) {
        ax = Math.min(ax, p[k]);
        bx = Math.max(bx, p[k]);
        az = Math.min(az, p[k + 1]);
        bz = Math.max(bz, p[k + 1]);
      }
      return [ax - pad, az - pad, bx + pad, bz + pad];
    };
    for (const e of world.R.edges) spread('roads', e, ...bbox(e.pts, e.w));
    for (const b of world.B.list) if (b.area >= 25) spread('bld', b, ...bbox(b.rings[0], 0));
    for (const w of world.D.water) if (w.kind !== 1) spread('water', w, ...bbox(w.ext, 0));
    await between();
    // the whole city: a coarser picture with only the main roads, so it reads at a glance instead of a grain of dots
    const CS = 20,
      cc = document.createElement('canvas');
    cc.width = Math.ceil((x1 - x0) / CS);
    cc.height = Math.ceil((z1 - z0) / CS);
    {
      const q = cc.getContext('2d');
      q.fillStyle = '#1b2620';
      q.fillRect(0, 0, cc.width, cc.height);
      if (this._park) {
        q.imageSmoothingEnabled = true;
        q.drawImage(this._park, 0, 0, cc.width, cc.height);
      }
      q.fillStyle = '#2c5a78';
      for (const w of world.D.water) {
        if (w.kind === 1) continue;
        q.beginPath();
        for (let k = 0; k < w.ext.length; k += 2) {
          const px = (w.ext[k] - x0) / CS,
            pz = (w.ext[k + 1] - z0) / CS;
          k ? q.lineTo(px, pz) : q.moveTo(px, pz);
        }
        q.closePath();
        q.fill();
      }
      const cols = ['#f0dc9c', '#f0dc9c', '#d8d2bc', '#bcb7a6', '#9a978d'];
      q.lineCap = 'round';
      q.lineJoin = 'round';
      for (let pass = 3; pass >= 0; pass--) {
        q.strokeStyle = cols[pass];
        q.lineWidth = pass <= 1 ? 4 : pass === 2 ? 2.6 : 1.6;
        for (const e of world.R.edges) {
          if (e.code !== pass) continue;
          q.beginPath();
          const p = e.pts;
          for (let k = 0; k < p.length; k += 2) {
            const px = (p[k] - x0) / CS,
              pz = (p[k + 1] - z0) / CS;
            k ? q.lineTo(px, pz) : q.moveTo(px, pz);
          }
          q.stroke();
        }
      }
    }
    this.map = { c, walls: wc, roofs: rc, x0, z0, S, TM, tiles, cache: new Map(), park: this._park, city: cc, CS };
    this.mapZoom = Math.min(2, store.get('rrr.mapzoom', 0) | 0);
    this._mapN = 0;
    this.world = world;
    this.el.map.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.toggleMapZoom();
    });
  }
  // roads, minor first so the big ones sit on top; motorways a pale gold, distinct from the bright route line
  mapRoads(x, edges, x0, z0, S) {
    const cols = ['#e9d8a0', '#e9d8a0', '#e3dcc4', '#dcd6c4', '#cfcabb', '#b2b0a8', '#a2a09a', '#787874', '#686864'];
    x.lineCap = 'round';
    x.lineJoin = 'round';
    for (let pass = 8; pass >= 0; pass--) {
      x.strokeStyle = cols[pass];
      // one path per line width, stroked once, instead of a stroke for every road (much quicker to draw)
      const byW = new Map();
      for (const e of edges) {
        if (e.code !== pass) continue;
        const lw = Math.max(1, Math.round((e.w / S) * (pass <= 2 ? 1.25 : 1.05) * 2) / 2);
        let path = byW.get(lw);
        if (!path) byW.set(lw, (path = new Path2D()));
        const p = e.pts;
        for (let k = 0; k < p.length; k += 2) {
          const px = (p[k] - x0) / S,
            pz = (p[k + 1] - z0) / S;
          k ? path.lineTo(px, pz) : path.moveTo(px, pz);
        }
      }
      for (const [lw, path] of byW) {
        x.lineWidth = lw;
        x.stroke(path);
      }
    }
  }
  mapBuildings(wx, rx, list, x0, z0, S) {
    if (wx) wx.fillStyle = '#2b3236';
    if (rx) rx.fillStyle = '#56626a';
    const ts = [wx, rx].filter(Boolean);
    for (const b of list) {
      if (b.area < (S > 3 ? 60 : 25)) continue;
      const r = b.rings[0];
      for (const t of ts) {
        t.beginPath();
        for (let k = 0; k < r.length; k += 2) {
          const px = (r[k] - x0) / S,
            pz = (r[k + 1] - z0) / S;
          k ? t.lineTo(px, pz) : t.moveTo(px, pz);
        }
        t.closePath();
        t.fill();
      }
    }
  }
  // one close-view tile, built in four short steps on four frames (ground and water; roads; walls; roofs)
  tileStep(key) {
    const m = this.map;
    let t = m.cache.get(key);
    const tx = key % 1000,
      tz = Math.floor(key / 1000),
      PX = 256,
      S = m.TM / PX,
      ox = m.x0 + tx * m.TM,
      oz = m.z0 + tz * m.TM,
      it = m.tiles.get(key) || { roads: [], bld: [], water: [] };
    if (!t) {
      t = { step: 0, used: 0 };
      m.cache.set(key, t);
    }
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = c.height = PX;
      return c;
    };
    if (t.step === 0) {
      t.base = mk();
      const x = t.base.getContext('2d');
      x.fillStyle = '#1b2620';
      x.fillRect(0, 0, PX, PX);
      if (m.park) {
        const sc = m.park.width / (m.c.width * m.S);
        x.imageSmoothingEnabled = true;
        x.drawImage(m.park, (ox - m.x0) * sc, (oz - m.z0) * sc, m.TM * sc, m.TM * sc, 0, 0, PX, PX);
      }
      x.fillStyle = '#2c5a78';
      for (const w of it.water) {
        x.beginPath();
        for (let k = 0; k < w.ext.length; k += 2) {
          const px = (w.ext[k] - ox) / S,
            pz = (w.ext[k + 1] - oz) / S;
          k ? x.lineTo(px, pz) : x.moveTo(px, pz);
        }
        x.closePath();
        x.fill();
      }
    } else if (t.step === 1) this.mapRoads(t.base.getContext('2d'), it.roads, ox, oz, S);
    else if (t.step === 2) {
      t.walls = mk();
      this.mapBuildings(t.walls.getContext('2d'), null, it.bld, ox, oz, S);
    } else if (t.step === 3) {
      t.roofs = mk();
      this.mapBuildings(null, t.roofs.getContext('2d'), it.bld, ox, oz, S);
    }
    t.step++;
    if (m.cache.size > 30) {
      let old = null;
      for (const [k, v] of m.cache) if (!old || v.used < old[1].used) old = [k, v];
      m.cache.delete(old[0]);
    } // keep the 30 most recently seen
  }
  toggleMapZoom() {
    this.mapZoom = ((this.mapZoom | 0) + 1) % 3;
    store.set('rrr.mapzoom', this.mapZoom);
    this._mapForce = true;
  }
  // neighbourhood names placed at the middle of each one's largest piece (two or three show on the map)
  mapLabels(hoods) {
    this.labels = hoods
      .map((h) => {
        let best = null,
          ba = 0;
        for (const poly of h.polys) {
          let a = 0,
            cx = 0,
            cz = 0;
          for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) {
            const f = poly[j][0] * poly[k][1] - poly[k][0] * poly[j][1];
            a += f;
            cx += (poly[j][0] + poly[k][0]) * f;
            cz += (poly[j][1] + poly[k][1]) * f;
          }
          if (Math.abs(a) > ba) {
            ba = Math.abs(a);
            best = [cx / (3 * a), cz / (3 * a)];
          }
        }
        return best && { name: h.name, x: best[0], z: best[1] };
      })
      .filter(Boolean);
  }
  // a tilted view of Redmond that turns with the car, so the car always points up, with beacons for the places to go.
  // Z or a tap steps through a close view, a wider one and the whole city
  drawMap(car, camYaw, game, night = 0) {
    const cv = this.el.map,
      m = this.map;
    if (!m) return;
    this._lastYaw = camYaw;
    // the map turns with the car's own heading (not the camera, which lags in a bend or a slide), lightly smoothed;
    // a jump (a restart, a tow back to the road) turns it at once
    const now = performance.now(),
      dtm = Math.min(200, now - (this._mapTime || now));
    this._mapTime = now;
    if (this._mapYaw === undefined || !this._mapPos || Math.hypot(car.x - this._mapPos[0], car.z - this._mapPos[1]) > 40)
      this._mapYaw = car.yaw;
    else {
      let d = car.yaw - this._mapYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this._mapYaw += d * (1 - Math.exp(-dtm / 70));
    }
    this._mapPos = [car.x, car.z];
    if (!this._mapForce && this._mapN++ & 1) return; // half the frames are enough for a map
    this._mapForce = false;
    const dpr = Math.min(2, devicePixelRatio || 1),
      cw = Math.round(cv.clientWidth * dpr),
      ch = Math.round(cv.clientHeight * dpr);
    if (!cw || !ch) return;
    if (cv.width !== cw || cv.height !== ch) {
      cv.width = cw;
      cv.height = ch;
    }
    const ctx = this.mctx,
      W = cw,
      H = ch,
      TILT = 0.58,
      Z = this.mapZoom | 0,
      city = Z === 2,
      yaw = this._mapYaw;
    // the whole city turns about its middle; the close and wide views about the car, a little below the middle
    const [x0, z0, x1, z1] = [m.x0, m.z0, m.x0 + m.c.width * m.S, m.z0 + m.c.height * m.S];
    const ax = city ? (x0 + x1) / 2 : car.x,
      az = city ? (z0 + z1) / 2 : car.z,
      cx = W / 2,
      cy = city ? H / 2 : H * 0.64;
    const zoom = city
      ? (Math.min(W, H / TILT) / Math.hypot(x1 - x0, z1 - z0)) * 1.15
      : (Z ? 0.3 : 1.05) * dpr * (W / 360) * (1 - Math.min(0.3, car.speed / 110)); // px per metre
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const toS = (x, z) => {
      const dx = (x - ax) * zoom,
        dz = (z - az) * zoom;
      return [cx + dx * c - dz * s, cy + (dx * s + dz * c) * TILT];
    };
    const R = 12 * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, H - 2, R);
    ctx.clip();
    ctx.fillStyle = '#141c18';
    ctx.fillRect(0, 0, W, H);
    const layer = (img, lift, S = m.S) => {
      ctx.setTransform(1, 0, 0, TILT, cx, cy - lift);
      ctx.rotate(yaw);
      ctx.scale(zoom * S, zoom * S);
      ctx.drawImage(img, -(ax - m.x0) / S, -(az - m.z0) / S);
    };
    // buildings stand up off the ground: walls in three layers, then the roofs
    const lift = (city ? 0 : Z ? 3.5 : 9) * dpr,
      walls = (draw) => {
        for (const f of [0.35, 0.7, 1]) draw(f * lift);
      };
    if (city) layer(m.city, 0, m.CS);
    else if (Z) {
      layer(m.c, 0);
      walls((u) => layer(m.walls, u));
      layer(m.roofs, lift * 1.12);
    } else {
      // the close view: the whole-map picture underneath, sharp tiles over it where they are ready (one step a frame)
      layer(m.c, 0);
      const r = (Math.hypot(W, H / TILT) / zoom) * 0.62,
        keys = [];
      for (let tz = Math.floor((car.z - r - m.z0) / m.TM); tz <= Math.floor((car.z + r - m.z0) / m.TM); tz++)
        for (let tx = Math.floor((car.x - r - m.x0) / m.TM); tx <= Math.floor((car.x + r - m.x0) / m.TM); tx++)
          keys.push(tz * 1000 + tx);
      let todo = null,
        tdist = Infinity;
      for (const k of keys) {
        const t = m.cache.get(k);
        if (!t || t.step < 4) {
          const d = Math.hypot(m.x0 + ((k % 1000) + 0.5) * m.TM - car.x, m.z0 + (Math.floor(k / 1000) + 0.5) * m.TM - car.z);
          if (d < tdist) {
            tdist = d;
            todo = k;
          }
        }
      }
      if (todo !== null) this.tileStep(todo);
      const tile = (k, img, up) => {
        ctx.setTransform(1, 0, 0, TILT, cx, cy - up);
        ctx.rotate(yaw);
        ctx.scale(zoom, zoom);
        ctx.drawImage(img, m.x0 + (k % 1000) * m.TM - ax, m.z0 + Math.floor(k / 1000) * m.TM - az, m.TM, m.TM);
      };
      const n = (this._mapT = (this._mapT || 0) + 1);
      for (const k of keys) {
        const t = m.cache.get(k);
        if (t && t.step >= 2) {
          t.used = n;
          tile(k, t.base, 0);
        }
      }
      walls((u) => {
        for (const k of keys) {
          const t = m.cache.get(k);
          if (t && t.step >= 4) tile(k, t.walls, u);
        }
      });
      for (const k of keys) {
        const t = m.cache.get(k);
        if (t && t.step >= 4) tile(k, t.roofs, lift * 1.12);
      }
      for (const k of keys) {
        const t = m.cache.get(k);
        if (!t || t.step < 4) {
          walls((u) => layer(m.walls, u));
          layer(m.roofs, lift * 1.12);
          break;
        }
      } // a tile not ready yet: its buildings from the whole-map picture
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (night > 0.05) {
      ctx.fillStyle = `rgba(4,8,26,${(0.42 * night).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    // everything written on the map keeps clear of what is already there: the route, the car, beacons, other labels
    const taken = [],
      routeS = [];
    const free = (x, y, hw, hh) =>
      x - hw > 4 * dpr &&
      x + hw < W - 4 * dpr &&
      y - hh > 4 * dpr &&
      y + hh < H - 4 * dpr &&
      !taken.some((t) => Math.abs(t[0] - x) < t[2] + hw && Math.abs(t[1] - y) < t[3] + hh) &&
      !routeS.some(([a, b]) => Math.abs(a - x) < hw + 3 * dpr && Math.abs(b - y) < hh + 3 * dpr);
    const pill = (txt, x, y, col, size, weight = 700) => {
      const font = `${weight} ${Math.round(size * dpr)}px system-ui, sans-serif`;
      ctx.font = font;
      const hw = widthOf(txt, font) / 2 + 4 * dpr,
        hh = size * dpr * 0.72;
      ctx.fillStyle = 'rgba(8,12,14,0.72)';
      ctx.beginPath();
      ctx.roundRect(x - hw, y - hh, hw * 2, hh * 2, hh);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, x, y + 0.5 * dpr);
      taken.push([x, y, hw, hh]);
    };
    // text widths are kept: the same few names are measured at the same sizes on every drawing
    const mc = this._mc || (this._mc = new Map()),
      widthOf = (txt, font) => {
        const k = font + '|' + txt;
        let w = mc.get(k);
        if (w === undefined) {
          if (mc.size > 2000) mc.clear();
          ctx.font = font;
          w = ctx.measureText(txt).width;
          mc.set(k, w);
        }
        return w;
      };
    const measure = (txt, size, weight = 700) => [
      widthOf(txt, `${weight} ${Math.round(size * dpr)}px system-ui, sans-serif`) / 2 + 4 * dpr,
      size * dpr * 0.72,
    ];
    const [carX, carY] = toS(car.x, car.z);
    taken.push([carX, carY, 11 * dpr, 11 * dpr]);
    // north: a small N on the frame, in the direction of north
    {
      const nx = s,
        nz = -c * TILT,
        L = Math.hypot(nx, nz) || 1;
      const [a, b] = this.edgePoint(cx, cy, nx / L, nz / L, W, H, 11 * dpr);
      ctx.font = `800 ${Math.round(11 * dpr)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(a, b, 8 * dpr, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#ff6a5a';
      ctx.fillText('N', a, b + 0.5 * dpr);
      taken.push([a, b, 9 * dpr, 9 * dpr]);
    }
    this.mapMarks = [];
    let target = null;
    if (game && game.state === 'playing') {
      if (game.route) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        const P = game.route.pts;
        for (let k = 0; k < P.length; k += 2) {
          const [a, b] = toS(P[k], P[k + 1]);
          k ? ctx.lineTo(a, b) : ctx.moveTo(a, b);
          routeS.push([a, b]);
          if (k + 2 < P.length) {
            const [a2, b2] = toS(P[k + 2], P[k + 3]);
            const L = Math.hypot(a2 - a, b2 - b),
              st = 8 * dpr;
            for (let q = st; q < L; q += st) routeS.push([a + ((a2 - a) * q) / L, b + ((b2 - b) * q) / L]);
          }
        }
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        ctx.lineWidth = 7 * dpr;
        ctx.stroke();
        ctx.strokeStyle = game.phase === 'deliver' ? '#40ff90' : '#ff8c1a';
        ctx.lineWidth = 4 * dpr;
        ctx.stroke();
      }
      target = game.phase === 'choose' ? game.routeTarget : game.order ? game.order.dest : null;
      const marks =
        game.phase === 'choose' ? game.offers.map((p) => [p, '#ff8a2a']) : game.order ? [[game.order.dest, '#2ee87a']] : [];
      marks.sort((a, b) => (b[0] === target) - (a[0] === target)); // the current target first: its pointer and distance always show
      for (const [p, col] of marks)
        this.beacon(
          ctx,
          toS(p.x, p.z),
          col,
          Math.hypot(p.x - car.x, p.z - car.z),
          W,
          H,
          cx,
          cy,
          dpr,
          p === target,
          pill,
          free,
          measure,
          taken,
        );
    }
    // names: streets close up, main roads and neighbourhoods further out (two or three at a time, more for the whole
    // city). Finding room for them looks along every road on the map, so it is done on every fourth drawing (and at
    // once after a jump or a zoom); in between the chosen names ride along with the map at their own spots
    const lay = this._lay,
      relayout =
        !lay || lay.Z !== Z || (this._layN = (this._layN || 0) + 1) % 4 === 0 || Math.hypot(car.x - lay.x, car.z - lay.z) > 60;
    if (!relayout) {
      this.mapNames = [];
      for (const [nm, wx, wz, dx, dy, kind, size] of lay.names) {
        const [a0, b0] = toS(wx, wz),
          [hw, hh] = measure(nm, size, 600),
          a = a0 + dx,
          b = b0 + (kind === 'street' ? -7 * dpr : 0) + dy;
        if (a - hw < 0 || a + hw > W || b - hh < 0 || b + hh > H) continue;
        pill(nm, a, b, kind === 'street' ? 'rgba(235,232,215,0.95)' : 'rgba(210,235,215,0.95)', size, 600);
        this.mapNames.push(nm);
      }
    } else {
      const laid = [];
      const names = [];
      if (Z < 2 && this.world) {
        const cur = this.world.R.nearest(car.x, car.z, 14),
          curName = cur ? this.world.R.name(cur.e) : '',
          seen = new Set([curName, '']);
        const k0 = Math.floor((car.x - m.x0) / m.TM),
          q0 = Math.floor((car.z - m.z0) / m.TM),
          cand = [];
        const tr = Z ? 2 : 1;
        for (let dz = -tr; dz <= tr; dz++)
          for (let dx = -tr; dx <= tr; dx++) {
            const t = m.tiles.get((q0 + dz) * 1000 + k0 + dx);
            if (t) for (const e of t.roads) if (Z ? e.code <= 4 && e.len > 150 : e.code <= 6 && e.len > 60) cand.push(e);
          }
        for (const e of cand) {
          const full = this.world.R.name(e);
          if (seen.has(full)) continue;
          const nm = shortName(full);
          // several spots along the road, nearest the middle of the map first, so a name still finds room when the
          // car, the route or a beacon sits on its best spot
          const spots = [],
            p = e.pts;
          for (let k = 0; k + 2 < p.length; k += 2)
            for (let f = 0; f < 1; f += 0.25) {
              const [a, b] = toS(p[k] + (p[k + 2] - p[k]) * f, p[k + 1] + (p[k + 3] - p[k + 1]) * f);
              if (a > 0 && a < W && b > 0 && b < H)
                spots.push([
                  a,
                  b - 7 * dpr,
                  Math.hypot(a - cx, b - H * 0.45),
                  p[k] + (p[k + 2] - p[k]) * f,
                  p[k + 1] + (p[k + 3] - p[k + 1]) * f,
                ]);
            }
          if (spots.length) {
            spots.sort((u, v) => u[2] - v[2]);
            const pick = [];
            for (const q of spots) {
              if (pick.length >= 10) break;
              if (!pick.some((o) => Math.abs(o[0] - q[0]) + Math.abs(o[1] - q[1]) < 14 * dpr)) pick.push(q);
            }
            names.push([nm, pick, 0, spots[0][2], 'street']);
            seen.add(full);
          }
        }
      }
      if (this.labels && Z)
        for (const l of this.labels) {
          const [a, b] = toS(l.x, l.z);
          names.push([l.name, [[a, b, 0, l.x, l.z]], 0, Math.hypot(l.x - car.x, l.z - car.z), 'hood']);
        }
      names.sort((p, q) => p[3] - q[3]);
      let shown = 0;
      this.mapNames = [];
      this._nameCands = names.length;
      for (const [nm, spots, , , kind] of names) {
        // a name near the frame slides inwards, as long as its own road or place still sits under it; where there is
        // no room at the normal size it tries a size smaller
        let at = null,
          size = 0,
          hw = 0,
          hh = 0;
        for (const sz of kind === 'street' ? [9.5, 8] : [10.5, 9]) {
          size = sz;
          [hw, hh] = measure(nm, size, 600);
          for (const [a0, b0, , wx, wz] of spots) {
            const a = Math.min(Math.max(a0, hw + 5 * dpr), W - hw - 5 * dpr),
              b = Math.min(Math.max(b0, hh + 5 * dpr), H - hh - 5 * dpr);
            if (Math.abs(a - a0) < hw * 0.85 && Math.abs(b - b0) < hh * 1.5 && free(a, b, hw, hh)) {
              at = [a, b, wx, wz, a - a0, b - b0];
              break;
            }
          }
          if (at) break;
        }
        if (!at) continue;
        const [a, b] = at;
        laid.push([nm, at[2], at[3], at[4], at[5], kind, size]);
        pill(nm, a, b, kind === 'street' ? 'rgba(235,232,215,0.95)' : 'rgba(210,235,215,0.95)', size, 600);
        this.mapNames.push(nm);
        if (++shown >= (city ? 6 : 3)) break;
      }
      this._lay = { Z, x: car.x, z: car.z, names: laid };
    }
    // the car, always pointing straight up the screen
    this._arrowRot = 0;
    ctx.save();
    ctx.translate(carX, carY);
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(7, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, H - 2, R);
    ctx.stroke();
  }
  // where a ray from (cx, cy) along (dx, dy) leaves the map, kept m pixels inside the frame
  edgePoint(cx, cy, dx, dy, W, H, m) {
    const tx = dx > 0 ? (W - m - cx) / dx : dx < 0 ? (m - cx) / dx : Infinity,
      ty = dy > 0 ? (H - m - cy) / dy : dy < 0 ? (m - cy) / dy : Infinity;
    const t = Math.min(tx, ty);
    return [cx + dx * t, cy + dy * t];
  }
  // a place to go: a glowing pillar standing on the map, or, when it is off the map, a pointer on the frame. Pointers
  // that would sit on top of each other are drawn once; only the current target's pointer carries its distance
  beacon(ctx, [a, b], col, dist, W, H, cx, cy, dpr, isTarget, pill, free, measure, taken) {
    const m = 14 * dpr,
      inside = a > m && a < W - m && b > m + 28 * dpr && b < H - m;
    if (inside) {
      const top = b - 30 * dpr,
        g = ctx.createLinearGradient(0, b, 0, top);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(a - 2.5 * dpr, top, 5 * dpr, b - top);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.ellipse(a, b, 6 * dpr, 6 * dpr * 0.58, 0, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(a, top, 4 * dpr, 0, 7);
      ctx.fill();
      ctx.stroke();
      taken.push([a, (b + top) / 2, 7 * dpr, (b - top) / 2 + 4 * dpr]);
      this.mapMarks.push({ inside: true, x: a, y: b, W, H });
      return;
    }
    const dx = a - cx,
      dy = b - cy,
      L = Math.hypot(dx, dy) || 1,
      [ex, ey] = this.edgePoint(cx, cy, dx / L, dy / L, W, H, m),
      ang = Math.atan2(dy, dx);
    const dup = this.mapMarks.some((k) => !k.inside && Math.hypot(k.x - ex, k.y - ey) < 16 * dpr);
    this.mapMarks.push({ inside: false, x: ex, y: ey, W, H, m, merged: dup });
    if (dup) return;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(9 * dpr, 0);
    ctx.lineTo(-5 * dpr, -7 * dpr);
    ctx.lineTo(-2 * dpr, 0);
    ctx.lineTo(-5 * dpr, 7 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    taken.push([ex, ey, 9 * dpr, 9 * dpr]);
    if (!isTarget) return;
    const txt =
      this.units === 'mph'
        ? dist > 400
          ? `${(dist / 1609).toFixed(1)} mi`
          : `${Math.round((dist * 3.281) / 10) * 10} ft`
        : dist > 1000
          ? `${(dist / 1000).toFixed(1)} km`
          : `${Math.round(dist / 10) * 10} m`;
    const [hw, hh] = measure(txt, 10);
    // beside the pointer along the frame, on whichever side is free (clear of the route, the car and other labels)
    const onTB = ey <= m + 1 || ey >= H - m - 1,
      cands = onTB
        ? [
            [ex - 14 * dpr - hw, ey],
            [ex + 14 * dpr + hw, ey],
            [ex, ey + (ey < H / 2 ? 1 : -1) * (hh + 12 * dpr)],
          ]
        : [
            [ex, ey + (ey < H / 2 ? 1 : -1) * (hh + 12 * dpr)],
            [ex + (ex < W / 2 ? 1 : -1) * (hw + 14 * dpr), ey],
            [ex, ey - (ey < H / 2 ? 1 : -1) * (hh + 12 * dpr)],
          ];
    const at = cands.map(([x, y]) => [
      Math.max(hw + 4 * dpr, Math.min(W - hw - 4 * dpr, x)),
      Math.max(hh + 4 * dpr, Math.min(H - hh - 4 * dpr, y)),
    ]);
    const [tx, ty] = at.find(([x, y]) => free(x, y, hw, hh)) || at[0];
    pill(txt, tx, ty, col, 10);
    this.mapDist = txt;
  }

  frame(game, car, roadName, camYaw, target) {
    const e = this.el;
    e.score.textContent = fmt(game.score);
    e.mult.textContent = game.mult > 1 ? `x${game.mult}` : '';
    e.mult.style.setProperty('--p', `${Math.max(0, game.chainT / 4.5) * 100}%`);
    if (game.mode === 'free') e.timer.textContent = '';
    else {
      e.timer.textContent =
        game.time >= 60
          ? `${Math.floor(game.time / 60)}:${String(Math.floor(game.time % 60)).padStart(2, '0')}`
          : game.time.toFixed(1);
      e.timer.classList.toggle('low', game.time < 10);
    }
    const v = car.speed * (this.units === 'mph' ? 2.237 : 3.6);
    e.speed.textContent = Math.round(v);
    e.unit.textContent = this.units;
    e.nitro.style.width = `${car.nitro}%`;
    e.nitro.parentNode.classList.toggle('on', car.boosting);
    e.street.textContent = roadName || '';
    if (game.phase === 'deliver' && game.order) {
      const o = game.order;
      e.order.innerHTML = `<b>Deliver to</b> ${esc(o.dest.name)}<span class="ot ${o.left < 0 ? 'late' : o.left < 10 ? 'warn' : ''}">${o.left < 0 ? 'late' : Math.ceil(o.left) + 's'}</span>`;
      e.cond.style.width = `${game.condition}%`;
      e.cond.parentNode.style.display = 'block';
      e.order.style.display = 'block';
    } else if (game.phase === 'choose' && game.offers.length) {
      e.order.innerHTML = `<b>Pick up</b> ${game.offers
        .map((p) => esc(p.name))
        .slice(0, 3)
        .join(' · ')}`;
      e.order.style.display = 'block';
      e.cond.parentNode.style.display = 'none';
    } else {
      e.order.style.display = 'none';
      e.cond.parentNode.style.display = 'none';
    }
    if (target) {
      const dx = target.x - car.x,
        dz = target.z - car.z,
        c = Math.cos(camYaw),
        s = Math.sin(camYaw);
      const rel = Math.atan2(dx * c - dz * s, -dx * s - dz * c);
      e.arrow.style.transform = `rotate(${rel}rad)`;
      e.arrow.style.display = 'block';
      const d = Math.hypot(target.x - car.x, target.z - car.z);
      e.dist.textContent =
        this.units === 'mph'
          ? d > 400
            ? `${(d / 1609).toFixed(1)} mi`
            : `${Math.round((d * 3.281) / 10) * 10} ft`
          : d > 1000
            ? `${(d / 1000).toFixed(1)} km`
            : `${Math.round(d / 10) * 10} m`;
    } else {
      e.arrow.style.display = 'none';
      e.dist.textContent = '';
    }
  }
  setHood(h) {
    this.el.hood.textContent = h;
  }
  toast(msg, cls = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + cls;
    d.textContent = msg;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.classList.add('out'), cls === 'big' ? 3800 : 2400);
    setTimeout(() => d.remove(), cls === 'big' ? 4400 : 3000);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }
  popup(msg, cls = '') {
    const d = document.createElement('div');
    d.className = 'pop ' + cls;
    d.textContent = msg;
    d.style.setProperty('--x', `${(Math.random() - 0.5) * 60}px`);
    this.el.pops.appendChild(d);
    setTimeout(() => d.remove(), 1500);
    while (this.el.pops.children.length > 6) this.el.pops.firstChild.remove();
  }
  delivered(r) {
    const d = document.createElement('div');
    d.className = 'delivered';
    d.innerHTML = `<div class="g">${esc(r.grade)}</div><div>Delivered to ${esc(r.name)}</div><div class="row"><span>Fare</span><b>${r.base}</b></div><div class="row"><span>Tip (${r.condition}% condition)</span><b>${r.tip}</b></div>${r.time ? `<div class="row t"><span>Time bonus</span><b>+${r.time}s</b></div>` : ''}`;
    document.body.appendChild(d);
    setTimeout(() => d.classList.add('out'), 2600);
    setTimeout(() => d.remove(), 3200);
  }
  shake(a) {
    this.shakeAmt = Math.max(this.shakeAmt, a);
  }
  over(r) {
    const o = $('#over');
    o.querySelector('.os').textContent = fmt(r.score);
    o.querySelector('.ob').textContent = r.best
      ? r.daily
        ? 'New best for today!'
        : 'New personal best!'
      : `Best: ${fmt(r.bestScore || 0)}`;
    o.querySelector('.or').textContent = r.rank;
    o.querySelector('.ostats').innerHTML = [
      ['Deliveries', r.deliveries],
      ['Near misses', r.stats.near],
      ['Things smashed', r.stats.smash],
      ['Longest air', `${r.air.toFixed(1)} s`],
      ['Best combo', `x${r.combo}`],
      ['Top speed', this.units === 'mph' ? `${Math.round(r.speed)} mph` : `${Math.round(r.speed * 1.609)} km/h`],
    ]
      .map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`)
      .join('');
    o.querySelector('.ou').innerHTML = r.unlocked.length ? `Unlocked: ${r.unlocked.map((c) => esc(c.name)).join(', ')}!` : '';
    o.classList.add('show');
    this.el.hud.classList.add('hidden');
  }
}
function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
