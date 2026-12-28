import * as THREE from 'three';
import { patch } from './shared.js';

export class Terrain {
  constructor(D) {
    const t = D.meta.terrain;
    this.t = t;
    this.h = D.heights;
    this.x0 = t.x0;
    this.z0 = t.z0;
    this.nx = t.nx;
    this.nz = t.nz;
    this.cell = t.cell;
    this.ext = D.meta.extent;
  }
  H(x, z) {
    let fx = (x - this.x0) / this.cell,
      fz = (z - this.z0) / this.cell;
    fx = Math.min(Math.max(fx, 0), this.nx - 1.001);
    fz = Math.min(Math.max(fz, 0), this.nz - 1.001);
    const j = fx | 0,
      i = fz | 0,
      u = fx - j,
      v = fz - i,
      n = this.nx,
      h = this.h,
      k = i * n + j;
    // split the cell the same way the mesh does, so the car sits exactly on the drawn triangles
    if (u + v < 1) return h[k] + (h[k + 1] - h[k]) * u + (h[k + n] - h[k]) * v;
    return h[k + n + 1] + (h[k + n] - h[k + n + 1]) * (1 - u) + (h[k + 1] - h[k + n + 1]) * (1 - v);
  }
  normal(x, z, out) {
    const e = 2.0;
    out.set(this.H(x - e, z) - this.H(x + e, z), 2 * e, this.H(x, z - e) - this.H(x, z + e)).normalize();
    return out;
  }
  // height of a vertex of the coarser meshes (2, 4 or 8 cells per quad): the lidar node itself, so the far ground
  // keeps its real shape and roads stay level with it (roads are drawn a little in front of the far ground instead)
  coarseVertex(i, j, step) {
    const nx = this.nx,
      nz = this.nz;
    i = Math.min(Math.max(i, 0), nz - 1);
    j = Math.min(Math.max(j, 0), nx - 1);
    return this.h[i * nx + j];
  }
  // the ground exactly as a chunk mesh at this step draws it (step 1 is H)
  drawnH(x, z, step = 1) {
    if (step <= 1) return this.H(x, z);
    const c = this.cell,
      fx = (x - this.x0) / c / step,
      fz = (z - this.z0) / c / step;
    const J = Math.floor(fx),
      I = Math.floor(fz),
      u = fx - J,
      v = fz - I,
      i = I * step,
      j = J * step;
    const a = this.coarseVertex(i, j, step),
      b = this.coarseVertex(i, j + step, step),
      d = this.coarseVertex(i + step, j, step),
      e = this.coarseVertex(i + step, j + step, step);
    if (u + v < 1) return a + (b - a) * u + (d - a) * v;
    return e + (d - e) * (1 - u) + (b - e) * (1 - v);
  }
  inside(x, z, m = 0) {
    const [a, b, c, d] = this.ext;
    return x > a + m && x < c - m && z > b + m && z < d - m;
  }
  // Mesh for the cells [i0..i0+n) x [j0..j0+n) at the given step (1, 2, 4 or 8 cells per quad), with a skirt.
  chunkGeometry(i0, j0, n, step) {
    const nx = this.nx,
      nz = this.nz,
      h = this.h,
      c = this.cell;
    const i1 = Math.min(i0 + n, nz - 1),
      j1 = Math.min(j0 + n, nx - 1);
    const rows = Math.floor((i1 - i0) / step) + 1,
      cols = Math.floor((j1 - j0) / step) + 1;
    const pos = new Float32Array((rows * cols + 2 * (rows + cols)) * 3),
      nor = new Float32Array(pos.length);
    const H = (i, j) => h[Math.min(i, nz - 1) * nx + Math.min(j, nx - 1)];
    let p = 0;
    const put = (i, j, drop) => {
      const y = step > 1 ? this.coarseVertex(i, j, step) : H(i, j);
      pos[p] = this.x0 + j * c;
      pos[p + 1] = y - drop;
      pos[p + 2] = this.z0 + i * c;
      const dx = H(i, Math.max(j - 1, 0)) - H(i, j + 1),
        dz = H(Math.max(i - 1, 0), j) - H(i + 1, j);
      const l = Math.hypot(dx, 2 * c, dz);
      nor[p] = dx / l;
      nor[p + 1] = (2 * c) / l;
      nor[p + 2] = dz / l;
      p += 3;
    };
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) put(i0 + r * step, j0 + q * step, 0);
    const idx = [];
    for (let r = 0; r < rows - 1; r++)
      for (let q = 0; q < cols - 1; q++) {
        const a = r * cols + q,
          b = a + 1,
          d = a + cols,
          e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    // skirts
    const edge = (list) => {
      const start = p / 3;
      for (const [r, q] of list) put(i0 + r * step, j0 + q * step, 4);
      for (let k = 0; k < list.length - 1; k++) {
        const a = list[k][0] * cols + list[k][1],
          b = list[k + 1][0] * cols + list[k + 1][1],
          s = start + k,
          t = start + k + 1;
        idx.push(a, s, b, b, s, t, a, b, s, b, t, s);
      }
    };
    const top = [],
      bot = [],
      lef = [],
      rig = [];
    for (let q = 0; q < cols; q++) {
      top.push([0, q]);
      bot.push([rows - 1, q]);
    }
    for (let r = 0; r < rows; r++) {
      lef.push([r, 0]);
      rig.push([r, cols - 1]);
    }
    edge(top);
    edge(bot);
    edge(lef);
    edge(rig);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, p), 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function groundMaterial(landTex) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  return patch(m, {
    sky: 1,
    snow: 1,
    // clumps of grass and small hollows of soil: a few centimetres, felt in the light
    bump: 'return 0.05 * vnoise(p * 1.6) + 0.025 * vnoise(p * 5.5) + 0.012 * vnoise(p * 17.0);',
    uniforms: { uLand: { value: landTex } },
    colorFrag: /* glsl */ `
      vec2 jit = vec2(vnoise(vWP.xz * 0.11), vnoise(vWP.zx * 0.11 + 7.0)) - 0.5;    // wobble the 3 m texels so edges look organic, not blurred
      vec2 luv = (vWP.xz + jit * 3.2 - uExtent.xy) / uExtent.zw;
      vec4 lm = texture2D(uLand, luv);
      vec3 land = pow(lm.rgb, vec3(2.2));
      float camD = length(vWP.xz - cameraPosition.xz);
      float roadA = smoothstep(0.7, 0.52, lm.a);     // paths (alpha 191) are drawn as 3D ribbons instead
      land = mix(land, pow(vec3(0.31, 0.31, 0.34), vec3(2.2)), roadA * smoothstep(1400.0, 2400.0, camD));   // far roads (beyond the 3D ones)
      float n1 = fbm(vWP.xz * 0.06), n2 = vnoise(vWP.xz * 0.9);
      float green = clamp(land.g - max(land.r, land.b), 0.0, 1.0);
      land *= 0.82 + 0.32 * n1 + 0.08 * n2;
      land = mix(land, land * vec3(1.05, 1.1, 0.8), green * vnoise(vWP.xz * 0.013));
      // close up: grass tufts, clover patches and soil specks so the ground doesn't look smeared
      float near = 1.0 - smoothstep(40.0, 140.0, camD);
      float tuft = vnoise(vWP.xz * 4.0) * 0.6 + vnoise(vWP.xz * 11.0) * 0.4;
      float patchN = smoothstep(0.55, 0.75, vnoise(vWP.xz * 0.35 + 3.0));
      land *= mix(1.0, 0.8 + 0.4 * tuft, near * (0.4 + 0.6 * green / (green + 0.02)));
      land = mix(land, land * vec3(0.85, 1.08, 0.75), near * patchN * green * 8.0 * 0.12);
      // painted water (rivers that slope below their flat surface): darker and glinting
      float wet = smoothstep(0.08, 0.2, land.b - land.r) * smoothstep(0.02, 0.1, land.b - land.g * 0.7);
      vec3 vdir = normalize(cameraPosition - vWP);
      float fr = pow(1.0 - max(vdir.y, 0.0), 3.0);
      land = mix(land, mix(vec3(0.02, 0.06, 0.08), uSkyCol * 0.7, fr * 0.8 + 0.1 * vnoise(vWP.xz * 0.3 + uTime * 0.3)), wet);
      diffuseColor.rgb *= land * 0.86;`,
    emissive: `totalEmissiveRadiance += lampLight(vWP) * diffuseColor.rgb * 2.4;`,
  });
}
