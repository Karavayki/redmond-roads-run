import * as THREE from 'three';
import { groundMaterial } from './terrain.js';
import { roadMaterial, junctionMaterial, patchRoadUv } from './roads.js';
import { buildingMaterial } from './buildings.js';
import { waterMaterial, waterGeometry } from './nature.js';
import { TreeKit, treeBuilder, TreeShadows } from './trees.js';
import { coverReport } from './roadfit.js';
import { sidewalkMaterial } from './sidewalks.js';
import { U, hashInt } from './shared.js';
// each tree's fixed lot in [0, 1): a lighter level draws the trees whose lot is under its share
const treeLot = (x, z) => hashInt(Math.round(x * 4) + 7919, Math.round(z * 4) - 104729);
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const CH = 64; // terrain cells per chunk (512 m)

// A group for map pieces that never move once built (ground, roads, buildings, trees, street furniture): the group and
// each piece added to it keep the placement they had when added, so the renderer does not work out their matrices
// again on every frame (with some 800 such pieces that was the largest single part of preparing a frame)
// (world.onAdd, when set, sees each piece as it is added: Lite gives it its plain surface before it is first drawn)
function staticGroup(world = null) {
  const g = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.add = function (...objs) {
    for (const o of objs) {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
      o.matrixWorldNeedsUpdate = true;
      if (world && world.onAdd) world.onAdd(o);
    }
    return THREE.Group.prototype.add.apply(this, objs);
  };
  return g;
}

const FAR_LOD = 8; // the outermost ground ring, drawn joined in 4 x 4 blocks (see farGround)

export class World {
  // city: the laid-out city from buildCity (city.js), which the loading screen builds a step at a time
  constructor(D, scene, landTex, city) {
    this.D = D;
    this.scene = scene;
    this.city = city;
    for (const k of ['rounded', 'fitted', 'seated', 'swSeated', 'bSeated', 'T', 'R', 'B', 'trees', 'water', 'props', 'SW', 'sky'])
      this[k] = city[k];
    U.uSkyMap.value = this.sky.tex;
    U.uSkyExt.value.copy(this.sky.ext);
    const [x0, z0, x1, z1] = D.meta.extent;
    this.ext = D.meta.extent;
    U.uExtent.value.set(x0, z0, x1 - x0, z1 - z0);
    const lamp = this.props.lampLight(this.ext, D);
    U.uLampMap.value = lamp.tex;
    this.lampGlow = lamp.glow;
    scene.add(lamp.glow);
    this.mats = {
      ground: groundMaterial(landTex),
      road: patchRoadUv(roadMaterial()),
      junction: junctionMaterial(),
      bridge: new THREE.MeshLambertMaterial({ color: 0x9a9890 }),
      building: buildingMaterial(),
      water: waterMaterial(),
      sidewalk: sidewalkMaterial(),
    };
    this.mats.building.shadowSide = THREE.BackSide; // closed meshes: no self-shadow acne
    this.kit = new TreeKit();
    this.treeDetail = 0;
    this.treeVer = 0;
    this.treeShadows = new TreeShadows(scene, this.kit);
    const t = D.meta.terrain;
    this.terrainInfo = t;
    this.cw = Math.ceil((t.nx - 1) / CH);
    this.chh = Math.ceil((t.nz - 1) / CH);
    this.chunks = [];
    for (let ci = 0; ci < this.chh; ci++)
      for (let cj = 0; cj < this.cw; cj++) {
        const x0c = t.x0 + cj * CH * t.cell,
          z0c = t.z0 + ci * CH * t.cell;
        this.chunks.push({
          ci,
          cj,
          x0: x0c,
          z0: z0c,
          cx: x0c + (CH * t.cell) / 2,
          cz: z0c + (CH * t.cell) / 2,
          edges: [],
          nodes: [],
          buildings: [],
          sidewalks: [],
          props: [],
          water: [],
          lod: -1,
          terrain: null,
          built: false,
          treeLod: -1,
          trees: [],
          group: null,
        });
      }
    const chunkOf = (x, z) => {
      const cj = Math.min(this.cw - 1, Math.max(0, Math.floor((x - t.x0) / (CH * t.cell)))),
        ci = Math.min(this.chh - 1, Math.max(0, Math.floor((z - t.z0) / (CH * t.cell))));
      return this.chunks[ci * this.cw + cj];
    };
    this.chunkOf = chunkOf;
    this.R.edges.forEach((e, i) => {
      const k = Math.floor(e.pts.length / 4) * 2;
      chunkOf(e.pts[k], e.pts[k + 1]).edges.push(i);
    });
    for (let i = 0; i < this.R.nodes.length / 2; i++) chunkOf(this.R.nodes[2 * i], this.R.nodes[2 * i + 1]).nodes.push(i);
    this.B.list.forEach((b, i) => chunkOf(b.cx, b.cz).buildings.push(i));
    for (let i = 0; i < this.props.n; i++) chunkOf(this.props.p[3 * i], this.props.p[3 * i + 1]).props.push(i);
    // water larger than a chunk (Lake Sammamish, the river) is built once and always drawn; smaller shapes go
    // with the chunk that holds them, so they stream in and out with it
    const span = CH * t.cell,
      big = [];
    D.water.forEach((w, i) => {
      let x0 = Infinity,
        x1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity;
      for (let k = 0; k < w.ext.length; k += 2) {
        x0 = Math.min(x0, w.ext[k]);
        x1 = Math.max(x1, w.ext[k]);
        z0 = Math.min(z0, w.ext[k + 1]);
        z1 = Math.max(z1, w.ext[k + 1]);
      }
      if (x1 - x0 > span || z1 - z0 > span) big.push(w);
      else chunkOf((x0 + x1) / 2, (z0 + z1) / 2).water.push(i);
    });
    this.bigWater = big;
    this.SW.list.forEach((p, i) => chunkOf(p[0], p[1]).sidewalks.push(i));
    this.queue = [];
    this.viewDist = 2200;
    this.treeNear = 420;
    this.treeDensity = 1;
    this.terrainGroup = staticGroup(this);
    scene.add(this.terrainGroup);
    if (big.length) {
      const bw = new THREE.Mesh(waterGeometry(big), this.mats.water);
      bw.frustumCulled = true;
      scene.add(bw);
      this.bigWaterMesh = bw;
    }
  }
  // car physics hooks ----------------------------------------------------
  // the height of what is drawn at (x, z): ground, or the topmost road surface not far over yHint
  surfaceY(x, z, yHint = Infinity, above = 1.6) {
    const g = this.T.H(x, z),
      r = this.R.drawnY(x, z, yHint, above);
    return r !== null && r > g - 0.5 ? Math.max(r, g) : g;
  }
  ground(x, z, y) {
    // the drawn surface at most about 1 m above the car: a kerb or a steep ramp, never a deck overhead
    let gy = this.surfaceY(x, z, y === undefined ? Infinity : y + 0.6, 0.5);
    const s = this.R.surface(x, z, y);
    const res = { y: gy, onRoad: s.onRoad, water: false, waterLevel: 0, road: s.n };
    if (!s.onRoad || (s.n && !(s.n.e.fl & 2) && s.y === null)) {
      if (!s.onRoad) {
        const w = this.water.at(x, z);
        if (w && w.kind === 3) {
          res.water = true;
          res.waterLevel = gy + 0.75;
          res.y = gy - 0.3;
        } // a river or creek: the ground under it is already lowered
        else if (w && w.kind !== 1 && gy < w.level + 0.6) {
          res.water = true;
          res.waterLevel = w.level;
          res.y = Math.min(gy, w.level) - 0.9;
        }
      }
    }
    return res;
  }
  normal(x, z, out) {
    return this.T.normal(x, z, out);
  }
  // chunk streaming --------------------------------------------------------
  // Chunk streaming. Everything a chunk needs (ground detail, roads, buildings, pavements, props, trees, and
  // throwing old meshes away) is cut into small steps, and each frame runs steps nearest-first only until its time
  // budget is spent, so a new neighbourhood builds over many frames instead of stalling a few. Detail levels switch
  // with some slack (a chunk near a ring edge does not flip back and forth), and pavements and street props, which
  // are too small to see far off, are only built within NEAR metres. A large budget (a new run, a test) builds
  // everything at once.
  update(cx, cz, budgetMs = 3) {
    // groundNear: the ground's full-detail ring (the Lite level, for drawing without a graphics chip, keeps it small:
    // every ground triangle costs the processor there)
    const t0 = performance.now(),
      vd = this.viewDist,
      gn = this.groundNear || 1100,
      NEAR = Math.min(1100, gn);
    const ring = (d) => (d < gn ? 1 : d < gn * 2 ? 2 : d < gn * 3.3 ? 4 : 8);
    const treeFar = this.treeFar || vd * 0.8 + 260; // past this, no trees (Lite keeps them close: each tree batch is a piece to draw)
    const treeFull = this.treeFull ?? 210; // nearest ring at the level's own detail (Lite uses none: its near trees are the plainer mid ones)
    const treeRing = (d) => (d < treeFull ? Math.max(0, this.treeDetail) : d < this.treeNear ? 1 : d < treeFar ? 2 : 3);
    const slack = (fn, d, cur) => {
      const a = fn(d - 60),
        b = fn(d + 60);
      return cur === a || cur === b ? cur : fn(d);
    };
    const jobs = this.jobs || (this.jobs = []);
    jobs.length = 0;
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - cx, c.cz - cz);
      c.d = d;
      const lod = c.lod < 0 ? ring(d) : slack(ring, d, c.lod);
      if (lod !== c.lod) jobs.push([c.lod < 0 ? -1 : d, 'lod', c, lod]); // a chunk with no ground at all goes first
      const want = d < vd + (c.built ? 420 : 300);
      if (want) {
        if (!c.built) {
          if (!c.steps) c.steps = this.buildSteps(c);
        } else {
          const near = c.nearBuilt ? d < NEAR + 150 : d < NEAR;
          if (near && !c.nearBuilt && !c.nearSteps) c.nearSteps = this.nearSteps(c);
          if (!near && (c.nearBuilt || c.nearSteps)) this.dropNear(c);
          const tl = c.treeLod < 0 ? treeRing(d) : slack(treeRing, d, c.treeLod);
          if (tl !== c.treeLod) jobs.push([d + 5, 'trees', c, tl]);
        }
        if (c.steps) jobs.push([d, 'build', c]);
        if (c.nearSteps) jobs.push([d + 2, 'near', c]);
      } else if (c.built || c.steps) this.unbuild(c);
    }
    for (let k = 0; k < 24 && this.trash && this.trash.length; k++) this.trash.pop().dispose(); // old meshes go a few at a time, every frame
    // far ground blocks lost in the haze (under 0.3% of their colour left) are not drawn at all; the sky behind is the haze colour
    const fd = this.scene.fog && this.scene.fog.density,
      cut = fd > 0 ? 2.4 / fd : Infinity;
    if (this.far)
      for (const b of this.far.values())
        if (b.mesh) {
          const bb = b.mesh.geometry.boundingBox;
          b.mesh.visible = Math.hypot(Math.max(bb.min.x - cx, 0, cx - bb.max.x), Math.max(bb.min.z - cz, 0, cz - bb.max.z)) < cut;
        }
    if (this.farDirty && this.farDirty.size) jobs.push([0, 'far']); // cheap (a join of small shapes), so first: until it runs, those blocks draw one by one
    if (this.trash && this.trash.length) jobs.push([1e9, 'trash']);
    jobs.sort((a, b) => a[0] - b[0]);
    let done = 0;
    const left = () => performance.now() - t0 < budgetMs || !done;
    for (const j of jobs) {
      if (!left()) break;
      const c = j[2];
      if (j[1] === 'lod') {
        const ts = performance.now();
        const g = this.T.chunkGeometry(c.ci * CH, c.cj * CH, CH, j[3]);
        this.stat('lod' + j[3], performance.now() - ts);
        if (c.terrain) {
          this.trashGeo(c.terrain.geometry);
          c.terrain.geometry = g;
        } else {
          c.terrain = new THREE.Mesh(g, this.mats.ground);
          c.terrain.receiveShadow = true;
          this.terrainGroup.add(c.terrain);
        }
        const was = c.lod;
        c.lod = j[3];
        this.farGround(c, was);
        done++;
      } else if (j[1] === 'far') {
        const ts = performance.now();
        for (const b of this.farDirty) {
          this.farRebuild(b);
          this.farDirty.delete(b);
          done++;
          if (!left()) break;
        }
        this.stat('far', performance.now() - ts);
      } else if (j[1] === 'trees') {
        const ts = performance.now();
        this.buildTreesStep(c, j[3], t0 + budgetMs);
        this.stat('trees' + j[3], performance.now() - ts);
        done++;
      } else if (j[1] === 'trash') {
        while (this.trash.length && left()) {
          this.trash.pop().dispose();
          done++;
        }
      } else {
        const key = j[1] === 'build' ? 'steps' : 'nearSteps';
        // a step may stop early when the frame's time is up (returns false) and carry on next frame
        while (c[key] && c[key].length && left()) {
          const f = c[key][0],
            ts = performance.now();
          const fin = f(t0 + budgetMs) !== false;
          if (fin) c[key].shift();
          this.stat(f.k || 'step', performance.now() - ts);
          done++;
          if (!fin) break;
        }
        if (c[key] && !c[key].length) c[key] = null;
      }
    }
  }
  // is any streaming work still waiting (for tests and for a run's start)
  get busy() {
    return this.chunks.some((c) => c.steps || c.nearSteps) || (this.trash && this.trash.length > 0);
  }
  // how long each kind of step takes (max and total ms), for the speed tests
  stat(k, ms) {
    const S = this.stats || (this.stats = {});
    const e = S[k] || (S[k] = [0, 0, 0]);
    e[0]++;
    e[1] += ms;
    if (ms > e[2]) e[2] = ms;
  }
  trashGeo(g) {
    (this.trash || (this.trash = [])).push(g);
  }
  // The far ground: the blocks in the outermost ring (the plainest ground, a few hundred triangles each) are drawn as
  // one mesh per 4 x 4 blocks instead of one each. Each such block hides its own ground mesh and lends its shape to
  // the joined one, which is rebuilt (a quick join of small shapes) when a block joins or leaves the ring.
  farGround(c, was) {
    const key = Math.floor(c.ci / 4) * 1000 + Math.floor(c.cj / 4);
    if (!this.far) {
      this.far = new Map();
      this.farDirty = new Set();
    }
    let b = this.far.get(key);
    if (!b) this.far.set(key, (b = { key, members: new Set(), mesh: null }));
    // a block keeps showing its own mesh until the joined one holds it, and shows it again at once when it leaves
    if (c.lod === FAR_LOD) {
      b.members.add(c);
      this.farDirty.add(b);
    } else if (was === FAR_LOD || b.members.has(c)) {
      b.members.delete(c);
      c.terrain.visible = true;
      this.farDirty.add(b);
    }
  }
  farRebuild(b) {
    if (b.mesh) {
      this.terrainGroup.remove(b.mesh);
      this.trashGeo(b.mesh.geometry);
      b.mesh = null;
    }
    const list = [...b.members].filter((c) => c.terrain && c.lod === FAR_LOD);
    if (!list.length) return;
    const g = list.length === 1 ? list[0].terrain.geometry.clone() : mergeGeometries(list.map((c) => c.terrain.geometry));
    if (!g) return;
    g.computeBoundingSphere();
    g.computeBoundingBox();
    b.mesh = new THREE.Mesh(g, this.mats.ground);
    b.mesh.receiveShadow = true;
    this.terrainGroup.add(b.mesh);
    for (const c of list) c.terrain.visible = false;
  }

  // the steps that build a chunk's roads, junctions, banks, bridges, buildings and small water; buildings come in
  // slices of 30 that are joined into one mesh at the end (one draw call)
  buildSteps(c) {
    const S = [],
      g = staticGroup(this),
      R = this.R;
    const L = (k, f) => {
      f.k = k;
      return f;
    };
    // each road's ribbon (its shape and heights, worked out the first time it is needed) a few at a time, then the mesh
    if (c.edges.length) {
      let k = 0;
      S.push(
        L('ribbons', (until) => {
          while (k < c.edges.length) {
            R.ribbon(R.edges[c.edges[k++]]);
            if (performance.now() > until) return false;
          }
        }),
      );
    }
    S.push(
      L('roads', () => {
        c.group = g;
        this.scene.add(g);
        c.treeLod = -1;
        c.nearBuilt = false;
        c.trees = [];
        if (c.edges.length) {
          const m = new THREE.Mesh(R.buildGeometry(c.edges), this.mats.road);
          m.receiveShadow = true;
          g.add(m);
        }
        const br = c.edges.filter((ei) => R.edges[ei].fl & 2);
        if (br.length) {
          const b = new THREE.Mesh(R.bridgeGeometry(br), this.mats.bridge);
          b.castShadow = true;
          b.receiveShadow = true;
          g.add(b);
        }
      }),
    );
    // banks by road edges: working out where they go is slow the first time (every spot is checked against nearby
    // roads), so it runs a few roads at a time until the frame's time is up, then the mesh is made in one go
    if (c.edges.length) {
      let k = 0;
      S.push(
        L('skirts', (until) => {
          while (k < c.edges.length) {
            if (!R.skirtStep(R.edges[c.edges[k]], until)) return false;
            k++;
            if (performance.now() > until) return false;
          }
        }),
      ); // a long road is split too
      S.push(
        L('skirtmesh', () => {
          const sg = R.skirtGeometry(c.edges);
          if (sg) {
            const sk = new THREE.Mesh(sg, this.mats.ground);
            sk.receiveShadow = true;
            g.add(sk);
          }
        }),
      );
    }
    if (c.nodes.length)
      S.push(
        L('junctions', () => {
          const j = new THREE.Mesh(R.junctionGeometry(c.nodes), this.mats.junction);
          j.receiveShadow = true;
          g.add(j);
        }),
      );
    if (c.water.length)
      S.push(
        L('water', () => {
          g.add(new THREE.Mesh(waterGeometry(c.water.map((i) => this.D.water[i])), this.mats.water));
        }),
      );
    if (c.buildings.length) {
      const parts = [];
      // slices of about the same work: a big building with a long outline (a mall, a campus block) gets a slice to
      // itself instead of riding along with nine others
      {
        let ids = [],
          n = 0;
        const flush = () => {
          if (!ids.length) return;
          const mine = ids;
          S.push(L('buildings', () => parts.push(this.B.buildGeometry(mine))));
          ids = [];
          n = 0;
        };
        for (const bi of c.buildings) {
          const b = this.B.list[bi];
          let v = 0;
          for (const r of b.rings) v += r.length;
          if (n && n + v > 240) flush();
          ids.push(bi);
          n += v;
          if (ids.length >= 10) flush();
        }
        flush();
      }
      S.push(
        L('bmerge', () => {
          const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts);
          if (parts.length > 1) for (const p of parts) p.dispose();
          const b = new THREE.Mesh(geo, this.mats.building);
          b.castShadow = true;
          b.receiveShadow = true;
          g.add(b);
        }),
      );
    }
    S.push(() => {
      c.built = true;
    });
    return S;
  }
  build(c) {
    for (const st of this.buildSteps(c)) st();
    c.steps = null;
  }
  // pavements and street props, in slices, for chunks near the camera
  nearSteps(c) {
    const S = [],
      g = c.group,
      meshes = (c.nearMeshes = []),
      L = (k, f) => {
        f.k = k;
        return f;
      };
    if (c.sidewalks.length) {
      const parts = [];
      for (let k = 0; k < c.sidewalks.length; k += 15) {
        const ids = c.sidewalks.slice(k, k + 15);
        S.push(L('sidewalks', () => parts.push(this.SW.buildGeometry(ids))));
      }
      S.push(
        L('swmerge', () => {
          const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts);
          if (parts.length > 1) for (const p of parts) p.dispose();
          const sw = new THREE.Mesh(geo, this.mats.sidewalk);
          sw.receiveShadow = true;
          g.add(sw);
          meshes.push(sw);
        }),
      );
    }
    if (c.props.length)
      S.push(
        L('props', () => {
          for (const m of this.props.chunkMeshes(c.props)) {
            g.add(m);
            meshes.push(m);
          }
          c.propsIn = true;
        }),
      );
    S.push(() => {
      c.nearBuilt = true;
    });
    return S;
  }
  dropNear(c) {
    for (const m of c.nearMeshes || []) {
      c.group.remove(m);
      if (m.isInstancedMesh) this.trashGeo(m);
      else this.trashGeo(m.geometry);
    }
    if (c.propsIn) this.props.forget(c.props);
    c.nearMeshes = [];
    c.nearSteps = null;
    c.nearBuilt = false;
    c.propsIn = false;
  }
  // the share of trees drawn at a detail; which ones is fixed by each tree's place (treeLot), so collisions can ask too
  treeKeep(lod) {
    return lod === 0 ? this.treeDensity : lod === 1 ? this.treeDensity * 0.85 : lod === 2 ? this.treeDensity * 0.7 : 0;
  }
  // is the trunk at (x, z) drawn now? Only drawn trunks stop the car: no wall where nothing is seen
  treeDrawn(x, z) {
    const t = this.terrainInfo,
      CHc = CH * t.cell;
    const cj = Math.floor((x - t.x0 + 0.5 * t.cell) / CHc),
      ci = Math.floor((z - t.z0 + 0.5 * t.cell) / CHc);
    if (cj < 0 || ci < 0 || cj >= this.cw || ci >= this.chh) return false;
    const c = this.chunks[ci * this.cw + cj];
    if (!c || !c.built || !(c.treeLod >= 0)) return false;
    const keep = this.treeKeep(c.treeLod);
    return keep >= 0.99 || treeLot(x, z) < keep;
  }
  buildTrees(c, lod) {
    this.buildTreesStep(c, lod, Infinity);
  }
  // a chunk's trees at a new detail, built a slice at a time; the old ones stay until the new ones are complete
  buildTreesStep(c, lod, deadline) {
    if (c.treeJob && c.treeJob.lod !== lod) {
      for (const m of c.treeJob.meshes) this.trashGeo(m);
      c.treeJob = null;
    }
    if (lod < 3) {
      if (!c.treeList) {
        const st = c.treeGen || (c.treeGen = {});
        if (!this.trees.chunkTreesStep(st, c.ci * CH, c.cj * CH, CH, deadline)) return false;
        c.treeList = st.out;
        c.treeGen = null;
        if (performance.now() > deadline) return false;
      }
      if (!c.treeJob) {
        let list = c.treeList;
        const keep = this.treeKeep(lod);
        if (keep < 0.99) {
          list = [];
          for (let i = 0; i < c.treeList.length; i += 4)
            if (treeLot(c.treeList[i], c.treeList[i + 1]) < keep)
              list.push(c.treeList[i], c.treeList[i + 1], c.treeList[i + 2], c.treeList[i + 3]);
        }
        c.treeJob = treeBuilder(list, this.kit, lod, this.T, hashInt);
      }
      if (!c.treeJob.step(deadline)) return false;
    }
    for (const m of c.trees) {
      c.group.remove(m);
      this.trashGeo(m);
    }
    c.trees = lod < 3 ? c.treeJob.meshes : [];
    c.treeJob = null;
    this.treeVer++;
    for (const m of c.trees) c.group.add(m);
    c.treeLod = lod;
    return true;
  }
  restoreProps() {
    const cs = new Set(this.props.restore().map(([x, z]) => this.chunkOf(x, z)));
    for (const c of cs) if (c.built) this.unbuild(c);
  }
  unbuild(c) {
    c.steps = null;
    c.nearSteps = null;
    if (!c.group) {
      c.built = false;
      return;
    }
    this.scene.remove(c.group);
    c.group.traverse((o) => {
      if (o.isInstancedMesh) this.trashGeo(o);
      else if (o.isMesh && o.geometry) this.trashGeo(o.geometry);
    }); // thrown away a few at a time
    if (c.propsIn) this.props.forget(c.props);
    if (c.treeJob) {
      for (const m of c.treeJob.meshes) this.trashGeo(m);
      c.treeJob = null;
    }
    this.treeVer++;
    c.group = null;
    c.built = false;
    c.trees = [];
    c.treeLod = -1;
    c.nearBuilt = false;
    c.nearMeshes = [];
    c.propsIn = false;
  }
  // test hook: one tree of each species in a row (near models), for screenshots
  gallery(x, z, dx = 1, dz = 0, gap = 13) {
    const grp = new THREE.Group();
    const m4 = new THREE.Matrix4();
    this.kit.near.forEach((g, i) => {
      const im = new THREE.InstancedMesh(g, this.kit.mat, 1);
      const px = x + dx * gap * i,
        pz = z + dz * gap * i;
      m4.makeTranslation(px, this.T.H(px, pz) - 0.2, pz);
      im.setMatrixAt(0, m4);
      im.castShadow = true;
      grp.add(im);
    });
    this.scene.add(grp);
    return grp;
  }
  coverReport(levels, tol, dense) {
    return coverReport(this, levels, tol, dense);
  }
}
