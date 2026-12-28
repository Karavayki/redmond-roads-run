// The loading screen: one bar for the whole start, made of the real steps in order. Each step owns a share of the
// bar in proportion to how long it took on a measured start (a laptop with a graphics chip, the stored city results in
// use), and moves through its share only as its own work gets done, so the bar never runs ahead of the work.
// The text under the bar names the step that is running right now, with true counts.
const SHARE = { download: 18, read: 6, city: 46, world: 6, graphics: 14, nearby: 10, shaders: 10 };

export const nextFrame = () =>
  new Promise((r) => {
    let done = false;
    const go = () => {
      if (!done) {
        done = true;
        r();
      }
    };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 60);
  }); // (a tab in the background draws no frames: go on anyway)
// before a step that holds the page for a while: wait until the screen has really been drawn with the new line (a
// slow frame can take longer than nextFrame waits), so the player reads what is happening during the wait
export const nextPaint = () =>
  new Promise((r) => {
    let done = false;
    const go = () => {
      if (!done) {
        done = true;
        r();
      }
    };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 1500);
  });

export class Loading {
  constructor() {
    this.bar = document.querySelector('#loadbar i');
    this.txt = document.querySelector('#loadtxt');
    this.sub = document.querySelector('#loadsub');
    this.t0 = performance.now();
    this.order = Object.keys(SHARE);
    this.total = Object.values(SHARE).reduce((a, b) => a + b, 0);
    this.at = 0;
    this.label = '';
    this.log = []; // (each label shown, and when)
    this.timer = setInterval(() => this.hint(), 1000);
  }
  // phase: one of SHARE's names; frac: how much of it is done (0..1); label: what is happening, in plain words
  set(phase, frac, label) {
    let before = 0;
    for (const p of this.order) {
      if (p === phase) break;
      before += SHARE[p];
    }
    const at = Math.min(1, (before + SHARE[phase] * Math.max(0, Math.min(1, frac))) / this.total);
    if (at > this.at) {
      this.at = at;
      if (this.bar) this.bar.style.width = `${(at * 100).toFixed(1)}%`;
    }
    if (label && label !== this.label) {
      this.label = label;
      this.log.push([label, Math.round(performance.now() - this.t0)]);
      if (this.txt) this.txt.textContent = label;
    }
  }
  // the line under the step: why it takes a moment, and, once there is enough to go on, how long is left on this machine
  hint(soft = this.soft) {
    if (!this.sub) return;
    const s = (performance.now() - this.t0) / 1000;
    let t = 'The whole city is built in your browser from open map data. Please keep this tab open.';
    if (s > 3 && this.at > 0.08 && this.at < 0.98) {
      const left = Math.max(1, Math.round((s / this.at) * (1 - this.at)));
      t += ` About ${left} second${left === 1 ? '' : 's'} left.`;
    }
    if (soft) t += ' This computer is drawing without a graphics chip, so starting takes longer.';
    if (t !== this.sub.textContent) this.sub.textContent = t;
  }
  done() {
    clearInterval(this.timer);
    this.set('shaders', 1, 'Ready');
    return Math.round(performance.now() - this.t0);
  }
}
