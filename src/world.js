import * as THREE from 'three';
import { Terrain, groundMaterial } from './terrain.js';
import { Roads, roadMaterial, junctionMaterial, patchRoadUv } from './roads.js';
import { Buildings, buildingMaterial } from './buildings.js';
import { Trees, waterMaterial, waterGeometry, WaterIndex } from './nature.js';
import { TreeKit, buildTreeMeshes } from './trees.js';
import { fitTerrainToRoads, seatRoads, coverReport } from './roadfit.js';
import { roundRoads, roundPaths } from './bends.js';
import { buildSkyMap } from './skylight.js';
import { Props } from './props.js';
import { Sidewalks, sidewalkMaterial } from './sidewalks.js';
import { U, hashInt } from './shared.js';

export const CH = 64;   // terrain cells per chunk (512 m)

export class World {
  constructor(D, scene, landTex) {
    this.D = D; this.scene = scene;
    // round the bends of every road and sidewalk line first, so everything below uses the same smooth lines
    this.rounded = /[?&]noround/.test(location.search) ? 0 : roundRoads(D.roads.edges) + roundPaths(D.sidewalks || []);
    this.fitted = /[?&]nofit/.test(location.search) ? 0 : fitTerrainToRoads(D.heights, D.meta.terrain, D.roads.edges);   // before anything reads the ground (?nofit: raw lidar, for comparison)
    this.T = new Terrain(D); this.R = new Roads(D, this.T); const ts0 = performance.now(); this.seated = /[?&]nofit/.test(location.search) ? 0 : seatRoads(this.T, this.R, D.water || []); this.seatMs = Math.round(performance.now() - ts0); this.B = new Buildings(D, this.T);
    this.trees = new Trees(D, this.T); // no trunk on a road or inside a building
    this.trees.setBlock((x, z) => !!this.R.blocks(x, z, 0.9) || !!this.B.insideAny(x, z, null)); this.water = new WaterIndex(D.water);
    this.props = new Props(D, this.T, this.R, scene, this.B); this.SW = new Sidewalks(D, this.T, this.R); this.swSeated = /[?&]nofit/.test(location.search) ? 0 : this.SW.seat();
    // open sky and tree crowns over every spot, for the sky light of the ground, roads and sidewalks
    { const t0 = performance.now(); const sk = buildSkyMap(this.T, this.B, this.trees); U.uSkyMap.value = sk.tex; U.uSkyExt.value.copy(sk.ext); this.sky = sk; this.skyMs = Math.round(performance.now() - t0); }
    const [x0, z0, x1, z1] = D.meta.extent; this.ext = D.meta.extent;
    U.uExtent.value.set(x0, z0, x1 - x0, z1 - z0);
    const lamp = this.props.lampLight(this.ext, D); U.uLampMap.value = lamp.tex; this.lampGlow = lamp.glow; scene.add(lamp.glow);
    this.mats = { ground: groundMaterial(landTex), road: patchRoadUv(roadMaterial()), junction: junctionMaterial(),
      bridge: new THREE.MeshLambertMaterial({ color: 0x9a9890 }), building: buildingMaterial(), water: waterMaterial(), sidewalk: sidewalkMaterial() };
    this.mats.building.shadowSide = THREE.BackSide;   // closed meshes: no self-shadow acne
    this.kit = new TreeKit(); this.treeDetail = 0;
    const t = D.meta.terrain; this.cw = Math.ceil((t.nx - 1) / CH); this.chh = Math.ceil((t.nz - 1) / CH);
    this.chunks = [];
    for (let ci = 0; ci < this.chh; ci++) for (let cj = 0; cj < this.cw; cj++) {
      const x0c = t.x0 + cj * CH * t.cell, z0c = t.z0 + ci * CH * t.cell;
      this.chunks.push({ ci, cj, x0: x0c, z0: z0c, cx: x0c + CH * t.cell / 2, cz: z0c + CH * t.cell / 2, edges: [], nodes: [], buildings: [], sidewalks: [], props: [], water: [], lod: -1, terrain: null, built: false, treeLod: -1, trees: [], group: null });
    }
    const chunkOf = (x, z) => { const cj = Math.min(this.cw - 1, Math.max(0, Math.floor((x - t.x0) / (CH * t.cell)))), ci = Math.min(this.chh - 1, Math.max(0, Math.floor((z - t.z0) / (CH * t.cell)))); return this.chunks[ci * this.cw + cj]; };
    this.chunkOf = chunkOf;
    this.R.edges.forEach((e, i) => { const k = Math.floor(e.pts.length / 4) * 2; chunkOf(e.pts[k], e.pts[k + 1]).edges.push(i); });
    for (let i = 0; i < this.R.nodes.length / 2; i++) chunkOf(this.R.nodes[2 * i], this.R.nodes[2 * i + 1]).nodes.push(i);
    this.B.list.forEach((b, i) => chunkOf(b.cx, b.cz).buildings.push(i));
    for (let i = 0; i < this.props.n; i++) chunkOf(this.props.p[3 * i], this.props.p[3 * i + 1]).props.push(i);
    // water larger than a chunk (Lake Sammamish, the river) is built once and always drawn; smaller shapes go
    // with the chunk that holds them, so they stream in and out with it
    const span = CH * t.cell, big = [];
    D.water.forEach((w, i) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < w.ext.length; k += 2) { x0 = Math.min(x0, w.ext[k]); x1 = Math.max(x1, w.ext[k]); z0 = Math.min(z0, w.ext[k + 1]); z1 = Math.max(z1, w.ext[k + 1]); }
      if (x1 - x0 > span || z1 - z0 > span) big.push(w); else chunkOf((x0 + x1) / 2, (z0 + z1) / 2).water.push(i); });
    this.bigWater = big;
    this.SW.list.forEach((p, i) => chunkOf(p[0], p[1]).sidewalks.push(i));
    this.queue = []; this.viewDist = 2200; this.treeNear = 420; this.treeDensity = 1;
    this.terrainGroup = new THREE.Group(); scene.add(this.terrainGroup);
    if (big.length) { const bw = new THREE.Mesh(waterGeometry(big), this.mats.water); bw.frustumCulled = true; scene.add(bw); this.bigWaterMesh = bw; }
  }
  // car physics hooks ----------------------------------------------------
  // the height of what is drawn at (x, z): ground, or the topmost road surface not far over yHint
  surfaceY(x, z, yHint = Infinity, above = 1.6) {
    const g = this.T.H(x, z), r = this.R.drawnY(x, z, yHint, above);
    return r !== null && r > g - 0.5 ? Math.max(r, g) : g;
  }
  ground(x, z, y) {
    // the drawn surface at most about 1 m above the car: a kerb or a steep ramp, never a deck overhead
    let gy = this.surfaceY(x, z, y === undefined ? Infinity : y + 0.6, 0.5); const s = this.R.surface(x, z, y);
    const res = { y: gy, onRoad: s.onRoad, water: false, waterLevel: 0, road: s.n };
    if (!s.onRoad || (s.n && !(s.n.e.fl & 2) && s.y === null)) {
      if (!s.onRoad) { const w = this.water.at(x, z);
        if (w && w.kind === 3) { res.water = true; res.waterLevel = gy + 0.75; res.y = gy - 0.3; }   // a river or creek: the ground under it is already lowered
        else if (w && w.kind !== 1 && gy < w.level + 0.6) { res.water = true; res.waterLevel = w.level; res.y = Math.min(gy, w.level) - 0.9; } }
    }
    return res;
  }
  normal(x, z, out) { return this.T.normal(x, z, out); }
  // chunk streaming --------------------------------------------------------
  update(cx, cz, budgetMs = 6) {
    const t0 = performance.now(); const vd = this.viewDist;
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - cx, c.cz - cz);
      const lod = d < 1100 ? 1 : d < 2200 ? 2 : d < 3600 ? 4 : 8;   // full detail wherever roads are seen up close
      if (lod !== c.lod) {
        const g = this.T.chunkGeometry(c.ci * CH, c.cj * CH, CH, lod);
        if (c.terrain) { c.terrain.geometry.dispose(); c.terrain.geometry = g; } else { c.terrain = new THREE.Mesh(g, this.mats.ground); c.terrain.receiveShadow = true; this.terrainGroup.add(c.terrain); }
        c.lod = lod;
      }
      const want = d < vd + 300;
      if (want && !c.built && !c.queued) { c.queued = true; this.queue.push(c); }
      if (!want && c.built) this.unbuild(c);
      if (c.built) {
        const tl = d < 210 ? Math.max(0, this.treeDetail) : d < this.treeNear ? 1 : d < vd * 0.8 + 260 ? 2 : 3;
        if (tl !== c.treeLod) this.buildTrees(c, tl);
      }
    }
    this.queue.sort((a, b) => Math.hypot(a.cx - cx, a.cz - cz) - Math.hypot(b.cx - cx, b.cz - cz));
    while (this.queue.length && performance.now() - t0 < budgetMs) { const c = this.queue.shift(); c.queued = false; const d = Math.hypot(c.cx - cx, c.cz - cz); if (d < vd + 300 && !c.built) this.build(c); }
  }
  build(c) {
    const g = c.group = new THREE.Group();
    if (c.edges.length) {
      const m = new THREE.Mesh(this.R.buildGeometry(c.edges), this.mats.road); m.receiveShadow = true; g.add(m);
      const sg = this.R.skirtGeometry(c.edges); if (sg) { const sk = new THREE.Mesh(sg, this.mats.ground); sk.receiveShadow = true; g.add(sk); }   // banks by road edges
      const br = c.edges.filter((ei) => this.R.edges[ei].fl & 2);
      if (br.length) { const b = new THREE.Mesh(this.R.bridgeGeometry(br), this.mats.bridge); b.castShadow = true; b.receiveShadow = true; g.add(b); }
    }
    if (c.nodes.length) { const j = new THREE.Mesh(this.R.junctionGeometry(c.nodes), this.mats.junction); j.receiveShadow = true; g.add(j); }
    if (c.buildings.length) { const b = new THREE.Mesh(this.B.buildGeometry(c.buildings), this.mats.building); b.castShadow = true; b.receiveShadow = true; g.add(b); }
    if (c.sidewalks.length) { const sw = new THREE.Mesh(this.SW.buildGeometry(c.sidewalks), this.mats.sidewalk); sw.receiveShadow = true; g.add(sw); }
    if (c.water.length) { const w = new THREE.Mesh(waterGeometry(c.water.map((i) => this.D.water[i])), this.mats.water); g.add(w); }
    for (const m of this.props.chunkMeshes(c.props)) g.add(m);
    this.scene.add(g); c.built = true; c.treeLod = -1;
  }
  buildTrees(c, lod) {
    for (const m of c.trees) { c.group.remove(m); m.dispose(); }
    c.trees = [];
    if (lod < 3) {
      if (!c.treeList) c.treeList = this.trees.chunkTrees(c.ci * CH, c.cj * CH, CH);
      let list = c.treeList;
      const keep = lod === 0 ? this.treeDensity : lod === 1 ? this.treeDensity * 0.85 : this.treeDensity * 0.7;
      if (keep < 0.99) { list = []; for (let i = 0; i < c.treeList.length; i += 4) if (((i >> 2) * 0.618034) % 1 < keep) list.push(c.treeList[i], c.treeList[i + 1], c.treeList[i + 2], c.treeList[i + 3]); }
      c.trees = buildTreeMeshes(list, this.kit, lod, this.T, hashInt);
      for (const m of c.trees) c.group.add(m);
    }
    c.treeLod = lod;
  }
  restoreProps() { const cs = new Set(this.props.restore().map(([x, z]) => this.chunkOf(x, z))); for (const c of cs) if (c.built) this.unbuild(c); }
  unbuild(c) {
    if (!c.group) return;
    this.scene.remove(c.group);
    c.group.traverse((o) => { if (o.isMesh && o.geometry && !o.isInstancedMesh) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.props.forget(c.props);
    c.group = null; c.built = false; c.trees = []; c.treeLod = -1;
  }
  // test hook: one tree of each species in a row (near models), for screenshots
  gallery(x, z, dx = 1, dz = 0, gap = 13) {
    const grp = new THREE.Group(); const m4 = new THREE.Matrix4();
    this.kit.near.forEach((g, i) => { const im = new THREE.InstancedMesh(g, this.kit.mat, 1); const px = x + dx * gap * i, pz = z + dz * gap * i; m4.makeTranslation(px, this.T.H(px, pz) - 0.2, pz); im.setMatrixAt(0, m4); im.castShadow = true; grp.add(im); });
    this.scene.add(grp); return grp;
  }
  coverReport(levels, tol, dense) { return coverReport(this, levels, tol, dense); }
}
