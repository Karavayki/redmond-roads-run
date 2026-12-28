import * as THREE from 'three';

const V45 = 45 * 0.44704,
  V55 = 55 * 0.44704,
  V65 = 65 * 0.44704,
  V75 = 75 * 0.44704; // m/s
// on level ground the speedometer goes from 65 to 75 (which it shows from 74.5) in about 19 s
const C75 = (2 * (Math.sqrt(V75 - V65) - Math.sqrt(V75 - 74.5 * 0.44704))) / 19,
  A65 = C75 * Math.sqrt(V75 - V65);
// off the road, on grass and dirt: the pull fades to nothing at 30 mph (the speedometer takes about 10 s from 15 to
// 30, which it shows from 29.5), and the ground holds the car back harder the faster it goes over 30
const V15 = 15 * 0.44704,
  V30 = 30 * 0.44704,
  C30 = (2 * (Math.sqrt(V30 - V15) - Math.sqrt(V30 - 29.5 * 0.44704))) / 10,
  A15 = C30 * Math.sqrt(V30 - V15);
const offDrag = (v) => 1.5 + 0.35 * Math.max(0, v - V30); // rolling on grass: about 0.15 g, and much more above 30 mph
export const CARS = [
  {
    id: 'hatch',
    name: 'Courier Hatch',
    blurb: 'Nimble and forgiving. Fits down every alley.',
    unlock: 0,
    top: 46,
    accel: 13,
    grip: 9.5,
    mass: 1.0,
    color: 0xe8552c,
    len: 3.9,
    wid: 1.8,
    hgt: 1.45,
    shape: 'hatch',
    timeBonus: 0,
  },
  {
    id: 'van',
    name: 'Cascade Van',
    blurb: 'Slow, steady, and customers give it 20% more time.',
    unlock: 12000,
    top: 40,
    accel: 10.5,
    grip: 8.0,
    mass: 1.5,
    color: 0xf2f0ea,
    len: 4.9,
    wid: 2.0,
    hgt: 2.1,
    shape: 'van',
    timeBonus: 0.2,
  },
  {
    id: 'pickup',
    name: 'Moss Pickup',
    blurb: 'Heavy. Shrugs off lamp posts and smashes for more points.',
    unlock: 25000,
    top: 44,
    accel: 12,
    grip: 8.6,
    mass: 1.8,
    color: 0x3c6e47,
    len: 5.2,
    wid: 2.0,
    hgt: 1.75,
    shape: 'pickup',
    timeBonus: 0,
    smashBonus: 1.5,
  },
  {
    id: 'gt',
    name: 'Rainier GT',
    blurb: 'Quickest to 75, very twitchy. For the 520 at full throttle.',
    unlock: 45000,
    top: 58,
    accel: 16.5,
    grip: 10.5,
    mass: 1.1,
    color: 0x2a5bd7,
    len: 4.5,
    wid: 1.9,
    hgt: 1.2,
    shape: 'gt',
    timeBonus: 0,
  },
  {
    id: 'volt',
    name: 'Volt Coupe',
    blurb: 'Instant torque. Nitro refills twice as fast.',
    unlock: 80000,
    top: 54,
    accel: 19,
    grip: 10,
    mass: 1.2,
    color: 0x18c8b0,
    len: 4.4,
    wid: 1.9,
    hgt: 1.3,
    shape: 'gt',
    timeBonus: 0,
    nitroRate: 2,
  },
];
export const PAINTS = [0xe8552c, 0x2a5bd7, 0xf2c230, 0x3c6e47, 0xf2f0ea, 0x1c1c22, 0xc8203c, 0x18c8b0, 0x9a5cd0];

// side profiles (z forward is negative), [z, y] points
export const PROFILES = {
  hatch: {
    body: [
      [-1.95, 0.35],
      [-1.95, 0.75],
      [-1.2, 0.92],
      [-0.55, 0.98],
      [1.6, 0.98],
      [1.95, 0.9],
      [1.95, 0.35],
    ],
    cab: [
      [-0.55, 0.96],
      [-0.05, 1.42],
      [1.35, 1.44],
      [1.7, 0.98],
    ],
  },
  van: {
    body: [
      [-2.45, 0.38],
      [-2.45, 0.85],
      [-1.85, 1.05],
      [2.45, 1.05],
      [2.45, 0.38],
    ],
    cab: [
      [-1.85, 1.03],
      [-1.3, 1.9],
      [2.4, 1.95],
      [2.45, 1.05],
    ],
  },
  pickup: {
    body: [
      [-2.6, 0.42],
      [-2.6, 0.95],
      [-1.4, 1.08],
      [2.6, 1.08],
      [2.6, 0.42],
    ],
    cab: [
      [-1.4, 1.06],
      [-0.85, 1.72],
      [0.55, 1.74],
      [0.65, 1.08],
    ],
  },
  gt: {
    body: [
      [-2.25, 0.3],
      [-2.25, 0.6],
      [-1.3, 0.75],
      [1.9, 0.82],
      [2.25, 0.78],
      [2.25, 0.3],
    ],
    cab: [
      [-0.75, 0.74],
      [-0.05, 1.18],
      [0.9, 1.2],
      [1.75, 0.82],
    ],
  },
};

export function profileGeo(pts, width, bevel, round = 0.18) {
  // rounded corners: each corner is cut back and joined with a quadratic curve
  const s = new THREE.Shape();
  const n = pts.length;
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let i = 0; i < n; i++) {
    const p = pts[i],
      a = pts[(i + n - 1) % n],
      b = pts[(i + 1) % n];
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]),
      lb = Math.hypot(p[0] - b[0], p[1] - b[1]);
    const ta = Math.min(0.45, round / la),
      tb = Math.min(0.45, round / lb);
    const p0 = lerp(p, a, ta),
      p1 = lerp(p, b, tb);
    if (i === 0) s.moveTo(p0[0], p0[1]);
    else s.lineTo(p0[0], p0[1]);
    s.quadraticCurveTo(p[0], p[1], p1[0], p1[1]);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: width - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 5,
  });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.rotateY(-Math.PI / 2); // profile x -> world z (front at -z), extrusion across x
  return g;
}

export class Car {
  constructor(spec, world) {
    this.spec = spec;
    this.W = world;
    this.x = 0;
    this.z = 0;
    this.y = 0;
    this.yaw = 0;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.w = 0;
    this.steer = 0;
    this.grounded = true;
    this.air = 0;
    this.nitro = 100;
    this.boosting = false;
    this.slip = 0;
    this.drift = 0;
    this.surface = 'road';
    this.inWater = 0;
    this.offK = 0;
    this.offCap = V75;
    this.pitch = 0;
    this.roll = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.lastAl = 0;
    this.lastAf = 0;
    this.events = [];
    this.wheelSpin = 0;
    // wheel contact points, matching buildCarModel: half track and half wheelbase
    const ww = spec.shape === 'gt' ? 0.3 : 0.26;
    this.tw = spec.wid / 2 - ww / 2 + 0.06;
    this.wz = spec.len / 2 - (spec.shape === 'van' ? 0.78 : 0.72);
    this.wh = [0, 0, 0, 0];
    this.pitchT = 0;
    this.rollT = 0;
    // steering help: 0 off, 0.5 light, 1 full; freeT counts the time since the player last steered
    this.keySteer = 0;
    this.keyWas = 0;
    this.assist = 1;
    this.freeT = 1;
    this.assistPrefer = null;
    this.assistInfo = { on: 0, lat: 0, ang: 0, slow: 0 };
    // chassis: share of the car's weight on each tyre (front left, front right, rear left, rear right; they add up to
    // 1), each corner's spring compression and its speed, how much of its grip each tyre is using (1 = at the limit),
    // and the smoothed accelerations that move the weight around
    this.load = [0.25, 0.25, 0.25, 0.25];
    this.comp = [0, 0, 0, 0];
    this.compV = [0, 0, 0, 0];
    this.use = [0, 0, 0, 0];
    this.ax = 0;
    this.ay = 0;
    this.heave = 0;
    this.hPrev = null;
    this.yPrev = 0;
    this.sliding = 0;
    // driving aids (1 on, 0 off): anti-lock brakes, traction control, stability control and levelling in the air.
    // abs/tc/esc say how hard each one is working this step, for the dashboard lights. A trail of recent safe spots on
    // the road lets a car that is stuck (pinned against something, or in a spot it can't drive out of) go back.
    this.aids = 1;
    this.abs = 0;
    this.tc = 0;
    this.esc = 0;
    this.spinR = 0;
    // slippery roads: wet (rain, 0..1) and snow (wet snow and slush on the road, 0..1), set from the weather; a hard stop
    // on them can lock the rear and spin the car (spin: null, or { t, dir, catch, full }); rand is swapped in tests
    this.wet = 0;
    this.snow = 0;
    this.spin = null;
    this.brakeT = 0;
    this.spins = 0;
    this.rand = Math.random;
    this.safe = [];
    this.safeT = 0;
    this.stuckT = 0;
  }
  // Keys are only on or off, so steering builds up: a press from straight turns a little, holding or pressing
  // again adds more, and a press in the direction the car is already turning hard bites much sooner.
  // Analogue steering (stick, touch) passes straight through.
  keySteering(dt, inp, vf) {
    if (!inp.keys) {
      this.keySteer = inp.steer;
      this.keyWas = 0;
      return inp.steer;
    }
    const d = Math.sign(inp.steer);
    if (d) {
      if (this.keySteer * d < 0) this.keySteer *= 0.25; // reversing: most of it goes at once
      const depth = Math.min(1, (Math.abs(this.w) * Math.max(4, Math.abs(vf))) / 9); // how hard the car is turning (of about 1 g)
      const same = this.w * d > 0 ? depth : 0;
      if (this.keyWas !== d) this.keySteer += d * (0.06 + 0.36 * same); // the press itself: small from straight
      this.keySteer += d * (0.9 + 2.4 * same) * dt; // and it builds while held
      this.keySteer = Math.max(-1, Math.min(1, this.keySteer));
    } else this.keySteer *= Math.exp(-dt * 5); // let go: it eases back, so quick taps add up
    this.keyWas = d;
    return this.keySteer;
  }
  // With no steering key pressed and the car roughly parallel to a road, steer it towards the centre of the lane
  // it is in, a little ahead along the road, so it follows curves. Pressing left or right hands control back at
  // once; after release the help fades back in. Returns [steer, throttle scale].
  laneAssist(dt, inp, steerIn, vf, fx, fz, rx, rz, onRoad) {
    const info = this.assistInfo;
    info.on = 0;
    info.slow = 0;
    if (Math.abs(inp.steer) > 0.08) {
      this.freeT = 0;
      return [steerIn, 1];
    } // the player is steering
    this.freeT += dt;
    if (!this.assist || !onRoad || inp.handbrake || vf < 3 || !this.grounded || this.spin) return [steerIn, 1];
    // aim further ahead at speed, so the turn-in lag never makes it weave; nearer when the car points well off
    // the road, so it turns back firmly before it runs off the edge
    const look = (7 + vf * 0.85) * (1 - 0.55 * Math.min(1, (this.lastAng || 0) / 0.5));
    const t = this.W.R.laneTarget(
      this.x,
      this.z,
      fx,
      fz,
      look,
      this.assistPrefer,
      this.laneOff === undefined ? null : this.laneOff,
      this.laneEi,
    );
    this.lastAng = t ? t.ang : 0;
    if (t) this.laneEi = t.ei; // (the street it follows, kept round a sharp corner)
    if (!t) {
      this.laneOff = null;
      return [steerIn, 1];
    }
    this.laneOff = t.offT;
    // full help within 20 degrees, none past 35; slower than 12 m/s (half way round a sharp corner, or knocked askew by
    // a bump) it keeps helping up to 70 degrees, so the car turns back into its lane instead of rolling off the road
    const slowK = Math.max(0, Math.min(1, (12 - vf) / 6)),
      A0 = 0.35 + 0.45 * slowK,
      A1 = 0.61 + 0.6 * slowK;
    const fa = (t.ang - A0) / (A1 - A0),
      wAng = fa <= 0 ? 1 : fa >= 1 ? 0 : 1 - fa * fa; // stays strong to about 30 degrees
    const g = Math.min(1, Math.max(0, (this.freeT - 0.1) / 0.4)),
      gate = g * g * (3 - 2 * g);
    const k = wAng * gate * this.assist;
    info.ang = t.ang;
    info.lat = t.lat;
    if (k <= 0) return [steerIn, 1];
    const dx = t.tx - this.x,
      dz = t.tz - this.z,
      lat = dx * rx + dz * rz,
      d2 = dx * dx + dz * dz || 1;
    const kappa = (2 * lat) / d2; // pure pursuit: the arc through the target point
    const ang = 0.6 * (1 - 0.6 * Math.min(1, Math.abs(vf) / 48));
    const s = Math.max(-1, Math.min(1, -Math.atan(kappa * 2.6) / ang));
    info.on = k;
    // a bend ahead taken too fast for the help to follow: lift off, then brake gently (never a hard stop)
    // on a slippery road it looks further ahead and wants the bend slower, so it eases off earlier
    const muW = this.surfaceGrip();
    const vb = this.W.R.bendSpeed(
      t.ei,
      t.s,
      t.sign,
      Math.min(200, 12 + (vf * vf) / (8 * muW)),
      (7 + 3 * (1 - this.assist)) * muW,
      4 * muW,
      this.assistPrefer,
    );
    // a car ahead in this lane: ease off and brake gently as for a bend, to keep a gap that lets it stop behind
    // (pressing a key to steer round it hands control back at once)
    let vc = Infinity;
    const TR = this.traffic;
    if (TR)
      for (const q of TR.cars) {
        const dx = q.x - this.x,
          dz = q.z - this.z;
        if (Math.abs(dx) > 75 || Math.abs(dz) > 75) continue;
        const al = dx * fx + dz * fz,
          lat = dx * rx + dz * rz;
        if (al < 3 || al > 75 || Math.abs(lat) > 2.3) continue;
        const qv = q.free ? 0 : Math.max(0, q.v * (-Math.sin(q.yaw) * fx - Math.cos(q.yaw) * fz)); // its speed our way
        vc = Math.min(vc, qv + Math.sqrt(2 * 4 * muW * Math.max(0, al - 7)));
      }
    const over = vf - Math.min(vb, vc);
    info.slow = over > 0 ? Math.min(6, over * 1.5) * k : 0;
    return [steerIn * (1 - k) + s * k, over > -1 ? Math.max(0, -over) * k + (1 - k) : 1];
  }
  // heights of the drawn surface under the four tyres (front left, front right, rear left, rear right);
  // sets the body height, pitch and roll that put all four on it
  wheels(yHint) {
    const sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw),
      fx = -sy,
      fz = -cy,
      rx = cy,
      rz = -sy,
      h = this.wh;
    let k = 0;
    for (const f of [this.wz, -this.wz])
      for (const r of [-this.tw, this.tw]) {
        const x = this.x + fx * f + rx * r,
          z = this.z + fz * f + rz * r;
        let y = this.W.surfaceY(x, z, yHint, 0.5);
        // a road surface above the wheel that is not a bridge deck can never be driven under: the wheel goes up onto
        // it, however far below it has got (driving onto a raised road from the side, a landing, a push)
        if (yHint !== Infinity) {
          const up = this.W.R.drawnY(x, z, yHint + 6, 0, true, true);
          if (up !== null && up > y) y = up;
        }
        h[k++] = y;
      }
    // tilt so the rotated wheels rise exactly by the height difference (asin, not atan: steep drives stay exact)
    this.pitchT = Math.asin(Math.max(-0.9, Math.min(0.9, (h[0] + h[1] - (h[2] + h[3])) / (4 * this.wz))));
    this.rollT = Math.asin(Math.max(-0.9, Math.min(0.9, (h[1] + h[3] - (h[0] + h[2])) / (4 * this.tw * Math.cos(this.pitchT)))));
    // a twisted surface (four heights not on one plane): each wheel's suspension takes up its share
    const tw = (h[0] - h[1] - h[2] + h[3]) / 4,
      res = this.whRes || (this.whRes = [0, 0, 0, 0]);
    res[0] = tw;
    res[1] = -tw;
    res[2] = -tw;
    res[3] = tw;
    return (h[0] + h[1] + h[2] + h[3]) / 4;
  }
  place(x, z, yaw) {
    this.laneEi = -1;
    // put the car on the road at ground level, or on the deck when (x, z) is on a bridge, never on a deck above it
    const R = this.W.R,
      sf = R.surface(x, z),
      lowRoad = R.nearest(x, z, 12, (e) => e.code <= 8 && !(e.fl & 2));
    const onDeck =
      sf.onRoad &&
      sf.n &&
      sf.n.e.fl & 2 &&
      Math.hypot(sf.n.px - x, sf.n.pz - z) < sf.n.e.w / 2 + 0.5 &&
      !(lowRoad && Math.hypot(lowRoad.px - x, lowRoad.pz - z) < lowRoad.e.w / 2 + 0.5); // a road under the deck wins
    const g = this.W.T.H(x, z),
      low = R.drawnY(x, z, g + 4, 0); // a road on a low embankment counts; a deck high overhead does not
    const hint = onDeck ? R.edgeY(sf.n.e, sf.n.s) + 1 : Math.max(g, low === null ? g : low) + 0.5;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vx = this.vz = this.vy = this.w = 0;
    this.offK = 0;
    this.offCap = V75;
    this.spin = null;
    this.brakeT = 0;
    this.y = this.wheels(hint);
    this.hPrev = null;
    this.yPrev = this.y;
    this.comp.fill(0);
    this.compV.fill(0);
    this.ax = this.ay = 0;
    this.pitch = this.pitchT;
    this.roll = this.rollT;
    this.grounded = true;
    this.air = 0;
    this.inWater = 0;
  }
  get speed() {
    return Math.hypot(this.vx, this.vz);
  }
  get fwd() {
    return -(this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw));
  }
  // forward push from the engine at speed v (m/s). Up to 55 mph each car pulls as its own curve gives; from 55 mph
  // the pull fades away, smoothly and more and more, to nothing at 75 mph, the top speed of every car: the speedometer
  // takes about 19 s from 65 to 75 with the throttle held, and nitro gets there sooner (about 12 s) but no faster
  drive(v, off, water, boost) {
    const S = this.spec,
      top = S.top * (off ? 0.72 : 1) * (water ? 0.35 : 1),
      drag = (u) => 0.0009 * u * u + 0.35;
    if (top > V75 && v > V55) {
      if (v >= V75) return drag(v); // holds 75, never more
      const a55 = Math.max(A65, S.accel * (1 - (V55 / top) ** 2) - drag(V55));
      // 55 to 65 mph: the car's own pull fades smoothly down to a gentle one; 65 to 75: that pull shrinks with the
      // square root of the speed still to gain, so the speedometer reaches 75 in about 19 s and the car arrives there
      // without a jolt
      const t = (v - V55) / (V65 - V55),
        a = v < V65 ? A65 + (a55 - A65) * (1 - t * t * (3 - 2 * t)) : C75 * Math.sqrt(V75 - v);
      return drag(v) + a * (boost ? 1.55 : 1);
    }
    let a = S.accel * Math.max(0, 1 - (v / top) ** 2);
    if (boost) {
      // nitro's kick fades from 45 mph into the 55 mph curve
      const a55 = Math.max(0.5, S.accel * (1 - (V55 / Math.max(top, V55 + 1)) ** 2) - drag(V55)),
        t = Math.max(0, Math.min(1, (v - V45) / (V55 - V45)));
      a += 11 + (0.55 * a55 - 11) * t;
    }
    return a * Math.max(0, Math.min(1, (V75 - v) / 1.5)); // and off the road nothing pushes past 75 either
  }
  // the pull on grass and dirt: the car's own (a bit less on loose ground) up to 15 mph, fading into a pull that
  // shrinks with the square root of the speed still to gain to 30, and none past 30; nitro gets there sooner, no faster.
  // It includes what the ground and the air take, so on the level the speed changes by the pull alone.
  driveOff(v, boost) {
    if (v >= V30) return 0;
    const S = this.spec,
      t = Math.max(0, Math.min(1, v / V15)),
      a0 = Math.max(A15, S.accel * 0.55),
      ease = 1 - t * t * (3 - 2 * t);
    const a = v < V15 ? A15 + (a0 - A15) * ease : C30 * Math.sqrt(V30 - v);
    return 0.0009 * v * v + offDrag(v) + a * (boost ? 1.55 : 1) + (boost ? 11 * ease : 0); // nitro's kick at a standstill fades out by 15 mph
  }
  // no car ever goes faster than 75 mph: downhill, in the air or knocked by a hit, the speed is held at 75
  capSpeed() {
    const sp = Math.hypot(this.vx, this.vz),
      cap = Math.min(V75, this.offCap);
    if (sp > cap) {
      const k = cap / sp;
      this.vx *= k;
      this.vz *= k;
    }
  }
  // how much grip the weather leaves the tyres (1 dry; about 0.6 fully wet; about 0.35 in wet snow)
  surfaceGrip() {
    return 1 - 0.4 * (this.wet || 0) - 0.25 * (this.snow || 0);
  }
  // A hard stop on a slippery road can lock the rear and start a spin. How likely depends on how slippery it is
  // (never when dry, now and then in rain, often in wet snow), the speed, how hard and how long the brakes are held,
  // and steering at the same time. A spin starts catchable: steer against it and come off the brakes within about
  // a second and the tail comes back. Otherwise the car swings round, slides to a stop, and can then drive on.
  spinCheck(dt, inp, vf, muW, off) {
    if (this.spin || !this.grounded) return;
    const slick = Math.max(0, 0.85 - muW) / 0.85;
    if (slick <= 0 || vf < 9 || inp.brake < 0.55 || inp.handbrake) return;
    const held = Math.min(1, this.brakeT / 0.45),
      sp = Math.min(1.6, vf / 20),
      br = (inp.brake - 0.5) / 0.5;
    const hazard =
      3.2 * slick * slick * sp * sp * br * br * held * (1 + 2.2 * Math.min(1, Math.abs(this.steer) / 0.4)) * (off ? 0.6 : 1);
    if (this.rand() < hazard * dt) {
      const dir = Math.abs(this.steer) > 0.12 ? Math.sign(this.steer) : this.rand() < 0.5 ? -1 : 1;
      this.spin = { t: 0, dir, catch: 0, full: false, v0: vf };
      this.spins++;
    }
  }
  // the yaw rate while spinning: the tail swings out faster and faster; catching it needs steering against the swing
  // with the brakes off; past that the car turns round and round as it slides, slowing to a stop
  spinYaw(dt, wt, vf, vl, inp) {
    const P = this.spin,
      sp = Math.hypot(vf, vl);
    P.t += dt;
    if (!P.full) {
      // steering against the swing (opposite to the way the car turns) with the brakes off catches it quickly; just
      // coming off the brakes lets the wheels turn again and catches it more slowly
      const off = inp.brake < 0.35,
        against = this.steer * P.dir < -0.12;
      P.catch = off ? P.catch + dt / (against ? 0.3 : 0.75) : Math.max(0, P.catch - dt);
      if (P.catch >= 1) {
        this.spin = null;
        return this.w * 0.4;
      } // caught: the tail comes back into line
      if (P.t > 1.1) P.full = true;
      const ws = P.dir * (0.8 + 2.4 * Math.min(1, P.t / 1.1)) * Math.min(1, sp / 8) * (1 - 0.6 * P.catch);
      return this.w + (ws + 0.25 * wt - this.w) * Math.min(1, dt * 6);
    }
    if (sp < 1.2) {
      this.spin = null;
      this.vx *= 0.2;
      this.vz *= 0.2;
      return 0;
    } // stopped: free to drive on
    const ws = P.dir * Math.min(2.8, 0.6 + sp * 0.16);
    return this.w + (ws - this.w) * Math.min(1, dt * 4);
  }
  step(dt, inp) {
    this.capSpeed();
    const S = this.spec;
    const sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw);
    const fx = -sy,
      fz = -cy,
      rx = cy,
      rz = -sy;
    let vf = this.vx * fx + this.vz * fz,
      vl = this.vx * rx + this.vz * rz;
    const g = this.W.ground(this.x, this.z, this.y);
    const off = !g.onRoad;
    this.surface = g.water ? 'water' : off ? 'grass' : 'road';
    // how far the car is really on grass or dirt: it builds over about 0.6 s, so brushing a shoulder or crossing a
    // pavement or a driveway (paved) hardly counts, and it goes again quickly back on the road
    const terrain = off && !g.water && !(this.W.SW && this.W.SW.near(this.x, this.z, 0.4));
    this.offK = terrain ? Math.min(1, this.offK + dt / 0.6) : Math.max(0, this.offK - dt / 0.25);
    // the most the car may do on the grass: whatever it came off the road with, coming down as the grass slows it, to
    // 30 mph; downhill or bumped it can't go faster than that either
    if (this.offK > 0.5) {
      const sp0 = Math.hypot(this.vx, this.vz);
      this.offCap = Math.max(V30, Math.min(this.offCap, sp0) - offDrag(Math.min(this.offCap, sp0)) * dt * this.offK);
    } else this.offCap = V75;
    // steering input smoothing (with the lane help when no steering key is pressed)
    const steerIn = this.keySteering(dt, inp, vf);
    const [target, thrScale] = this.laneAssist(dt, inp, steerIn, vf, fx, fz, rx, rz, g.onRoad);
    this.steer += (target - this.steer) * Math.min(1, dt * (Math.abs(target) > Math.abs(this.steer) ? 7 : 11));
    const boost = inp.boost && this.nitro > 0.5 && inp.throttle > 0.1;
    this.boosting = boost;
    if (this.grounded) {
      let a = 0;
      if (inp.throttle > 0) {
        if (vf < -0.5) a += 22 * inp.throttle;
        else {
          const aR = g.water ? this.drive(vf, true, true, boost) : this.drive(vf, false, false, boost),
            aT = g.water ? aR : this.driveOff(vf, boost);
          a += (aR + (aT - aR) * this.offK) * inp.throttle * thrScale;
        }
      }
      if (inp.brake > 0 && this.spin)
        a -= Math.sign(vf) * Math.min(Math.abs(vf) / dt, 26 * inp.brake); // spinning: the brakes only slow it, whichever way it faces
      else if (inp.brake > 0) {
        if (vf > 0.8) a -= 26 * inp.brake;
        else a -= 9 * inp.brake * Math.max(0, 1 - (-vf / 14) ** 2);
      }
      a -=
        0.0009 * vf * Math.abs(vf) +
        Math.sign(vf) * (g.water ? 2.4 : 0.35 + (offDrag(Math.abs(vf)) - 0.35) * this.offK) +
        (g.water ? vf * 1.6 : 0);
      if (inp.handbrake) a -= Math.sign(vf) * 4.5;
      if (this.assistInfo.slow > 0 && vf > 8 && !inp.brake) a -= this.assistInfo.slow;
      // the tyres' grip: what decides how hard they can brake, drive and turn
      // wet roads hold two fifths less, wet snow and slush about two thirds less (grass and dirt too)
      const muW = this.surfaceGrip(),
        mu = (off ? 0.62 : 1) * (g.water ? 0.4 : 1) * muW,
        aPeak = 2.6 * S.grip * mu;
      const lf = this.load[0] + this.load[1],
        lr = this.load[2] + this.load[3];
      // anti-lock brakes: hard braking while steering would use up the front tyres and they would stop steering;
      // the aid eases the brakes off just enough that they keep about two thirds of their sideways grip
      this.abs = 0;
      if (this.aids && a < 0 && vf > 3 && Math.abs(this.steer) > 0.08) {
        const lim = -0.72 * aPeak * 1.15;
        if (a < lim) {
          this.abs = Math.min(1, (lim - a) / 8);
          a = lim;
        }
      }
      // on a slippery surface the brakes can stop the car only as hard as the tyres hold: longer stops in rain and
      // snow (a little shorter with anti-lock, which keeps the wheels turning)
      if (muW < 0.999 && a * Math.sign(vf) < 0 && Math.abs(vf) > 0.8) {
        const lim = 26 * Math.pow(muW, 0.9) * (this.aids ? 1 : 0.85);
        if (Math.abs(a) > lim && (vf > 0.8 || this.spin)) a = Math.sign(a) * lim;
      }
      this.brakeT = inp.brake > 0.55 && vf > 4 ? this.brakeT + dt : Math.max(0, this.brakeT - dt * 3);
      this.spinCheck(dt, inp, vf, muW, off);
      // the driven rear tyres spin when asked for more than they can push (loose ground, wet grass, nitro);
      // traction control cuts the power back to the edge of grip, without it the tyres spin and drive less
      const pushR = aPeak * 1.15 * Math.pow(2 * lr, 0.85);
      this.tc = 0;
      this.spinR = 0;
      if (a > pushR && vf > -0.5) {
        if (this.aids) {
          this.tc = Math.min(1, (a - pushR) / 6);
          a = pushR;
        } else {
          this.spinR = Math.min(1, (a - pushR) / 6);
          a = pushR * 0.85;
        }
      }
      // gravity along the slope of the surface under the tyres
      const gs = 15;
      a -= Math.sin(this.pitchT) * gs;
      vl -= Math.sin(this.rollT) * gs * dt * 0.5;
      vf += a * dt;
      if (Math.abs(vf) < 0.15 && !inp.throttle && !inp.brake) vf *= 0.8;
      // tyres: each axle can hold a sideways pull up to its peak grip, which grows with the weight on it (a little
      // less than in proportion) and shrinks while the tyres also brake or drive (the friction circle). Past the peak
      // a tyre slides and holds less, so pushing harder never turns tighter. Front past the peak: the car runs wide;
      // rear past the peak: the tail steps out.
      const longUse = Math.min(0.92, Math.abs(a) / (aPeak * 1.15)),
        circle = Math.sqrt(1 - longUse * longUse);
      const capF = aPeak * circle * Math.pow(2 * lf, 0.85),
        capR = aPeak * circle * Math.pow(2 * lr, 0.85) * (inp.handbrake && Math.abs(vf) > 6 ? 0.25 : 1);
      const slide = off ? 0.9 : 0.8; // share of the peak a sliding tyre still holds
      const held = (u) => (u <= 1 ? 1 : slide + (1 - slide) * Math.exp(-(u - 1) * 4));
      // yaw the steering asks for (the forgiving part: a gentle steering lock that shrinks with speed)
      const ang = 0.6 * (1 - 0.6 * Math.min(1, Math.abs(vf) / 48));
      let wt = (vf * Math.tan(ang * this.steer)) / 2.6;
      const sp = Math.max(4, Math.abs(vf)),
        ay = Math.abs(wt) * sp;
      const uF = ay / capF,
        uR = Math.max(ay / capR, (Math.abs(vl) * sp) / (capR * 6));
      this.use[0] = this.use[1] = uF;
      this.use[2] = this.use[3] = uR;
      if (uF > 1) wt *= held(uF) / uF; // the front can't pull harder than it holds: run wide
      // lateral grip: the rear's share decides how fast a sideways slide dies away
      let grip = S.grip * mu * held(uR);
      if (inp.handbrake && Math.abs(vf) > 6) grip = 1.4;
      else if (this.drift > 0.2 && Math.abs(this.steer) > 0.2) grip *= 0.42;
      this.esc = 0;
      if (uR > 1 && uR > uF && Math.abs(vf) > 8 && !inp.handbrake) {
        // the tail steps out; stability control brakes it back into line (the car turns no more than the front
        // tyres hold, and the slide dies away faster), so a slide only grows when the aids are off
        if (this.aids) {
          this.esc = Math.min(1, uR - 1);
          grip *= 1 + 0.6 * this.esc;
          this.sliding = Math.max(0, this.sliding - dt * 3);
        } else {
          this.sliding = Math.min(1, this.sliding + dt * 2);
          wt *= 1 + 0.35 * Math.min(1, uR - 1);
        }
      } else this.sliding = Math.max(0, this.sliding - dt * 3);
      if (this.spin) {
        grip = this.spin.full ? 0.9 : Math.min(grip, 1.6);
        this.esc = 0;
      } // a locked, swinging tail barely holds sideways
      const k = Math.exp(-grip * dt);
      const lost = vl * (1 - k);
      vl *= k;
      vf += Math.abs(lost) * 0.22 * Math.sign(vf); // drifting keeps some momentum
      const cap = (aPeak * 1.05) / sp; // never more than the tyres' peak, whatever the steering asks
      wt = Math.max(-cap, Math.min(cap, wt));
      if (inp.handbrake && Math.abs(vf) > 5) wt *= 1.55;
      if (this.drift > 0.3) wt *= 1.25;
      if (this.spin)
        this.w = this.spinYaw(dt, wt, vf, vl, inp); // the spin turns the car, not the steering (no help undoes it)
      else this.w += (wt - this.w) * Math.min(1, dt * 9);
      if (boost) this.nitro = Math.max(0, this.nitro - dt * 22);
      this.lastAf = a;
      this.lastAl = vl;
    } else {
      this.w *= Math.exp(-dt * 0.5);
      this.w += this.steer * dt * 0.6;
      if (boost) this.nitro = Math.max(0, this.nitro - dt * 22);
    }
    this.chassis(dt);
    // velocity goes back to the world frame with the old heading, then the body turns: the gap is the slide
    this.vx = fx * vf + rx * vl;
    this.vz = fz * vf + rz * vl;
    this.yaw += this.w * dt;
    this.slip = Math.abs(vl);
    this.drift =
      this.grounded && Math.abs(vf) > 9 && this.slip > 3.2 ? Math.min(1, this.drift + dt * 3) : Math.max(0, this.drift - dt * 4);
    // integrate + collide
    const ox = this.x,
      oz = this.z;
    this.capSpeed();
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.W.collide(this, ox, oz);
    // vertical
    const ng = this.W.ground(this.x, this.z, this.y);
    const wy = this.wheels(this.y + 0.6);
    if (!ng.water) ng.y = wy;
    const G = 16;
    if (this.grounded) {
      const cand = this.y + this.vy * dt - 0.5 * G * dt * dt;
      if (cand > ng.y + 0.06 && this.speed > 8) {
        this.grounded = false;
        this.vy -= G * dt;
        this.y = cand;
        this.air = 0;
      } else {
        // follow the surface; a seam or kerb (a step in height, not a slope) must not throw the car into the air,
        // so climbing speed is capped near what the slope under the tyres gives
        const nvy = (ng.y - this.y) / dt,
          up = Math.max(0, vf * Math.sin(this.pitchT)) + 1.5;
        this.vy = Math.max(-25, Math.min(up, nvy));
        this.y = ng.y;
      }
    } else {
      this.vy -= G * dt;
      this.y += this.vy * dt;
      this.air += dt;
      if (this.y <= ng.y) {
        const impact = -this.vy;
        this.y = ng.y;
        this.vy = 0;
        this.grounded = true;
        this.events.push({ type: 'land', air: this.air, impact });
        this.air = 0;
      }
    }
    if (ng.water && this.y < ng.waterLevel + 0.4) this.inWater += dt;
    else this.inWater = 0;
    this.clearBody();
    this.watchStuck(dt, inp, g.onRoad && !g.water);
  }
  // the body never sits in a raised road: crossing a driveway or a road edge from the side at speed, the bumpers, sills
  // and belly (about 0.28 m above the tyres' contact) ride up over it, as the wheels already do
  clearBody() {
    const S = this.spec,
      R = this.W.R,
      sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw),
      fx = -sy,
      fz = -cy,
      rx = cy,
      rz = -sy;
    const sp = Math.sin(this.pitchT),
      sr = Math.sin(this.rollT) * Math.cos(this.pitchT),
      L = S.len / 2,
      Wd = S.wid / 2;
    const pts =
      this._bodyPts ||
      (this._bodyPts = [
        [1, -1],
        [1, 1],
        [-1, -1],
        [-1, 1],
        [1, 0],
        [-1, 0],
        [0, -1],
        [0, 1],
        [0, 0],
        [0.5, 0],
        [-0.5, 0],
      ]);
    let lift = 0;
    for (const [a, b] of pts) {
      const f = a === 0.5 || a === -0.5 ? a * this.wz : a * L,
        q = b * Wd,
        py = this.y + f * sp + q * sr;
      const x = this.x + fx * f + rx * q,
        z = this.z + fz * f + rz * q;
      const u = R.drawnY(x, z, py + 3, 0, true, true),
        v = R.drawnY(x, z, py + 0.6, 0, false, true);
      const top = Math.max(u === null ? -Infinity : u, v === null ? -Infinity : v);
      if (top - py - 0.28 > lift) lift = top - py - 0.28;
    }
    if (lift > 0) {
      this.y += lift;
      if (this.vy < 0) this.vy = 0;
    }
  }
  // Every half second on the road and moving, remember the spot. Pinned (pressing to go but not moving), tipped far
  // over, or caught off the ground for a long time: after a few seconds go back to a spot from a few seconds ago,
  // facing the way the car was going then.
  watchStuck(dt, inp, onRoad) {
    this.safeT += dt;
    if (
      this.safeT > 0.5 &&
      this.grounded &&
      onRoad &&
      this.speed > 4 &&
      this.inWater === 0 &&
      Math.abs(this.pitchT) < 0.3 &&
      Math.abs(this.rollT) < 0.3
    ) {
      this.safeT = 0;
      this.safe.push([this.x, this.z, this.yaw]);
      if (this.safe.length > 12) this.safe.shift();
    }
    const pressing = (inp.throttle > 0.3 || inp.brake > 0.3) && this.speed < 1;
    const tipped = Math.abs(this.pitchT) > 0.75 || Math.abs(this.rollT) > 0.75,
      hung = !this.grounded && this.air > 6;
    this.stuckT = pressing || tipped || hung ? this.stuckT + dt : 0;
    if (this.aids && this.stuckT > (pressing ? 4 : 2) && this.safe.length) {
      const back = this.safe[Math.max(0, this.safe.length - 5)];
      this.place(back[0], back[1], back[2]);
      this.safe.length = 0;
      this.stuckT = 0;
      this.events.push({ type: 'unstuck' });
    }
  }
  // Weight transfer and springs. Braking moves weight to the front tyres and accelerating to the rear, cornering to
  // the outside ones (centre of mass 0.55 m up). Each corner's spring follows its share of the weight, and a bump or
  // kerb under a tyre kicks its spring; the body is drawn on the springs (dive, squat, lean, a bounce over bumps).
  // Only the body moves: the tyres stay exactly on the road surface.
  chassis(dt) {
    const G = 9.81,
      H = 0.3,
      L = 2 * this.wz,
      T = 2 * this.tw,
      vf = this.fwd; // a low centre of mass: the arcade grip is about 2.5 g
    const k8 = Math.min(1, dt * 8);
    this.ax += ((this.grounded ? this.lastAf : 0) - this.ax) * k8;
    this.ay += ((this.grounded ? vf * this.w : 0) - this.ay) * k8;
    const dLong = Math.max(-0.18, Math.min(0.18, (this.ax * H) / (G * L))),
      dLat = Math.max(-0.25, Math.min(0.25, (this.ay * H) / (G * T)));
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const front = i < 2,
        side = i % 2 ? 1 : -1;
      this.load[i] = Math.max(0.02, 0.25 + ((front ? -1 : 1) * dLong) / 2 + (side * dLat) / 2);
      sum += this.load[i];
    }
    for (let i = 0; i < 4; i++) this.load[i] /= sum;
    const h = this.wh,
      hp = this.hPrev || (this.hPrev = h.slice()),
      dy = this.y - this.yPrev;
    const K = 4 * Math.PI * Math.PI * 1.6 * 1.6,
      D = 2 * 0.45 * Math.sqrt(K); // about 1.6 bounces a second, well damped
    for (let i = 0; i < 4; i++) {
      // softer in pitch than in roll (the anti-roll bars), so braking dives the nose clearly; in the air they hang out
      const front = i < 2,
        side = i % 2 ? 1 : -1;
      const target = this.grounded ? (front ? -1 : 1) * dLong * 0.4 + side * dLat * 0.25 : -0.06;
      // a step under the tyre that the body has not followed yet: the spring takes it (a kerb, a seam, a bump)
      const bump = this.grounded ? h[i] - hp[i] - dy : 0;
      if (Math.abs(bump) < 0.6) this.comp[i] += bump * 0.5; // the tyre takes the other half
      this.compV[i] += (K * (target - this.comp[i]) - D * this.compV[i]) * dt;
      this.comp[i] = Math.max(-0.11, Math.min(0.11, this.comp[i] + this.compV[i] * dt));
      hp[i] = h[i];
    }
    this.yPrev = this.y;
  }
  // body orientation for drawing
  pose(dt) {
    const tp = this.pitchT,
      tr = this.rollT;
    const k = Math.min(1, dt * 30);
    // in the air the nose drops; with the aids on the car levels itself so it lands flat on all four
    if (this.grounded) {
      this.pitch += (tp - this.pitch) * k;
      this.roll += (tr - this.roll) * k;
    } else if (this.aids) {
      const e = Math.exp(-dt * 2.5);
      this.pitch *= e;
      this.roll *= e;
    } else this.pitch = Math.max(-0.6, this.pitch - 0.25 * dt);
    // the body on its springs: nose down when the front springs are squeezed, leaning onto the outside ones
    const c = this.comp,
      cf = (c[0] + c[1]) / 2,
      cr = (c[2] + c[3]) / 2,
      cl = (c[0] + c[2]) / 2,
      crt = (c[1] + c[3]) / 2;
    this.bodyPitch = -Math.atan((cf - cr) / (2 * this.wz));
    this.bodyRoll = -Math.atan((crt - cl) / (2 * this.tw));
    this.heave = -(c[0] + c[1] + c[2] + c[3]) / 4;
  }
}
