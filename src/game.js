import * as THREE from 'three';
import { mulberry } from './shared.js';
import { PROP_INFO } from './props.js';
import { CARS } from './car.js';
import { store } from './store.js';
// the player's local calendar day as YYYY-MM-DD: the daily route's seed and the key its best score is saved under
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const RANKS = [
  [0, 'New Courier'],
  [2500, 'Redmond Regular'],
  [6000, 'Overlake Express'],
  [11000, 'Education Hill Hero'],
  [18000, 'Marymoor Legend'],
  [28000, 'Sammamish Valley Ace'],
  [42000, '520 Royalty'],
];
export const ACHIEVEMENTS = [
  ['first', 'First drop', 'Make your first delivery'],
  ['ten', 'Rush hour', 'Make 10 deliveries in one run'],
  ['air2', 'Hang time', 'Stay in the air for 2 seconds'],
  ['combo8', 'In the zone', 'Reach an x8 combo'],
  ['hydrant25', 'Water feature', 'Burst 25 fire hydrants (all runs)'],
  ['near50', 'Close shave', '50 near misses (all runs)'],
  ['lake', 'Wrong turn', 'Drive into Lake Sammamish'],
  ['ton', 'Ton up', 'Hit the 75 mph top speed'],
  ['score10k', 'Big tipper', 'Score 10,000 in one run'],
  ['hoods', 'Local knowledge', 'Visit 8 Redmond neighborhoods'],
  ['perfect', 'Not a drop spilled', 'Deliver an order at 100% condition, on time'],
  ['night', 'Night shift', 'Make 5 deliveries after dark in one run'],
];
const TIERS = [
  [600, 1400],
  [800, 1900],
  [1000, 2400],
  [1200, 2900],
  [1400, 3400],
];

function beaconTexture(top, bottom) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.6, top);
  g.addColorStop(1, bottom);
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(c);
}
function iconTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = kind === 'pick' ? '#ff8a2a' : '#2ee87a';
  x.beginPath();
  x.arc(64, 64, 58, 0, 7);
  x.fill();
  x.strokeStyle = '#fff';
  x.lineWidth = 8;
  x.lineJoin = 'round';
  x.fillStyle = '#fff';
  if (kind === 'pick') {
    x.beginPath();
    x.moveTo(38, 52);
    x.lineTo(90, 52);
    x.lineTo(84, 98);
    x.lineTo(44, 98);
    x.closePath();
    x.fill();
    x.beginPath();
    x.arc(64, 52, 14, Math.PI, 0);
    x.stroke();
  } else {
    x.beginPath();
    x.moveTo(64, 28);
    x.lineTo(98, 58);
    x.lineTo(90, 58);
    x.lineTo(90, 98);
    x.lineTo(38, 98);
    x.lineTo(38, 58);
    x.lineTo(30, 58);
    x.closePath();
    x.fill();
    x.fillStyle = x.strokeStyle = kind === 'pick' ? '#ff8a2a' : '#2ee87a';
    x.fillRect(56, 74, 16, 24);
  }
  return new THREE.CanvasTexture(c);
}

export class Game {
  constructor(o) {
    Object.assign(this, o); // world, scene, audio, hud, save
    const R = this.world.R;
    const snap = (x, z) => {
      const n = R.nearest(x, z, 70, R.driveable);
      if (!n) return null;
      return { node: n.s < n.e.len / 2 ? n.e.a : n.e.b, rx: n.px, rz: n.pz };
    };
    const P = this.world.D.places;
    this.pickups = [];
    this.dests = [];
    for (const [name, cat, x, z, food] of P.places) {
      const s = snap(x, z);
      if (!s) continue;
      const p = { name, cat, x: s.rx, z: s.rz, node: s.node };
      if (food) this.pickups.push(p);
      else if (cat !== 'building' || /\d/.test(name) || name.length > 4) this.dests.push(p);
    }
    const short = (n) =>
      n
        .replace(/\bNortheast\b/, 'NE')
        .replace(/\bNorthwest\b/, 'NW')
        .replace(/\bSoutheast\b/, 'SE')
        .replace(/\bSouthwest\b/, 'SW')
        .replace(/\bAvenue\b/, 'Ave')
        .replace(/\bStreet\b/, 'St')
        .replace(/\bPlace\b/, 'Pl')
        .replace(/\bCourt\b/, 'Ct')
        .replace(/\bDrive\b/, 'Dr')
        .replace(/\bRoad\b/, 'Rd')
        .replace(/\bWay\b/, 'Way');
    for (const [street, x, z] of P.homes) {
      const s = snap(x, z);
      if (s) this.dests.push({ name: `a home on ${short(street)}`, cat: 'home', x: s.rx, z: s.rz, node: s.node });
    }
    this.hoods = P.hoods.filter((h) => h.level >= 1).concat(P.hoods.filter((h) => h.level === 0));
    // visuals
    this.beaconMat = {
      pick: new THREE.MeshBasicMaterial({
        map: beaconTexture('rgba(255,120,30,0.35)', 'rgba(255,160,60,0.7)'),
        color: 0xff9040,
        opacity: 0.55,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
      drop: new THREE.MeshBasicMaterial({
        map: beaconTexture('rgba(40,230,110,0.35)', 'rgba(90,255,150,0.7)'),
        color: 0x50ff90,
        opacity: 0.55,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    };
    this.icon = {
      pick: new THREE.SpriteMaterial({ map: iconTexture('pick'), depthTest: false, fog: false }),
      drop: new THREE.SpriteMaterial({ map: iconTexture('drop'), depthTest: false, fog: false }),
    };
    this.beaconGeo = new THREE.CylinderGeometry(4.5, 6.5, 120, 24, 1, true).translate(0, 60, 0);
    this.ringGeo = new THREE.RingGeometry(12.5, 14, 48).rotateX(-Math.PI / 2);
    this.beacons = [];
    // route ribbon
    this.routeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(0x40ff90) } },
      vertexShader:
        'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform float uT; uniform vec3 uCol; varying vec2 vU; void main(){ float x = abs(vU.y - 0.5) * 2.0; float ch = fract(vU.x * 0.16 - uT * 1.4 - x * 0.35); float a = smoothstep(0.55, 0.7, ch) * (1.0 - smoothstep(0.85, 1.0, ch)); float edge = smoothstep(1.0, 0.7, x); float fade = smoothstep(0.0, 12.0, vU.x) * (1.0 - smoothstep(260.0, 380.0, vU.x)); gl_FragColor = vec4(uCol * (0.25 + a * 1.4), (0.18 + a * 0.75) * edge * fade); }',
    });
    this.routeMat.userData.liteKeep = true;
    this.routeMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.routeMat);
    this.routeMesh.frustumCulled = false;
    this.routeMesh.renderOrder = 2;
    this.scene.add(this.routeMesh);
    // coffee cups
    const cup = new THREE.CylinderGeometry(0.55, 0.4, 1.2, 12);
    const lid = new THREE.CylinderGeometry(0.6, 0.6, 0.15, 12).translate(0, 0.65, 0);
    this.cupMesh = new THREE.InstancedMesh(
      cup,
      new THREE.MeshStandardMaterial({ color: 0xf4efe6, emissive: 0xffb050, emissiveIntensity: 0.5, roughness: 0.6 }),
      60,
    );
    this.lidMesh = new THREE.InstancedMesh(
      lid,
      new THREE.MeshStandardMaterial({ color: 0x5a3a26, emissive: 0x3a2010, emissiveIntensity: 0.4 }),
      60,
    );
    for (const m of [this.cupMesh, this.lidMesh]) {
      m.count = 0;
      m.frustumCulled = false;
      this.scene.add(m);
    }
    this.state = 'menu';
  }
  // ------------------------------------------------------------------ runs
  start(mode, car, at = null) {
    // at: a road chosen in the menu's start search (not for the daily route, the same for everyone)
    this.mode = mode;
    this.car = car;
    this.state = 'playing';
    const dseed = +dayKey().replace(/-/g, ''); // the same local day as the saved daily best
    this.rng = mulberry(mode === 'daily' ? dseed : (Math.random() * 1e9) | 0);
    this.score = 0;
    this.cash = 0;
    this.time = mode === 'free' ? Infinity : 120;
    this.elapsed = 0;
    this.deliveries = 0;
    this.nightDeliveries = 0;
    this.mult = 1;
    this.chain = 0;
    this.chainT = 0;
    this.driftAcc = 0;
    this.driftT = 0;
    this.condition = 100;
    this.order = null;
    this.phase = 'choose';
    this.offers = [];
    this.route = null;
    this._rq = null;
    this.routeT = 0;
    this.routeTarget = null;
    this._hintT = 0;
    if (this.world.restoreProps) this.world.restoreProps(); // smashed hydrants and signs stand again for the new run
    this.cups = [];
    this.cupT = 0;
    this.best = { air: 0, combo: 1, speed: 0 };
    this.lastHood = null;
    this.hoodT = 0;
    if (this.hud) this.hud.setHood('');
    this.runStats = { hydrants: 0, near: 0, smash: 0, crashes: 0, drift: 0, towed: 0 };
    // start somewhere near downtown Redmond, on a real two-way street (never a bridge, a tunnel or a one-way road)
    const R = this.world.R;
    let n = null;
    // a start where one way along the street leads to the nearest order without turning back (the arrows then point
    // ahead): tried at a few spots, the first that has one is kept
    const pick = (c) => {
      this.makeOffers(c.px, c.pz);
      const near = this.offers.reduce(
        (b, p) => (!b || Math.hypot(p.x - c.px, p.z - c.pz) < Math.hypot(b.x - c.px, b.z - c.pz) ? p : b),
        null,
      );
      if (!near) return { sg: 1, ok: false };
      const e = c.e,
        cost = (s) => {
          const node = s > 0 ? e.b : e.a,
            r = R.route(node, near.node);
          if (!r) return Infinity;
          return (s > 0 ? e.len - c.s : c.s) + r.len + (r.edges[0] === c.ei ? 1e4 : 0);
        }; // (not back along this street)
      const fwd = cost(1),
        back = cost(-1),
        best = Math.min(fwd, back);
      return { sg: back < fwd ? -1 : 1, ok: best < 1e4 };
    };
    let first = null,
      choice = null;
    if (at && mode !== 'daily') {
      n = at;
      choice = pick(n);
    }
    for (let tries = 0; tries < 60 && !choice; tries++) {
      const a = this.rng() * 6.28,
        d = 150 + this.rng() * (mode === 'daily' ? 2200 : 1400);
      const cand = R.nearest(
        -2500 + Math.cos(a) * d,
        200 + Math.sin(a) * d,
        60,
        (e) => e.code >= 3 && e.code <= 5 && e.len > 60 && !(e.fl & 3) && !e.oneway,
      );
      if (!cand) continue;
      const c = pick(cand);
      if (!first) first = [cand, c];
      if (c.ok || tries > 12) {
        n = cand;
        choice = c;
      }
    }
    if (!choice && first) {
      n = first[0];
      choice = pick(n);
    }
    if (!n) {
      n = R.nearest(-2500, 200, 400, R.driveable);
      choice = pick(n);
    }
    car.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
    car.nitro = 100; // every run starts with a full tank
    this.startHour = mode === 'free' ? this.sky.hour : [7.4, 11.5, 15.8, 17.6, 18.3, 19.4, 21.5][Math.floor(this.rng() * 7)];
    this.sky.hour = this.startHour;
    // face that way, in the right-hand lane
    const e = n.e;
    let sg = choice.sg;
    if (n.sideSign && n === at) sg = n.sideSign; // outside a typed address: in the lane on its side
    if (e.oneway) sg = 1;
    const sd = R.sideAt(e, n.k, n.t, [0, 0, 0, 0]),
      per = e.mode === 1 && e.lanes >= 4 ? 2 : 1,
      off = sg > 0 ? (sd[3] * 0.5) / per : (-sd[1] * 0.5) / per; // the inner right-hand lane
    car.place(n.px - n.dirz * off, n.pz + n.dirx * off, Math.atan2(-n.dirx * sg, -n.dirz * sg));
    this.startDir = sg;
    car.nitro = 100;
    car.assistPrefer = null;
    const fresh = (this.save.stats.deliveries || 0) < 3; // a new player gets the one line that explains the game
    this.hud.toast(
      fresh
        ? 'Follow the arrows to the orange light, and slow down there to pick up an order.'
        : mode === 'free'
          ? 'Free roam: explore Redmond. Orange beacons have orders if you want them.'
          : 'Pick up an order at an orange beacon',
      'big',
    );
    this.clearCups();
  }
  makeOffers(x, z) {
    this.clearBeacons();
    this.offers = [];
    const near = this.pickups
      .map((p) => [p, Math.hypot(p.x - x, p.z - z)])
      .filter(([, d]) => d > 120 && d < 1600)
      .sort((a, b) => a[1] - b[1]);
    const pool = near.slice(0, 14);
    const used = new Set();
    while (this.offers.length < 3 && pool.length) {
      const i = Math.floor(this.rng() * Math.min(pool.length, 6));
      const [p] = pool.splice(i, 1)[0];
      if (used.has(p.name)) continue;
      used.add(p.name);
      if (this.offers.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 80)) continue;
      this.offers.push(p);
      this.addBeacon(p, 'pick');
    }
    if (!this.offers.length) {
      const p = this.pickups[Math.floor(this.rng() * this.pickups.length)];
      this.offers.push(p);
      this.addBeacon(p, 'pick');
    }
    this.routeTarget = null;
    this.route = null;
    this._rq = null;
  }
  addBeacon(p, kind) {
    const y = this.world.T.H(p.x, p.z);
    const g = new THREE.Group();
    g.position.set(p.x, y, p.z);
    const col = new THREE.Mesh(this.beaconGeo, this.beaconMat[kind === 'pick' ? 'pick' : 'drop']);
    col.renderOrder = 3;
    g.add(col);
    const ring = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({
        color: kind === 'pick' ? 0xffa040 : 0x40ff90,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        fog: false,
      }),
    );
    ring.position.y = 0.4;
    g.add(ring);
    const ic = new THREE.Sprite(this.icon[kind]);
    ic.scale.set(7, 7, 1);
    ic.position.y = 16;
    ic.renderOrder = 4;
    g.add(ic);
    g.userData = { p, kind, ic, ring };
    this.scene.add(g);
    this.beacons.push(g);
  }
  clearBeacons() {
    for (const b of this.beacons) {
      this.scene.remove(b);
      b.children[1].material.dispose();
    }
    this.beacons = [];
  }
  clearCups() {
    this.cups = [];
    this.cupMesh.count = this.lidMesh.count = 0;
  }
  // ------------------------------------------------------------------ scoring
  style(label, pts, sound = true) {
    if (this.state !== 'playing') return;
    if (this.chainT > 0) this.chain++;
    else this.chain = 0;
    this.mult = Math.min(10, 1 + Math.floor(this.chain) * 0.5);
    this.chainT = 4.5;
    const got = Math.round(pts * this.mult);
    this.score += got;
    this.best.combo = Math.max(this.best.combo, this.mult);
    if (this.mult >= 8) this.achieve('combo8');
    this.hud.popup(`+${got} ${label}${this.mult > 1 ? ` x${this.mult}` : ''}`);
    if (sound && this.mult > 1) this.audio.play('combo', this.chain);
  }
  breakChain() {
    if (this.mult > 1) this.hud.popup('Combo lost', 'bad');
    this.chain = 0;
    this.mult = 1;
    this.chainT = 0;
  }
  achieve(id) {
    const s = this.save;
    if (s.ach[id]) return;
    s.ach[id] = Date.now();
    this.persist();
    const a = ACHIEVEMENTS.find((x) => x[0] === id);
    this.hud.toast(`Achievement: ${a[1]}`, 'ach');
    this.audio.play('deliver');
  }
  persist() {
    store.set('rrr.save', JSON.stringify(this.save));
  }
  // ------------------------------------------------------------------ events
  onCrash(speed, what) {
    if (this.state !== 'playing') return;
    this.audio.play('crash', Math.min(1, speed / 25));
    this.hud.shake(Math.min(1, speed / 20));
    if (speed > 7) {
      this.runStats.crashes++;
      this.breakChain();
      if (this.order) {
        this.condition = Math.max(0, this.condition - speed * 1.4);
        this.hud.popup(`Order shaken: ${Math.round(this.condition)}%`, 'bad');
      }
    }
  }
  onSmash(type, speed) {
    const info = PROP_INFO[type];
    this.audio.play(type === 1 ? 'hydrant' : 'smash');
    if (type === 1) this.audio.play('smash');
    if (type === 3) this.audio.play('glass');
    this.runStats.smash++;
    if (type === 1) {
      this.runStats.hydrants++;
      this.save.stats.hydrants = (this.save.stats.hydrants || 0) + 1;
      if (this.save.stats.hydrants >= 25) this.achieve('hydrant25');
    }
    this.style(info.name.toUpperCase(), info.pts * (this.car.spec.smashBonus || 1));
    if (this.order) this.condition = Math.max(0, this.condition - 2);
  }
  onEvents(list) {
    for (const ev of list) {
      if (ev.type === 'near') {
        this.audio.play('near');
        this.runStats.near++;
        this.save.stats.near = (this.save.stats.near || 0) + 1;
        if (this.save.stats.near >= 50) this.achieve('near50');
        this.style('NEAR MISS', 60 + Math.round(ev.speed * 2));
      } else if (ev.type === 'hitcar') this.onCrash(ev.speed, 'car');
      else if (ev.type === 'unstuck') {
        this.hud.toast('Stuck, so back on the road', 'warn');
      } else if (ev.type === 'land') {
        this.audio.play('land', ev.impact / 4);
        if (ev.air > 0.55) {
          this.style(ev.air > 1.5 ? 'BIG AIR' : 'AIR', Math.round(ev.air * 140));
          this.best.air = Math.max(this.best.air, ev.air);
          if (ev.air >= 2) this.achieve('air2');
          if (this.order) this.condition = Math.max(0, this.condition - ev.air * 4);
        }
      }
    }
  }
  // ------------------------------------------------------------------ per frame
  update(dt) {
    if (this.state !== 'playing') return;
    const car = this.car,
      R = this.world.R;
    this.elapsed += dt;
    this.sky.hour = this.startHour + this.elapsed / 60;
    if (this.mode !== 'free') {
      const before = this.time;
      this.time -= dt;
      if (before > 10 && this.time <= 10) this.hud.toast('10 seconds left!', 'warn');
      if (Math.ceil(this.time) !== Math.ceil(before) && this.time < 10 && this.time > 0) this.audio.play('tick');
      if (this.time <= 0) {
        this.time = 0;
        this.end();
        return;
      }
    }
    if (this.chainT > 0) {
      this.chainT -= dt;
      if (this.chainT <= 0) {
        this.chain = 0;
        this.mult = 1;
      }
    }
    const mph = car.speed * 2.237;
    this.best.speed = Math.max(this.best.speed, mph);
    if (mph >= 74.5) this.achieve('ton');
    // drift scoring and nitro refill
    if (car.drift > 0.5 && car.speed > 10) {
      this.driftAcc += car.slip * car.speed * dt * 0.22;
      this.driftT += dt;
      car.nitro = Math.min(100, car.nitro + dt * 9 * (car.spec.nitroRate || 1));
    } else if (this.driftT > 0) {
      if (this.driftT > 0.8) {
        this.style('DRIFT', Math.round(this.driftAcc));
        this.runStats.drift += this.driftT;
      }
      this.driftT = 0;
      this.driftAcc = 0;
    }
    car.nitro = Math.min(100, car.nitro + dt * 1.2 * (car.spec.nitroRate || 1));
    // water
    if (car.inWater > 0.05 && !this._splashed) {
      this._splashed = true;
      this.audio.play('splash');
      const w = this.world.water.at(car.x, car.z);
      if (w && w.kind === 2 && (w.bb[2] - w.bb[0]) * (w.bb[3] - w.bb[1]) > 1e6) this.achieve('lake');
    }
    if (car.inWater > 1.6) {
      this.runStats.towed++;
      this.respawn();
      this.hud.toast('Splash! Towed back to the road (-4 s)', 'warn');
      if (this.mode !== 'free') {
        this.time -= 4;
        if (this.time <= 0) {
          this.time = 0;
          this.end();
          return;
        }
      }
      this._splashed = false;
    } // a tow that empties the clock ends the run at once
    if (car.inWater === 0) this._splashed = false;
    // beacons
    const night = this.sky.night;
    for (const b of this.beacons) {
      const u = b.userData;
      u.ic.position.y = 15 + Math.sin(this.elapsed * 2.5) * 1.2;
      u.ring.rotation.y += dt;
    }
    const slow = car.speed < 17;
    if (this.phase === 'choose') {
      for (const p of this.offers) {
        const d = Math.hypot(p.x - car.x, p.z - car.z);
        if (d < 14) {
          if (slow) {
            this.takeOrder(p);
            return;
          } else if (!this._hintT || this.elapsed - this._hintT > 3) {
            this._hintT = this.elapsed;
            this.hud.toast('Slow down to grab the order!', 'warn');
          }
        }
      }
      if (!this.routeTarget || this.routeT <= dt) {
        // re-pick the nearest offer whenever the route is refreshed
        let best = null,
          bd = 1e9;
        for (const p of this.offers) {
          const d = Math.hypot(p.x - car.x, p.z - car.z);
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
        this.routeTarget = best;
      }
    } else if (this.phase === 'deliver') {
      const p = this.order.dest;
      const d = Math.hypot(p.x - car.x, p.z - car.z);
      this.order.left -= dt;
      if (d < 14) {
        if (slow) {
          this.deliver();
          return;
        } else if (!this._hintT || this.elapsed - this._hintT > 3) {
          this._hintT = this.elapsed;
          this.hud.toast('Slow down to hand it over!', 'warn');
        }
      }
      this.routeTarget = p;
    }
    // route
    // the route is searched again every 1.6 s, a millisecond or so a frame, while the last one stays on screen
    this.routeT -= dt;
    if (this.routeTarget && this.routeT <= 0 && !this._rq) {
      this.routeT = 1.6;
      this._rs = this._rs || R.newSearch();
      this._rq = { target: this.routeTarget, any: false };
      // from the junction ahead on the street the car is driving along, so the arrows never point back behind it (a
      // turn back, when that is shorter, is then shown at that junction); off the streets, from the nearest junction
      const fx = -Math.sin(car.yaw),
        fz = -Math.cos(car.yaw),
        on = R.nearest(car.x, car.z, 10, R.driveable);
      const dot = on ? fx * on.dirx + fz * on.dirz : 0,
        ahead = Math.abs(dot) > 0.5 ? (dot > 0 ? on.e.b : on.e.a) : -1;
      if (ahead >= 0) {
        // the stretch of this street from the car to that junction leads the route
        const p = on.e.pts,
          m = p.length / 2,
          lead = [on.px, on.pz];
        if (dot > 0) for (let k = on.k + 1; k < m; k++) lead.push(p[2 * k], p[2 * k + 1]);
        else for (let k = on.k; k >= 0; k--) lead.push(p[2 * k], p[2 * k + 1]);
        this._rq.lead = lead;
      }
      R.routeBegin(this._rs, ahead >= 0 ? ahead : R.nearestNode(car.x, car.z, 120), this.routeTarget.node);
    }
    if (this._rq) {
      const q = this._rq,
        r = q.target !== this.routeTarget ? null : R.routeRun(this._rs, performance.now() + 1.2);
      if (q.target !== this.routeTarget) {
        this._rq = null;
        this.routeT = 0;
      } else if (r === null && !q.any) {
        q.any = true;
        R.routeBegin(this._rs, R.nearestNode(car.x, car.z, 120, R.anyRoad), q.target.node, R.anyRoad);
      } else if (r !== undefined) {
        if (r) {
          r.pts.push(q.target.x, q.target.z);
          if (q.lead) r.pts = q.lead.concat(r.pts);
        }
        this.route = r;
        car.assistPrefer = r ? new Set(r.edges) : null;
        /* the steering help follows the arrows at junctions */ this._rq = null;
        this.buildRouteMesh();
      }
    } else if (this.route && (this._rt = (this._rt || 0) + dt) > 0.25) {
      this._rt = 0;
      this.buildRouteMesh();
    }
    this.routeMat.uniforms.uT.value = this.elapsed;
    this.routeMat.uniforms.uCol.value.setHex(this.phase === 'deliver' ? 0x40ff90 : 0xffa040);
    // coffee cups along the streets: +time and nitro
    this.cupT -= dt;
    if (this.cupT <= 0) {
      this.cupT = 0.5;
      this.cups = this.cups.filter((c) => Math.hypot(c.x - car.x, c.z - car.z) < 900);
      for (let k = 0; k < 4 && this.cups.length < 40; k++) {
        const a = Math.random() * 6.28,
          dd = 140 + Math.random() * 500;
        const n = R.nearest(car.x + Math.cos(a) * dd, car.z + Math.sin(a) * dd, 50, (e) => e.code <= 5);
        if (n && !this.cups.some((c) => Math.hypot(c.x - n.px, c.z - n.pz) < 60)) {
          const base = n.e.fl & 2 ? R.edgeY(n.e, n.s) : this.world.T.H(n.px, n.pz);
          this.cups.push({ x: n.px, z: n.pz, y: this.world.surfaceY(n.px, n.pz, base + 1.2), ph: Math.random() * 6 });
        } // on the drawn road, where the car drives
      }
    }
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      v = new THREE.Vector3(),
      s1 = new THREE.Vector3(1, 1, 1),
      up = new THREE.Vector3(0, 1, 0);
    for (let i = this.cups.length - 1; i >= 0; i--) {
      const c = this.cups[i];
      if (Math.hypot(c.x - car.x, c.z - car.z) < 3.8 && Math.abs(c.y - car.y) < 3) {
        this.cups.splice(i, 1);
        this.audio.play('coffee');
        car.nitro = Math.min(100, car.nitro + 14);
        if (this.mode !== 'free') this.time += 1.5;
        this.style('COFFEE', 15, false);
      }
    }
    this.cupMesh.count = this.lidMesh.count = this.cups.length;
    this.cups.forEach((c, i) => {
      q.setFromAxisAngle(up, this.elapsed * 2 + c.ph);
      v.set(c.x, c.y + 1.6 + Math.sin(this.elapsed * 3 + c.ph) * 0.3, c.z);
      m4.compose(v, q, s1);
      this.cupMesh.setMatrixAt(i, m4);
      this.lidMesh.setMatrixAt(i, m4);
    });
    this.cupMesh.instanceMatrix.needsUpdate = this.lidMesh.instanceMatrix.needsUpdate = true;
    this.cupMesh.material.emissiveIntensity = 0.4 + night * 1.2;
    // neighbourhoods
    this.hoodT -= dt;
    if (!this._hp || Math.abs(car.x - this._hp[0]) + Math.abs(car.z - this._hp[1]) > 40) this.hoodT = 0; // put somewhere new (a new run, back on the road): name it at once
    if (this.hoodT <= 0) {
      this.hoodT = 0.7;
      this._hp = [car.x, car.z];
      const h = this.hoodAt(car.x, car.z);
      if (!h && this.lastHood) {
        this.lastHood = null;
        this.hud.setHood('');
      } // outside every named place: no stale name left showing
      if (h && h !== this.lastHood) {
        this.lastHood = h;
        this.hud.setHood(h);
        if (this.elapsed > 1) this.hud.toast(`Entering ${h}`, 'hood');
        this.save.hoods = this.save.hoods || {};
        if (!this.save.hoods[h]) {
          this.save.hoods[h] = 1;
          this.persist();
          if (Object.keys(this.save.hoods).length >= 8) this.achieve('hoods');
        }
      }
    }
  }
  hoodAt(x, z) {
    for (const h of this.hoods)
      for (const poly of h.polys) {
        let c = false;
        for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) {
          const [xi, zi] = poly[k],
            [xj, zj] = poly[j];
          if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
        }
        if (c) return h.name;
      }
    return null;
  }
  takeOrder(p) {
    const car = this.car;
    const tier = TIERS[Math.min(TIERS.length - 1, Math.floor(this.deliveries / 2))];
    const cands = this.dests.filter((d) => {
      const dd = Math.hypot(d.x - p.x, d.z - p.z);
      return dd > tier[0] && dd < tier[1];
    });
    const R = this.world.R;
    let dest = null,
      r = null;
    for (let k = 0; k < 8 && !r; k++) {
      dest = cands.length ? cands[Math.floor(this.rng() * cands.length)] : this.dests[Math.floor(this.rng() * this.dests.length)];
      r = R.route(p.node, dest.node) || R.route(p.node, dest.node, R.anyRoad);
    }
    const len = r ? r.len : Math.hypot(dest.x - p.x, dest.z - p.z) * 1.4;
    const promise = (len / 17.5 + 14) * (1 + (car.spec.timeBonus || 0)) * Math.max(0.82, 1 - this.deliveries * 0.025);
    this.order = { from: p, dest, len, promise, left: promise };
    this.condition = 100;
    this.phase = 'deliver';
    this.clearBeacons();
    this.addBeacon(dest, 'drop');
    this.routeT = 0;
    this.routeTarget = dest;
    if (this.mode !== 'free') this.time += 4;
    this.audio.play('pickup');
    this.hud.toast(`Picked up from ${p.name}`, 'pick');
  }
  deliver() {
    const o = this.order;
    const onTime = o.left > 0;
    const base = Math.round(35 + (o.len / 1000) * 40);
    const tip = onTime ? Math.round(base * (0.4 + (0.9 * o.left) / o.promise) * (this.condition / 100)) : 0;
    const pay = base + tip;
    this.score += pay;
    this.cash += pay;
    this.deliveries++;
    const tb = onTime ? Math.round(10 + o.left * 0.45 + (o.len / 1000) * 4) : 6;
    if (this.mode !== 'free') this.time += tb;
    this.audio.play('deliver');
    const grade = !onTime
      ? 'Late'
      : o.left / o.promise > 0.45
        ? 'Lightning fast!'
        : o.left / o.promise > 0.2
          ? 'Speedy'
          : 'On time';
    this.hud.delivered({
      name: o.dest.name,
      base,
      tip,
      grade,
      time: this.mode !== 'free' ? tb : 0,
      condition: Math.round(this.condition),
    });
    this.achieve('first');
    if (this.deliveries >= 10) this.achieve('ten');
    if (onTime && this.condition >= 99.5) this.achieve('perfect');
    if (this.sky.night > 0.5) {
      this.nightDeliveries++;
      if (this.nightDeliveries >= 5) this.achieve('night');
    }
    this.save.stats.deliveries = (this.save.stats.deliveries || 0) + 1;
    if (this.mode === 'free') {
      // Free roam never ends, so each delivery's pay goes into the career total as it is earned
      const prev = this.save.cash || 0;
      this.save.cash = prev + pay;
      const un = CARS.filter((c) => c.unlock > prev && c.unlock <= this.save.cash);
      if (un.length) this.hud.toast(`Unlocked: ${un.map((c) => c.name).join(', ')}!`, 'big');
      this.persist();
    }
    this.order = null;
    this.phase = 'choose';
    this.makeOffers(this.car.x, this.car.z);
  }
  respawn() {
    const car = this.car;
    const R = this.world.R;
    let n = R.nearest(car.x, car.z, 120, (e) => e.code <= 6 && !(e.fl & 2));
    if (!n) {
      // far from any road (a lake): go to the closest road node, then snap to its road
      let bi = -1,
        bd = 1e18;
      const N = R.nodes;
      for (let i = 0; i < N.length / 2; i++) {
        const d = (N[2 * i] - car.x) ** 2 + (N[2 * i + 1] - car.z) ** 2;
        if (d < bd && R.adj[i].some((ei) => R.edges[ei].code <= 6 && !(R.edges[ei].fl & 2))) {
          bd = d;
          bi = i;
        }
      }
      if (bi >= 0) n = R.nearest(N[2 * bi], N[2 * bi + 1], 30, (e) => e.code <= 6 && !(e.fl & 2));
    }
    if (n) car.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
  }
  buildRouteMesh() {
    if (!this.route) {
      this.routeMesh.visible = false;
      return;
    }
    const P = this.route.pts,
      car = this.car;
    // project car onto the route
    let bi = 0,
      bd = 1e18;
    for (let k = 0; k < P.length / 2 - 1 && k < 400; k++) {
      const d = (P[2 * k] - car.x) ** 2 + (P[2 * k + 1] - car.z) ** 2;
      if (d < bd) {
        bd = d;
        bi = k;
      }
    }
    const pos = [],
      uv = [],
      idx = [];
    let s = 0,
      n = 0;
    const pts = [];
    const cfx = -Math.sin(car.yaw),
      cfz = -Math.cos(car.yaw);
    while (bi < P.length / 2 - 2) {
      const dx = P[2 * bi] - car.x,
        dz = P[2 * bi + 1] - car.z;
      if (dx * cfx + dz * cfz > 4 || Math.hypot(dx, dz) > 25) break;
      bi++;
    }
    for (let k = bi; k < P.length / 2 && s < 400; k++) {
      if (pts.length) {
        const [px, pz] = pts[pts.length - 1];
        const L = Math.hypot(P[2 * k] - px, P[2 * k + 1] - pz);
        if (L < 0.5) continue;
        const m = Math.ceil(L / 6);
        for (let j = 1; j <= m; j++) pts.push([px + ((P[2 * k] - px) * j) / m, pz + ((P[2 * k + 1] - pz) * j) / m]);
        s += L;
      } else pts.push([P[2 * k], P[2 * k + 1]]);
    }
    s = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      if (i) s += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      const a = pts[Math.max(0, i - 1)],
        b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0],
        dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const hw = 2.2;
      const g = this.world.ground(x, z, car.y + 2);
      const y = g.y + 0.35;
      pos.push(x - dz * hw, y, z + dx * hw, x + dz * hw, y, z - dx * hw);
      uv.push(s, 0, s, 1);
      if (i) {
        const q = 2 * i;
        idx.push(q - 2, q, q - 1, q - 1, q, q + 1);
      }
      n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.routeMesh.geometry.dispose();
    this.routeMesh.geometry = g;
    this.routeMesh.visible = n > 1;
  }
  end() {
    this.state = 'over';
    this.clearBeacons();
    this.routeMesh.visible = false;
    this.clearCups();
    const s = this.save;
    const prevCash = s.cash || 0;
    s.cash = prevCash + this.score;
    const key = this.mode === 'daily' ? 'daily' : 'rush';
    const today = dayKey();
    let best = false;
    if (key === 'daily') {
      if (!s.daily || s.daily.date !== today || this.score > s.daily.score) {
        best = !s.daily || s.daily.date !== today || this.score > s.daily.score;
        s.daily = { date: today, score: Math.max(this.score, s.daily && s.daily.date === today ? s.daily.score : 0) };
      }
    } else if (this.score > (s.best || 0)) {
      s.best = this.score;
      best = true;
    }
    if (this.score >= 10000) this.achieve('score10k');
    this.persist();
    const unlocked = CARS.filter((c) => c.unlock > prevCash && c.unlock <= s.cash);
    this.audio.play('fail');
    this.hud.over({
      score: this.score,
      deliveries: this.deliveries,
      best,
      bestScore: key === 'daily' ? s.daily.score : s.best,
      rank: RANKS.filter((r) => r[0] <= this.score).pop()[1],
      stats: this.runStats,
      air: this.best.air,
      combo: this.best.combo,
      speed: this.best.speed,
      unlocked,
      cash: s.cash,
      daily: key === 'daily',
    });
  }
}
