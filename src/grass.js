import * as THREE from 'three';
import { patch, hashInt } from './shared.js';
// Grass tufts near the camera: real blades where the ground is grass, swaying in the wind, so the ground beside
// the road has depth up close. Placed in 8 m tiles around the camera, the same way every time (hashed by
// tile), never on a road, sidewalk, path, building or water. Off on Low quality.
const TILE = 8, R = 6;                      // tiles each way: about 48 m around the camera
export class Grass {
  constructor(scene, world, landImg) {
    this.W = world; this.on = true; this.density = 1; this.key = '';
    // which spots are grass: green on the land map and not a road or path (the land map's alpha)
    const S = 2048, h = Math.round(S * landImg.height / landImg.width);
    const cv = document.createElement('canvas'); cv.width = S; cv.height = h; const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(landImg, 0, 0, S, h); const px = cx.getImageData(0, 0, S, h).data;
    this.mw = S; this.mh = h; this.mask = new Uint8Array(S * h); this.col = new Uint8Array(S * h * 3);
    for (let k = 0; k < S * h; k++) { const r = px[4 * k], g = px[4 * k + 1], b = px[4 * k + 2], a = px[4 * k + 3];
      if (a > 200 && g > r + 6 && g > b + 6) { this.mask[k] = 1; this.col[3 * k] = r; this.col[3 * k + 1] = g; this.col[3 * k + 2] = b; } }
    const e = world.ext; this.x0 = e[0]; this.z0 = e[1]; this.w = e[2] - e[0]; this.d = e[3] - e[1];
    // one tuft: three crossed blades, narrowing to a tip
    const pos = [], uv = [];
    for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3, cxs = Math.cos(a) * 0.06, sn = Math.sin(a) * 0.06;
      pos.push(-cxs, 0, -sn, cxs, 0, sn, cxs * 0.2, 1, sn * 0.2, -cxs, 0, -sn, cxs * 0.2, 1, sn * 0.2, -cxs * 0.2, 1, -sn * 0.2);
      uv.push(0, 0, 1, 0, 0.6, 1, 0, 0, 0.6, 1, 0.4, 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    patch(m, { sky: 1,
      vertMain: `{ vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float sw = sin(uTime * 1.9 + ip.x * 0.37 + ip.z * 0.23) + 0.5 * sin(uTime * 3.1 + ip.x * 0.9);
        transformed.xz += vec2(0.06, 0.04) * sw * uv.y * uv.y; }`,
      colorFrag: 'diffuseColor.rgb *= mix(0.78, 1.18, vUv.y);',
      emissive: 'totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 2.4;' });   // street lamps light the blades like the ground
    m.onBeforeCompile = ((old) => (sh) => { old(sh); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvUv = uv;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vUv;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);   // lit like the ground under it, from either side'); })(m.onBeforeCompile);
    this.max = (2 * R + 1) * (2 * R + 1) * 140;
    this.mesh = new THREE.InstancedMesh(g, m, this.max); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0; scene.add(this.mesh);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color();
  }
  grassAt(x, z) {
    const j = Math.floor((x - this.x0) / this.w * this.mw), i = Math.floor((z - this.z0) / this.d * this.mh);
    if (i < 0 || j < 0 || i >= this.mh || j >= this.mw) return -1; const k = i * this.mw + j; return this.mask[k] ? k : -1;
  }
  update(cx, cz) {
    this.mesh.visible = this.on; if (!this.on) return;
    const ti = Math.floor(cx / TILE), tj = Math.floor(cz / TILE), key = ti + ',' + tj + ',' + this.density;
    if (key === this.key) return; this.key = key;
    const W = this.W, per = Math.round(140 * this.density); let n = 0;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const tx = ti + a, tz = tj + b; if (a * a + b * b > R * R + 1) continue;
      for (let k = 0; k < per; k++) {
        const x = (tx + hashInt(tx * 31 + k, tz * 17)) * TILE, z = (tz + hashInt(tx * 13, tz * 29 + k)) * TILE;
        const gk = this.grassAt(x, z); if (gk < 0) continue;
        if (W.R.blocks(x, z, 0.4) || W.B.insideAny(x, z, null) || W.water.at(x, z)) continue;
        if (W.SW.near(x, z, 0.5)) continue;
        const hgt = 0.14 + 0.22 * hashInt(k * 7 + tx, tz * 3), rot = hashInt(tx, k * 11 + tz) * Math.PI;
        this.q.setFromAxisAngle(this.v.set(0, 1, 0), rot); this.s.set(1, hgt, 1);
        this.m4.compose(this.v.set(x, W.T.H(x, z) - 0.03, z), this.q, this.s); this.mesh.setMatrixAt(n, this.m4);
        const r = this.col[3 * gk] / 255, g = this.col[3 * gk + 1] / 255, bl = this.col[3 * gk + 2] / 255, f = 0.9 + 0.3 * hashInt(k, tx * 5 + tz);
        // the ground's own colour (its shader takes 0.86 of the map)
        this.c.setRGB(Math.pow(r, 2.2) * f * 0.86, Math.pow(g, 2.2) * f * 0.95, Math.pow(bl, 2.2) * f * 0.7); this.mesh.setColorAt(n, this.c);
        if (++n >= this.max) break;
      }
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true;
  }
}
