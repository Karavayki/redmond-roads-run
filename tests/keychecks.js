// the controls on screen: every key but the arrows is listed, and each key that has a state changes its label when
// pressed (the label reads the game itself); presses cycle back to where they started. Also: how long the longest
// frame is while the graphics level changes mid-drive.
async () => {
  const r = window.__rr,
    K = r.keysHud,
    wasPaused = r.paused,
    t0 = r.game.time,
    h0 = r.sky.hour;
  r.paused = false; // the run clock and the hour are put back after
  const frames = (n) =>
    new Promise((f) => {
      let k = 0;
      const t = () => {
        if (++k >= n) f();
        else requestAnimationFrame(t);
      };
      requestAnimationFrame(t);
    });
  const press = async (code) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    await frames(2);
    window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    await frames(2);
  };
  const txt = (code) => {
    const o = K.rows.get(code);
    return o && o.v ? o.v.textContent : null;
  };
  const out = {
    rows: K.rows.size,
    listed: [...K.rows.keys()],
    changed: {},
    back: {},
    panels: !!document.querySelector('#keysl .kg') && !!document.querySelector('#keysr .kg'),
    wasd: ['KeyW', 'KeyS', 'KeyA'].every((k) => K.rows.has(k)) && /arrow/.test(document.querySelector('#keysl').textContent),
  };
  const cycles = { KeyC: 3, KeyZ: 3, KeyE: 8, KeyL: 4, KeyM: 2, KeyV: 5, KeyU: 2, KeyX: 3, KeyI: 2 };
  for (const [code, n] of Object.entries(cycles)) {
    await frames(2);
    const a = txt(code);
    await press(code);
    await frames(2);
    const b = txt(code);
    out.changed[code] = [a, b];
    for (let i = 1; i < n; i++) await press(code);
    await frames(2);
    out.back[code] = txt(code) === a;
  }
  {
    const a = txt('KeyT');
    await press('KeyT');
    await frames(3);
    out.changed.KeyT = [a, txt('KeyT')];
  }
  // graphics: one full turn of the four levels while driving, with the longest frame seen
  {
    const a = txt('KeyG');
    let worst = 0,
      last = performance.now();
    const tick = () => {
      const n = performance.now();
      worst = Math.max(worst, n - last);
      last = n;
      if (run) requestAnimationFrame(tick);
    };
    let run = true;
    requestAnimationFrame(tick);
    await press('KeyG');
    await frames(4);
    const b = txt('KeyG');
    for (let i = 1; i < 5; i++) {
      await press('KeyG');
      await frames(4);
    }
    run = false;
    out.changed.KeyG = [a, b];
    out.back.KeyG = txt('KeyG') === a;
    out.graphicsWorstMs = Math.round(worst);
  }
  r.paused = wasPaused;
  r.game.time = t0;
  r.sky.hour = h0;
  return out;
};
