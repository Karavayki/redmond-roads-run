import * as THREE from 'three';
import { patch, U } from './shared.js';

// The Lite level, for a browser drawing without a graphics chip. There the processor works out every pixel, and
// the game's usual surfaces (asphalt grain, puddles and reflections, lit windows, grass detail, a painted sky) cost
// most of the frame. Lite swaps each surface for a plain one: the same colours and the same road markings, flat
// lighting, a plain sky colour behind the haze. The shapes stay the same, so nothing has to be rebuilt.

// asphalt with its markings and nothing else (the same per-road values the full road surface reads)
function liteRoad() {
  const m = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -20,
  });
  return patch(m, {
    vert: 'attribute vec4 aInfo; attribute vec4 aEdge; attribute vec4 aEnds; varying vec4 vInfo; varying vec4 vEdge; varying vec2 vRUv; varying vec4 vEnds;',
    vertMain: 'vInfo = aInfo; vEdge = aEdge; vRUv = uv; vEnds = aEnds;',
    frag: 'varying vec4 vInfo; varying vec4 vEdge; varying vec2 vRUv; varying vec4 vEnds;\nfloat lband(float x, float c, float w){ return step(abs(x - c), w * 0.5); }',
    colorFrag: /* glsl */ `
      float de = vInfo.y, w = vInfo.z, mk = vInfo.w, mode = mod(mk, 8.0), lanes = floor(mk / 8.0 + 0.01);
      float cL = vEdge.x, cR = vEdge.y, gL = vEdge.z, gR = vEdge.w, across = vRUv.y, along = vRUv.x;
      float fl = along + vEnds.x <= vEnds.y - along ? vEnds.z : vEnds.w, op = step(1.5, fl), cw = mod(fl, 2.0);
      float opening = op * (1.0 - step(w * 0.55 + 6.0, de));
      float fade = cw > 0.5 ? step(w * 0.55 + 4.75, de) : step(w * 0.55 + 1.5, de);
      vec3 col = vec3(0.075, 0.078, 0.085), white = vec3(0.8), yellow = vec3(0.85, 0.62, 0.1);
      float dash = step(0.55, fract(along / 12.0));
      if (mode > 0.5 && mode < 1.5) { col = mix(col, white, (lband(across, -cL + 0.45, 0.15) + lband(across, cR - 0.45, 0.15)) * fade); col = mix(col, yellow, lband(abs(across), 0.17, 0.11) * fade); }
      else if (mode > 1.5 && mode < 2.5) col = mix(col, yellow, lband(across, 0.0, 0.12) * step(0.5, fract(along / 9.0)) * fade);
      else if (mode > 2.5 && mode < 3.5) { col = mix(col, yellow, lband(across, -cL + 0.35, 0.14) * fade); col = mix(col, white, lband(across, cR - 0.4, 0.15) * fade);
        float lw = (cL + cR) / max(1.0, lanes); for (int i = 1; i < 4; i++) { if (float(i) < lanes) col = mix(col, white, lband(across, -cL + lw * float(i), 0.13) * dash * fade); } }
      float med = gL - cL;
      if (across < -cL - 0.02 && med > 1.0 && opening < 0.5) col = vec3(0.17, 0.17, 0.16);
      if (across > cR + 0.02 && gR - cR > 1.0 && opening < 0.5) col = vec3(0.17, 0.17, 0.16);
      float xL = opening > 0.5 && med > 0.3 ? -gL : -cL + 0.25, xR = opening > 0.5 && gR - cR > 0.3 ? gR : cR - 0.25;
      { float sx = (across + cL) / 1.2, sw = max(fwidth(sx), 1e-4), Fa = floor(sx + sw * 0.5) * 0.5 + max(fract(sx + sw * 0.5) - 0.5, 0.0), Fb = floor(sx - sw * 0.5) * 0.5 + max(fract(sx - sw * 0.5) - 0.5, 0.0);   /* the stripes averaged over the pixel: no scattered dots where they shrink to a pixel or less (far off or at a slant) */
      if (cw > 0.5 && de < w * 0.55 + 4.0 && de > w * 0.55 + 1.0 && across > xL && across < xR) col = mix(col, vec3(0.8), clamp((Fa - Fb) / sw, 0.0, 1.0) * 0.85); }
      diffuseColor.rgb = col;`,
  });
}
// the ground's colours from the land map (parks, woods, lawns, fields), with no grain
function liteGround(landTex) {
  return patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), {
    uniforms: { uLand: { value: landTex } },
    colorFrag: 'diffuseColor.rgb = pow(texture2D(uLand, (vWP.xz - uExtent.xy) / uExtent.zw).rgb, vec3(2.2));',
  });
}

// buildings on Lite: plain lit colour, with the same whole window rows and shopfronts as the full walls (dark glass,
// some lit at night), but none of the glass reflections, siding, brick or noise
function liteBuilding() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = U.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aB; varying vec4 vB; varying vec2 vBUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vB = aB; vBUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec4 vB; varying vec2 vBUv; uniform float uNight; float gLiteLit;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      gLiteLit = 0.0;
      if (vB.z < 0.5) {
        float kind = vB.x > 6.5 ? 2.0 : vB.x, hs = floor(vB.y * 65536.0 + 0.5) / 65536.0, u = vBUv.x, v = vBUv.y, wallH = vB.w;
        float fh = kind < 0.5 ? 2.9 : kind < 1.5 ? 3.0 : 3.8, g0 = vB.z < -0.5 ? 4.3 : 0.0, top = wallH - ((kind > 0.5 && kind < 4.5) ? 1.0 : 0.2);
        if (v < (kind < 0.5 ? 0.25 : 0.05)) diffuseColor.rgb = vec3(0.42, 0.42, 0.4);           // foundation
        float rowsN = floor((top - g0) / fh + 0.08);
        if (kind < 4.5 && kind != 3.0 && v > g0 + 0.2 && v < top && v < g0 + rowsN * fh) {
          float ws = kind < 0.5 ? 3.4 : kind < 1.5 ? 3.1 : 2.4, wx0 = kind < 0.5 ? 0.27 : 0.22; vec2 c = vec2(u / ws, (v - g0) / fh), f = fract(c), id = floor(c);
          float win = step(wx0, f.x) * step(f.x, 1.0 - wx0) * step(0.3, f.y) * step(f.y, 0.82);
          float r = fract(sin(dot(id + hs * 37.0, vec2(12.9898, 78.233))) * 43758.5453);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.19, 0.23), win); gLiteLit = win * step(0.45, r);
        }
        if (g0 > 0.0 && v > 0.0 && v < g0) { float gl = step(0.45, v) * step(v, 3.25); diffuseColor.rgb = mix(diffuseColor.rgb * 0.6, vec3(0.2, 0.24, 0.28), gl); gLiteLit = gl * 0.8; }
      }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0, 0.75, 0.42) * gLiteLit * uNight * 0.7;',
      );
  };
  m.customProgramCacheKey = () => 'lite-building';
  return m;
}

export class Lite {
  constructor(world, landTex) {
    const m = world.mats,
      poly = (c, f, u) =>
        new THREE.MeshLambertMaterial({ color: c, polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: u });
    this.fixed = new Map([
      [m.ground, liteGround(landTex)],
      [m.road, liteRoad()],
      [m.junction, poly(0x15161a, -2, -16)],
      [m.sidewalk, poly(0xb9b6ad, -2, -16)],
      [m.building, liteBuilding()],
      [m.water, new THREE.MeshLambertMaterial({ color: 0x2c5a78 })],
    ]);
    this.cache = new Map();
    this.on = false;
  }
  // the plain stand-in for a material (made once and kept)
  of(mat) {
    let l = this.fixed.get(mat) || this.cache.get(mat) || mat.userData.liteForm;
    if (l !== undefined) return l;
    // already cheap: plain, flat or flat-lit surfaces stay as they are (the lit ones such as trees and grass carry their
    // own shape tweaks, which a copy would lose: a tree card would draw its whole picture sheet as a dark slab)
    if (
      mat.isMeshBasicMaterial ||
      mat.isMeshLambertMaterial ||
      mat.isPointsMaterial ||
      mat.isLineBasicMaterial ||
      mat.isSpriteMaterial
    )
      l = mat;
    else if (mat.isShaderMaterial)
      l = mat.userData.liteKeep ? mat : null; // a painted effect with no plain form: left out, but the route line stays
    else {
      const lc = mat.userData.liteColor;
      l = new THREE.MeshLambertMaterial({
        color: lc !== undefined ? lc : mat.color ? mat.color.clone() : 0xffffff,
        map: mat.map || null,
        vertexColors: !!mat.vertexColors,
        transparent: !!mat.transparent,
        opacity: mat.opacity,
        alphaTest: mat.alphaTest || 0,
        side: mat.side,
        depthWrite: mat.depthWrite,
        polygonOffset: mat.polygonOffset,
        polygonOffsetFactor: mat.polygonOffsetFactor,
        polygonOffsetUnits: mat.polygonOffsetUnits,
      });
      if (mat.emissive) {
        l.emissive.copy(mat.emissive);
        l.emissiveIntensity = mat.emissiveIntensity ?? 1;
      }
    }
    this.cache.set(mat, l);
    return l;
  }
  // put every surface in the scene on its plain or full form (called each frame; only new pieces are changed)
  apply(scene, on) {
    if (!on && !this.on) return;
    this.on = on;
    scene.traverse((o) => {
      if (!o.isMesh || o.userData.liteKeep || Array.isArray(o.material)) return;
      if (on) {
        if (o.userData.full !== undefined) return;
        const l = this.of(o.material);
        o.userData.full = o.material;
        if (l === null) {
          if (o.visible) {
            o.visible = false;
            o.userData.liteHid = true;
          }
        } else o.material = l;
      } else if (o.userData.full !== undefined) {
        // only what Lite itself hid is shown again (the game hides some pieces of its own)
        o.material = o.userData.full;
        if (o.userData.liteHid) o.visible = true;
        delete o.userData.full;
        delete o.userData.liteHid;
      }
    });
  }
}
