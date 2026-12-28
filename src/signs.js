import * as THREE from 'three';
import { U, hashInt } from './shared.js';

// Business signs on storefronts, from the Overture places (already filtered at the bake: no person-like names, no home
// addresses, no health or personal-service practitioners, nothing closed or low-confidence). Each business that stands
// in or right by a shop, office, civic or apartment building gets plain lettering in one of a few house styles of our
// own (no logos) on that building's street-facing wall, above the entrance level and between window rows: several
// tenants share the wall in their own stretches, never overlapping, never across a window, door or the roof edge.
// Towers show only their first few. Signs are drawn for the businesses within reach of the player from a texture
// atlas of 128 slots, one instanced draw; they fade out with distance and glow softly at night.

const SKIP = new Set([
  'park',
  'playground',
  'dog_park',
  'skate_park',
  'golf_course',
  'sport_field',
  'sport_court',
  'building',
  'public_transit_facility_or_service',
  'swimming_pool',
  'trail',
  'beach',
  'lake',
  'nature_reserve',
  'garden',
]);
// letter colours on a light or no panel, and panel colours under light letters: muted, never neon
const INK = ['#7a1e1e', '#1f3550', '#2e4a2a', '#8a4a12', '#4a2340', '#20514f', '#2a2a2a', '#6a5a20'];
const PANEL = ['#1c2228', '#2a2420', '#1d2b36', '#30242a', '#263022'];
const LIGHT = ['#f4efe2', '#f2d89a', '#e9eef2', '#f0c9a8']; // letters straight on the wall: light, outlined dark
const STYLES = 4; // 0 light letters on a dark panel, 1 light outlined letters straight on the wall, 2 dark serif letters on a cream panel, 3 coloured italic on a light panel
const SW = 512,
  SH = 64,
  COLS = 4,
  ROWS = 32,
  AW = 256,
  AH = 32; // lettering drawn at 512 x 64, kept at 256 x 32: atlas 1024 x 1024, 128 slots

export class Signs {
  constructor(scene, places, B, hoods) {
    this.B = B;
    this.list = [];
    this.byCity = {};
    this.skipped = { category: 0, noBuilding: 0, house: 0, noWall: 0, full: 0 };
    const city = (x, z) => {
      for (const h of hoods)
        if (h.level === 0)
          for (const p of h.polys) {
            let c = false;
            for (let k = 0, j = p.length - 1; k < p.length; j = k++) {
              const [xi, zi] = p[k],
                [xj, zj] = p[j];
              if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
            }
            if (c) return h.name;
          }
      return 'county land';
    };
    // each business to its building: the one it stands in, else the nearest non-house within 25 m
    const byB = new Map();
    for (const p of places) {
      const [name, cat, x, z] = p;
      if (SKIP.has(cat) || !name) {
        this.skipped.category++;
        continue;
      }
      let b = B.insideAny(x, z, null);
      for (let rr = 4; !b && rr <= 24; rr += 5)
        for (let a = 0; a < 8 && !b; a++) b = B.insideAny(x + Math.cos(a * 0.785) * rr, z + Math.sin(a * 0.785) * rr, null); // else the nearest building within about 40 m (strip-mall places often stand in the parking lot)
      if (!b) {
        this.skipped.noBuilding++;
        continue;
      }
      if (b.kind === 0 || b.kind === 5 || b.kind === 6) {
        this.skipped.house++;
        continue;
      } // never on a house: a home business is someone's home
      let a = byB.get(b);
      if (!a) byB.set(b, (a = []));
      a.push({ name, cat, x, z });
    }
    for (const [b, tenants] of byB) this.placeOnWall(b, tenants, city);
    // atlas and the instanced quads
    this.cv = document.createElement('canvas');
    this.cv.width = AW * COLS;
    this.cv.height = AH * ROWS;
    this.ctx = this.cv.getContext('2d');
    this.st = document.createElement('canvas');
    this.st.width = SW;
    this.st.height = SH;
    this.sctx = this.st.getContext('2d');
    this.one = document.createElement('canvas');
    this.one.width = AW;
    this.one.height = AH;
    this.octx = this.one.getContext('2d');
    this.oneTex = new THREE.Texture(this.one);
    this.oneTex.flipY = false; // one slot, the source of each copy (a part of a bigger canvas can't be copied as such)
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.flipY = false;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.tex.generateMipmaps = true;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.slots = new Map();
    this.fresh = [];
    this.pos = new THREE.Vector2();
    this.renderer = null;
    this.free = [];
    for (let i = COLS * ROWS - 1; i >= 0; i--) this.free.push(i);
    this.tick = 0;
    const g = new THREE.PlaneGeometry(1, 1);
    this.uvA = new THREE.InstancedBufferAttribute(new Float32Array(4 * 160), 4);
    g.setAttribute('aSlot', this.uvA);
    const m = new THREE.MeshLambertMaterial({
      map: this.tex,
      transparent: true,
      alphaTest: 0.35,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = U.uNight;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aSlot; varying float vFade;')
        .replace(
          '#include <uv_vertex>',
          '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = aSlot.xy + vec2(uv.x, 1.0 - uv.y) * aSlot.zw;\n#endif',
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n vFade = 1.0 - smoothstep(260.0, 380.0, -mvPosition.z);',
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight; varying float vFade;')
        .replace('#include <alphatest_fragment>', 'diffuseColor.a *= vFade;\n#include <alphatest_fragment>')
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uNight * 2.2;',
        ); // lit at night (bright enough to show on wet asphalt)
    };
    this.fronts(scene);
    this.mesh = new THREE.InstancedMesh(g, m, 160);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.lastX = 1e9;
    this.lastZ = 1e9;
  }
  // the wall: the building's entrance wall (or the wall facing the nearest street); tenants side by side along it, each
  // in its own stretch, at the sign height for the building (the shop band over a shopfront, else between the ground
  // floor's windows and the next row up), clear of the corners, the door and the roof edge
  placeOnWall(b, tenants, city) {
    const B = this.B,
      door = B.doorFor(b);
    if (!b.rings.length) {
      this.skipped.noWall += tenants.length;
      return;
    }
    const R0 = b.rings[0],
      m = R0.length / 2;
    const walls = [];
    let per = 0;
    for (let q = 0; q < m; q++) {
      const ax = R0[2 * q],
        az = R0[2 * q + 1],
        bx = R0[(2 * q + 2) % (2 * m)],
        bz = R0[(2 * q + 3) % (2 * m)],
        L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      let nx = (bz - az) / L,
        nz = -(bx - ax) / L;
      if (B.pointIn(b, (ax + bx) / 2 + nx * 0.4, (az + bz) / 2 + nz * 0.4)) {
        nx = -nx;
        nz = -nz;
      }
      walls.push({ q, ax, az, bx, bz, L, nx, nz, per });
      per += L;
    }
    // the entrance wall first, then the longest other wall that faces a street (a corner unit, the side of a strip mall)
    const first = (door && walls.find((w) => w.q === door.k)) || walls.reduce((a, w) => (!a || w.L > a.L ? w : a), null);
    const R = B.R,
      faces = (w) => {
        const mx = (w.ax + w.bx) / 2,
          mz = (w.az + w.bz) / 2,
          nr = R && R.nearest(mx + w.nx * 3, mz + w.nz * 3, 60, (e) => e.code <= 8);
        return nr && (nr.px - mx) * w.nx + (nr.pz - mz) * w.nz > 0;
      };
    const order = [
      first,
      ...walls
        .filter((w) => w !== first && w.L >= 7 && faces(w))
        .sort((p, q) => q.L - p.L)
        .slice(0, 1),
    ].filter(Boolean);
    const kind = b.kind === 7 ? 2 : b.kind,
      rs = b._rs || { roofH: 0 },
      wallTop = b.h - rs.roofH + (b.par || 0);
    let left = tenants.slice();
    for (const w of order) {
      if (!left.length) break;
      // the floor that meets the street on this wall (a shop on a slope has its shopfront there), and the stretch of
      // plain wall the lettering may fill: over a shopfront, from the shop band up to the next row of windows (or the
      // roof edge on a one-storey shop); elsewhere between the ground floor's windows and the next row up
      // (a shop's shopfront on a slope is drawn at the ground, bay by bay: the sign goes with the bay under its middle)
      const T = this.B.T,
        hA = T.H(w.ax, w.az),
        hB = T.H(w.bx, w.bz),
        ns = Math.max(1, Math.ceil(w.L));
      let bump = 0;
      for (let j = 1; j < ns; j++)
        bump = Math.max(
          bump,
          T.H(w.ax + ((w.bx - w.ax) * j) / ns, w.az + ((w.bz - w.az) * j) / ns) - (hA + ((hB - hA) * j) / ns),
        ); // as the walls are drawn
      const gAt = (u) => {
        const bay = Math.floor(u / 3.2) * 3.2 + 1.6;
        return hA + ((hB - hA) * (bay - w.per)) / w.L + bump - b.base;
      };
      const flAt = (u) => {
        if (!b.shop) return 0;
        const g = gAt(u);
        return g < -0.4 ? g + 0.05 : 0;
      };
      const top = wallTop;
      let y0, hMax;
      if (b.shop) {
        y0 = 3.48;
        hMax = (top < 8.5 ? top - 0.45 : 5.3) - y0;
      } else if (kind === 1) {
        y0 = 2.62;
        hMax = 0.85;
      } else {
        y0 = 3.3;
        hMax = 1.25;
      }
      hMax = Math.min(hMax, 1.7, top - 0.4 - y0);
      if (w.L < 3.2 || hMax < 0.45) {
        continue;
      }
      const maxN = b.h > 14 && !b.shop ? 3 : Math.max(1, Math.floor(w.L / 6)); // towers: a few; otherwise one to each 6 m of wall
      const use = left.slice(0, maxN);
      left = left.slice(use.length);
      const span = (w.L - 1.0) / use.length;
      use.forEach((t, i) => {
        let u0 = w.per + 0.5 + i * span,
          u1 = u0 + span;
        if (door && door.k === w.q) {
          const d0 = door.u - door.w / 2 - 0.3,
            d1 = door.u + door.w / 2 + 0.3;
          if (!b.shop && u0 < d1 && u1 > d0) {
            if (door.u - u0 > u1 - door.u) u1 = Math.min(u1, d0);
            else u0 = Math.max(u0, d1);
          }
        } // not over the door (off a shopfront band)
        // the lettering's own proportions (as drawn in the atlas), so the sign is never stretched: it shrinks to fit
        const style = Math.floor(hashInt(t.name.length * 131 + t.name.charCodeAt(0), 17) * STYLES),
          aspect = this.measure(t.name, style);
        let hh = hMax,
          want = Math.min(u1 - u0 - 0.4, hh * aspect, 14);
        if (want < hh * aspect) hh = Math.max(0.3, want / aspect);
        want = hh * aspect;
        if (want > u1 - u0 - 0.2 || want < 0.8) {
          this.skipped.noWall++;
          return;
        }
        const uc = (u0 + u1) / 2,
          tt = (uc - w.per) / w.L,
          x = w.ax + (w.bx - w.ax) * tt + w.nx * 0.06,
          z = w.az + (w.bz - w.az) * tt + w.nz * 0.06;
        const f2 = flAt(uc),
          sg = {
            name: t.name,
            b,
            uc,
            u0,
            u1,
            x,
            z,
            y: b.base + f2 + y0 + hh / 2,
            base: b.base + f2,
            w: want,
            h: hh,
            nx: w.nx,
            nz: w.nz,
            tx: (w.bx - w.ax) / w.L,
            tz: (w.bz - w.az) / w.L,
            style,
            ink: INK[Math.floor(hashInt(t.name.charCodeAt(t.name.length - 1), t.name.length) * INK.length)],
            panel: PANEL[Math.floor(hashInt(t.name.length, 3) * PANEL.length)],
            city: city(t.x, t.z),
            cat: t.cat,
            shop: b.shop,
            mainDoor: door && door.k === w.q && Math.abs(door.u - uc) < 2.6,
          };
        this.list.push(sg);
        this.byCity[sg.city] = (this.byCity[sg.city] || 0) + 1;
      });
    }
    this.skipped.full += left.length;
    // a signed shop's own front door is drawn as the same glass double doors as its neighbours' (never the plain door
    // the building had before, left standing between them)
    const dw = door && walls.find((w) => w.q === door.k);
    if (b.shop && dw && this.list.length && this.list[this.list.length - 1].b === b) {
      const tt = (door.u - dw.per) / dw.L;
      (this.mainDoors || (this.mainDoors = [])).push({
        x: dw.ax + (dw.bx - dw.ax) * tt + dw.nx * 0.06,
        z: dw.az + (dw.bz - dw.az) * tt + dw.nz * 0.06,
        base: b.base + door.v,
        nx: dw.nx,
        nz: dw.nz,
        wd: door.w + 0.3,
        hd: 2.65,
        b,
      }); // over the old door and its frame (2.5 m tall)
    }
  }
  // each shop's own entrance under its sign (glass double doors, lit from inside at night), and an awning over some
  // shopfronts in one of a few colours: two instanced draws for the whole map (two triangles each)
  fronts(scene) {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d');
    // top half: the door (frame, two glass leaves, push bars); bottom half: four awning stripes, one colour pair each
    c.fillStyle = '#26292c';
    c.fillRect(0, 0, 256, 128);
    const g = c.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#9fb3bf');
    g.addColorStop(1, '#5d6e78');
    c.fillStyle = g;
    c.fillRect(14, 12, 110, 112);
    c.fillRect(132, 12, 110, 112);
    c.fillStyle = '#c8ccd0';
    c.fillRect(30, 66, 80, 5);
    c.fillRect(146, 66, 80, 5);
    const AW = [
      ['#7a2a24', '#e9e1d0'],
      ['#1f3f5e', '#e6e3da'],
      ['#2f5a3a', '#e8e4d6'],
      ['#6b5a2a', '#efe8d2'],
    ];
    AW.forEach(([a, b2], k) => {
      for (let i = 0; i < 16; i++) {
        c.fillStyle = i % 2 ? b2 : a;
        c.fillRect(i * 16, 128 + k * 32, 16, 32);
      }
      c.fillStyle = a;
      c.fillRect(0, 128 + k * 32 + 26, 256, 6);
    });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const doors = [],
      awns = [];
    for (const sg of this.list) {
      if (!sg.shop) continue;
      const hz = hashInt(sg.name.length * 7 + sg.name.charCodeAt(0), 29);
      if (!sg.mainDoor) doors.push(sg);
      if (hz < 0.45) awns.push([sg, Math.floor((hz / 0.45) * 4) % 4]);
    }
    const mk = (n, uvs, glow) => {
      const geo = new THREE.PlaneGeometry(1, 1),
        at = new THREE.InstancedBufferAttribute(new Float32Array(4 * Math.max(1, n)), 4);
      geo.setAttribute('aSlot', at);
      const mat = new THREE.MeshLambertMaterial({
        map: tex,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = U.uNight;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec4 aSlot;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = aSlot.xy + uv * aSlot.zw;\n#endif');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uNight * ' + glow + ';',
          );
      };
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
      im.count = n;
      im.frustumCulled = false;
      scene.add(im);
      return [im, at];
    };
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      qa = new THREE.Quaternion(),
      v = new THREE.Vector3(),
      sc = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0),
      ax = new THREE.Vector3();
    for (const md of this.mainDoors || []) doors.push(md);
    const [dm, da] = mk(doors.length, null, '2.4');
    doors.forEach((sg, i) => {
      q.setFromAxisAngle(up, Math.atan2(sg.nx, sg.nz));
      m4.compose(
        v.set(sg.x + sg.nx * 0.02, sg.base + (sg.hd || 2.4) / 2, sg.z + sg.nz * 0.02),
        q,
        sc.set(sg.wd || 1.9, sg.hd || 2.4, 1),
      );
      dm.setMatrixAt(i, m4);
      da.setXYZW(i, 0, 0.5, 1, 0.5);
    });
    const [am, aa] = mk(awns.length, null, '0.25');
    awns.forEach(([sg, k], i) => {
      const wA = Math.min(sg.w + 1.2, sg.u1 - sg.u0 - 0.4),
        d = 1.1,
        yTop = sg.base + 3.42,
        tilt = 0.45;
      q.setFromAxisAngle(up, Math.atan2(sg.nx, sg.nz));
      ax.set(1, 0, 0);
      qa.setFromAxisAngle(ax, -(Math.PI / 2 - tilt));
      q.multiply(qa);
      m4.compose(
        v.set(sg.x + sg.nx * (d / 2) * Math.cos(tilt), yTop - (d / 2) * Math.sin(tilt), sg.z + sg.nz * (d / 2) * Math.cos(tilt)),
        q,
        sc.set(wA, d, 1),
      );
      am.setMatrixAt(i, m4);
      aa.setXYZW(i, 0, 0.375 - k * 0.125, 1, 0.125);
    });
    this.nDoors = doors.length;
    this.nAwnings = awns.length;
  }
  // width over height of a sign's drawn panel (the slot is 512 x 56 usable pixels)
  measure(name, style) {
    const c = this._mc || (this._mc = document.createElement('canvas').getContext('2d'));
    c.font =
      style === 2
        ? '600 46px Georgia, "Times New Roman", serif'
        : style === 3
          ? 'italic 700 46px "Trebuchet MS", system-ui, sans-serif'
          : '800 46px system-ui, "Segoe UI", Arial, sans-serif';
    const tw = Math.min(SW - 36, c.measureText(name).width);
    return Math.min(SW - 4, tw + 30) / (SH - 8);
  }
  // a slot in the atlas for this sign: its lettering drawn once, then reused; the least recently used slot goes first
  slot(s) {
    let e = this.slots.get(s);
    if (e) {
      e.used = this.tick;
      return e.i;
    }
    if (!this.free.length) {
      let old = null;
      for (const [k, v] of this.slots) if (!old || v.used < old[1].used) old = [k, v];
      this.slots.delete(old[0]);
      this.free.push(old[1].i);
    }
    const i = this.free.pop();
    this.slots.set(s, { i, used: this.tick });
    this.draw(s, i);
    this.fresh.push(i);
    return i;
  }
  draw(s, i) {
    const c = this.sctx,
      x0 = 0,
      y0 = 0,
      W = SW,
      H = SH;
    c.clearRect(x0, y0, W, H);
    c.save();
    c.beginPath();
    c.rect(x0, y0, W, H);
    c.clip();
    const font =
      s.style === 2
        ? '600 46px Georgia, "Times New Roman", serif'
        : s.style === 3
          ? 'italic 700 46px "Trebuchet MS", system-ui, sans-serif'
          : '800 46px system-ui, "Segoe UI", Arial, sans-serif';
    let size = 46;
    c.font = font;
    let tw = c.measureText(s.name).width;
    const room = W - 36;
    if (tw > room) {
      size = Math.max(18, Math.floor((46 * room) / tw));
      c.font = font.replace('46px', size + 'px');
      tw = c.measureText(s.name).width;
    }
    // the panel: as wide as the lettering (the quad is drawn at that width), rounded a little
    const pw = Math.min(W - 4, tw + 30);
    if (s.style !== 1) {
      c.fillStyle = s.style === 0 ? s.panel : s.style === 2 ? '#efe6d2' : '#f4f2ec';
      const r = 8,
        px = x0 + (W - pw) / 2,
        py = y0 + 4,
        ph = H - 8;
      c.beginPath();
      c.moveTo(px + r, py);
      c.arcTo(px + pw, py, px + pw, py + ph, r);
      c.arcTo(px + pw, py + ph, px, py + ph, r);
      c.arcTo(px, py + ph, px, py, r);
      c.arcTo(px, py, px + pw, py, r);
      c.fill();
    }
    c.fillStyle =
      s.style === 0 ? '#f2efe6' : s.style === 2 ? '#2a2520' : s.style === 1 ? LIGHT[s.name.length % LIGHT.length] : s.ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (s.style === 1) {
      c.lineJoin = 'round';
      c.lineWidth = 7;
      c.strokeStyle = '#141414d0';
      c.strokeText(s.name, x0 + W / 2, y0 + H / 2 + 2);
    }
    c.fillText(s.name, x0 + W / 2, y0 + H / 2 + 2);
    c.restore();
    const ax = (i % COLS) * AW,
      ay = Math.floor(i / COLS) * AH;
    this.ctx.clearRect(ax, ay, AW, AH);
    this.ctx.drawImage(this.st, 0, 0, SW, SH, ax, ay, AW, AH);
    s.frac = pw / W; // the share of the slot the sign uses across
  }
  // every second or so: the signs within 380 m of the player, nearest first, into the instanced quads
  update(px, pz) {
    this.tick++;
    if (Math.abs(px - this.lastX) + Math.abs(pz - this.lastZ) < 12 && this.tick % 30) return;
    this.lastX = px;
    this.lastZ = pz;
    const near = [];
    for (const s of this.list) {
      const d = Math.abs(s.x - px) + Math.abs(s.z - pz);
      if (d < 520) near.push([d, s]);
    }
    near.sort((a, b) => a[0] - b[0]);
    let n = 0;
    let pend = false;
    for (const [, s] of near) {
      if (n >= 160 || n >= COLS * ROWS) break;
      if (!this.slots.has(s) && this.fresh.length >= 3) {
        pend = true;
        continue;
      } // at most three new signs drawn a frame (about 0.7 ms each here); the rest on the next
      const i = this.slot(s),
        fr = s.frac || 1,
        w = s.w;
      this.q.setFromAxisAngle(this.up, Math.atan2(s.nx, s.nz));
      this.m4.compose(this.v.set(s.x, s.y, s.z), this.q, this.s.set(w, s.h, 1));
      this.mesh.setMatrixAt(n, this.m4);
      const u0 = (i % COLS) / COLS + (1 - fr) / 2 / COLS,
        v0 = Math.floor(i / COLS) / ROWS; // (the atlas is not flipped: slot rows run down the texture as on the canvas)
      this.uvA.setXYZW(n, u0, v0 + 0.06 / ROWS, fr / COLS, 0.88 / ROWS);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.uvA.needsUpdate = true;
    if (pend) this.lastX = 1e9;
    // new lettering to the GPU: only the slots drawn just now (a whole-atlas upload took several ms each time a sign
    // came into reach); the whole atlas once, the first time
    if (this.fresh.length) {
      const R = this.renderer,
        up = R && R.properties.get(this.tex).__webglTexture;
      if (!up) this.tex.needsUpdate = true;
      else {
        const n = this.fresh.length;
        this.fresh.forEach((i, k) => {
          const ax = (i % COLS) * AW,
            ay = Math.floor(i / COLS) * AH;
          this.pos.set(ax, ay);
          this.octx.clearRect(0, 0, AW, AH);
          this.octx.drawImage(this.cv, ax, ay, AW, AH, 0, 0, AW, AH);
          this.tex.mipmapsAutoUpdate = k === n - 1;
          R.copyTextureToTexture(this.oneTex, this.tex, null, this.pos);
        });
        this.tex.mipmapsAutoUpdate = true;
      }
      this.fresh.length = 0;
    }
  }
}
