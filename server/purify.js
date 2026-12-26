// Felrättar melodin med musikteori. Sångaren glider, darrar och siktar lite fel, och då hamnar en ton lätt en halvton snett.
// Varje ton vägs mellan det som hördes och det som är troligt: tonarten, ackordet, låtens vanligaste toner och grannarna.
// Tiderna rörs inte: sångare ligger sällan på taktens rutnät, och noter som flyttas dit följer inte längre sången.
export const PURE = { heard: 2.2, key: 1.1, used: 0.8, chord: 0.6, same: 0.7, reach: 1.1 }; // intrimmat på halva samlingen: rader som sjungs flera gånger ska få samma toner
const pc = (m) => ((m % 12) + 12) % 12, end = (n) => n.t + n.d, mid = (a) => a.sort((x, y) => x - y)[a.length >> 1];

export function purify(song, notes, o = PURE) {
  const { contour: c, key, tuning = 0 } = song, chords = song.chords || [], N = notes.map((n) => ({ ...n })), T = N.filter((n) => !n.g && !n.u); if (T.length < 20 || !key?.pcs) return N;
  // Så vanlig är varje ton i just den här låten: en blå ton eller en ton ur en annan skala som sjungs ofta ska få vara kvar
  const sum = T.reduce((a, n) => a + n.d, 0), use = new Array(12).fill(0); for (const n of T) use[pc(n.m)] += n.d / sum; const inKey = new Set(key.pcs), common = use.map((x) => Math.max(-3, Math.log2(x * 12 + 1e-6)));
  const heard = N.map((n) => { // tonens mitt i det som sjöngs, utan glidningen in och ut
    if (!c) return n.m; const v = [], cut = Math.min(0.12, n.d * 0.2); for (let i = Math.ceil((n.t + cut) / c.hop); i * c.hop < end(n) - cut; i++) { const x = c.midi[i]; if (x == null) continue; const d = (((x - tuning - n.m) % 12) + 18) % 12 - 6; if (Math.abs(d) < 3) v.push(n.m + d); } return v.length > 2 ? mid(v) : n.m;
  });
  let k = 0; const cost = N.map((n, i) => { // kostnad för tonen själv och en eller två halvtoner bredvid
    if (n.g || n.e) return new Map([[n.m, 0]]); const at = n.t + n.d / 2; while (k < chords.length - 1 && end(chords[k]) <= at) k++; while (k > 0 && chords[k].t > at) k--; const ch = chords[k], has = ch && ch.t <= at && at < end(ch) ? new Set(ch.pcs) : null, r = new Map();
    for (let m = n.m - 2; m <= n.m + 2; m++) { const d = Math.abs(heard[i] - m); if (m !== n.m && d > o.reach) continue; const p = pc(m); r.set(m, o.heard * Math.min(1, 0.5 + n.d) * d * d - (inKey.has(p) ? o.key : 0) - o.used * common[p] * 0.5 - (has?.has(p) ? o.chord : 0)); } return r;
  });
  // Hela melodin vägs samman: en ton som ligger tätt intill samma ton är troligen samma
  let best = new Map([...cost[0]].map(([m, v]) => [m, v])); const back = []; for (let i = 1; i < N.length; i++) { const tight = N[i].t - end(N[i - 1]) < 0.12, now = new Map(), from = new Map(); for (const [m, v] of cost[i]) { let b = Infinity, w = null; for (const [q, u] of best) { const x = u - (tight && q === m ? o.same : 0); if (x < b) { b = x; w = q; } } now.set(m, v + b); from.set(m, w); } back.push(from); best = now; }
  let m = [...best].reduce((a, b) => (b[1] < a[1] ? b : a))[0]; for (let i = N.length - 1; i >= 0; i--) { N[i].m = m; if (i) m = back[i - 1].get(m); }
  return N;
}
