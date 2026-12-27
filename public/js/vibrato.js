// Vibrato: rösten svänger regelbundet runt en ton. Örat hör mitten, så det är mitten som ska bedömas.
// at(i): tonen i ruta i, eller null. Letar vändpunkter i en obruten bit runt i, som mest från i - back till i + ahead.
// Ger { m: vibratots mitt, w: hela svängens bredd }, eller null om det inte är ett vibrato.
const TURN = 0.12, SWING = [0.3, 4.5], HALF = [0.048, 0.152]; // halvtoner som krävs för en vändning, hela svängens bredd, och ett halvt varv i sekunder (3,3–10 Hz)
export function centre(at, i, back = 24, ahead = 16, hop = 0.016) {
  const here = at(i); if (here == null) return null; let a = i, z = i;
  while (a > i - back) { const p = at(a - 1); if (p == null || Math.abs(p - at(a)) > 1.3) break; a--; } while (z < i + ahead) { const p = at(z + 1); if (p == null || Math.abs(p - at(z)) > 1.3) break; z++; }
  const E = []; let top = [a, at(a)], low = [a, at(a)], dir = 0; // vändpunkterna
  for (let k = a + 1; k <= z; k++) {
    const v = at(k); if (v > top[1]) top = [k, v]; if (v < low[1]) low = [k, v];
    if (dir >= 0 && v < top[1] - TURN) { if (dir) E.push(top); dir = -1; low = [k, v]; } else if (dir <= 0 && v > low[1] + TURN) { if (dir) E.push(low); dir = 1; top = [k, v]; }
  }
  const S = []; for (let k = 1; k < E.length; k++) { const d = E[k][0] - E[k - 1][0], w = Math.abs(E[k][1] - E[k - 1][1]); S.push({ k: (E[k][0] + E[k - 1][0]) / 2, m: (E[k][1] + E[k - 1][1]) / 2, w, ok: d * hop >= HALF[0] - 1e-6 && d * hop <= HALF[1] && w >= SWING[0] && w <= SWING[1] }); }
  let best = null; // två svängar i rad med samma mitt och ungefär samma bredd: annars är det en löpning eller en glidning
  for (let k = 1; k < S.length; k++) { const p = S[k - 1], q = S[k]; if (!p.ok || !q.ok || Math.abs(p.m - q.m) > 0.6 || Math.max(p.w, q.w) > 2.2 * Math.min(p.w, q.w)) continue; const far = Math.abs((p.k + q.k) / 2 - i); if (!best || far < best.far) best = { far, m: (p.m + q.m) / 2, w: Math.max(p.w, q.w) }; }
  return best && best.far <= 16 && Math.abs(here - best.m) < best.w * 0.5 + 0.5 ? best : null;
}

// Originalsångarens tonkurva med vibratot utslätat. Räknas ut ur det som analysen redan sparat, så även gamla låtar får den.
const done = new WeakMap(), mid = (a) => a.sort((x, y) => x - y)[a.length >> 1];
export function flat(c) { let r = done.get(c); if (!r) { r = { hop: c.hop, midi: [], vib: [] }; for (let i = 0; i < c.midi.length; i++) { const v = c.midi[i], x = v == null ? null : centre((k) => c.midi[k] ?? null, i, 24, 16, c.hop); r.midi.push(x ? x.m : v ?? null); r.vib.push(!!x && x.w >= 0.5); } done.set(c, r); } return r; }
// Analysen kan ha fastnat i vibratots topp eller botten, eller delat en ton i flera. Rättar tonen till mitten och lägger ihop bitarna.
export function settle(song) {
  const c = song.contour; if (!c) return song; const f = flat(c), W = (song.lyrics || []).flatMap((l) => l.words).map((w) => w.t), tune = song.tuning || 0, out = []; let fixed = 0;
  for (const o of song.notes) {
    const n = { ...o }; if (!n.e && !n.g) { const a = Math.ceil(n.t / c.hop), z = Math.floor((n.t + n.d) / c.hop), v = []; for (let i = a; i < z; i++) if (f.vib[i]) v.push(f.midi[i] - tune); n.v = v.length > (z - a) * 0.5;
      if (n.v) { const m = mid(v), wide = mid(v.map((x) => Math.abs(x - m))), d = ((((m - n.m) % 12) + 18) % 12) - 6; if (wide < 0.35 && Math.abs(d) > 0.65 && Math.abs(d) < 3.5) { n.m += Math.round(d); fixed++; } } }
    const p = out[out.length - 1]; if (p && p.v && n.v && p.m === n.m && n.t - p.t - p.d < 0.05 && !W.some((w) => Math.abs(w - n.t) < 0.08)) { p.d = +(n.t + n.d - p.t).toFixed(3); if (!n.u) delete p.u; fixed++; } else out.push(n);
  }
  for (const n of out) delete n.v; return fixed ? { ...song, notes: out } : song;
}
