// every house has a roof: a pitched or hipped one, or (where the footprint has too sharp a corner for a clean rim)
// a low edge round a flat top; counts houses left flat
(async () => { const B = window.__rr.world.B; let houses = 0, flat = 0, flatNoEdge = 0;
  B.list.forEach((b, bi) => { if (b.kind !== 0 || b.mh > 0.5) return; houses++; const rs = B.roofShape(b, bi); if (rs.type !== 0) return; flat++; if (!(b.par > 0.3) && b.rings.length === 1) flatNoEdge++; });
  return { houses, flat, flatNoEdge }; })
