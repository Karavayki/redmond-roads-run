import * as THREE from 'three';
import { loadAll } from './data.js';
import { buildCity, CITY_STEPS, useBake } from './city.js';
import { skyMapSteps } from './skylight.js';
import { Loading, nextFrame, nextPaint } from './loading.js';
import { World } from './world.js';
import { Signs } from './signs.js';
import { Sky } from './sky.js';
import { Car, CARS, PAINTS, PROFILES } from './car.js';
import { buildCarModel } from './carmodel.js';
import { Weather, WEATHER, WEATHER_ORDER } from './weather.js';
import { Traffic } from './traffic.js';
import { Game, ACHIEVEMENTS, RANKS, dayKey } from './game.js';
import { Hud } from './hud.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { U } from './shared.js';
import { Grass } from './grass.js';
import { PROP_INFO } from './props.js';
import { store } from './store.js';
import { AutoQuality, startLevel, lostCount, benchLevel } from './autoquality.js';
import { Lite } from './lite.js';
import { StartSearch, parseAddress } from './search.js';
import { countVisit, reached, watchPlay } from './visits.js';

// (the counts never carry a street, a place, an address or anything typed: see visits.js)
countVisit('/redmond-roads-run/', 'Redmond Roads Run');

const $ = (s) => document.querySelector(s);
const QUALITY = {
  high: { pr: Math.min(devicePixelRatio, 1.5), shadow: 2048, view: 2600, treeNear: 520, density: 1, traffic: 56, fog: 0.00036 },
  med: { pr: 1, shadow: 1024, view: 1800, treeNear: 360, density: 0.75, traffic: 48, fog: 0.00048 },
  low: { pr: 0.7, shadow: 0, view: 1150, treeNear: 220, density: 0.45, traffic: 32, fog: 0.0007 },
  // for a browser drawing without a graphics chip: a small picture (at most 480 x 270, stretched to the window), a
  // short view into thicker haze, sparse trees, no grass, half the cars of Low
  lite: {
    pr: 0.5,
    shadow: 0,
    view: 700,
    treeNear: 110,
    treeFull: 0,
    density: 0.25,
    traffic: 16,
    fog: 0.0012,
    maxPx: 480 * 270,
    ground: 320,
  },
};

// Can this browser draw 3D at all? Asks for WebGL 2 the way the game will, then more modestly. Chrome on Linux and
// Mac (since version 141) no longer draws WebGL in software by itself when there is no usable graphics chip, so
// there may be no context at all; Windows falls back to its own software drawing.
function probeGL() {
  const out = { gl2: false, gl1: false, name: '', soft: false };
  for (const attrs of [
    { powerPreference: 'high-performance' },
    {},
    { antialias: false, depth: true, failIfMajorPerformanceCaveat: false },
  ]) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2', attrs);
      if (gl) {
        out.gl2 = true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        out.name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        out.hp = !!attrs.powerPreference;
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        break;
      }
    } catch (e) {
      /* try the next way */
    }
  }
  if (!out.gl2)
    try {
      out.gl1 = !!document.createElement('canvas').getContext('webgl');
    } catch (e) {
      /* none */
    }
  out.soft = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(out.name);
  return out;
}

// No 3D drawing at all: a plain page that says why and what to try, never a blank screen.
function showNoGL(pg) {
  const ua = navigator.userAgent,
    chromium = /Chrome\/|Chromium\/|Edg\//.test(ua),
    edge = /Edg\//.test(ua),
    os = /Windows/.test(ua)
      ? 'win'
      : /Mac OS X/.test(ua) && !/Mobile/.test(ua)
        ? 'mac'
        : /CrOS/.test(ua)
          ? 'cros'
          : /Linux/.test(ua) && !/Android/.test(ua)
            ? 'linux'
            : 'other';
  const sch = edge ? 'edge' : 'chrome',
    url = location.href.split('#')[0].replace(/index\.html$/, '');
  const code = (t) =>
    `<span class="cp"><code>${t}</code><button type="button" data-cp="${t.replace(/"/g, '&quot;')}">Copy</button></span>`;
  const steps = [];
  if (chromium) {
    steps.push(
      `Open ${code(sch + '://settings/system')} in a new tab, turn on <b>Use graphics acceleration when available</b>, then press <b>Relaunch</b>.`,
    );
    steps.push(
      `Open ${code(sch + '://gpu')} and find <b>WebGL2</b>. If it says <b>Hardware accelerated</b>, come back and press <b>Try again</b>.`,
    );
    steps.push(
      `If it says <b>Disabled</b> or <b>Unavailable</b> on a computer with a graphics chip, open ${code(sch + '://flags/#ignore-gpu-blocklist')}, set it to <b>Enabled</b>, then relaunch.`,
    );
    if (os === 'linux' || os === 'mac')
      steps.push(
        `No graphics chip at all? Chrome on ${os === 'mac' ? 'a Mac' : 'Linux'} no longer draws 3D in software by itself. Close every ${edge ? 'Edge' : 'Chrome'} window, then start it from a terminal with software drawing switched on: ${code(os === 'mac' ? `open -a "${edge ? 'Microsoft Edge' : 'Google Chrome'}" --args --enable-unsafe-swiftshader ${url}` : `${edge ? 'microsoft-edge' : 'google-chrome'} --enable-unsafe-swiftshader ${url}`)} The game then starts at its lightest setting. Use that window only for the game, and start the browser normally afterwards.`,
      );
  } else if (/Firefox\//.test(ua)) {
    steps.push(`Open ${code('about:support')} and look under <b>Graphics</b> for <b>WebGL 2 Driver Renderer</b>.`);
    steps.push(
      `If WebGL is turned off, open ${code('about:config')}, find <b>webgl.disabled</b> and set it to <b>false</b>, then restart Firefox.`,
    );
  } else {
    steps.push('Update the browser, or open this page in a current version of Chrome, Edge or Firefox.');
  }
  steps.push(
    'If the computer is managed by a school or workplace, 3D graphics may be turned off on purpose. Only they can turn it back on.',
  );
  const why = pg.gl1
    ? 'This browser can draw only older 3D (WebGL 1); the game needs WebGL 2.'
    : "This browser can't draw 3D graphics right now (WebGL is off or not available), so the game can't start.";
  const box = document.createElement('div');
  box.id = 'nogl';
  box.innerHTML = `<div class="ng"><h1>Redmond <span>Roads Run</span></h1><p class="why">${why}</p><h2>Things to try</h2><ol>${steps.map((x) => `<li>${x}</li>`).join('')}</ol><p class="act"><button type="button" id="ngretry">Try again</button></p><p class="fine">Browsers keep their own settings pages away from websites, so these can't be opened from a link: copy each address into a new tab.</p></div>`;
  const ld = document.getElementById('loading');
  if (ld) ld.remove();
  document.body.appendChild(box);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'ngretry') location.reload();
    else if (b.dataset.cp) {
      (navigator.clipboard ? navigator.clipboard.writeText(b.dataset.cp) : Promise.reject()).then(
        () => {
          b.textContent = 'Copied';
          setTimeout(() => {
            b.textContent = 'Copy';
          }, 1500);
        },
        () => {
          b.textContent = 'Select it';
        },
      );
    }
  });
  window.__rr = { nogl: true, probe: pg };
  watchPlay('redmond-roads-run', 'Redmond Roads Run', () => ({
    playing: false,
    marks: [['no-3d-graphics', 'could not start: the browser has no 3D graphics']],
  }));
}

// a stored graphics setting that is not a level (edited by hand, or written by another page on the same site): automatic
export const qualityName = (v) => (v === 'auto' || Object.hasOwn(QUALITY, v) ? v : 'auto');

// the first quality level from the graphics chip's name (the speed check after loading can still move it)
export function levelFor(r, cores = 8, ua = '') {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(r)) return 'lite';
  // fast chips: NVIDIA RTX, AMD Radeon RX, Apple M2 and later, and every Intel Arc ("Arc(TM) A770", "Arc(TM) B390", "Arc(TM) 140V")
  if (/RTX|Radeon RX|Apple M[2-9]|\bArc(\(tm\))?\s+(Pro\s+)?([AB]\d{2,3}|\d{3}[VT])\b|\bArc(\(tm\))?\s+Graphics/i.test(r))
    return 'high';
  if (/intel|mali|adreno|powervr|apple gpu/i.test(r) || cores <= 4 || /Mobi/.test(ua)) return 'med';
  return 'high';
}
function guessQuality() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return levelFor(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '',
      navigator.hardwareConcurrency || 4,
      navigator.userAgent,
    );
  } catch (e) {
    return 'med';
  }
}

const save = (() => {
  try {
    return Object.assign(
      { cash: 0, best: 0, ach: {}, stats: {}, car: 'hatch', paint: null, hoods: {} },
      JSON.parse(store.get('rrr.save', '{}')),
    );
  } catch (e) {
    return { cash: 0, best: 0, ach: {}, stats: {}, car: 'hatch', hoods: {} };
  }
})();

let menuArmedAt = 0; // when the menu first took input (performance.now() time)

async function boot() {
  const pg = probeGL();
  if (!pg.gl2) {
    showNoGL(pg);
    return;
  } // before any download: nothing to draw with
  const loading = new Loading();
  loading.soft = !!pg.soft;
  loading.hint();
  for (const t of ['pointerdown', 'pointerup', 'click', 'dblclick', 'keydown'])
    addEventListener(
      t,
      (e) => {
        if (menuArmedAt && e.timeStamp >= menuArmedAt) return;
        if (
          t === 'keydown'
            ? e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter'
            : e.target && e.target.closest && e.target.closest('#menu')
        ) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      },
      true,
    ); // see where the menu shows, below
  const D = await loadAll('data/', (p, bytes, stage) => {
    if (stage === 'read') loading.set('read', 0, 'Reading the map: buildings, streets, trees and terrain…');
    else loading.set('download', p, `Downloading the map: ${(bytes / 1e6).toFixed(1)} MB so far…`);
  });
  loading.set('read', 1);
  await nextFrame();
  const landTex = await new THREE.TextureLoader().loadAsync('data/landmap.png');
  landTex.flipY = false; // row 0 of the baked image is the north edge (z0)
  landTex.colorSpace = THREE.NoColorSpace;
  landTex.anisotropy = 4;
  landTex.minFilter = THREE.LinearMipmapLinearFilter;

  let qName = qualityName(store.get('rrr.quality', 'auto'));
  let startName = startLevel(guessQuality(), lostCount());
  let q = QUALITY[qName === 'auto' ? startName : qName];
  // ask for the fast chip and smoothed edges first, then for any context at all
  let renderer = null;
  for (const o of [
    { antialias: q !== QUALITY.low && q !== QUALITY.lite, powerPreference: pg.hp ? 'high-performance' : 'default' },
    { antialias: false, powerPreference: 'default' },
    { antialias: false, powerPreference: 'low-power', depth: true, stencil: false },
  ]) {
    try {
      renderer = new THREE.WebGLRenderer(o);
      break;
    } catch (e) {
      renderer = null;
    }
  }
  if (!renderer) {
    showNoGL(pg);
    return;
  }
  let fitRes = null;
  renderer.setPixelRatio(q.pr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.body.prepend(renderer.domElement);
  renderer.domElement.id = 'gl';
  // the graphics card dropped out (driver reset, too much load): say so and start again, lighter if it keeps happening
  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    const n = lostCount(1);
    const box = document.createElement('div');
    box.id = 'lost';
    box.style.cssText =
      'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0b0f14ee;color:#fff;font:600 18px system-ui;text-align:center;padding:24px;z-index:99';
    box.textContent =
      n > 3
        ? 'The graphics card keeps dropping out. Close other programs or tabs and reload the page.'
        : 'The graphics card dropped out for a moment. Starting again…';
    document.body.appendChild(box);
    if (n <= 3) setTimeout(() => location.reload(), 1500);
  });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 12000);
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    if (fitRes) fitRes();
    else renderer.setSize(innerWidth, innerHeight);
  });

  // lay out the city a step at a time, each step named on the loading screen (city.js)
  const baked = useBake(D.bake, location.search),
    wOf = (st) => (baked ? st.w : st.slow),
    W = CITY_STEPS.reduce((a, st) => a + wOf(st), 0);
  const city = await buildCity(D, scene, {
    bake: D.bake,
    search: location.search,
    yieldFn: nextFrame,
    useWorker: true,
    onStep: (i, f, n) => {
      if (i >= CITY_STEPS.length) {
        loading.set('city', 1);
        return;
      }
      let b = 0;
      for (let k = 0; k < i; k++) b += wOf(CITY_STEPS[k]);
      loading.set('city', (b + wOf(CITY_STEPS[i]) * f) / W, CITY_STEPS[i].label(n) + '…');
    },
  });
  loading.set('world', 0, 'Cutting the map into pieces to draw…');
  await nextFrame();
  const world = new World(D, scene, landTex, city);
  const grass = new Grass(scene, world, landTex.image); // tufts near the camera
  const lite = new Lite(world, landTex);
  // on Lite every surface is drawn in its plain form, with the haze colour as the sky
  world.onAdd = (o) => {
    if (q === QUALITY.lite) lite.apply(o, true);
  }; // new map pieces get their plain surface as they are built
  const liteFrame = () => {
    const on = q === QUALITY.lite;
    lite.apply(scene, on);
    if (on) scene.background = scene.fog.color;
    else if (scene.background === scene.fog.color) scene.background = null;
  };
  world.kit.setA2C(!!renderer.getContext().getContextAttributes().antialias); // clean alpha edges on foliage where MSAA is on
  loading.set('graphics', 0, 'Preparing the graphics card: drawing distant trees…');
  await nextFrame();
  world.kit.bakeImpostors(renderer);
  loading.set('graphics', 0.35, 'Making the sky and the weather…');
  await nextFrame();
  const sky = new Sky(scene, renderer);
  // weather: a fixed condition or one that changes every few minutes (the setting), drawn as rain, cloud, fog and wet roads
  const weather = new Weather(scene);
  let weatherName = store.get('rrr.weather', 'changing');
  if (!WEATHER_ORDER.includes(weatherName)) weatherName = 'changing';
  weather.setMode(weatherName);
  weather.snap();
  weather.setLamps(world.lampGlow.geometry.attributes.position.array);
  // reflections for the car paint: a small environment map rendered from the current sky
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null,
    envHour = -99;
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(sky.dome.geometry, sky.dome.material);
  envDome.scale.setScalar(50);
  envScene.add(envDome);
  const envGround = new THREE.Mesh(
    new THREE.CircleGeometry(60, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x3a4a30 }),
  );
  envGround.position.y = -2;
  envScene.add(envGround);
  // re-made when the hour or the cloud cover has moved on; never during a lightning flash, which would stay baked in
  let envCloud = -1;
  function refreshEnv() {
    if (Math.abs(sky.hour - envHour) < 0.25 && Math.abs(U.uCloud.value - envCloud) < 0.1) return;
    if (U.uFlash.value > 0.01) return;
    envHour = sky.hour;
    envCloud = U.uCloud.value;
    envGround.material.color.copy(sky.hemi.groundColor).multiplyScalar(0.8);
    const rt = pmrem.fromScene(envScene, 0.02);
    if (envRT) envRT.dispose();
    envRT = rt;
    scene.environment = rt.texture;
  }
  const hud = new Hud(); // its corner map is drawn once the menu shows (below)
  const audio = new Audio();
  const input = new Input();
  input.bindTouch(document);
  const traffic = new Traffic(scene, world.R, world.T, q.traffic);
  traffic.B = world.B;
  const game = new Game({ world, scene, audio, hud, save, sky });
  hud.mapLabels(game.hoods);
  loading.set('graphics', 0.8, 'Painting the shop signs…');
  await nextFrame();
  const signs = new Signs(scene, world.D.signs, world.B, world.D.places.hoods);
  signs.renderer = renderer; // business names on storefronts

  // ---------------- player car
  let spec = CARS.find((c) => c.id === save.car && c.unlock <= save.cash) || CARS[0];
  // steering help: Full keeps the car in its lane, Light helps half as much, Off leaves the steering to the player
  const ASSIST = { full: 1, light: 0.5, off: 0 },
    ASSIST_LABEL = { full: 'Full', light: 'Light', off: 'Off' };
  let aidsOn = store.get('rrr.aids', 'on') !== 'off';
  let assistName = store.get('rrr.assist', 'full');
  if (!(assistName in ASSIST)) assistName = 'full';
  let carModel = null,
    car = null;
  const makeCar = () => {
    if (carModel) {
      scene.remove(carModel);
      carModel.remove(headlight);
      carModel.remove(headlight.target);
      carModel.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material)
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
            if (!m.userData || !m.userData.shared) m.dispose();
          });
      });
    }
    carModel = buildCarModel(spec, save.paint ?? spec.color, PROFILES[spec.shape], { merge: true });
    scene.add(carModel);
    groundPatch();
    const old = car;
    car = new Car(spec, world);
    car.traffic = traffic;
    /* the steering help keeps a gap to the car ahead */ car.assist = ASSIST[assistName];
    car.aids = aidsOn ? 1 : 0;
    if (old) {
      car.place(old.x, old.z, old.yaw);
    }
    car.world = world;
    world.collide = collide;
    headlight.position.set(0, 0.8, -spec.len / 2);
    carModel.add(headlight);
    carModel.add(headlight.target);
  };
  const headlight = new THREE.SpotLight(0xfff2d8, 0, 90, 0.62, 0.55, 1.2);
  headlight.target.position.set(0, -2.5, -30);
  // headlights: Auto (on as it gets dark), Off, Low or High beam (High reaches about two and a half times as far)
  const LIGHTS = ['auto', 'off', 'low', 'high'],
    LIGHTS_LABEL = { auto: 'Auto', off: 'Off', low: 'Low beam', high: 'High beam' };
  let lightsName = LIGHTS.includes(store.get('rrr.lights', 'auto')) ? store.get('rrr.lights', 'auto') : 'auto';
  const cycleLights = () => {
    lightsName = LIGHTS[(LIGHTS.indexOf(lightsName) + 1) % LIGHTS.length];
    store.set('rrr.lights', lightsName);
  };
  const setBeams = (night) => {
    const on = lightsName === 'off' ? 0 : lightsName === 'auto' ? night : Math.max(0.35, night),
      high = lightsName === 'high';
    headlight.intensity = on * (high ? 190 : 60);
    headlight.distance = high ? 240 : 90;
    headlight.decay = high ? 0.85 : 1.2;
    headlight.angle = high ? 0.46 : 0.62;
    headlight.target.position.set(0, high ? -1.0 : -2.5, high ? -80 : -30);
    return on;
  };

  // ---------------- collisions (buildings, trees, street furniture, map edge)
  const events = [];
  function collide(c, ox, oz) {
    const S = c.spec,
      fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    const r = S.wid * 0.55;
    const pre = Math.hypot(c.vx, c.vz);
    for (const off of [S.len * 0.3, -S.len * 0.3]) {
      for (let it = 0; it < 2; it++) {
        const px = c.x + fx * off,
          pz = c.z + fz * off;
        const hit = world.B.collide(px, pz, r, c.y);
        if (!hit) break;
        c.x += hit.nx * hit.depth;
        c.z += hit.nz * hit.depth;
        const vn = c.vx * hit.nx + c.vz * hit.nz;
        if (vn < 0) {
          c.vx -= 1.3 * vn * hit.nx;
          c.vz -= 1.3 * vn * hit.nz;
          c.vx *= 0.82;
          c.vz *= 0.82;
          c.w += (off > 0 ? 1 : -1) * vn * 0.04 * Math.sign(fx * hit.nz - fz * hit.nx);
          if (-vn > 3) events.push({ type: 'crash', speed: -vn });
        }
      }
    }
    // last guard: the car's middle or either end inside a building (a corner taken at speed) puts it back where
    // it was this step, outside, bouncing off; the car can never end up inside a building
    const inB = (x, z) => world.B.insideAny(x, z, c.y);
    if (
      inB(c.x, c.z) ||
      inB(c.x + fx * S.len * 0.3, c.z + fz * S.len * 0.3) ||
      inB(c.x - fx * S.len * 0.3, c.z - fz * S.len * 0.3)
    ) {
      if (!inB(ox, oz)) {
        const sp0 = Math.hypot(c.vx, c.vz);
        c.x = ox;
        c.z = oz;
        c.vx *= -0.25;
        c.vz *= -0.25;
        if (sp0 > 3) events.push({ type: 'crash', speed: sp0 });
      }
    }
    const tn = world.trees.near(c.x, c.z, 6);
    for (let ti = 0; ti < tn.length; ti += 3) {
      const tx = tn[ti],
        tz = tn[ti + 1],
        tr = tn[ti + 2];
      if (!world.treeDrawn(tx, tz)) continue; // a tree not drawn at this level or distance is no wall
      for (const off of [S.len * 0.3, -S.len * 0.3]) {
        const px = c.x + fx * off,
          pz = c.z + fz * off,
          dx = px - tx,
          dz = pz - tz,
          d = Math.hypot(dx, dz),
          R = r + tr;
        if (d < R && d > 1e-3) {
          const nx = dx / d,
            nz = dz / d;
          c.x += nx * (R - d);
          c.z += nz * (R - d);
          const vn = c.vx * nx + c.vz * nz;
          if (vn < 0) {
            c.vx -= 1.3 * vn * nx;
            c.vz -= 1.3 * vn * nz;
            c.vx *= 0.8;
            c.vz *= 0.8;
            if (-vn > 3) events.push({ type: 'crash', speed: -vn });
          }
        }
      }
    }
    for (const i of world.props.near(c.x, c.z, 5)) {
      const t = world.props.p[3 * i + 2],
        info = PROP_INFO[t];
      const px = world.props.p[3 * i],
        pz = world.props.p[3 * i + 1];
      if (Math.abs(world.T.H(px, pz) - c.y) > 3) continue;
      for (const off of [S.len * 0.32, -S.len * 0.32]) {
        const ax = c.x + fx * off,
          az = c.z + fz * off,
          dx = ax - px,
          dz = az - pz,
          d = Math.hypot(dx, dz),
          R = r + info.r;
        if (d >= R) continue;
        if (info.smash && pre > 3.5) {
          world.props.smash(i, c.vx, c.vz);
          const k = Math.max(0, 1 - (info.heavy / S.mass) * 0.6);
          c.vx *= k;
          c.vz *= k;
          events.push({ type: 'smash', prop: t, speed: pre });
          break;
        }
        const nx = dx / (d || 1),
          nz = dz / (d || 1);
        c.x += nx * (R - d);
        c.z += nz * (R - d);
        const vn = c.vx * nx + c.vz * nz;
        if (vn < 0) {
          c.vx -= 1.2 * vn * nx;
          c.vz -= 1.2 * vn * nz;
          if (-vn > 4) events.push({ type: 'crash', speed: -vn });
        }
      }
    }
    const [x0, z0, x1, z1] = world.ext,
      m = 30;
    if (c.x < x0 + m) {
      c.x = x0 + m;
      c.vx = Math.abs(c.vx) * 0.3;
    }
    if (c.x > x1 - m) {
      c.x = x1 - m;
      c.vx = -Math.abs(c.vx) * 0.3;
    }
    if (c.z < z0 + m) {
      c.z = z0 + m;
      c.vz = Math.abs(c.vz) * 0.3;
    }
    if (c.z > z1 - m) {
      c.z = z1 - m;
      c.vz = -Math.abs(c.vz) * 0.3;
    }
  }
  makeCar();

  // ---------------- effects: tyre marks, smoke, boost flame
  const SK = 1600;
  const skPos = new Float32Array(SK * 4 * 3),
    skA = new Float32Array(SK * 4);
  const skIdx = [];
  for (let i = 0; i < SK; i++) skIdx.push(4 * i, 4 * i + 2, 4 * i + 1, 4 * i + 1, 4 * i + 2, 4 * i + 3);
  const skGeo = new THREE.BufferGeometry();
  skGeo.setAttribute('position', new THREE.BufferAttribute(skPos, 3));
  skGeo.setAttribute('a', new THREE.BufferAttribute(skA, 1));
  skGeo.setIndex(skIdx);
  const skids = new THREE.Mesh(
    skGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -24,
      vertexShader:
        'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.02, 0.02, 0.02, vA * 0.55); }',
    }),
  );
  skids.frustumCulled = false;
  scene.add(skids);
  let skI = 0;
  const lastW = [null, null, null, null, null, null];
  const smokeN = 220,
    smPos = new Float32Array(smokeN * 3),
    smVel = new Float32Array(smokeN * 3),
    smLife = new Float32Array(smokeN);
  const smGeo = new THREE.BufferGeometry();
  smGeo.setAttribute('position', new THREE.BufferAttribute(smPos, 3));
  const sc = document.createElement('canvas');
  sc.width = sc.height = 64;
  const sx = sc.getContext('2d');
  const sg = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
  sg.addColorStop(0, 'rgba(230,230,230,0.6)');
  sg.addColorStop(1, 'rgba(230,230,230,0)');
  sx.fillStyle = sg;
  sx.fillRect(0, 0, 64, 64);
  const smCol = new Float32Array(smokeN * 3).fill(0.9);
  smGeo.setAttribute('color', new THREE.BufferAttribute(smCol, 3));
  const smoke = new THREE.Points(
    smGeo,
    new THREE.PointsMaterial({
      size: 4,
      map: new THREE.CanvasTexture(sc),
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
      vertexColors: true,
    }),
  );
  smoke.frustumCulled = false;
  scene.add(smoke);
  const smGrav = new Float32Array(smokeN); // flecks of grass and soil fall, smoke and dust rise
  for (let i = 0; i < smokeN; i++) smPos[3 * i + 1] = -999;
  let smI = 0;
  const fc = document.createElement('canvas');
  fc.width = fc.height = 64;
  const fx2 = fc.getContext('2d');
  const fg = fx2.createRadialGradient(32, 32, 0, 32, 32, 32);
  fg.addColorStop(0, 'rgba(255,255,255,1)');
  fg.addColorStop(0.3, 'rgba(120,180,255,0.9)');
  fg.addColorStop(1, 'rgba(60,80,255,0)');
  fx2.fillStyle = fg;
  fx2.fillRect(0, 0, 64, 64);
  const flame = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(fc),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  flame.visible = false;
  scene.add(flame);
  function fx(dt) {
    const S = car.spec,
      fx_ = -Math.sin(car.yaw),
      fz = -Math.cos(car.yaw),
      rx = Math.cos(car.yaw),
      rz = -Math.sin(car.yaw);
    // one record per wheel: where it is, what it is on, how much it slides and how much weight it carries.
    // Marks, smoke, dust and flecks read it here, and the tyre sound reads it in audio.drive()
    const vf = car.fwd,
      vl = car.vx * rx + car.vz * rz;
    const burn = input.state.throttle && car.speed < 6 && input.state.handbrake;
    const W4 = car.wheel || (car.wheel = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, surf: 'road', slip: 0, load: 0.25 })));
    for (let w = 0; w < 4; w++) {
      const front = w < 2,
        side = w % 2 ? 1 : -1,
        off = (front ? 0.32 : -0.32) * S.len,
        rec = W4[w];
      rec.x = car.x + fx_ * off + rx * side * S.wid * 0.42;
      rec.z = car.z + fz * off + rz * side * S.wid * 0.42;
      const g = world.ground(rec.x, rec.z, car.y);
      rec.y = g.y;
      rec.surf = g.water ? 'water' : g.onRoad ? 'road' : grass.grassAt(rec.x, rec.z) >= 0 ? 'grass' : 'dirt';
      const lat = Math.abs(vl + car.w * off),
        lock = !front && input.state.handbrake ? Math.abs(vf) * 0.5 : 0,
        spin = !front ? Math.max(burn ? 8 : 0, car.spinR * 10) : 0;
      rec.slip = car.grounded ? Math.max(lat, lock, spin, Math.min(12, (car.use[w] - 0.95) * 14)) : 0; // a tyre past its grip squeals and marks
      rec.load = car.load[w];
    }
    for (let w = 0; w < 4; w++) {
      const rec = W4[w],
        front = w < 2,
        mark = rec.slip > 3.5 && car.grounded,
        dusty = rec.surf === 'dirt' && car.speed > 6 && !front;
      const k = 2 + w; // tyre mark trail index (lastW holds one per wheel)
      if (mark && rec.surf !== 'water') {
        const py = rec.y + 0.13;
        if (lastW[k]) {
          const [lx, ly, lz] = lastW[k];
          const i = (skI = (skI + 1) % SK);
          const o = i * 12;
          skPos.set(
            [
              lx - rx * 0.13,
              ly,
              lz - rz * 0.13,
              lx + rx * 0.13,
              ly,
              lz + rz * 0.13,
              rec.x - rx * 0.13,
              py,
              rec.z - rz * 0.13,
              rec.x + rx * 0.13,
              py,
              rec.z + rz * 0.13,
            ],
            o,
          );
          skA.fill(Math.min(1, rec.slip / 9) * (rec.surf === 'road' ? 1 : 0.45) * (0.6 + rec.load * 1.6), i * 4, i * 4 + 4); // softer ruts off the road
        }
        lastW[k] = [rec.x, py, rec.z];
      } else lastW[k] = null;
      const emit = (r, g, b, up, grav, life, spread) => {
        const i = (smI = (smI + 1) % smokeN);
        smPos[3 * i] = rec.x;
        smPos[3 * i + 1] = rec.y + 0.3;
        smPos[3 * i + 2] = rec.z;
        smVel[3 * i] = car.vx * 0.2 + (Math.random() - 0.5) * spread;
        smVel[3 * i + 1] = up * (0.6 + Math.random());
        smVel[3 * i + 2] = car.vz * 0.2 + (Math.random() - 0.5) * spread;
        smCol[3 * i] = r;
        smCol[3 * i + 1] = g;
        smCol[3 * i + 2] = b;
        smGrav[i] = grav;
        smLife[i] = life;
      };
      const rate = Math.min(1, rec.slip / 8) * (front ? 0.5 : 1);
      if (mark && rec.surf === 'road' && Math.random() < 0.6 * rate + 0.1)
        emit(0.9, 0.9, 0.9, 1, 0, 1.4, 1); // tyre smoke
      else if (mark && rec.surf === 'grass' && Math.random() < 0.7 * rate)
        emit(0.32, 0.42, 0.16, 3, 9, 0.7, 2.5); // torn grass
      else if ((mark || dusty) && rec.surf === 'dirt' && Math.random() < (mark ? 0.8 : 0.25 + car.speed / 80))
        emit(0.62, 0.52, 0.38, 0.8, 0, 2.2, 2); // dust
      else if (rec.surf === 'water' && car.speed > 4 && Math.random() < 0.5) emit(0.95, 0.97, 1.0, 3.5, 9, 0.8, 3); // spray
    }
    skGeo.attributes.position.needsUpdate = true;
    skGeo.attributes.a.needsUpdate = true;
    for (let i = 0; i < smokeN; i++) {
      if (smLife[i] <= 0) continue;
      smLife[i] -= dt;
      smVel[3 * i + 1] -= smGrav[i] * dt;
      smPos[3 * i] += smVel[3 * i] * dt;
      smPos[3 * i + 1] += smVel[3 * i + 1] * dt;
      smPos[3 * i + 2] += smVel[3 * i + 2] * dt;
      if (smLife[i] <= 0) smPos[3 * i + 1] = -999;
    }
    smGeo.attributes.position.needsUpdate = true;
    smGeo.attributes.color.needsUpdate = true;
    flame.visible = car.boosting;
    if (car.boosting) {
      flame.position.set(car.x - fx_ * (S.len / 2 + 0.5), car.y + 0.45, car.z - fz * (S.len / 2 + 0.5));
      flame.scale.setScalar(1.2 + Math.random() * 0.6);
    }
  }

  // ---------------- camera
  let camMode = 0;
  const camPos = new THREE.Vector3(),
    camLook = new THREE.Vector3();
  let camYaw = 0,
    fovKick = 0,
    menuAng = 0;
  function updateCamera(dt, menu) {
    if (menu) {
      menuAng += dt * 0.12;
      const r = 11.5,
        h = 3.4;
      const ma = car.yaw + Math.PI - 0.42 + Math.sin(menuAng) * 0.3; // swing gently in front of the car, over the street (no trees in the way)
      camPos.set(car.x + Math.sin(ma) * r, 0, car.z + Math.cos(ma) * r);
      camPos.y = Math.max(world.T.H(camPos.x, camPos.z) + 2, car.y + h);
      camera.position.copy(camPos);
      camera.lookAt(car.x, car.y + 1.2, car.z);
      camYaw = Math.atan2(car.x - camPos.x, car.z - camPos.z) + Math.PI;
      camera.fov = 50;
      camera.updateProjectionMatrix();
      return;
    }
    const sp = car.speed;
    const fx_ = -Math.sin(car.yaw),
      fz = -Math.cos(car.yaw);
    const tYaw = car.yaw;
    let dy = tYaw - camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    camYaw += dy * Math.min(1, dt * (car.drift > 0.3 ? 2.2 : 4));
    const cfx = -Math.sin(camYaw),
      cfz = -Math.cos(camYaw);
    if (camMode === 2) {
      camera.position.set(car.x + fx_ * 0.3, car.y + car.spec.hgt + 0.15, car.z + fz * 0.3);
      camera.lookAt(car.x + fx_ * 30, car.y + car.spec.hgt - 0.6 + Math.sin(car.pitch) * 30, car.z + fz * 30);
    } else {
      const dist = (camMode === 1 ? 11 : 7.2) + Math.min(3, sp * 0.09),
        h = (camMode === 1 ? 4.2 : 2.7) + car.spec.hgt * 0.3;
      const want = new THREE.Vector3(car.x - cfx * dist, car.y + h, car.z - cfz * dist);
      camPos.lerp(want, Math.min(1, dt * 10));
      camPos.x = want.x + (camPos.x - want.x) * 0.5;
      camPos.z = want.z + (camPos.z - want.z) * 0.5;
      const gy = world.T.H(camPos.x, camPos.z) + 1.2;
      if (camPos.y < gy) camPos.y = gy;
      camera.position.copy(camPos);
      hud.shakeAmt = hud.shakeAmt > 0.01 ? hud.shakeAmt * Math.pow(0.88, dt * 60) : 0; // fades in every state, paused too
      if (hud.shakeAmt > 0.02)
        camera.position.add(
          new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(hud.shakeAmt * 0.6),
        );
      camLook.set(car.x + cfx * 4, car.y + 1.3, car.z + cfz * 4);
      camera.lookAt(camLook);
    }
    fovKick += ((car.boosting ? 9 : 0) - fovKick) * Math.min(1, dt * 3);
    camera.fov = 62 + Math.min(16, sp * 0.45) + fovKick; // the full widening by 75 mph, the top speed camera.updateProjectionMatrix();
  }

  // ---------------- quality
  // one place sets everything a quality level controls: the Graphics button and the automatic step-down both use it
  // scale: the automatic sharpness, a share of the level's pixel ratio (lowered before a whole level is dropped)
  let pxScale = 1;
  // the 3D picture is drawn at no more than a set number of pixels (1080p unless the player picks otherwise) and
  // stretched to the window; the text and the map on top stay sharp at the screen's own resolution
  const RES = {
    auto: [1920 * 1080, 'Auto (up to 1080p)'],
    720: [1280 * 720, '720p'],
    1080: [1920 * 1080, '1080p'],
    1440: [2560 * 1440, '1440p'],
    full: [Infinity, 'Full'],
  };
  let resName = RES[store.get('rrr.res', 'auto')] ? store.get('rrr.res', 'auto') : 'auto';
  // drawing in software (no graphics chip): Auto starts the 3D picture at 480 by 270, stretched to the window (and Lite is never bigger)
  const SOFT_PX = 480 * 270;
  const capPr = (pr) =>
    Math.min(
      pr,
      Math.sqrt(
        Math.min(resName === 'auto' && pg.soft ? SOFT_PX : RES[resName][0], q.maxPx || Infinity) / (innerWidth * innerHeight),
      ),
    );
  // resize the drawing buffer only when its size really changes: every resize makes the browser build the buffer
  // anew, which drawing in software (no graphics chip) takes many seconds over. Drawing in software, the 3D picture
  // stays at its 480 by 270 cap on every level, so changing the graphics level never resizes it there.
  fitRes = () => {
    const pr = pg.soft && resName === 'auto' ? capPr(Infinity) : capPr(q.pr * pxScale),
      w = innerWidth,
      h = innerHeight,
      sz = renderer.getSize(new THREE.Vector2());
    if (Math.abs(pr - renderer.getPixelRatio()) < 1e-6 && sz.x === w && sz.y === h) return;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
  };
  const setLevel = (lv, scale = 1) => {
    q = lv;
    pxScale = scale;
    fitRes();
    sky.setShadowSize(q.shadow);
    world.viewDist = q.view;
    world.treeNear = q.treeNear;
    world.treeFull = q.treeFull ?? 210;
    world.groundNear = q.ground || 1100;
    const plain = q === QUALITY.low || q === QUALITY.lite,
      td = plain ? 1 : 0;
    if (world.treeDensity !== q.density || world.treeDetail !== td) {
      world.treeDensity = q.density;
      world.treeDetail = td;
      for (const c of world.chunks) c.treeLod = -1;
    }
    traffic.max = q.traffic;
    camera.far = q.view * 2.5 + 3000;
    camera.updateProjectionMatrix();
    U.uSkyAmt.value = U.uBumpAmt.value = plain ? 0 : 1; // Low and Lite keep the plain light and flat surfaces
    grass.on = !plain;
    grass.density = q === QUALITY.med ? 0.55 : 1;
    groundPatch();
  };
  // with no shadows drawn (Low, Lite), a soft dark patch under the player's car keeps it on the ground: from the chase camera
  // the wheels are hidden behind the body, and without any shadow the car seemed to hover
  // the soft dark patch under the car: full where no shadows are drawn, lighter with shadows (the dark contact right under the car that a low sun's shadow leaves out)
  function groundPatch() {
    const gp = carModel && carModel.userData.groundPatch;
    if (gp) {
      gp.visible = true;
      gp.material.opacity = q.shadow ? 0.55 : 1;
    }
  }
  const applyQuality = (name) => {
    qName = name;
    store.set('rrr.quality', name);
    setLevel(QUALITY[name === 'auto' ? startName : name]);
    aq.reset(name === 'auto' ? startName : name);
    $('#qbtn').textContent = `Graphics: ${name === 'auto' ? 'Auto' : name[0].toUpperCase() + name.slice(1)}`;
  };
  // automatic graphics: sharpness first, then whole levels, back up when there is room (see autoquality.js)
  const LV = ['lite', 'low', 'med', 'high'],
    NICE = { lite: 'Lite', low: 'Low', med: 'Medium', high: 'High' };
  const aq = new AutoQuality(LV, startName, (name, scale) => setLevel(QUALITY[name], scale));
  applyQuality(qName);

  // ---------------- menus
  const menu = $('#menu'),
    over = $('#over'),
    pause = $('#pause');
  let state = 'menu';
  const carIdx = () => CARS.indexOf(spec);
  function refreshMenu() {
    const c = spec,
      locked = c.unlock > save.cash;
    $('#carname').textContent = c.name;
    $('#carblurb').textContent = locked
      ? `Unlocks at ${c.unlock.toLocaleString('en-US')} career points (you have ${Math.round(save.cash).toLocaleString('en-US')})`
      : c.blurb;
    $('#carstats').innerHTML = [
      ['Speed', c.top / 58],
      ['Accel', c.accel / 19],
      ['Grip', c.grip / 10.5],
      ['Weight', c.mass / 1.8],
    ]
      .map(([n, v]) => `<div><span>${n}</span><i style="width:${Math.round(v * 100)}%"></i></div>`)
      .join('');
    $('#play').disabled = locked;
    $('#daily').disabled = locked;
    $('#free').disabled = locked;
    $('#paints').innerHTML = PAINTS.map(
      (p) =>
        `<button class="pt${(save.paint ?? c.color) === p ? ' on' : ''}" data-p="${p}" style="background:#${p.toString(16).padStart(6, '0')}" aria-label="paint"></button>`,
    ).join('');
    const rank = RANKS.filter((r) => r[0] <= (save.best || 0)).pop()[1];
    $('#career').textContent =
      `Best run ${Math.round(save.best || 0).toLocaleString('en-US')} · ${rank} · ${Object.keys(save.ach).length}/${ACHIEVEMENTS.length} achievements`;
    const today = dayKey();
    $('#daily').textContent =
      save.daily && save.daily.date === today ? `Daily route (best ${save.daily.score.toLocaleString('en-US')})` : 'Daily route';
    $('#achs').innerHTML = ACHIEVEMENTS.map(
      ([id, n, d]) => `<div class="${save.ach[id] ? 'got' : ''}"><b>${n}</b><span>${d}</span></div>`,
    ).join('');
  }
  $('#prev').onclick = () => {
    spec = CARS[(carIdx() + CARS.length - 1) % CARS.length];
    save.paint = null;
    makeCar();
    placeShowcase();
    refreshMenu();
  };
  $('#next').onclick = () => {
    spec = CARS[(carIdx() + 1) % CARS.length];
    save.paint = null;
    makeCar();
    placeShowcase();
    refreshMenu();
  };
  $('#paints').onclick = (e) => {
    const p = e.target.dataset.p;
    if (!p) return;
    save.paint = +p;
    makeCar();
    placeShowcase();
    refreshMenu();
    game.persist();
  };
  const showRes = () => {
    $('#resbtn').textContent =
      `Resolution: ${resName === 'auto' && pg.soft ? 'Auto (270p, drawing without a graphics chip)' : RES[resName][1]}`;
  };
  const cycleRes = () => {
    const order = ['auto', '720', '1080', '1440', 'full'];
    resName = order[(order.indexOf(resName) + 1) % order.length];
    store.set('rrr.res', resName);
    fitRes();
    showRes();
  };
  $('#resbtn').onclick = cycleRes;
  const cycleQuality = () => {
    const order = ['auto', 'high', 'med', 'low', 'lite'];
    applyQuality(order[(order.indexOf(qName) + 1) % order.length]);
  };
  const toggleSound = () => {
    audio.setMuted(!audio.muted);
    $('#sbtn').textContent = audio.muted ? 'Sound: off' : 'Sound: on';
  };
  $('#qbtn').onclick = cycleQuality;
  $('#sbtn').onclick = toggleSound;
  $('#sbtn').textContent = audio.muted ? 'Sound: off' : 'Sound: on';
  const toggleUnits = () => {
    hud.units = hud.units === 'mph' ? 'km/h' : 'mph';
    store.set('rrr.units', hud.units);
    $('#ubtn').textContent = `Units: ${hud.units}`;
  };
  $('#ubtn').onclick = toggleUnits;
  $('#ubtn').textContent = `Units: ${hud.units}`;
  const showAssist = () => {
    for (const id of ['#abtn', '#pabtn']) $(id).textContent = `Steering help: ${ASSIST_LABEL[assistName]}`;
  };
  const cycleAssist = () => {
    const order = ['full', 'light', 'off'];
    assistName = order[(order.indexOf(assistName) + 1) % 3];
    car.assist = ASSIST[assistName];
    store.set('rrr.assist', assistName);
    showAssist();
  };
  $('#abtn').onclick = cycleAssist;
  $('#pabtn').onclick = cycleAssist;
  showAssist();
  // driving aids: anti-lock brakes, traction and stability control, levelling in the air and the stuck reset
  const showWeather = () => {
    for (const id of ['#wbtn', '#pwbtn'])
      $(id).textContent = `Weather: ${weatherName === 'changing' ? 'Changing' : WEATHER[weatherName].name}`;
  };
  const cycleWeather = () => {
    weatherName = WEATHER_ORDER[(WEATHER_ORDER.indexOf(weatherName) + 1) % WEATHER_ORDER.length];
    store.set('rrr.weather', weatherName);
    weather.setMode(weatherName);
    showWeather();
  };
  $('#wbtn').onclick = cycleWeather;
  $('#pwbtn').onclick = cycleWeather;
  showWeather();
  const showAids = () => {
    for (const id of ['#aidbtn', '#paidbtn']) $(id).textContent = `Driving aids: ${aidsOn ? 'On' : 'Off'}`;
  };
  const toggleAids = () => {
    aidsOn = !aidsOn;
    car.aids = aidsOn ? 1 : 0;
    store.set('rrr.aids', aidsOn ? 'on' : 'off');
    showAids();
  };
  $('#aidbtn').onclick = toggleAids;
  $('#paidbtn').onclick = toggleAids;
  showAids();
  $('#achbtn').onclick = () => $('#achs').classList.toggle('show');
  const placeShowcase = () => {
    if (state !== 'menu') return;
    const n = world.R.nearest(-2600, 380, 300, (e) => e.code >= 2 && e.code <= 4);
    if (n) car.place(n.px, n.pz, Math.atan2(-n.dirx, -n.dirz));
  };
  let starting = false;
  // Build every shader before driving starts: a material seen for the first time mid-drive (a delivery beacon, its
  // icon, the nitro flame, the far woods) would otherwise stop the game while the graphics driver compiles it, which
  // can take seconds on some systems. Small stand-ins for the hidden or not-yet-made things are drawn once, off screen.
  function warmShaders() {
    // with the sky's reflections in place first (a shader differs with and without them); run at every start, so a
    // quality level or weather picked since the last run is prepared too (shaders already built cost nothing here)
    if (!scene.environment) {
      envHour = -99;
      const f = U.uFlash.value;
      U.uFlash.value = 0;
      refreshEnv();
      U.uFlash.value = f;
    }
    // every material the drive can show, as each kind of mesh draws it (plain and instanced, casting shadows), plus
    // everything in the scene that is hidden for now (night lights, glows), so no shader is first built mid-drive
    const g = new THREE.Group(),
      geo = new THREE.PlaneGeometry(0.01, 0.01),
      m4 = new THREE.Matrix4(),
      white = new THREE.Color(1, 1, 1);
    // stand-in shapes with no vertex colours, with RGB ones and with RGBA ones (a shader differs for each)
    const geo3 = geo.clone(),
      geo4 = geo.clone();
    geo3.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3));
    geo4.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(16).fill(1), 4));
    const mats = new Set(),
      hidden = [];
    const take = (m) => {
      if (m && m.isMaterial) mats.add(m);
      else if (Array.isArray(m)) m.forEach(take);
    };
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
      take(o.material);
    });
    for (const src of [world.mats, world.kit, world.props, world.trees, game.beaconMat, game.icon])
      if (src) for (const v of Object.values(src)) take(v);
    if (q === QUALITY.lite) {
      liteFrame();
      for (const m of [...mats]) {
        const l = lite.of(m);
        if (l) mats.add(l);
      }
    } // the plain forms Lite draws instead
    take(flame.material);
    for (const fog of [true, false]) {
      take(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, fog }));
      take(new THREE.MeshBasicMaterial({ color: 0xffffff, fog }));
    } // as beacon rings (made with each order) and plain shapes are drawn
    for (const m of mats) {
      if (m.isSpriteMaterial) {
        g.add(new THREE.Sprite(m));
        continue;
      }
      if (m.isPointsMaterial) {
        g.add(new THREE.Points(geo, m));
        continue;
      }
      if (m.isLineBasicMaterial || (m.isShaderMaterial && !m.lights)) {
        g.add(new THREE.Mesh(geo, m));
        continue;
      }
      for (const sg of m.vertexColors ? [geo, geo3, geo4] : [geo]) {
        const a = new THREE.Mesh(sg, m);
        a.castShadow = a.receiveShadow = true;
        g.add(a);
        const im = new THREE.InstancedMesh(sg, m, 1);
        im.setMatrixAt(0, m4);
        im.setColorAt(0, white);
        im.castShadow = im.receiveShadow = true;
        g.add(im); // per-instance tint, as trees and props are drawn
        const ip = new THREE.InstancedMesh(sg, m, 1);
        ip.setMatrixAt(0, m4);
        ip.castShadow = true;
        g.add(ip);
      }
    }
    g.position.copy(camera.position).add(new THREE.Vector3(0, -50, 0));
    scene.add(g);
    const t0 = performance.now();
    renderer.compile(scene, camera);
    // one draw (into a tiny hidden target, so nothing hidden shows on screen) builds the shadow-pass shaders too
    const rt = new THREE.WebGLRenderTarget(4, 4),
      prevRT = renderer.getRenderTarget();
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prevRT);
    rt.dispose();
    warmMs = Math.round(performance.now() - t0);
    scene.remove(g);
    geo.dispose();
    geo3.dispose();
    geo4.dispose();
    for (const o of g.children) if (o.isInstancedMesh) o.dispose();
    for (const o of hidden) o.visible = false;
  }
  let warmMs = 0;
  async function startRun(mode) {
    if (starting) return; // a second click while the first start is still running does nothing
    starting = true;
    try {
      await audio.init('sfx/');
      audio.resume();
      await hud.mapReady;
    } finally {
      starting = false;
    }
    save.car = spec.id;
    game.persist();
    menu.classList.remove('show');
    over.classList.remove('show');
    pause.classList.remove('show');
    $('#hud').classList.remove('hidden');
    if (weatherName === 'changing') weather.pick();
    weather.snap();
    car.wet = traffic.wet = weather.wet;
    car.snow = traffic.snow = weather.slushR;
    warmShaders();
    traffic.clear();
    game.start(mode, car, chosenStart && chosenStart.road);
    traffic.fill(car.x, car.z, -Math.sin(car.yaw), -Math.cos(car.yaw), 60);
    /* an empty stretch of road at the start */ camYaw = car.yaw;
    camPos.set(car.x, car.y + 5, car.z);
    for (let i = 0; i < 3; i++) world.update(car.x, car.z, 40);
    state = 'play';
    hud.setHood('');
    if (chosenStart && mode !== 'daily') {
      hud.toast(
        chosenStart.kind === 'address' ? 'Starting outside the address you typed.' : `Starting at ${chosenStart.label}.`,
        'hood',
      );
      if (chosenStart.note) hud.toast(chosenStart.note, 'warn');
    }
  }
  // the menu's start search: streets and public places are suggested and can be shared as a link; a typed address
  // is matched only when complete, is never suggested, never goes in a link, and never leaves the page
  const nearHood = (x, z) => {
    let best = null,
      bd = Infinity;
    for (const h of game.hoods)
      for (const poly of h.polys)
        for (const [px, pz] of poly) {
          const d = (px - x) ** 2 + (pz - z) ** 2;
          if (d < bd) {
            bd = d;
            best = h.name;
          }
        }
    return best ? 'near ' + best : null;
  };
  const finder = new StartSearch(D, world.R, (x, z) => game.hoodAt(x, z) || nearHood(x, z));
  let chosenStart = null,
    sugOn = -1;
  const sq = $('#startq'),
    sbox = $('#startbox'),
    ssug = $('#startsug'),
    snote = $('#startnote');
  const linkFor = (label) => location.origin + location.pathname + '?start=' + encodeURIComponent(label);
  function showChosen() {
    snote.textContent = '';
    if (!chosenStart) return;
    const b = document.createElement('b');
    b.textContent = chosenStart.kind === 'address' ? 'the address you typed' : chosenStart.label;
    snote.append('Runs start at ', b, '.');
    if (chosenStart.note) snote.append(' ' + chosenStart.note);
    snote.append(' The daily route keeps its own start.');
    if (chosenStart.kind !== 'address') {
      const cp = document.createElement('button');
      cp.id = 'startlink';
      cp.textContent = 'Copy link';
      cp.onclick = async () => {
        try {
          await navigator.clipboard.writeText(linkFor(chosenStart.label));
          cp.textContent = 'Link copied';
        } catch (e) {
          cp.textContent = 'Copy failed';
        }
      };
      snote.append(cp);
    }
  }
  async function choose(q) {
    ssug.textContent = '';
    sugOn = -1;
    const res = await finder.resolve(q);
    if (res.error) {
      chosenStart = null;
      snote.textContent = res.error;
      return;
    }
    const road = finder.roadFor(res);
    if (!road) {
      chosenStart = null;
      snote.textContent = "There's no road to start on near there.";
      return;
    }
    chosenStart = { kind: res.kind, label: res.label, road, note: res.note || '' };
    if (res.kind !== 'address') sq.value = res.label;
    showChosen();
  }
  function suggestNow() {
    const q = sq.value;
    sbox.classList.toggle('has', !!q);
    chosenStart = null;
    snote.textContent = '';
    ssug.textContent = '';
    sugOn = -1;
    if (!q.trim()) return;
    const list = finder.suggest(q);
    for (const it of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.textContent = it.label;
      const k = document.createElement('small');
      k.textContent = it.kind === 'street' ? 'street' : 'place';
      b.append(k);
      b.onclick = () => choose(it.label);
      ssug.append(b);
    }
    if (!list.length)
      snote.textContent = parseAddress(q) ? 'Press Enter to start outside this address.' : 'No street or place starts like that.';
  }
  sq.addEventListener('input', suggestNow);
  sq.addEventListener('keydown', (e) => {
    e.stopPropagation(); // typing here never drives the car or changes settings
    const opts = [...ssug.children];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!opts.length) return;
      e.preventDefault();
      sugOn = (sugOn + (e.key === 'ArrowDown' ? 1 : opts.length - 1) + (sugOn < 0 && e.key === 'ArrowUp' ? 1 : 0)) % opts.length;
      opts.forEach((o, i) => o.classList.toggle('on', i === sugOn));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(sugOn >= 0 && opts[sugOn] ? opts[sugOn].firstChild.textContent : sq.value);
    } else if (e.key === 'Escape') {
      sq.value = '';
      suggestNow();
      sq.blur();
    }
  });
  sq.addEventListener('keyup', (e) => e.stopPropagation());
  $('#startx').onclick = () => {
    sq.value = '';
    suggestNow();
  };
  {
    // a shared link: ?start=<street or place>
    const want = new URLSearchParams(location.search).get('start');
    if (want != null) {
      const it = finder.byName(want);
      if (it) {
        sq.value = it.label;
        sbox.classList.add('has');
        chosenStart = { kind: it.kind, label: it.label, road: finder.roadFor(it), note: '' };
        if (!chosenStart.road) chosenStart = null;
        showChosen();
      }
      if (!chosenStart)
        snote.textContent = "That start link doesn't match a street or place on the map, so runs start at the usual spot.";
    }
  }
  $('#play').onclick = () => startRun('rush');
  $('#daily').onclick = () => startRun('daily');
  $('#free').onclick = () => startRun('free');
  $('#again').onclick = () => startRun(game.mode);
  $('#tomenu').onclick = () => toMenu();
  $('#resume').onclick = () => togglePause();
  $('#quit').onclick = () => toMenu();
  $('#restart').onclick = () => startRun(game.mode);
  function toMenu() {
    state = 'menu';
    game.state = 'menu';
    game.clearBeacons();
    game.routeMesh.visible = false;
    game.clearCups();
    over.classList.remove('show');
    pause.classList.remove('show');
    menu.classList.add('show');
    $('#hud').classList.add('hidden');
    sky.hour = 18.4;
    placeShowcase();
    refreshMenu();
  }
  // a hidden tab: pause the run and silence the sound until the player comes back
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (state === 'play') togglePause();
      if (audio.ctx && audio.ctx.state === 'running') audio.ctx.suspend();
    } else audio.resume();
  });
  // which graphics chip the browser draws with, shown on the pause screen with a hint when it is drawing without one
  const glName = (() => {
    const gl = renderer.getContext();
    let n = '';
    try {
      n = gl.getParameter(gl.RENDERER) || '';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) n = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || n;
    } catch (e) {
      /* not told */
    }
    return String(n);
  })();
  const softGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(glName),
    builtInGL =
      !softGL &&
      /intel|uhd|iris|radeon\(tm\) graphics|vega \d+ graphics|apple m\d/i.test(glName) &&
      !/nvidia|geforce|rtx|radeon rx/i.test(glName);
  const showGpu = () => {
    const el = $('#gpu');
    if (!el) return;
    el.textContent = '';
    const b = document.createElement('div');
    b.textContent = `Drawing with: ${glName || 'unknown'}`;
    el.appendChild(b);
    const hint = softGL
      ? 'The browser is drawing without your graphics chip, which is much slower. In Chrome, turn on Settings, System, Use graphics acceleration when available, then restart Chrome.'
      : builtInGL
        ? 'This is a built-in graphics chip. If the computer also has an NVIDIA or AMD card, running Chrome on that card is much faster.'
        : '';
    if (hint) {
      const h = document.createElement('div');
      h.className = 'hint';
      h.textContent = hint;
      el.appendChild(h);
    }
  };
  // ---------------- every key but the arrows on screen, with what it does and its state now (written only when it changes)
  const clock = (h) => {
    h = ((h % 24) + 24) % 24;
    const hh = Math.floor(h),
      mm = Math.floor(((h - hh) * 60) / 10) * 10;
    return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
  };
  const CAM_LABEL = ['Chase', 'Far', 'Bonnet'],
    MAP_LABEL = ['Close', 'Wide', 'City'];
  const keysHud = (() => {
    const L = $('#keysl'),
      R = $('#keysr'),
      rows = new Map();
    const group = (el, title, quiet) => {
      const g = document.createElement('div');
      g.className = 'kg' + (quiet ? ' quiet' : '');
      g.innerHTML = `<h6>${title}</h6>`;
      el.appendChild(g);
      return g;
    };
    const row = (g, code, key, label, value) => {
      const r = document.createElement('div');
      r.className = 'kr';
      r.innerHTML =
        []
          .concat(key)
          .map((k) => `<span class="k">${k}</span>`)
          .join('') +
        `<span class="l">${label}</span>` +
        (value ? '<span class="v"></span>' : '');
      g.appendChild(r);
      rows.set(code, { r, v: r.querySelector('.v'), value, last: null });
      return r;
    };
    const d = group(L, 'Drive');
    // a word beside each key (the arrow keys do the same as W A S D)
    row(d, 'KeyW', 'W', 'Forward');
    row(d, 'KeyS', 'S', 'Brake, back');
    row(d, 'KeyA', ['A', 'D'], 'Steer');
    {
      const n = document.createElement('div');
      n.className = 'kn';
      n.textContent = 'or the arrow keys';
      d.appendChild(n);
    }
    row(d, 'Space', 'Space', 'Drift');
    row(d, 'ShiftLeft', 'Shift', 'Nitro');
    row(d, 'KeyH', 'H', 'Horn');
    row(d, 'KeyR', 'R', 'Back to road');
    const vw = group(L, 'View');
    row(vw, 'KeyC', 'C', 'Camera', () => CAM_LABEL[camMode]);
    row(vw, 'KeyZ', 'Z', 'Map, or click it', () => MAP_LABEL[hud.mapZoom | 0]);
    const wd = group(R, 'World');
    row(wd, 'KeyT', 'T', 'Time', () => clock(sky.hour));
    row(wd, 'KeyE', 'E', 'Weather', () => (weatherName === 'changing' ? 'Changing' : WEATHER[weatherName].name));
    row(wd, 'KeyL', 'L', 'Headlights', () => LIGHTS_LABEL[lightsName]);
    const st = group(R, 'Settings', true);
    row(st, 'KeyM', 'M', 'Sound', () => (audio.muted ? 'Off' : 'On'));
    row(st, 'KeyG', 'G', 'Graphics', () => (qName === 'auto' ? 'Auto' : qName[0].toUpperCase() + qName.slice(1)));
    row(st, 'KeyV', 'V', 'Resolution', () => RES[resName][1].replace(' (up to 1080p)', ''));
    row(st, 'KeyU', 'U', 'Units', () => hud.units);
    row(st, 'KeyX', 'X', 'Steer help', () => ASSIST_LABEL[assistName]);
    row(st, 'KeyI', 'I', 'Driving aids', () => (aidsOn ? 'On' : 'Off'));
    row(st, 'KeyP', 'Esc', 'Pause');
    return {
      update() {
        for (const o of rows.values())
          if (o.value) {
            const t = o.value();
            if (t !== o.last) {
              o.v.textContent = t;
              o.last = t;
            }
          }
      },
      hit(code) {
        const o = rows.get(code === 'ShiftRight' ? 'ShiftLeft' : code);
        if (!o) return;
        o.r.classList.remove('hit');
        void o.r.offsetWidth;
        o.r.classList.add('hit');
        clearTimeout(o.t);
        o.t = setTimeout(() => o.r.classList.remove('hit'), 650);
      },
      rows,
    };
  })();
  function togglePause() {
    if (state === 'play') {
      state = 'pause';
      showGpu();
      pause.classList.add('show');
    } else if (state === 'pause') {
      state = 'play';
      pause.classList.remove('show');
    }
  }
  refreshMenu();
  sky.hour = 18.4;
  placeShowcase();
  for (let i = 0; i < 6; i++) {
    loading.set('nearby', i / 6, 'Building the streets around the start…');
    await nextFrame();
    world.update(car.x, car.z, 60);
  }

  // ---------------- loop
  let last = performance.now(),
    acc = 0;
  const STEP = 1 / 120;
  function simulate(dt) {
    const inp = state === 'play' ? input.read() : { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
    acc += dt;
    let n = 0;
    // the car keeps real time through slow frames (up to a quarter second), so a slow frame never turns into slow motion
    while (acc >= STEP && n < 30) {
      car.step(STEP, inp);
      traffic.step(STEP, car);
      acc -= STEP;
      n++;
    }
    if (n === 30) acc = 0;
    const ev = car.events.splice(0);
    traffic.update(dt, car, ev);
    for (const e of events.splice(0)) {
      if (e.type === 'crash') game.onCrash(e.speed);
      else if (e.type === 'smash') game.onSmash(e.prop, e.speed);
    }
    if (state === 'play') {
      game.onEvents(ev);
      game.update(dt);
      if (game.state === 'over') state = 'over';
    }
    return inp;
  }
  function present(dt, inp) {
    U.uCarX.value = car.x;
    U.uCarZ.value = car.z; // grass under the car lies flat

    car.pose(dt);
    carModel.position.set(car.x, car.y, car.z);
    carModel.rotation.set(car.pitch, car.yaw, car.roll, 'YXZ');
    if (carModel.userData.body) {
      carModel.userData.body.rotation.set(car.bodyPitch, 0, car.bodyRoll);
      carModel.userData.body.position.y = car.heave;
    }
    // a wheel rises over a bump only as far as the body leaves room above its tyre (less while its spring is squeezed),
    // so a tyre never shows through the bonnet or the wings
    const room = carModel.userData.room,
      wheelUp = (i) => (room ? Math.max(0, room[i] - Math.max(0, car.comp[i])) : 0.25);
    car.wheelSpin += (car.fwd * dt) / carModel.userData.wr;
    carModel.userData.wheels.forEach((w, i) => {
      w.spin.rotation.x = -car.wheelSpin;
      if (w.front) w.piv.rotation.y = car.steer * 0.45;
      w.piv.position.y =
        carModel.userData.wr + (car.grounded && car.whRes ? Math.max(-0.25, Math.min(wheelUp(i), car.whRes[i])) : 0);
    });
    carModel.userData.tailMat.emissiveIntensity = inp.brake > 0 ? 2.5 : 0.5 + U.uNight.value;
    fx(dt);
    audio.drive(car, car.spec, inp, state === 'play');
    if (state === 'play') {
      hud.frame(game, car, roadName(), camYaw, game.routeTarget);
      hud.drawMap(car, camYaw, game, sky.night || 0);
      keysHud.update();
    }
  }
  function env() {
    const e = sky.update(new THREE.Vector3(car.x, car.y, car.z), q.fog * weather.cur.fog);
    refreshEnv();
    world.treeShadows.update(world.chunks, sky.sun, world.treeVer);
    game.sky = sky;
    sky.night = e.night;
    const beams = setBeams(e.night);
    if (carModel && carModel.userData.headMat)
      carModel.userData.headMat.emissiveIntensity = 0.6 + beams * 2 * (lightsName === 'high' ? 1.4 : 1);
    world.lampGlow.material.opacity = e.night;
    world.lampGlow.visible = e.night > 0.02;
    traffic.lights.visible = e.night > 0.15;
    traffic.lamp.value = e.night;
    const wm = world.mats.water.uniforms;
    wm.uTime.value = U.uTime.value;
    wm.uNight.value = U.uNight.value;
    wm.uSunDir.value.copy(U.uSunDir.value);
    wm.uSkyCol.value.copy(U.uSkyCol.value);
    wm.uLampMap.value = U.uLampMap.value;
    wm.uExtent.value.copy(U.uExtent.value);
  }
  function frame(now) {
    if (window.__rr && window.__rr.paused) {
      last = now;
      requestAnimationFrame(frame);
      return;
    }
    const rawDt = (now - last) / 1000,
      dt = Math.min(0.25, rawDt);
    last = now;
    input.poll();
    U.uTime.value = now / 1000;
    if (state === 'play' || state === 'menu' || state === 'over') {
      if (state === 'play') {
        if (input.was('Escape') || input.was('KeyP')) togglePause();
        if (input.was('KeyC')) camMode = (camMode + 1) % 3;
        if (input.was('KeyZ')) hud.toggleMapZoom();
        if (input.was('KeyR')) game.respawn();
        if (input.was('KeyH')) audio.play('horn');
        if (input.was('KeyM')) toggleSound();
        if (input.was('KeyT')) game.startHour += 1.5; // the time of day moves on 1.5 hours (it only changes the light)
        if (input.was('KeyE')) cycleWeather();
        if (input.was('KeyL')) cycleLights();
        if (input.was('KeyG')) cycleQuality();
        if (input.was('KeyV')) cycleRes();
        if (input.was('KeyU')) toggleUnits();
        if (input.was('KeyX')) cycleAssist();
        if (input.was('KeyI')) toggleAids();
        for (const k of [
          'KeyC',
          'KeyZ',
          'KeyR',
          'KeyH',
          'KeyM',
          'KeyT',
          'KeyE',
          'KeyL',
          'KeyG',
          'KeyV',
          'KeyU',
          'KeyX',
          'KeyI',
          'Space',
          'ShiftLeft',
          'ShiftRight',
        ])
          if (input.was(k)) keysHud.hit(k);
      } else if (state === 'over' && (input.was('Enter') || input.was('KeyR'))) startRun(game.mode);
      const inp = simulate(state === 'pause' ? 0 : dt);
      present(dt, inp);
    } else if (state === 'pause') {
      if (input.was('Escape') || input.was('KeyP')) togglePause();
    }
    world.props.update(dt);
    updateCamera(dt, state === 'menu');
    weather.update(dt, camera, sky, audio, state === 'play');
    car.wet = traffic.wet = weather.wet;
    car.snow = traffic.snow = weather.slushR;
    weather.funi.uPx.value = renderer.domElement.height;
    env();
    world.update(camera.position.x, camera.position.z, 5);
    signs.update(camera.position.x, camera.position.z);
    grass.update(camera.position.x, camera.position.z);
    liteFrame();
    renderer.render(scene, camera);
    input.endFrame();
    if (qName === 'auto') {
      const step = aq.tick(rawDt, state === 'play' && !document.hidden, now / 1000);
      if (step === 'down') hud.toast(`Graphics lowered to ${NICE[aq.level]} for speed`);
      else if (step === 'up') hud.toast(`Graphics raised to ${NICE[aq.level]}`);
    }
    requestAnimationFrame(frame);
  }
  let rnT = 0,
    rn = '';
  function roadName() {
    if ((rnT -= 1) > 0) return rn;
    rnT = 10;
    const n = world.R.nearest(car.x, car.z, 14);
    rn = n ? world.R.name(n.e) : '';
    return rn;
  }
  // a short timed test on Auto: draw the scene a few times at the starting level, waiting for each picture to be
  // finished; if a frame takes too long the browser is drawing without real help from a graphics chip, so start on
  // Lite whatever the chip's name says
  let benchMs = 0;
  loading.set('shaders', 0, 'Working out the light between the buildings…');
  await city.skyReady.catch(() => {
    const sk = skyMapSteps(world.T, world.B, world.trees);
    sk.step(Infinity);
    world.sky.data.set(sk.result().data);
    world.sky.tex.needsUpdate = true;
  });
  // the graphics card builds a drawing program for each kind of surface; one surface at a time, between frames, so the
  // page stays responsive and the bar keeps moving (on a computer without a graphics chip each one takes a while)
  {
    liteFrame();
    const reps = new Map();
    scene.traverseVisible((o) => {
      for (const m of [].concat(o.material || [])) {
        const key = m.uuid + (o.isInstancedMesh ? 'i' : o.isPoints ? 'p' : o.isSprite ? 's' : o.isLine ? 'l' : 'm');
        if (!reps.has(key)) reps.set(key, o);
      }
    });
    const list = [...reps.values()],
      progs = (o) =>
        []
          .concat(o.material)
          .map((m) => renderer.properties.get(m).currentProgram)
          .filter(Boolean);
    let t = 0;
    if (renderer.extensions.has('KHR_parallel_shader_compile')) {
      // the driver builds them beside the page: hand them all over, then wait a frame at a time until each is ready
      for (const o of list) renderer.compile(o, camera, scene);
      for (;;) {
        const ps = list.flatMap(progs),
          ready = ps.filter((pr) => pr.isReady()).length;
        loading.set(
          'shaders',
          (0.6 * ready) / Math.max(1, ps.length),
          `Preparing the graphics card: ${ready} of ${ps.length} drawing programs ready…`,
        );
        if (ready >= ps.length) break;
        await nextFrame();
      }
    } else
      for (let k = 0; k < list.length; k++) {
        // one at a time, between frames
        if (performance.now() - t > 40) {
          loading.set(
            'shaders',
            (0.6 * k) / list.length,
            `Preparing the graphics card: drawing program ${k + 1} of ${list.length}…`,
          );
          await nextPaint();
          t = performance.now();
        }
        renderer.compile(list[k], camera, scene);
        for (const pr of progs(list[k])) pr.getUniforms(); // waits for this program to be ready
      }
  }
  // the big pictures go to the graphics card one per frame (else all of them inside the first picture)
  {
    const texs = new Set();
    for (const u of Object.values(U)) if (u.value && u.value.isTexture) texs.add(u.value);
    scene.traverseVisible((o) => {
      for (const m of [].concat(o.material || []))
        for (const k of ['map', 'alphaMap', 'normalMap']) if (m[k] && m[k].isTexture) texs.add(m[k]);
    });
    let i = 0;
    for (const tx of texs) {
      if (!tx.image) continue;
      loading.set('shaders', 0.6 + (0.05 * i++) / texs.size, 'Preparing the graphics card: sending the map pictures…');
      renderer.initTexture(tx);
      await nextFrame();
    }
  }
  loading.set('shaders', 0.6, 'Preparing the graphics card: the first picture…');
  await nextPaint();
  {
    const gl = renderer.getContext(),
      px = new Uint8Array(4);
    renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }
  if (qName === 'auto') {
    loading.set('shaders', 0.85, 'Checking how fast this computer draws…');
    await nextFrame();
    const gl = renderer.getContext(),
      px = new Uint8Array(4);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      loading.set('shaders', 0.85 + 0.035 * i);
      await nextFrame();
      const t0 = performance.now();
      renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      sum += performance.now() - t0;
    } // a frame between pictures, for the page
    benchMs = sum / 4;
    const lv = benchLevel(startName, benchMs);
    if (lv !== startName) {
      startName = lv;
      applyQuality('auto');
    }
  }
  const loadMs = loading.done();
  // the menu takes no click or key made before it could be seen and used: half a second after it shows, with no key or
  // button held then. Input made while the page was busy loading reaches the page later, and would otherwise land on
  // Play once it appears; each event carries the time it was made, so anything made before then is dropped.
  {
    menu.inert = true;
    menu.classList.add('arming');
    let held = 0;
    const down = () => {
        held++;
      },
      up = () => {
        held = Math.max(0, held - 1);
      };
    addEventListener('pointerdown', down, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    const shown = performance.now(),
      arm = () => {
        const t = performance.now() - shown;
        if (t < 500 || ((held || input.k.size) && t < 3000)) {
          requestAnimationFrame(arm);
          return;
        } // (after 3 s anyway: a key stuck down never locks the menu)
        menu.inert = false;
        menu.classList.remove('arming');
        menuArmedAt = performance.now();
        input.pressed.clear();
        removeEventListener('pointerdown', down, true);
        removeEventListener('pointerup', up, true);
        removeEventListener('pointercancel', up, true);
      };
    requestAnimationFrame(arm);
  }
  $('#loading').classList.add('done');
  menu.classList.add('show');
  hud.mapReady = hud.prerenderMap(world, landTex.image, nextFrame); // in short parts while the menu is up; a run waits for it
  requestAnimationFrame(frame);

  let searched = false; // did any run start at a spot picked in the start search? (only yes or no, never the spot)
  watchPlay('redmond-roads-run', 'Redmond Roads Run', () => {
    if (state === 'menu') return { playing: false };
    const marks = reached('deliveries', game.deliveries, [1, 5, 10, 20]);
    if (game.mode === 'rush') marks.push(['mode-rush-hour', 'played Rush hour']);
    if (game.mode === 'daily') marks.push(['mode-daily-route', 'played the Daily route']);
    if (game.mode === 'free') marks.push(['mode-free-roam', 'played Free roam']);
    if (chosenStart && game.mode !== 'daily') searched = true;
    if (searched) marks.push(['used-start-search', 'started at a spot they picked']);
    if (state === 'over') marks.push(['shift-over', 'played until the clock ran out']);
    return { playing: state === 'play', marks };
  });

  // Test hooks. The play-test (tests/smoke.mjs and its parts) drives the real game through this one object: it steps
  // the simulation (sim), draws a frame (render), starts runs, and reads the world, car, traffic and timings to check
  // the rules. The game itself never reads it. It is left in the shipped build on purpose, so the same checks can be
  // run against the live page; it holds nothing private, only what the page already shows or computes.
  window.__rr = {
    get menuArmedAt() {
      return menuArmedAt;
    },
    finder,
    chooseStart: choose,
    get chosenStart() {
      return chosenStart;
    },
    skyMapSteps,
    loadMs,
    loadLog: loading.log,
    levelFor,
    qualityName,
    cityMs: city.ms,
    bakeNote: D.bakeNote,
    usedBake: city.usedBake,
    setMaxPx(n) {
      QUALITY.lite.maxPx = n;
      fitRes();
    },
    lite,
    get benchMs() {
      return benchMs;
    },
    get startName() {
      return startName;
    },
    get qLevel() {
      return Object.keys(QUALITY).find((k) => QUALITY[k] === q);
    },
    signs,
    probe: pg,
    glName,
    softGL,
    builtInGL,
    showGpu,
    get resName() {
      return resName;
    },
    get warmMs() {
      return warmMs;
    },
    weather,
    WEATHER,
    THREE,
    CARS,
    PROFILES,
    buildCarModel,
    aq,
    get pxScale() {
      return pxScale;
    },
    world,
    grass,
    game,
    traffic,
    get car() {
      return car;
    },
    get carModel() {
      return carModel;
    },
    keysHud,
    get lightsName() {
      return lightsName;
    },
    headlight,
    sky,
    audio,
    input,
    hud,
    camera,
    renderer,
    scene,
    startRun,
    toMenu,
    applyQuality,
    get state() {
      return state;
    },
    sim(sec, inp = {}) {
      const I = Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, inp);
      const n = Math.round(sec * 120);
      for (let i = 0; i < n; i++) {
        car.step(STEP, I);
        traffic.step(STEP, car);
      }
      const ev = car.events.splice(0);
      traffic.update(sec, car, ev);
      for (const e of events.splice(0)) {
        if (e.type === 'crash') game.onCrash(e.speed);
        else if (e.type === 'smash') game.onSmash(e.prop, e.speed);
      }
      game.onEvents(ev);
      game.update(sec);
      if (game.state === 'over') state = 'over';
    },
    paused: false,
    setCam(m) {
      camMode = m;
    },
    setSkyAmt(v) {
      U.uSkyAmt.value = v;
    },
    setBumpAmt(v) {
      U.uBumpAmt.value = v;
    },
    render(dt = 0.5) {
      present(dt, { throttle: 0, brake: 0, steer: 0 });
      env();
      liteFrame();
      updateCamera(dt, state === 'menu');
      world.update(camera.position.x, camera.position.z, 400);
      world.update(camera.position.x, camera.position.z, 400);
      grass.key = '';
      grass.update(camera.position.x, camera.position.z);
      updateCamera(dt, state === 'menu');
      env();
      liteFrame();
      renderer.render(scene, camera);
    },
  };
}

boot().catch((e) => {
  console.error(e);
  const t = document.querySelector('#loadtxt');
  if (t) t.textContent = 'Sorry, the game could not start: ' + e.message;
});
