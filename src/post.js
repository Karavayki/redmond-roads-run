import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// After the scene is drawn: bright lights bloom (lamps, lit windows, tail lights, the sun on wet roads), and at
// speed the edges of the picture blur outwards, strongest at the corners, so the centre stays sharp to drive by.
// The scene is drawn into a high-range buffer first, so only what is really bright blooms; tone mapping and
// colour conversion happen in the last pass. Off on Low quality (the scene is then drawn straight to the screen).
const SpeedBlur = {
  uniforms: { tDiffuse: { value: null }, uAmount: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.55) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uAmount; uniform vec2 uCenter; varying vec2 vUv;
    void main(){
      vec2 d = vUv - uCenter; float r = length(d * vec2(1.4, 1.0));
      float k = uAmount * smoothstep(0.18, 0.75, r);
      vec4 c = texture2D(tDiffuse, vUv);
      if (k > 0.0005) { vec4 s = c; float wsum = 1.0;
        for (int i = 1; i <= 8; i++) { float t = float(i) / 8.0, w = 1.0 - t * 0.6; s += texture2D(tDiffuse, vUv - d * k * t) * w; wsum += w; }
        c = s / wsum; }
      gl_FragColor = c;
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.on = false; this.blurOn = true; this.blur = 0;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.render = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.5, 0.92);
    this.speed = new ShaderPass(SpeedBlur);
    this.out = new OutputPass();
    for (const p of [this.render, this.bloom, this.speed, this.out]) this.composer.addPass(p);
  }
  setSize(w, h, pr) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
  // speed: forward speed (m/s); turn: how fast the camera turns (rad/s); night: 0..1, a little more bloom after dark
  frame(dt, speed, turn, night, wet) {
    const target = this.blurOn ? Math.min(0.055, Math.max(0, (speed - 18) / 30) * 0.045 + Math.min(0.015, Math.abs(turn) * 0.01)) : 0;
    this.blur += (target - this.blur) * Math.min(1, dt * 4);
    this.speed.uniforms.uAmount.value = this.blur; this.speed.enabled = this.blur > 0.0005;
    this.bloom.strength = 0.32 + 0.25 * night + 0.1 * wet; this.bloom.threshold = 0.92 - 0.12 * night;
  }
  draw(scene, camera) { if (this.on) { this.render.scene = scene; this.render.camera = camera; this.composer.render(); } else this.renderer.render(scene, camera); }
}
