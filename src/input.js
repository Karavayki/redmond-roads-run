export class Input {
  constructor() {
    this.k = new Set();
    this.pressed = new Set();
    this.touch = { steer: 0, gas: 0, brake: 0, drift: 0, boost: 0 };
    addEventListener('keydown', (e) => {
      if (!this.k.has(e.code)) this.pressed.add(e.code);
      this.k.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.k.delete(e.code));
    addEventListener('blur', () => this.k.clear());
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, keys: true };
  }
  was(code) {
    const h = this.pressed.has(code);
    return h;
  }
  // gamepad buttons that act once (Start pause, Y back to road, Back camera): read at the start of every frame, in
  // every state, so the checks in the frame see them before endFrame() clears the presses
  poll() {
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
    this._pad = gp ? gp.buttons.map((b) => b.pressed) : null;
    if (this._pad && this._padPrev) {
      if (this._pad[9] && !this._padPrev[9]) this.pressed.add('Escape');
      if (this._pad[3] && !this._padPrev[3]) this.pressed.add('KeyR');
      if (this._pad[8] && !this._padPrev[8]) this.pressed.add('KeyC');
    }
  }
  endFrame() {
    this.pressed.clear();
    this._padPrev = this._pad;
  }
  bindTouch(root) {
    const btn = (sel, key) => {
      const el = root.querySelector(sel);
      if (!el) return;
      const on = (v) => (e) => {
        e.preventDefault();
        this.touch[key] = v;
        el.classList.toggle('on', !!v);
      };
      el.addEventListener('pointerdown', on(1));
      el.addEventListener('pointerup', on(0));
      el.addEventListener('pointercancel', on(0));
      el.addEventListener('pointerleave', on(0));
    };
    btn('.t-gas', 'gas');
    btn('.t-brake', 'brake');
    btn('.t-drift', 'drift');
    btn('.t-boost', 'boost');
    // one-shot buttons: pause (also resumes and opens the menu to leave Free roam) and back onto the road
    const tap = (sel, code) => {
      const el = root.querySelector(sel);
      if (el)
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this.pressed.add(code);
        });
    };
    tap('.t-pause', 'Escape');
    tap('.t-road', 'KeyR');
    const pad = root.querySelector('.t-steer');
    if (pad) {
      const mv = (e) => {
        const r = pad.getBoundingClientRect();
        this.touch.steer = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2.4));
      };
      pad.addEventListener('pointerdown', (e) => {
        pad.setPointerCapture(e.pointerId);
        mv(e);
      });
      pad.addEventListener('pointermove', (e) => {
        if (e.buttons || e.pointerType === 'touch') mv(e);
      });
      pad.addEventListener('pointerup', () => {
        this.touch.steer = 0;
      });
      pad.addEventListener('pointercancel', () => {
        this.touch.steer = 0;
      });
    }
  }
  read() {
    const k = this.k,
      s = this.state;
    let thr = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0,
      brk = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    let st = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0),
      keys = true;
    let hb = k.has('Space'),
      bo = k.has('ShiftLeft') || k.has('ShiftRight');
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
    if (gp) {
      const ax = gp.axes[0] || 0;
      if (Math.abs(ax) > 0.12) {
        st = -ax;
        keys = false;
      }
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0,
        lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      thr = Math.max(thr, rt, gp.buttons[0] && gp.buttons[0].pressed ? 1 : 0);
      brk = Math.max(brk, lt);
      hb = hb || !!(gp.buttons[2] && gp.buttons[2].pressed) || !!(gp.buttons[5] && gp.buttons[5].pressed);
      bo = bo || !!(gp.buttons[1] && gp.buttons[1].pressed) || !!(gp.buttons[4] && gp.buttons[4].pressed);
    }
    const t = this.touch;
    if (t.gas) thr = 1;
    if (t.brake) brk = 1;
    if (t.steer) {
      st = -t.steer;
      keys = false;
    }
    if (t.drift) hb = true;
    if (t.boost) bo = true;
    s.throttle = thr;
    s.brake = brk;
    s.steer = st;
    s.handbrake = hb;
    s.boost = bo;
    s.keys = keys; // keys: steering is on/off, so the car builds it up
    return s;
  }
}
