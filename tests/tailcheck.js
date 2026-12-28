// the car seen from the chase camera: the bottom of each rear tyre shows below the tail (it is the first thing hit), every car
async () => {
  const r = window.__rr,
    T = r.THREE,
    out = {};
  for (const id of r.CARS.map((c) => c.id)) {
    const spec = r.CARS.find((c) => c.id === id);
    const cm = r.buildCarModel(spec, spec.color, r.PROFILES[spec.shape], { merge: true });
    cm.updateMatrixWorld(true);
    const wheels = new Set();
    for (const w of cm.userData.wheels) w.piv.traverse((o) => wheels.add(o));
    const ray = new T.Raycaster();
    let seen = 0,
      tried = 0;
    // from 6.5 m behind at 1.9 m up (and 2.6 m, the chase camera on a slope), aimed at the lower half of each rear tyre's
    // outer part (8 and 20 cm up, below the wheelhouse liner): the tyre is the first thing hit
    for (const w of cm.userData.wheels) {
      if (w.front) continue;
      const p = new T.Vector3();
      w.piv.getWorldPosition(p);
      for (const dx of [-0.06, 0, 0.04])
        for (const ty of [0.08, 0.2])
          for (const oy of [1.9, 2.6]) {
            tried++;
            const tgt = new T.Vector3(p.x + Math.sign(p.x) * dx, ty, p.z);
            const o = new T.Vector3(p.x * 0.6, oy, p.z + Math.sign(p.z) * 6.5);
            ray.set(o, tgt.clone().sub(o).normalize());
            const h = ray.intersectObject(cm, true)[0];
            if (h && wheels.has(h.object)) seen++;
          }
    }
    out[id] = [seen, tried];
  }
  return out;
};
