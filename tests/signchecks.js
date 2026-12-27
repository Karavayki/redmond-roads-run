// business signs: never on a house, never two overlapping on a wall, never across a door (but a shop's), never past the roof edge;
// counts per city
(async () => { const r = window.__rr, S = r.signs, B = r.world.B, out = { total: S.list.length, byCity: S.byCity, skipped: S.skipped, onHouse: 0, overlap: 0, overDoor: 0, overRoof: 0, tooSmall: 0 };
  const byWall = new Map(), bid = new Map();
  for (const s of S.list) { const b = s.b; if ([0, 5, 6].includes(b.kind)) out.onHouse++;
    if (s.y + s.h / 2 > b.base + b.h - ((b._rs && b._rs.roofH) || 0) + (b.par || 0) - 0.3) out.overRoof++;   // (the wall's top: under a pitched roof's eaves, or a parapet's top) if (s.h < 0.27 || s.w < 0.8) out.tooSmall++;
    if (!bid.has(b)) bid.set(b, bid.size); const key = bid.get(b) + ':' + s.nx.toFixed(3) + ':' + s.nz.toFixed(3); let a = byWall.get(key); if (!a) byWall.set(key, a = []); a.push(s);
    const d = b.door; if (d && !b.shop && Math.abs(s.uc - d.u) < s.w / 2 + d.w / 2 && Math.abs(s.y - (b.base + d.v)) < 3.5) out.overDoor++; }
  for (const a of byWall.values()) { a.sort((p, q) => p.uc - q.uc); for (let i = 1; i < a.length; i++) if (a[i].uc - a[i - 1].uc < (a[i].w + a[i - 1].w) / 2 + 0.1) out.overlap++; }
  return out; })
