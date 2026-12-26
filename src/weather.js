import * as THREE from 'three';
import { U, LAMPS } from './shared.js';

// Weather: six conditions, each a set of targets the current weather drifts towards (about 25 s to change over).
// cloud: how overcast the sky is; rain: how hard it rains (0..1); fog: how much thicker the haze is than on a clear
// day; thunder: lightning now and then. Roads get wet while it rains and dry slowly after (wet lags the rain), and
// the road shader, the car's grip and the sound all read it. 'changing' picks a new condition every few minutes.
export const WEATHER = {
  clear: { name: 'Clear', cloud: 0.08, rain: 0, fog: 1, wind: 0.5, thunder: 0 },
  cloudy: { name: 'Cloudy', cloud: 0.72, rain: 0, fog: 1.25, wind: 1.5, thunder: 0 },
  drizzle: { name: 'Drizzle', cloud: 0.85, rain: 0.25, fog: 1.7, wind: 1.5, thunder: 0 },
  rain: { name: 'Rain', cloud: 0.92, rain: 0.6, fog: 2.4, wind: 3, thunder: 0 },
  storm: { name: 'Storm', cloud: 1, rain: 1, fog: 3.4, wind: 6, thunder: 1 },
  fog: { name: 'Fog', cloud: 0.6, rain: 0, fog: 26, wind: 0.2, thunder: 0 },
};
export const WEATHER_ORDER = ['changing', 'clear', 'cloudy', 'drizzle', 'rain', 'storm', 'fog'];
const ODDS = [['clear', 34], ['cloudy', 24], ['drizzle', 13], ['rain', 15], ['storm', 6], ['fog', 8]];

export class Weather {
  constructor(scene, drops = 9000) {
    this.mode = 'changing'; this.kind = 'clear'; this.timer = 0;
    this.cur = { ...WEATHER.clear }; this.wet = 0; this.flash = 0; this.nextBolt = 12; this.thunderAt = -1;
    this.rand = Math.random;
    // rain: short falling streaks in a box that follows the camera; each streak is two points that share a seed
    const N = drops, seed = new Float32Array(N * 8);
    for (let i = 0; i < N; i++) { const a = Math.random(), b = Math.random(), c = Math.random(); for (let k = 0; k < 2; k++) seed.set([a, b, c, k], i * 8 + k * 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    this.uni = { uCam: { value: new THREE.Vector3() }, uTime: U.uTime, uRain: U.uRain, uWind: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color(0xc8d2dc) } };
    this.drops = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.uni, transparent: true, depthWrite: false, fog: false,
      vertexShader: /* glsl */`
        uniform vec3 uCam; uniform float uTime, uRain; uniform vec2 uWind; attribute vec4 aSeed; varying float vA;
        void main(){
          vec3 box = vec3(46.0, 26.0, 46.0); float speed = 10.0 + 4.0 * aSeed.y;
          vec3 p = aSeed.xyz * box; p.y = mod(p.y - uTime * speed, box.y);
          p.xz += uWind * (box.y - p.y) / speed;
          p.x = uCam.x + mod(p.x - uCam.x, box.x) - box.x * 0.5; p.z = uCam.z + mod(p.z - uCam.z, box.z) - box.z * 0.5; p.y += uCam.y - 10.0;
          p -= vec3(uWind.x, -speed, uWind.y) * aSeed.w * (0.028 + 0.02 * uRain);
          vA = step(fract(aSeed.x * 7.31 + aSeed.z * 3.7), uRain) * (0.22 + 0.3 * aSeed.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ if (vA <= 0.0) discard; gl_FragColor = vec4(uCol, vA); }',
    }));
    this.drops.frustumCulled = false; this.drops.renderOrder = 5; scene.add(this.drops);
  }
  // street lamp heads (x, y, z each), so the nearest can be mirrored in wet roads (see LAMPS in shared.js)
  setLamps(heads) { this.heads = heads; this.lampT = 0; this.lamps = LAMPS; }
  nearLamps(cam) {
    const H = this.heads, L = LAMPS.value; if (!H) return; const best = [];
    for (let i = 0; i < H.length; i += 3) { const d = (H[i] - cam.x) ** 2 + (H[i + 2] - cam.z) ** 2; if (d > 200 * 200) continue; if (best.length < 16) best.push([d, i]); else { let w = 0; for (let k = 1; k < 16; k++) if (best[k][0] > best[w][0]) w = k; if (d < best[w][0]) best[w] = [d, i]; } }
    for (let k = 0; k < 16; k++) { const b = best[k]; if (b) L[k].set(H[b[1]], H[b[1] + 1], H[b[1] + 2], 1); else L[k].w = 0; }
  }
  setMode(m) { this.mode = m; if (m !== 'changing') this.kind = m; else this.pick(); this.timer = 0; }
  pick() { let r = this.rand() * 100; for (const [k, w] of ODDS) { r -= w; if (r <= 0) { this.kind = k; break; } } this.timer = 0; this.span = 150 + this.rand() * 150; }
  // jump straight to the current target (a new run, a test)
  snap() {
    Object.assign(this.cur, WEATHER[this.kind]); this.wet = this.cur.rain > 0.05 ? Math.min(1, 0.4 + this.cur.rain) : 0;
    this.flash = 0; this.thunderAt = -1; this.nextBolt = 8 + this.rand() * 10;   // no lightning left over from before
    U.uWet.value = this.wet; U.uRain.value = this.cur.rain; U.uCloud.value = this.cur.cloud; U.uFlash.value = 0;
  }
  update(dt, cam, sky, audio, playing) {
    if (this.mode === 'changing' && playing) { this.timer += dt; if (this.timer > (this.span || 200)) this.pick(); }
    const T = WEATHER[this.kind], k = Math.min(1, dt / 25);
    for (const key of ['cloud', 'rain', 'fog', 'wind', 'thunder']) this.cur[key] += (T[key] - this.cur[key]) * k;
    // roads soak up in about half a minute of rain and dry in about three minutes after it stops
    this.wet = this.cur.rain > 0.05 ? Math.min(1, this.wet + dt * (0.6 * this.cur.rain + 0.2) / 30) : Math.max(0, this.wet - dt / 180);
    // lightning: a bright flash, then thunder a moment later
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.cur.thunder > 0.5) { this.nextBolt -= dt; if (this.nextBolt <= 0) { this.flash = 1; this.nextBolt = 8 + this.rand() * 18; this.thunderAt = 0.6 + this.rand() * 2.4; } }
    if (this.thunderAt >= 0) { this.thunderAt -= dt; if (this.thunderAt < 0 && audio) audio.play('thunder'); }
    U.uWet.value = this.wet; U.uRain.value = this.cur.rain; U.uCloud.value = this.cur.cloud; U.uFlash.value = this.flash;
    const a = this.cur.wind; this.uni.uWind.value.set(a * 0.8, a * 0.45); this.uni.uCam.value.copy(cam.position);
    if (sky) this.uni.uCol.value.copy(sky.uniforms.uHor.value).lerp(new THREE.Color(0xffffff), 0.5).multiplyScalar(0.55 + 0.45 * (1 - U.uNight.value) + this.flash);
    this.drops.visible = this.cur.rain > 0.01;
    this.lampT -= dt; if (this.lampT <= 0 && this.wet > 0.01 && U.uNight.value > 0.03) { this.lampT = 0.25; this.nearLamps(cam.position); }
    if (audio) audio.weather(this.cur.rain, this.wet);
  }
}
