import * as THREE from 'three';
// How much open sky each spot of the city sees, and how much tree crown is right above it.
// Built once at start from the ground, the buildings and the trees on the terrain grid (8 m):
//  R: sky seen from 1 m above the ground, looking out in 8 directions up to 64 m (buildings and
//     tree crowns on the horizon block part of it), 0 = none, 255 = all of it
//  G: tree crown overhead (forest cells and mapped trees), which also dims direct sun a little
// Materials read it by world position, so streets between tall buildings and roads under firs get
// less sky light than an open car park, at no cost per frame.
export function buildSkyMap(T, B, trees) {
  const st = skyMapSteps(T, B, trees);
  st.step(Infinity);
  return st.result();
}
// the same work a slice at a time: step(deadline) until it returns true (deadline: a performance.now() time), then
// result(); done() is how much of the scan is finished
export function skyMapSteps(T, B, trees) {
  const { top, crown } = skyInputs(T, B, trees),
    out = new Uint8Array(T.nx * T.nz * 2);
  let row = 0;
  return {
    step(deadline) {
      while (row < T.nz) {
        const r1 = Math.min(T.nz, row + 8);
        skyScanRows(top, T.h, crown, T.nx, T.nz, T.cell, out, row, r1);
        row = r1;
        if (performance.now() > deadline) return row >= T.nz;
      }
      return true;
    },
    done: () => row / T.nz,
    result: () => skyMapFrom(T, out),
  };
}
// The same in a background thread (a Web Worker), so the page goes on with the next steps meanwhile: returns the sky
// map at once, its numbers filled in when ready resolves, or null where the browser has no workers.
export function skyMapInWorker(T, B, trees) {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL)
    return null;
  let w;
  try {
    const src = `const scan = ${skyScanRows.toString()};\nonmessage = (e) => { const d = e.data, out = new Uint8Array(d.nx * d.nz * 2); scan(d.top, d.h, d.crown, d.nx, d.nz, d.c, out, 0, d.nz); postMessage(out, [out.buffer]); };`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    w = new Worker(url);
    URL.revokeObjectURL(url);
  } catch (e) {
    return null;
  }
  const { top, crown } = skyInputs(T, B, trees),
    h = Float32Array.from(T.h),
    map = skyMapFrom(T, new Uint8Array(T.nx * T.nz * 2));
  const ready = new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      map.data.set(e.data);
      map.tex.needsUpdate = true;
      w.terminate();
      resolve(map);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(e);
    };
  });
  w.postMessage({ top, h, crown, nx: T.nx, nz: T.nz, c: T.cell }, [top.buffer, h.buffer, crown.buffer]);
  return { map, ready };
}
// the height of the highest thing at each grid point (ground, roof or tree crown), and the crown right overhead
function skyInputs(T, B, trees) {
  const nx = T.nx,
    nz = T.nz,
    c = T.cell,
    h = T.h,
    N = nx * nz;
  const top = new Float32Array(N); // height of the highest thing in each cell (ground, roof or crown)
  const crown = new Uint8Array(N);
  for (let k = 0; k < N; k++) top[k] = h[k];
  // buildings: every cell whose centre is inside a footprint (small ones mark the cell of their first corner)
  for (const b of B.list) {
    if (b.h < 2.5) continue;
    const R = b.rings[0],
      roof = b.base + b.h;
    let ax = Infinity,
      az = Infinity,
      bx = -Infinity,
      bz = -Infinity;
    for (let k = 0; k < R.length; k += 2) {
      ax = Math.min(ax, R[k]);
      bx = Math.max(bx, R[k]);
      az = Math.min(az, R[k + 1]);
      bz = Math.max(bz, R[k + 1]);
    }
    const j0 = Math.max(0, Math.ceil((ax - T.x0) / c)),
      j1 = Math.min(nx - 1, Math.floor((bx - T.x0) / c));
    const i0 = Math.max(0, Math.ceil((az - T.z0) / c)),
      i1 = Math.min(nz - 1, Math.floor((bz - T.z0) / c));
    let any = false;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        if (!B.pointIn(b, T.x0 + j * c, T.z0 + i * c)) continue;
        const k = i * nx + j;
        if (roof > top[k]) top[k] = roof;
        any = true;
      }
    if (!any) {
      const j = Math.round((R[0] - T.x0) / c),
        i = Math.round((R[1] - T.z0) / c);
      if (i >= 0 && j >= 0 && i < nz && j < nx) {
        const k = i * nx + j;
        if (roof > top[k]) top[k] = roof;
      }
    }
  }
  // tree crowns: forest cells by density, mapped trees in their own cell
  const mask = trees.mask;
  for (let k = 0; k < N; k++) {
    const v = mask[k];
    if (!v) continue;
    const ch = v === 3 ? 22 : v === 2 ? 17 : 12;
    if (h[k] + ch > top[k]) top[k] = h[k] + ch;
    crown[k] = v === 3 ? 210 : v === 2 ? 150 : 90;
  }
  const real = trees.real;
  for (let q = 0; q < real.length; q += 4) {
    const j = Math.round((real[q] - T.x0) / c),
      i = Math.round((real[q + 1] - T.z0) / c);
    if (i < 0 || j < 0 || i >= nz || j >= nx) continue;
    const k = i * nx + j,
      ch = 9 + 5 * real[q + 3];
    if (h[k] + ch > top[k]) top[k] = h[k] + ch;
    crown[k] = Math.max(crown[k], 120);
  }
  return { top, crown };
}
// Rows i0..i1-1 of the sky map into out: for each grid point, how much sky it sees (the highest angle to the top of
// anything 8 to 64 m away, in 8 directions) and the crown overhead. Uses nothing from outside, so the same code also
// runs in the background thread.
function skyScanRows(top, h, crown, nx, nz, c, out, i0, i1) {
  const D = [
    [1, 0],
    [0.7071, 0.7071],
    [0, 1],
    [-0.7071, 0.7071],
    [-1, 0],
    [-0.7071, -0.7071],
    [0, -1],
    [0.7071, -0.7071],
  ];
  const steps = [1, 2, 3, 5, 8]; // in cells: 8 to 64 m
  // each probe as a fixed step in the grid (rounding j + x equals j + rounding x for whole j), for the cells 8 or more
  // from the edge, where no probe leaves the grid
  const OFF = new Int32Array(40),
    DIST = new Float64Array(40);
  for (let d = 0; d < 8; d++)
    for (let q = 0; q < 5; q++) {
      const s = steps[q];
      OFF[5 * d + q] = Math.round(D[d][1] * s) * nx + Math.round(D[d][0] * s);
      DIST[5 * d + q] = s * c;
    }
  for (let i = i0; i < i1; i++)
    for (let j = 0; j < nx; j++) {
      const k = i * nx + j,
        eye = top[k] > h[k] + 2.5 ? top[k] + 0.5 : h[k] + 1; // on a roof: from the roof
      let vis = 0;
      if (i >= 8 && j >= 8 && i < nz - 8 && j < nx - 8) {
        for (let d = 0; d < 8; d++) {
          let t = 0;
          for (let q = 5 * d; q < 5 * d + 5; q++) {
            const tn = (top[k + OFF[q]] - eye) / DIST[q];
            if (tn > t) t = tn;
          }
          vis += 1 - t / Math.sqrt(1 + t * t);
        } // 1 - sin(horizon angle)
      } else {
        for (let d = 0; d < 8; d++) {
          const dx = D[d][0],
            dz = D[d][1];
          let t = 0;
          for (const s of steps) {
            const jj = Math.round(j + dx * s),
              ii = Math.round(i + dz * s);
            if (ii < 0 || jj < 0 || ii >= nz || jj >= nx) break;
            const tn = (top[ii * nx + jj] - eye) / (s * c);
            if (tn > t) t = tn;
          }
          vis += 1 - t / Math.sqrt(1 + t * t);
        }
      }
      let v = vis / 8;
      if (crown[k]) v *= 1 - (crown[k] / 255) * 0.55; // the crown right overhead
      out[2 * k] = Math.round(Math.max(0, Math.min(1, v)) * 255);
      out[2 * k + 1] = crown[k];
    }
}
// the sky map's texture from its numbers (2 a grid point: sky seen, crown overhead)
export function skyMapFrom(T, out) {
  const nx = T.nx,
    nz = T.nz,
    c = T.cell;
  const tex = new THREE.DataTexture(out, nx, nz, THREE.RGFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // texel centres sit on the terrain grid points
  const ext = new THREE.Vector4(T.x0 - c / 2, T.z0 - c / 2, nx * c, nz * c);
  return { tex, ext, data: out, nx, nz };
}
