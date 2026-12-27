// shops on a slope: where a shop's wall stands over lower ground, its shopfront goes down to the ground bay by bay, and
// the window rows above start from the highest ground along that wall, the same for the whole wall (level rows, no
// steps or cut windows where bays meet, none lost under the roof)
(async () => { const B = window.__rr.world.B, T = window.__rr.world.T; const out = { shops: 0, slopeWalls: 0, mismatch: 0, rowsAbove: 0 };
  B.list.forEach((b, bi) => { if (!b.shop || !b.rings.length) return; out.shops++;
    const want = []; const R = b.rings[0], m = R.length / 2; let per = 0;
    for (let k = 0; k < m; k++) { const ax = R[2*k], az = R[2*k+1], bx = R[(2*k+2)%(2*m)], bz = R[(2*k+3)%(2*m)], L = Math.hypot(bx-ax, bz-az); if (L < 0.05) continue;
      const hA = T.H(ax, az), hB = T.H(bx, bz), kk = (hB - hA) / L, ns = Math.max(1, Math.ceil(L)); let bump = 0; for (let j = 1; j < ns; j++) bump = Math.max(bump, T.H(ax+(bx-ax)*j/ns, az+(bz-az)*j/ns) - (hA+(hB-hA)*j/ns));
      const gTop = Math.max(hA, hB) - b.base + bump; want.push([hA - b.base - kk * per, kk, gTop < -0.4 ? -gTop - 0.05 : 0, bump]); per += L; }
    const g = B.buildGeometry([bi]), A = g.attributes.aB.array, G = g.attributes.aG.array, n = A.length / 4, seen = new Set();
    for (let i = 0; i < n; i++) { if (A[4 * i + 2] > -0.5) continue;   // shopfront walls only
      let w = null, bd = 1e-3; for (const q of want) { const d = Math.abs(q[0] - G[4 * i]) + Math.abs(q[1] - G[4 * i + 1]) * 50 + Math.abs(q[3] - G[4 * i + 2]); if (d < bd) { bd = d; w = q; } } if (!w) continue;   // its wall
      if (w[2] > 0 && !seen.has(w)) { seen.add(w); out.slopeWalls++; const wallH = A[4 * i + 3], top = wallH - 1.0; if (Math.floor((top + w[2] - 4.3) / 3.8 + 0.08) >= 1) out.rowsAbove++; }
      if (G.length !== 4 * n || Math.abs((G[4 * i + 3] || 0) - w[2]) > 1e-3) out.mismatch++; }
    g.dispose(); });
  return out; })
