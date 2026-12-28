// every house has a roof: a pitched or hipped one, or (where the footprint has too sharp a corner for a clean rim)
// a low edge round a flat top; counts houses left flat. And no house towers over its street: a height the map gives
// that no house has (12 m and more on a house footprint) is not used
async () => {
  const B = window.__rr.world.B;
  let houses = 0,
    flat = 0,
    flatNoEdge = 0,
    tallHouses = 0,
    fixedH = 0;
  B.list.forEach((b, bi) => {
    if (b.kind !== 0 || b.mh > 0.5) return;
    houses++;
    if (b.h > 13.5) tallHouses++;
    const rs = B.roofShape(b, bi);
    if (rs.type !== 0) return;
    flat++;
    if (!(b.par > 0.3) && b.rings.length === 1) flatNoEdge++;
  });
  for (const b of B.list) if (b.hFixed) fixedH++;
  return { houses, flat, flatNoEdge, tallHouses, fixedH };
};
