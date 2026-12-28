import { store } from './store.js';
// Sound: a synthesised engine that follows rpm and gears, plus one-shot effects.
// Every one-shot has several variants and random pitch/length, so repeats never sound identical.
// Recorded samples in web/sfx/ (see manifest.json) are used when present; synthesis is the fallback.
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = store.get('rrr.mute') === '1';
    this.samples = {};
    this.vol = 0.8;
  }
  async init(base) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : this.vol;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp);
    comp.connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    // noise buffer
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = nb;
    // engine: two detuned saws + a square sub through a low-pass, plus a little intake noise
    const eg = (this.engGain = c.createGain());
    eg.gain.value = 0;
    const ef = (this.engF = c.createBiquadFilter());
    ef.type = 'lowpass';
    ef.frequency.value = 900;
    ef.Q.value = 3;
    ef.connect(eg);
    eg.connect(this.master);
    this.osc = [
      ['sawtooth', 1],
      ['sawtooth', 1.006],
      ['square', 0.5],
    ].map(([t, m]) => {
      const o = c.createOscillator();
      o.type = t;
      o.m = m;
      const g = c.createGain();
      g.gain.value = t === 'square' ? 0.35 : 0.5;
      o.connect(g);
      g.connect(ef);
      o.start();
      return o;
    });
    const intake = this.loopNoise(1200, 0.7);
    intake.g.gain.value = 0;
    this.intake = intake;
    this.screech = this.loopNoise(2400, 6, 'bandpass');
    this.wind = this.loopNoise(500, 0.5);
    this.rumble = this.loopNoise(240, 0.8); // tyres rolling over grass and dirt
    this.boostN = this.loopNoise(900, 1.5, 'bandpass');
    this.rainHiss = this.loopNoise(5200, 0.4, 'highpass');
    this.rainPat = this.loopNoise(900, 0.6);
    this.spray = this.loopNoise(3000, 0.7, 'bandpass'); // rain, and tyres on a wet road
    this.loading = this.loadSamples(base); // recorded samples arrive in the background; synthesis covers until then
  }
  async loadSamples(base) {
    const c = this.ctx;
    try {
      const man = await (await fetch(base + 'manifest.json')).json();
      await Promise.all(
        Object.entries(man.sounds).map(async ([k, files]) => {
          this.samples[k] = (
            await Promise.all(
              files.map(async (f) => {
                try {
                  return await c.decodeAudioData(await (await fetch(base + f)).arrayBuffer());
                } catch (e) {
                  return null;
                }
              }),
            )
          ).filter(Boolean);
        }),
      );
    } catch (e) {
      /* no recorded samples: synthesis only */
    }
    if (this.samples.screech && this.samples.screech.length) {
      // recorded tyre squeal loop replaces the noise screech
      const s = c.createBufferSource();
      s.buffer = this.samples.screech[0];
      s.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = 2000;
      f.gain.value = 0;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(f);
      f.connect(g);
      g.connect(this.master);
      s.start();
      this.screech.g.disconnect();
      this.screech = { s, f, g, rec: true };
    }
  }
  loopNoise(freq, q, type = 'lowpass') {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = rnd(0.9, 1.1);
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = 0;
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start();
    return { s, f, g };
  }
  resume() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
  }
  setMuted(m) {
    this.muted = m;
    store.set('rrr.mute', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : this.vol;
  }
  // continuous sounds, every frame
  drive(car, spec, inp, playing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const sp = Math.abs(car.fwd),
      top = Math.min(spec.top, 75 * 0.44704) / 0.95; // 75 mph, every car's top speed, sits in the top gear this._sp = playing && car.grounded ? sp : 0;
    const gears = [0, 0.16, 0.32, 0.5, 0.7, 0.9, 1.3];
    let g = 1;
    while (g < gears.length - 1 && sp / top > gears[g]) g++;
    const lo = gears[g - 1],
      hi = gears[g];
    let r = (sp / top - lo) / (hi - lo);
    r = Math.max(0, Math.min(1, r));
    const rpm = car.grounded ? 0.25 + 0.75 * r : Math.min(1, (this._rpm || 0.5) + 0.02);
    this._rpm = (this._rpm || 0.3) + (rpm - (this._rpm || 0.3)) * 0.25;
    const base = spec.id === 'van' ? 38 : spec.id === 'pickup' ? 34 : spec.id === 'gt' ? 52 : spec.id === 'volt' ? 70 : 44;
    const f = base * (1 + this._rpm * 2.6);
    const load = playing ? 0.45 + 0.55 * inp.throttle : 0.3;
    for (const o of this.osc) o.frequency.setTargetAtTime(spec.id === 'volt' ? f * 4 * o.m : f * o.m, t, 0.03);
    this.engF.frequency.setTargetAtTime(300 + 1800 * this._rpm * load, t, 0.05);
    this.engGain.gain.setTargetAtTime(playing ? (spec.id === 'volt' ? 0.05 : 0.11) * (0.55 + load * 0.6) : 0.0, t, 0.08);
    this.intake.g.gain.setTargetAtTime(playing ? 0.05 * inp.throttle * this._rpm : 0, t, 0.1);
    // tyre sound from the wheel records: a squeal for wheels sliding on the road, a low rumble and crunch for
    // wheels on grass or dirt
    const W4 = car.wheel;
    let roadSlip = 0,
      off = 0,
      offSlip = 0;
    if (W4)
      for (const w of W4) {
        if (w.surf === 'road') roadSlip = Math.max(roadSlip, w.slip);
        else if (w.surf !== 'water') {
          off += 0.25;
          offSlip = Math.max(offSlip, w.slip);
        }
      }
    else if (car.surface === 'road') roadSlip = car.slip;
    const slip = car.grounded ? Math.max(0, Math.min(1, (roadSlip - 2.5) / 6)) : 0;
    this.rumble.g.gain.setTargetAtTime(
      playing && car.grounded ? off * Math.min(1, sp / 25) * 0.22 + Math.min(1, offSlip / 8) * off * 0.18 : 0,
      t,
      0.08,
    );
    this.rumble.f.frequency.setTargetAtTime(180 + sp * 4 + offSlip * 30, t, 0.1);
    this.screech.g.gain.setTargetAtTime(playing ? slip * (this.screech.rec ? 0.5 : 0.22) : 0, t, 0.05);
    if (this.screech.rec) this.screech.s.playbackRate.setTargetAtTime(0.85 + slip * 0.25 + Math.sin(t * 1.7) * 0.04, t, 0.1);
    else this.screech.f.frequency.setTargetAtTime(1900 + 900 * Math.sin(t * 7) * 0.3 + sp * 6, t, 0.05);
    this.wind.g.gain.setTargetAtTime(playing ? Math.min(0.25, (sp / top) * 0.25) : 0, t, 0.2);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 12, t, 0.2);
    this.boostN.g.gain.setTargetAtTime(playing && car.boosting ? 0.18 : 0, t, 0.08);
    this.boostN.f.frequency.setTargetAtTime(700 + sp * 20, t, 0.1);
  }
  // rain on the roof and the road, and the hiss of tyres throwing up water
  weather(rain, wet) {
    if (!this.ctx || !this.rainHiss) return;
    const t = this.ctx.currentTime,
      sp = this._sp || 0;
    this.rainHiss.g.gain.setTargetAtTime(rain * 0.1, t, 0.5);
    this.rainPat.g.gain.setTargetAtTime(rain * 0.16, t, 0.5);
    this.spray.g.gain.setTargetAtTime(Math.min(1, sp / 25) * wet * 0.12, t, 0.15);
    this.spray.f.frequency.setTargetAtTime(1800 + sp * 50, t, 0.2);
  }
  sample(kind, gain = 1, rate = 1) {
    const list = this.samples[kind];
    if (!list || !list.length) return false;
    const c = this.ctx,
      s = c.createBufferSource();
    s.buffer = pick(list);
    s.playbackRate.value = rate * rnd(0.9, 1.12);
    const g = c.createGain();
    g.gain.value = gain * rnd(0.8, 1.05);
    s.connect(g);
    g.connect(this.sfx);
    s.start();
    return true;
  }
  burst(dur, freq, q, gain, type = 'lowpass', sweep = 0) {
    const c = this.ctx,
      t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = rnd(0.7, 1.3);
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    s.start(t, rnd(0, 1));
    s.stop(t + dur + 0.05);
  }
  tone(freq, dur, type, gain, when = 0, slide = 1) {
    const c = this.ctx,
      t = c.currentTime + when;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  play(kind, k = 1) {
    if (!this.ctx || this.muted) return;
    switch (kind) {
      case 'crash':
        if (!this.sample('crash', Math.min(1, 0.4 + k * 0.6))) {
          this.burst(rnd(0.3, 0.6) + k * 0.3, rnd(500, 1400), 0.8, 0.5 + k * 0.4);
          this.tone(rnd(50, 80), 0.3, 'sine', 0.5 * k, 0, 0.5);
          this.burst(rnd(0.08, 0.2), rnd(2500, 5000), 2, 0.25 * k, 'highpass');
        }
        break;
      case 'glass':
        if (!this.sample('glass', 0.7)) this.burst(rnd(0.4, 0.7), rnd(4000, 6000), 1, 0.3, 'highpass');
        break;
      case 'smash':
        if (!this.sample('smash', 0.8)) {
          const f = rnd(300, 900);
          for (let i = 0; i < 3; i++) this.tone(f * rnd(1.3, 3.1), rnd(0.15, 0.5), 'square', 0.06, rnd(0, 0.04));
          this.burst(rnd(0.15, 0.3), rnd(1500, 3500), 1.5, 0.35);
        }
        break;
      case 'hydrant':
        if (!this.sample('hydrant', 0.7)) this.burst(rnd(2.5, 3.5), rnd(2500, 4000), 0.7, 0.18, 'highpass');
        break;
      case 'pickup': {
        if (this.sample('pickup', 0.7)) break;
        const sc = [0, 2, 4, 7, 9, 12, 14];
        const root = pick([440, 494, 523, 587]);
        const seq = [0, 1, 2, 3].map(() => pick(sc)).sort((a, b) => a - b);
        seq.forEach((s, i) => this.tone(root * 2 ** (s / 12), 0.22, pick(['triangle', 'sine']), 0.12, i * rnd(0.06, 0.09)));
        break;
      }
      case 'deliver': {
        if (this.sample('deliver', 0.8)) break;
        const root = pick([392, 440, 523]);
        [0, 4, 7, 12, 16].forEach((s, i) => this.tone(root * 2 ** (s / 12), 0.35, 'triangle', 0.13, i * rnd(0.07, 0.1)));
        this.tone(root * 4, 0.6, 'sine', 0.05, 0.4);
        break;
      }
      case 'coffee':
        this.tone(rnd(780, 1100), 0.12, 'sine', 0.12, 0, rnd(1.4, 1.9));
        this.tone(rnd(1500, 1900), 0.1, 'triangle', 0.05, 0.05);
        break;
      case 'near':
        this.burst(rnd(0.35, 0.55), rnd(1800, 2600), 1.2, 0.3, 'bandpass', rnd(0.25, 0.4));
        break;
      case 'combo':
        this.tone(440 * 2 ** (Math.min(k, 12) / 12), 0.12, 'square', 0.05);
        break;
      case 'horn':
        if (!this.sample('horn', 0.7)) {
          const f = rnd(390, 430);
          this.tone(f, 0.45, 'square', 0.07);
          this.tone(f * rnd(1.24, 1.27), 0.45, 'square', 0.06);
        }
        break;
      case 'splash':
        if (!this.sample('splash', 0.9)) this.burst(rnd(0.8, 1.3), rnd(600, 1000), 0.6, 0.6, 'lowpass', 0.3);
        break;
      case 'land':
        this.tone(rnd(55, 75), 0.18, 'sine', Math.min(0.5, 0.15 * k));
        this.burst(0.15, 400, 1, Math.min(0.3, 0.08 * k));
        break;
      case 'thunder':
        this.burst(rnd(2.5, 4), rnd(90, 160), 0.7, 0.7, 'lowpass', 0.5);
        this.burst(rnd(0.3, 0.6), rnd(300, 600), 0.6, 0.25, 'lowpass', 0.4);
        break;
      case 'tick':
        this.tone(rnd(1200, 1400), 0.05, 'square', 0.05);
        break;
      case 'fail':
        [0, -3, -7].forEach((s, i) => this.tone(330 * 2 ** (s / 12), 0.3, 'triangle', 0.1, i * 0.15));
        break;
    }
  }
}
