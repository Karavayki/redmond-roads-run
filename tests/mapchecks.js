// map checks for the smoke test: size, speed of drawing, sharp tiles built in small steps, beacons, zoom
(async () => { const r = window.__rr, h = r.hud, c = r.car, g = r.game, cv = document.querySelector('#minimap'), out = {};
  out.size = [cv.clientWidth, cv.clientHeight, innerWidth, innerHeight];
  const was = h.mapZoom; h.mapZoom = 0; h.map.cache.clear();
  // the close view's tiles: each step of building one is short
  const steps = []; for (let i = 0; i < 36; i++) { const t = performance.now(); h._mapForce = true; h.drawMap(c, 0.4, g, 0); steps.push(performance.now() - t); }
  out.tiles = [...h.map.cache.values()].filter((t) => t.step >= 3).length; out.stepMax = +Math.max(...steps).toFixed(2);
  // drawing the map once everything is ready, at both zooms, by day and by night
  const time = (z, night) => { h.mapZoom = z; for (let i = 0; i < 6; i++) { h._mapForce = true; h.drawMap(c, 0.4, g, night); } const t = performance.now(); for (let i = 0; i < 40; i++) { h._mapForce = true; h.drawMap(c, 0.4 + i * 0.01, g, night); } return +((performance.now() - t) / 40).toFixed(2); };
  out.ms = [time(0, 0), time(0, 1), time(1, 0), time(1, 1)];
  // beacons: one for every place to go, standing on the map or pinned to its frame
  h.mapZoom = 0; h._mapForce = true; h.drawMap(c, 0.4, g, 0); const marks = h.mapMarks || [];
  out.marks = marks.length; out.want = g.phase === 'choose' ? g.offers.length : g.order ? 1 : 0;
  out.badPin = marks.filter((k) => !k.inside && !(k.x <= k.m + 1 || k.x >= k.W - k.m - 1 || k.y <= k.m + 1 || k.y >= k.H - k.m - 1)).length;
  const z0 = h.mapZoom; h.toggleMapZoom(); out.zoomed = h.mapZoom !== z0; h.mapZoom = was;
  return out; })
