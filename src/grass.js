import * as THREE from 'three';
import { patch, hashInt } from './shared.js';
// Grass tufts near the camera: real blades where the ground is grass, swaying in the wind, so the ground beside
// the road has depth up close. Placed in 8 m tiles around the camera, the same way every time (hashed by
// tile), never on a road, sidewalk, path, building or water. Off on Low quality.
const TILE = 8,
  R = 6; // tiles each way: about 48 m around the camera
export class Grass {
  constructor(scene, world, landImg) {
    this.W = world;
    this.on = true;
    this.density = 1;
    this.key = '';
    // which spots are grass: green on the land map and not a road or path (the land map's alpha)
    const S = 2048,
      h = Math.round((S * landImg.height) / landImg.width);
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(landImg, 0, 0, S, h);
    const px = cx.getImageData(0, 0, S, h).data;
    this.mw = S;
    this.mh = h;
    this.mask = new Uint8Array(S * h);
    this.col = new Uint8Array(S * h * 3);
    for (let k = 0; k < S * h; k++) {
      const r = px[4 * k],
        g = px[4 * k + 1],
        b = px[4 * k + 2],
        a = px[4 * k + 3];
      if (a > 200 && g > r + 6 && g > b + 6) {
        this.mask[k] = 1;
        this.col[3 * k] = r;
        this.col[3 * k + 1] = g;
        this.col[3 * k + 2] = b;
      }
    }
    const e = world.ext;
    this.x0 = e[0];
    this.z0 = e[1];
    this.w = e[2] - e[0];
    this.d = e[3] - e[1];
    // one tuft: nine thin blades, each a tapered strip of three segments that bends over as it rises, with its own
    // height, lean and direction (the same tuft shape everywhere; instances vary it by turn, height and colour)
    const pos = [],
      uv = [],
      idx = [];
    let vb = 0;
    const rnd = (k) => hashInt(k * 7 + 3, k * 13 + 5);
    for (let b = 0; b < 9; b++) {
      const a = rnd(b) * Math.PI * 2,
        r = 0.02 + 0.09 * rnd(b + 40),
        bx = Math.cos(a) * r,
        bz = Math.sin(a) * r;
      const h = 0.55 + 0.45 * rnd(b + 80),
        lean = 0.12 + 0.3 * rnd(b + 120),
        la = rnd(b + 160) * Math.PI * 2,
        face = rnd(b + 200) * Math.PI;
      const lx = Math.cos(la),
        lz = Math.sin(la),
        wx = Math.cos(face),
        wz = Math.sin(face),
        W0 = 0.016 + 0.01 * rnd(b + 240);
      const seg = [0, 0.38, 0.72, 1];
      for (let k = 0; k < 4; k++) {
        const t = seg[k],
          wdt = W0 * (1 - t * 0.92),
          bend = lean * t * t * h,
          y = h * t * (1 - 0.15 * lean * t);
        const cx = bx + lx * bend,
          cz = bz + lz * bend;
        if (k < 3) {
          pos.push(cx - wx * wdt, y, cz - wz * wdt, cx + wx * wdt, y, cz + wz * wdt);
          uv.push(0, t, 1, t);
        } else {
          pos.push(cx, y, cz);
          uv.push(0.5, 1);
        }
      }
      idx.push(
        vb,
        vb + 1,
        vb + 2,
        vb + 1,
        vb + 3,
        vb + 2,
        vb + 2,
        vb + 3,
        vb + 4,
        vb + 3,
        vb + 5,
        vb + 4,
        vb + 4,
        vb + 5,
        vb + 6,
      );
      vb += 7;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        pos.map((v, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    patch(m, {
      sky: 1,
      vertMain: `{ vec4 ip = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float sw = sin(uTime * 1.9 + ip.x * 0.37 + ip.z * 0.23) + 0.5 * sin(uTime * 3.1 + ip.x * 0.9);
        transformed.xz += vec2(0.05, 0.035) * sw * uv.y * uv.y;
        // fewer and shorter towards the edge of the patch, so there is no line where the grass starts
        float dc = distance(ip.xz, cameraPosition.xz); transformed *= 1.0 - smoothstep(26.0, 44.0, dc);
        transformed.y *= mix(0.2, 1.0, smoothstep(1.8, 3.4, distance(ip.xz, vec2(uCarX, uCarZ)))) * (1.0 - 0.5 * uSlush); }`, // wet snow weighs the blades down   // pressed flat under and right around the car, so its wheels show
      colorFrag: `diffuseColor.rgb *= mix(0.93, 1.03, vUv.y);   // the ground colour at the root, a little lighter at the tip
        if (uSlush > 0.004) { float nzS = fbm(vWP.xz * 0.45 + 3.0) * 0.75 + vnoise(vWP.xz * 3.1) * 0.25, cS = uSlush;   // slush on the lawn under it (as in SNOW_GLSL): white low down, green tips poking through
          float covS = smoothstep(1.02 - cS, 1.14 - cS, nzS + 0.3 * cS); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.8, 0.84), covS * (0.9 - 0.6 * vUv.y)); }`,
      // street lamps light the blades like the ground; a little of their own colour so tufts in deep shade still read
      emissive: 'totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 2.4 + diffuseColor.rgb * 0.07 * vUv.y;',
    });
    m.onBeforeCompile = ((old) => (sh) => {
      old(sh);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvUv = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUv;')
        .replace(
          '#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);   // lit like the ground under it, from either side',
        );
    })(m.onBeforeCompile);
    this.max = 20000;
    this.mesh = new THREE.InstancedMesh(g, m, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.receiveShadow = true; // in the shade of a tree the blades darken with the ground
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.c = new THREE.Color();
  }
  grassAt(x, z) {
    const j = Math.floor(((x - this.x0) / this.w) * this.mw),
      i = Math.floor(((z - this.z0) / this.d) * this.mh);
    this.exact = false;
    if (i < 0 || j < 0 || i >= this.mh || j >= this.mw) return -1;
    const k = i * this.mw + j;
    if (this.mask[k]) {
      this.exact = true;
      return k;
    }
    // the map's cells are about 6 m, so cells by a road take the road's colour: take the nearest green within two cells
    // (the caller still keeps blades off the road itself)
    for (let r = 1; r <= 2; r++)
      for (let di = -r; di <= r; di++)
        for (let dj = -r; dj <= r; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const ii = i + di,
            jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= this.mh || jj >= this.mw) continue;
          const kk = ii * this.mw + jj;
          if (this.mask[kk]) return kk;
        }
    return -1;
  }
  // One tile's blades, worked out once and kept, in the order of their hash index: a far tile shows only the first
  // few, a near tile more. A tile works out only as many as it shows (upto, a hash index) and goes on from there when
  // it comes closer, so the tiles that appear at the far edge as the car moves cost a fraction of a full tile. The
  // short filler blades between the tufts are a second set, for tiles by the camera.
  tile(tx, tz, filler, plain = false, upto = Infinity) {
    // plain: every blade through every test, no whole-tile looks (kept for the check)
    const key = tx + ',' + tz + (filler ? 'f' : ''),
      k0 = filler ? 230 : 0,
      k1 = filler ? 380 : 230;
    let t = plain ? null : this.tiles.get(key);
    if (!t) {
      const W = this.W,
        bx0 = tx * TILE - 0.5,
        bz0 = tz * TILE - 0.5,
        bx1 = bx0 + TILE + 1,
        bz1 = bz0 + TILE + 1;
      // one look for the whole tile first: whether a shore crosses it, which road pieces come near it (within the
      // verge test's 3 m of their widest edge, or of drawn blacktop), and whether any building (the lawn test reaches
      // 6 m) or sidewalk is listed near; a blade clear of them needs none of those tests
      t = {
        tx,
        tz,
        filler,
        plain,
        k: k0,
        n: 0,
        mats: new Float32Array(16 * (k1 - k0)),
        cols: new Float32Array(3 * (k1 - k0)),
        ks: [],
        wet: plain ? 'edge' : W.water.boxState(bx0, bz0, bx1, bz1),
        near: plain ? null : W.R.piecesNear(bx0, bz0, bx1, bz1, 3.3),
        bNear: plain || W.B.anyNear(bx0 - 6, bz0 - 6, bx1 + 6, bz1 + 6),
        blook: null,
        swNear: plain || W.SW.anyNear(bx0, bz0, bx1, bz1),
      };
      t.wetAt = plain ? (x, z) => W.water.at(x, z) : t.wet === 'edge' ? W.water.boxAt(bx0, bz0, bx1, bz1) : null; // a shore crosses it: the shore pieces in its band
      if (!plain && t.bNear) t.blook = W.B.look(bx0, bz0, bx1, bz1, 6); // the buildings and their edges near this tile, for the blade tests below
      if (!plain) {
        if (this.tiles.size > 900) this.tiles.clear();
        this.tiles.set(key, t);
      }
    }
    const W = this.W,
      end = Math.min(k1, upto),
      { near, bNear, blook, swNear, wet, wetAt } = t;
    for (let k = t.k; k < end; k++) {
      t.k = k + 1;
      const x = (tx + hashInt(tx * 31 + k, tz * 17)) * TILE,
        z = (tz + hashInt(tx * 13, tz * 29 + k)) * TILE;
      const gk = this.grassAt(x, z);
      if (gk < 0) continue;
      // cheapest tests first
      const rn = plain || W.R.nearPiece(near, x, z);
      // a tuft blade asks once how far it is inside a road with the verge's 3 m margin: more than 2.85 m inside that
      // is inside the road with the 0.15 m margin, the same answer as asking for that separately (the margin adds
      // the same to every depth)
      let v3 = null;
      if (rn && !plain && !filler) {
        v3 = W.R.blocks(x, z, 3.0);
        if (v3 && v3.depth > 2.85) continue;
      } else if (rn && W.R.blocks(x, z, 0.15)) continue;
      if (bNear && (blook ? W.B.insideIn(blook, x, z) : W.B.insideAny(x, z, null))) continue;
      if (rn && W.R.drawnY(x, z, W.T.H(x, z) + 1.5, 3, false, true) !== null) continue; // nothing on a paved median or other drawn blacktop
      if (swNear && W.SW.near(x, z, 0.15, true)) continue;
      if (!this.exact && wet !== 'dry' && (wet === 'wet' || wetAt(x, z))) continue; // only spots taken from a green cell nearby can be in water
      // taller on verges by the road, short mown lawn by buildings, in between elsewhere; filler blades are short
      const hr = hashInt(k * 7 + tx, tz * 3),
        verge = !filler && rn && (plain ? !!W.R.blocks(x, z, 3.0) : !!v3),
        lawn = !filler && !verge && bNear && (blook ? W.B.nearIn(blook, x, z, 6) : !!W.B.collide(x, z, 6, null));
      const hgt = filler ? 0.06 + 0.07 * hr : verge ? 0.3 + 0.28 * hr : lawn ? 0.09 + 0.08 * hr : 0.16 + 0.2 * hr;
      const wide = (filler ? 1.3 : 0.8) + 0.5 * hashInt(tz, k * 5 + tx),
        rot = hashInt(tx, k * 11 + tz) * Math.PI * 2;
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), rot);
      this.s.set(wide, hgt, wide);
      this.m4.compose(this.v.set(x, W.T.H(x, z) - 0.02, z), this.q, this.s);
      t.mats.set(this.m4.elements, 16 * t.n);
      const r = this.col[3 * gk] / 255,
        g = this.col[3 * gk + 1] / 255,
        bl = this.col[3 * gk + 2] / 255,
        f = 0.94 + 0.12 * hashInt(k, tx * 5 + tz);
      // the ground's own colour (its shader takes 0.86 of the map)
      t.cols[3 * t.n] = Math.pow(r, 2.2) * f * 0.86;
      t.cols[3 * t.n + 1] = Math.pow(g, 2.2) * f * 0.88;
      t.cols[3 * t.n + 2] = Math.pow(bl, 2.2) * f * 0.8;
      t.ks.push(k);
      t.n++;
    }
    return t;
  }
  update(cx, cz) {
    this.mesh.visible = this.on;
    if (!this.on) return;
    if (!this.tiles) this.tiles = new Map();
    const ti = Math.floor(cx / TILE),
      tj = Math.floor(cz / TILE),
      key = ti + ',' + tj + ',' + this.density;
    if (key === this.key) return;
    // each tile shows the first lim blades by hash index: dense by the camera, thinning out smoothly with distance
    // (the shader shrinks the far ones too); nearest tiles first, and after the first fill (key empty: build
    // everything) stop after about 4 ms and finish next frame
    const want = [];
    for (let a = -R; a <= R; a++)
      for (let b = -R; b <= R; b++) {
        const dt = Math.hypot(a, b);
        if (dt > R + 0.5) continue;
        want.push([dt, a, b, false, Math.round(230 * this.density * (dt < 2 ? 1 : Math.max(0.18, 1 - (dt - 2) / (R - 1.2))))]);
        if (dt < 3.2) want.push([dt, a, b, true, 230 + Math.round(150 * this.density)]);
      }
    want.sort((p, q) => p[0] - q[0]);
    const t0 = performance.now();
    let pending = false;
    for (const w of want) {
      const [, a, b, f, lim] = w,
        t = this.tiles.get(ti + a + ',' + (tj + b) + (f ? 'f' : ''));
      if (t && t.k >= Math.min(lim, f ? 380 : 230)) continue;
      if (this.key !== '' && performance.now() - t0 > 4) {
        pending = true;
        break;
      }
      this.tile(ti + a, tj + b, f, false, lim);
    }
    if (pending) return; // the blades shown stay as they are until the new ring is complete (copying them all again each frame cost more than building)
    const IM = this.mesh.instanceMatrix.array,
      IC = this.mesh.instanceColor.array;
    let n = 0;
    const put = (t, lim) => {
      for (let i = 0; i < t.n && n < this.max; i++) {
        if (t.ks[i] >= lim) break;
        IM.set(t.mats.subarray(16 * i, 16 * i + 16), 16 * n);
        IC[3 * n] = t.cols[3 * i];
        IC[3 * n + 1] = t.cols[3 * i + 1];
        IC[3 * n + 2] = t.cols[3 * i + 2];
        n++;
      }
    };
    for (const [, a, b, f, lim] of want) {
      const t = this.tiles.get(ti + a + ',' + (tj + b) + (f ? 'f' : ''));
      if (t) put(t, lim);
    }
    this.key = key;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
