// Auto graphics: watches how long frames take and keeps the game smooth with as much detail as the machine can
// hold. It lowers the rendering resolution first (cheap and hard to notice), then a whole quality level, and goes
// back up when there is room. A step up that makes frames slow again is undone, and that level is not tried again
// for a while (longer each time).
const SLOW = 1 / 38,
  FAST = 1 / 55; // seconds per frame: too slow above, room to spare below
export class AutoQuality {
  constructor(levels, start, apply) {
    this.levels = levels;
    this.i = Math.max(0, levels.indexOf(start));
    this.top = this.i;
    this.apply = apply;
    this.scale = 1;
    this.ema = 1 / 60;
    this.slowT = 0;
    this.fastT = 0;
    this.cool = 3;
    this.trial = null;
    this.wait = {};
  }
  get level() {
    return this.levels[this.i];
  }
  reset(start) {
    this.i = Math.max(0, this.levels.indexOf(start));
    this.top = this.i;
    this.scale = 1;
    this.trial = null;
    this.cool = 3;
    this.slowT = this.fastT = 0;
  }
  // dt: seconds since the last frame; playing: only judge frames while driving
  tick(dt, playing, now) {
    if (!playing || dt > 0.5) return null;
    this.ema += (Math.min(dt, 0.1) - this.ema) * (1 - Math.exp(-dt * 1.5));
    this.cool -= dt;
    if (this.cool > 0) return null;
    if (this.trial) {
      // just stepped up: keep it only if frames stay smooth
      this.trial.t -= dt;
      if (this.ema > SLOW * 0.95) {
        const w = this.trial.wait;
        this.i = this.trial.from;
        this.wait[this.i + 1] = now + w;
        this.trial = null;
        this.cool = 3;
        this.apply(this.level, this.scale);
        return 'back';
      }
      if (this.trial.t <= 0) this.trial = null;
      return null;
    }
    if (this.ema > SLOW) {
      this.slowT += dt;
      this.fastT = 0;
    } else if (this.ema < FAST) {
      this.fastT += dt;
      this.slowT = 0;
    } else {
      this.slowT = Math.max(0, this.slowT - dt);
      this.fastT = Math.max(0, this.fastT - dt);
    }
    if (this.slowT > 2) {
      this.slowT = 0;
      this.cool = 2.5;
      if (this.scale > 0.72) {
        this.scale = Math.max(0.7, this.scale * 0.88);
        this.apply(this.level, this.scale);
        return 'sharpness down';
      }
      if (this.i > 0) {
        this.i--;
        this.scale = 1;
        this.apply(this.level, this.scale);
        return 'down';
      }
      return null;
    }
    if (this.fastT > 8) {
      this.fastT = 0;
      this.cool = 2.5;
      if (this.scale < 1) {
        this.scale = Math.min(1, this.scale * 1.08);
        this.apply(this.level, this.scale);
        return 'sharpness up';
      }
      const up = this.i + 1;
      if (up < this.levels.length && up <= this.top + 1 && !(this.wait[up] > now)) {
        const prev = this.wait[up] ? (this.wait[up + 'w'] || 60) * 2 : 60;
        this.wait[up + 'w'] = prev;
        this.trial = { from: this.i, t: 6, wait: prev };
        this.i = up;
        this.top = Math.max(this.top, up);
        this.apply(this.level, this.scale);
        this.cool = 1.5;
        return 'up';
      }
    }
    return null;
  }
}

// The level to start on: the guess from the graphics card's name, but Low after the graphics card has dropped out
// more than once in this browser session (a machine that loses its GPU under load should start light).
export function startLevel(guess, lost) {
  return guess === 'lite' ? 'lite' : lost >= 2 ? 'low' : lost === 1 && guess === 'high' ? 'med' : guess;
}
// After a short timed test of drawing the scene: start on Lite when a frame takes longer than this many milliseconds
// (the name of the graphics chip does not always say that the browser is drawing in software)
export const LITE_MS = 45;
export function benchLevel(level, ms) {
  return ms > LITE_MS && level !== 'lite' ? 'lite' : level;
}
// How many times the graphics card has dropped out in this browser session (kept across the reload that follows).
export function lostCount(add = 0) {
  try {
    const n = (+sessionStorage.getItem('rrr.lost') || 0) + add;
    if (add) sessionStorage.setItem('rrr.lost', String(n));
    return n;
  } catch (e) {
    return add;
  }
}
