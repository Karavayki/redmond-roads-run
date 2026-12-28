import * as THREE from 'three';
import { U } from './shared.js';

const lerpC = (a, b, t) => a.clone().lerp(b, t);
const K = (h) => new THREE.Color(h);
// key colours through the day: [hour, zenith, horizon, sun colour, sun intensity, ambient]
const KEYS = [
  [0, K(0x050914), K(0x101a30), K(0x8090c0), 0.0, 0.38],
  [5.0, K(0x0c1430), K(0x2a3050), K(0x8090c0), 0.0, 0.32],
  [6.2, K(0x3a5a8c), K(0xf0a070), K(0xffb070), 0.9, 0.55],
  [8.0, K(0x4a86c8), K(0xb8d4ea), K(0xfff0d8), 1.9, 0.85],
  [16.5, K(0x4a86c8), K(0xc0d8ec), K(0xfff0d8), 1.9, 0.85],
  [18.6, K(0x40609a), K(0xf4a468), K(0xffa060), 1.3, 0.62],
  [19.6, K(0x1c2448), K(0x8a5a6a), K(0xff8050), 0.25, 0.42],
  [20.6, K(0x070c1c), K(0x182240), K(0x8090c0), 0.0, 0.38],
  [24, K(0x050914), K(0x101a30), K(0x8090c0), 0.0, 0.38],
];

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.hour = 18.2;
    this.uniforms = {
      uZen: { value: new THREE.Color() },
      uHor: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3() },
      uSunCol: { value: new THREE.Color() },
      uNight: U.uNight,
      uTime: U.uTime,
      uCloud: U.uCloud,
      uFlash: U.uFlash,
    };
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.uniforms,
      vertexShader:
        'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uZen, uHor, uSun, uSunCol; uniform float uNight, uTime, uCloud, uFlash; varying vec3 vD;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float h2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), u.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), u.x), u.y); }
        float fb(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.07 + 13.1; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vD); float y = max(d.y, 0.0);
          vec3 c = mix(uHor, uZen, pow(y, 0.55));
          float s = max(dot(d, normalize(uSun)), 0.0);
          c += uSunCol * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.35) * (1.0 - uNight * 0.9);
          vec3 g = floor(d * 300.0); float st = step(0.9975, h3(g)) * smoothstep(0.05, 0.3, d.y);
          c += vec3(st) * uNight * (0.6 + 0.4 * sin(uTime * 3.0 + h3(g) * 40.0));
          // drifting cumulus on a flat cloud layer
          if (d.y > 0.0) {
            vec2 cp = d.xz / (d.y + 0.06) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
            float n = fb(cp);
            float cov = smoothstep(0.5 - 0.42 * uCloud, 0.78 - 0.3 * uCloud, n) * smoothstep(0.0, 0.12, d.y);
            float shade = smoothstep(0.5, 0.95, fb(cp + normalize(uSun.xz + 1e-4) * 0.08));
            float day = 1.0 - uNight;
            vec3 lit = mix(uHor * 1.1, vec3(1.0), 0.55) * (0.6 + 0.6 * day) + uSunCol * pow(s, 6.0) * 0.6 * day;
            vec3 dark = mix(uZen, uHor, 0.4) * 0.75;
            vec3 cc = mix(lit, dark, shade * (0.55 + 0.35 * uCloud)) * mix(0.25, 1.0, day) * (1.0 - 0.35 * uCloud);
            c = mix(c, cc, cov * 0.92);
          }
          // overcast: the whole sky goes a flat grey, darker overhead; lightning lights it up
          vec3 grey = vec3(dot(mix(uHor, uZen, 0.4), vec3(0.3, 0.55, 0.15))) * mix(0.9, 0.6, y) * (1.0 - 0.75 * uNight);
          c = mix(c, grey, smoothstep(0.55, 1.0, uCloud) * 0.85);
          c += vec3(0.75, 0.8, 1.0) * uFlash * 0.8;
          c = mix(c, uHor, smoothstep(0.04, -0.02, d.y) * 0.6);         // haze over the horizon
          c = mix(c, uHor, smoothstep(0.0, -0.25, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), m);
    this.dome.scale.setScalar(9000);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    scene.add(this.dome);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -110;
    sc.right = 110;
    sc.top = 110;
    sc.bottom = -110;
    sc.near = 10;
    sc.far = 700;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.5;
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x4a5a3a, 0.8);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xb8d4ea, 0.00042);
  }
  // Turning shadows on or off rebuilds every shader in the scene (a stall of seconds on some systems), so they are
  // never switched off: the lowest setting keeps a tiny shadow map that is redrawn only twice a second.
  setShadowSize(n) {
    this.slowShadow = !n;
    if (!n) n = 256;
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = !this.slowShadow;
    this.sun.shadow.needsUpdate = true;
    this.sun.shadow.mapSize.set(n, n);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
  }
  update(center, fogDensity) {
    const h = ((this.hour % 24) + 24) % 24;
    let i = 0;
    while (KEYS[i + 1][0] < h) i++;
    const a = KEYS[i],
      b = KEYS[i + 1],
      t = (h - a[0]) / (b[0] - a[0]);
    const zen = lerpC(a[1], b[1], t),
      hor = lerpC(a[2], b[2], t),
      sc = lerpC(a[3], b[3], t);
    const si = a[4] + (b[4] - a[4]) * t,
      amb = a[5] + (b[5] - a[5]) * t;
    // sun path: rises east (+x), sets west, low southern arc (Redmond in winter-ish light, softened)
    const ang = ((h - 6) / 12) * Math.PI;
    const elev = Math.sin(ang) * 0.95;
    const dir = new THREE.Vector3(Math.cos(ang), Math.max(elev, -0.3), 0.45).normalize();
    const night = THREE.MathUtils.smoothstep(-elev, 0.02, 0.22);
    U.uNight.value = night;
    this.uniforms.uZen.value.copy(zen);
    this.uniforms.uHor.value.copy(hor);
    this.uniforms.uSunCol.value.copy(sc);
    this.uniforms.uSun.value.copy(elev > -0.1 ? dir : new THREE.Vector3(-dir.x, Math.abs(dir.y) + 0.2, -dir.z).normalize());
    U.uSunDir.value.copy(this.uniforms.uSun.value);
    U.uSkyCol.value.copy(zen).lerp(hor, 0.5);
    // light: the sun by day, a pale moon by night
    const moon = night > 0.5;
    const ldir = moon ? new THREE.Vector3(-0.4, 0.8, -0.3).normalize() : dir;
    this.sun.position.copy(center).addScaledVector(ldir, 300);
    this.sun.target.position.copy(center);
    const cl = U.uCloud.value,
      fl = U.uFlash.value; // clouds dim the sun and soften the light; lightning flashes it
    this.sun.color.copy(moon ? K(0x8fa4d8) : sc);
    this.sun.intensity = (moon ? 0.35 : Math.max(0.05, si)) * (1 - 0.8 * cl) + fl * 3;
    this.hemi.color.copy(zen).lerp(K(0xffffff), 0.35);
    this.hemi.groundColor.copy(hor).multiplyScalar(0.35);
    this.hemi.color.lerp(K(0xc8ccd2), cl * 0.6);
    this.hemi.intensity = amb * 1.25 * (1 - 0.2 * cl) + fl * 2;
    this.scene.fog.color.copy(hor).lerp(zen, 0.15);
    const fg = this.scene.fog.color,
      lum = fg.r * 0.3 + fg.g * 0.55 + fg.b * 0.15;
    fg.lerp(K(0xffffff).multiplyScalar(lum * 0.92), cl * 0.75);
    this.scene.fog.density = fogDensity;
    if (this.slowShadow) {
      const t = performance.now();
      if (!(t - (this.shT || 0) < 500)) {
        this.shT = t;
        this.sun.shadow.needsUpdate = true;
      }
    }
    this.dome.position.copy(center);
    return { night, elev };
  }
}
