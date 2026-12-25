import * as THREE from 'three';
// Uniforms shared by every custom material (time, night amount, street-lamp light map).
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uLampMap: { value: null },
  uExtent: { value: new THREE.Vector4(0, 0, 1, 1) },   // x0, z0, width, depth of the map
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
  uSkyCol: { value: new THREE.Color(0x9cc8ee) },
  uSkyMap: { value: null },                            // open sky (r) and tree crown (g), see skylight.js
  uSkyExt: { value: new THREE.Vector4(0, 0, 1, 1) },
  uSkyAmt: { value: 1 },                               // 0 on Low quality
};
export const GLSL_NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
vec2 skyAt(vec3 wp){ return texture2D(uSkyMap, (wp.xz - uSkyExt.xy) / uSkyExt.zw).rg; }
vec3 lampLight(vec3 wp){ vec2 uv = (wp.xz - uExtent.xy) / uExtent.zw; return texture2D(uLampMap, uv).rgb * uNight; }
`;
export function hashInt(a, b) { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Adds world position varying + shared uniforms to a built-in material.
export function patch(mat, { vert = '', vertMain = '', frag = '', fragMain = '', uniforms = {}, emissive = '', colorFrag = '', sky = 0 }) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, uniforms);
    const vdecl = Object.keys(U).concat(Object.keys(uniforms)).filter((k) => { const v = (U[k] || uniforms[k]).value; return typeof v === 'number'; }).map((k) => `uniform float ${k};`).join('\n');
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\n' + vdecl + '\n' + vert)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vec4 wpp = vec4(transformed, 1.0);\n #ifdef USE_INSTANCING\n wpp = instanceMatrix * wpp;\n #endif\n vWP = (modelMatrix * wpp).xyz;');
    if (vertMain) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertMain);
    const decl = Object.keys(U).concat(Object.keys(uniforms)).map((k) => {
      const v = (U[k] || uniforms[k]).value;
      const t = v && v.isVector4 ? 'vec4' : v && v.isVector3 ? 'vec3' : v && v.isColor ? 'vec3' : v && v.isVector2 ? 'vec2' : (v === null || (v && v.isTexture)) ? 'sampler2D' : 'float';
      return `uniform ${t} ${k};`;
    }).join('\n');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\n' + decl + GLSL_NOISE + frag);
    if (colorFrag) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + colorFrag);
    if (emissive) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + emissive);
    // sky light: the ambient light is what the spot sees of the sky; a tree crown overhead also dims the sun a little
    if (sky) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec2 sk = skyAt(vWP); float sv = mix(1.0, 0.18 + 0.92 * sk.r, uSkyAmt);
        reflectedLight.indirectDiffuse *= sv; reflectedLight.directDiffuse *= 1.0 - ${(+sky).toFixed(2)} * 0.45 * sk.g * uSkyAmt; }`);
  };
  mat.customProgramCacheKey = () => (frag + colorFrag + emissive + vert + vertMain).length + ':' + colorFrag.slice(0, 60) + vertMain.slice(0, 40) + ':s' + sky;
  return mat;
}
