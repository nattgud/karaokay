// Synkar en inklistrad låttext med sången. Ord som hördes i låten (song.heard) blir fasta punkter. Resten fördelas där det
// faktiskt sjungs, enligt melodin. Körs både i redigeraren och på servern, och behöver ingen analysdator.
const norm = (w) => w.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), r2 = (x) => Math.round(x * 100) / 100;
const HEAD = /^\W*(pre-?chorus|post-?chorus|chorus|verse?|bridge|intro|outro|hook|solo|refrain|refräng|brygga|stick|mellanspel|instrumental|interlude)\W*(\d+|[ivx]+)?\W*(x\s?\d+|\d+\s?x)?\W*$/i;
const STAMP = /^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)/;

// Raderna i texten: { s, b: nytt stycke, at: tid om texten har tidsstämplar }. Rubriker och tomma rader blir styckegränser.
export function rows(text) {
  const out = []; let b = true; for (let s of String(text || '').replace(/\r\n?|\u2028/g, '\n').split('\n')) {
    let ats = [null]; const m = STAMP.exec(s); if (m) { ats = [...m[1].matchAll(/(\d+):(\d+)(?:[.:](\d+))?/g)].map((x) => +x[1] * 60 + +x[2] + (x[3] ? +`0.${x[3]}` : 0)); s = s.slice(m[0].length); }
    s = s.replace(/<\d+:\d+(\.\d+)?>|[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim(); if (/^\[[a-z]+:.*\]$/i.test(s)) continue; // [ar:Artist] och liknande
    if (!s || /^\[.*\]$/.test(s) || HEAD.test(s) || !/[\p{L}\p{N}]/u.test(s)) { b = true; continue; } for (const at of ats) out.push({ s, b, at }); b = false;
  }
  if (out.some((x) => x.at !== null)) out.sort((x, y) => (x.at ?? 0) - (y.at ?? 0)); return out;
}
function alike(a, b) { // stavas orden nästan lika?
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 3) return false; let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length] <= Math.max(a.length, b.length) * 0.34;
}
// Vilket hört ord (b) hör till vilket textord (a), i ordning. ta och tb: när det hörda ordet börjar och slutar. need: så kort tid ordet minst tar.
// Ord som hoppas över måste också hinna sjungas. Annars kan ett helt stycke klämmas ihop mellan två ord som råkar likna texten.
function match(a, b, ta, tb, need) {
  const n = a.length, m = b.length, hit = new Array(n).fill(-1); if (!n || !m) return hit; const G = 0.3, FAR = 7, BACK = 60, memo = new Map(), at = new Map(); b.forEach((w, j) => { if (w) at.get(w)?.push(j) ?? at.set(w, [j]); });
  const near = (w) => { let r = memo.get(w); if (!r) { r = []; if (w) for (const [x, l] of at) { const v = x === w ? 2 : alike(w, x) ? 1 : 0; if (v) for (const j of l) r.push([j, v]); } memo.set(w, r); } return r; };
  const acc = [0]; for (const x of need) acc.push(acc.at(-1) + x); const C = []; // C[i]: { j, v: bästa summan hit, p: föregående }
  let end = null, top = new Array(m + 1).fill(null); // top[j]: bästa kedjan som slutar före det hörda ordet j, oavsett avstånd
  for (let i = 0; i < n; i++) {
    const row = near(a[i]).map(([j, v]) => {
      let best = -Math.min(FAR, G * (i + j)), p = null; const far = top[j]; if (far && far.v - FAR > best) { best = far.v - FAR; p = far; }
      for (let q = Math.max(0, i - BACK); q < i; q++) for (const c of C[q]) { if (c.j >= j || c.v <= best) continue; const lack = i - q > 1 ? Math.max(0, acc[i] - acc[q + 1] - (ta[j] - tb[c.j])) : 0, x = c.v - G * (i - q - 1 + j - c.j - 1) - 3 * lack; if (x > best) { best = x; p = c; } }
      return { i, j, v: best + v, p };
    });
    C.push(row); for (const c of row) { if (!end || c.v > end.v) end = c; for (let j = c.j + 1; j <= m && (!top[j] || top[j].v < c.v); j++) top[j] = c; }
  }
  for (let c = end; c; c = c.p) hit[c.i] = c.j; return hit;
}
const weight = (w) => Math.max(1, (norm(w).match(/[aeiouyåäöæøéèêáàâíìîóòôúùûü]+/g) || []).length); // ungefär antal stavelser

// Ger { lines, heard: andelen ord som hördes i sången, loose: numren på rader där inget ord hördes, så att tiden är en gissning, lost: så många rader som inte sjungs i inspelningen och togs bort }
export function place(song, text) {
  const R = rows(text), D = song.duration, H = (song.heard?.length ? song.heard : (song.lyrics || []).flatMap((l) => l.words.map((w) => [w.t, w.d, w.w]))).slice().sort((a, b) => a[0] - b[0]), W = []; R.forEach((r, k) => { for (const w of r.s.split(' ')) W.push({ k, w: w.slice(0, 40) }); });
  if (!W.length) return { lines: [], heard: 0, loose: [] }; if (W.length > 3000) throw new Error('Texten är för lång');
  const hit = match(W.map((w) => norm(w.w)), H.map((h) => norm(h[2])), H.map((h) => h[0]), H.map((h) => h[0] + Math.min(h[1], 1)), W.map((w) => weight(w.w) * 0.12)); W.forEach((w, i) => { if (hit[i] >= 0) { w.t = H[hit[i]][0]; w.d = H[hit[i]][1]; } });
  // Enstaka ord som råkade likna något långt därifrån är inga fasta punkter: raden ska hänga ihop
  const by = R.map(() => []); W.forEach((w) => by[w.k].push(w));
  for (const l of by) { const G = []; let g = null, q = 0; l.forEach((w, i) => { if (w.t === undefined) return; if (!g || w.t - g.t > 1.6 + 0.9 * (i - q)) G.push((g = { l: [] })); g.l.push(w); g.t = w.t; q = i; }); if (G.length < 2) { if (G.length && l.length > 3 && G[0].l.length === 1 && norm(G[0].l[0].w).length < 4) delete G[0].l[0].t; continue; } G.sort((a, b) => b.l.length - a.l.length); for (const x of G.slice(1)) for (const w of x.l) delete w.t; }
  const share = W.filter((w) => w.t !== undefined).length / W.length;
  // Har texten egna tider gäller de för rader som inte hördes, förskjutna till den här utgåvan
  const off = by.map((l, k) => (R[k].at !== null && l[0].t !== undefined ? l[0].t - R[k].at : null)).filter((x) => x !== null).sort((a, b) => a - b), shift = off.length ? off[off.length >> 1] : 0; if (R.some((r) => r.at !== null)) by.forEach((l, k) => { if (R[k].at !== null && l.every((w) => w.t === undefined)) { l[0].t = Math.max(0, Math.min(D - 0.1, R[k].at + shift)); l[0].d = 0.3; } });
  { let last = -1; for (const w of W) if (w.t !== undefined) { if (w.t < last) delete w.t; else last = w.t; } }
  const sure = by.map((l) => l.some((w) => w.t !== undefined)), loose = [];
  // Där det sjungs. on[i] är tonens start, sung(t) hur länge det har sjungits fram till t.
  const N = [...song.notes].sort((a, b) => a.t - b.t), acc = [0]; N.forEach((n, i) => acc.push(acc[i] + Math.max(0, Math.min(n.d, (N[i + 1]?.t ?? D) - n.t)))); const idx = (t) => { let a = 0, b = N.length; while (a < b) { const m = (a + b) >> 1; N[m].t < t ? (a = m + 1) : (b = m); } return a; };
  const sung = (t) => { const i = idx(t); return i ? acc[i - 1] + Math.min(acc[i] - acc[i - 1], t - N[i - 1].t) : 0; };
  // Så lång är en stavelse i den här låten: mäts på raderna som hördes
  const rate = (() => { const l = by.filter((x) => x.length > 2 && x.every((w) => w.t !== undefined)).map((x) => (x[x.length - 1].t + x[x.length - 1].d - x[0].t) / x.reduce((a, w) => a + weight(w.w), 0)).sort((a, b) => a - b); return l.length > 3 ? Math.max(0.12, Math.min(0.6, l[l.length >> 1])) : 0.27; })();
  const spread = (V, a, b) => { // orden i V mellan a och b, tätare där det sjungs
    const sum = V.reduce((x, w) => x + weight(w.w), 0), A = sung(a), B = sung(b), use = B - A > (b - a) * 0.4; let u = 0; for (const w of V) { const f = u / sum, step = (weight(w.w) / sum) * (use ? B - A : b - a); let t = a + f * (b - a); if (use && u) { const goal = A + f * (B - A); let x = a, y = b; for (let q = 0; q < 24; q++) { const m = (x + y) / 2; sung(m) < goal ? (x = m) : (y = m); } t = y; } w.t = t; w.d = Math.max(0.05, step * 0.95); u += weight(w.w); }
  };
  const need = (V) => V.reduce((x, w) => x + weight(w.w), 0) * rate;
  // Finns det fler rader än vad som hinner sjungas saknas ett stycke i den här inspelningen, ofta en extra refräng. Ett sammanhängande stycke tas bort, hellre rader som finns på annat håll.
  const lost = new Set(), same = new Map(); R.forEach((r) => { const k = norm(r.s); same.set(k, (same.get(k) || 0) + 1); });
  function trim(Ls, lo, hi) {
    const E = Ls.map(need), all = E.reduce((a, b) => a + b, 0), room = hi - lo; if (all <= room * 2.1 || Ls.length < 2) return Ls; let best = null;
    for (let a = 0; a < Ls.length; a++) { let cut = 0, b = a; while (b < Ls.length && all - cut > room) cut += E[b++]; if (all - cut > room) break; let twin = 0; for (let k = a; k < b; k++) twin += same.get(norm(R[Ls[k][0].k].s)) > 1 ? 1 : 0; const v = Math.abs((a + b) / 2 - Ls.length / 2) / Ls.length - 0.5 * (twin / (b - a)) - (R[Ls[a][0].k].b ? 0.3 : 0); if (!best || v < best.v) best = { v, a, b }; }
    if (!best) return Ls; for (const l of Ls.splice(best.a, best.b - best.a)) lost.add(l[0].k); return Ls;
  }
  function whole(Ls, lo, hi) { // hela rader som inte hördes: varje rad börjar på en ton, helst efter en paus, och får lagom mycket sång
    const c = []; for (let i = idx(lo); i < N.length && N[i].t < hi - 0.05; i++) c.push(i); const K = Ls.length, E = Ls.map(need);
    if (c.length < K) { let t = lo; const all = E.reduce((a, b) => a + b, 0), k = Math.min(1, (hi - lo) / all); Ls.forEach((l, i) => { spread(l, t, t + E[i] * k); t += E[i] * k; }); return; }
    const rest = (i) => Math.min(1.2, N[i].t - (i ? N[i - 1].t + N[i - 1].d : 0)), start = c.map((i) => sung(N[i].t)), from = sung(lo), to = sung(hi), fit = (have, e) => { const x = Math.log((have + 0.15) / (e + 0.15)); return x * x * (x > 0 ? 0.5 : 2); };
    let best = c.map((i, n) => -1.2 * rest(i) + 0.15 * (start[n] - from)); const back = [];
    for (let k = 1; k < K; k++) { const now = new Array(c.length).fill(Infinity), b = new Array(c.length).fill(-1); for (let n = k; n < c.length; n++) { for (let m = k - 1; m < n; m++) { const x = best[m] + fit(start[n] - start[m], E[k - 1]); if (x < now[n]) { now[n] = x; b[n] = m; } } now[n] -= 1.2 * rest(c[n]); } back.push(b); best = now; }
    let n = -1, v = Infinity; best.forEach((x, m) => { const y = x + fit(to - start[m], E[K - 1]); if (y < v) { v = y; n = m; } }); const at = []; for (let k = K - 1; k >= 0; k--) { at[k] = n; if (k) n = back[k - 1][n]; }
    Ls.forEach((l, k) => { const a = N[c[at[k]]].t, stop = k < K - 1 ? N[c[at[k + 1]]].t : hi; let z = a, have = 0; for (let i = c[at[k]]; i < N.length && N[i].t < stop; i++) { if (have > 0.5 * E[k] && rest(i) > 0.5) break; z = Math.min(stop, N[i].t + N[i].d); have += N[i].d; if (have > E[k] * 1.5) break; } spread(l, a, Math.max(z, Math.min(stop, a + E[k] * 0.4))); });
  }
  for (let i = 0; i < W.length;) {
    if (W[i].t !== undefined) { i++; continue; } let j = i; while (j < W.length && W[j].t === undefined) j++; const a = i ? W[i - 1] : null, z = W[j] || null; let V = W.slice(i, j), lo = a ? a.t + Math.min(a.d, 1) : 0, hi = z ? z.t : D; i = j;
    if (a && z && a.k === z.k) { spread(V, lo, hi); continue; } // mitt i en rad
    const near = a ? V.filter((w) => w.k === a.k) : [], glue = z ? V.filter((w) => w.k === z.k) : []; V = V.slice(near.length, V.length - glue.length); const room = hi - lo;
    if (glue.length) { const x = Math.max(near.length || V.length ? hi - room * 0.6 : lo, hi - need(glue)); spread(glue, x, hi); hi = x; } if (near.length) { const x = Math.min(V.length ? lo + room * 0.5 : hi, lo + need(near)); spread(near, lo, x); lo = x; }
    if (V.length) { const Ls = []; for (const w of V) { const q = Ls[Ls.length - 1]; if (q && q[0].k === w.k) q.push(w); else Ls.push([w]); } trim(Ls, lo, hi); if (Ls.length) whole(Ls, lo, hi); }
  }
  const lines = []; R.forEach((r, k) => {
    if (lost.has(k)) return; const l = by[k]; let q = lines.length ? lines[lines.length - 1] : null, min = q ? q.words[q.words.length - 1].t + 0.05 : 0; const ws = l.map((w) => { const t = Math.min(D - 0.05, Math.max(min, w.t)); min = t + 0.05; return { t: r2(t), d: r2(Math.max(0.08, w.d)), w: w.w }; }); for (let i = 1; i < ws.length; i++) ws[i - 1].d = r2(Math.max(0.05, Math.min(ws[i - 1].d, ws[i].t - ws[i - 1].t)));
    const half = r.s.length > 46 && ws.length > 3 ? ws.length >> 1 : 0; (half ? [ws.slice(0, half), ws.slice(half)] : [ws]).forEach((x, i) => { if (!sure[k]) loose.push(lines.length); lines.push({ t: x[0].t, d: r2(x[x.length - 1].t + x[x.length - 1].d - x[0].t), ...(r.b && !i ? { b: 1 } : {}), words: x }); });
  });
  // Vem som sjunger raden i en duett följer med, om samma rad fanns förut: den närmaste i tid
  const key = (l) => l.words.map((w) => norm(w.w)).join(' '), old = (song.lyrics || []).filter((l) => l.p); for (const l of lines) { const k = key(l), c = old.filter((o) => key(o) === k).sort((a, b) => Math.abs(a.t - l.t) - Math.abs(b.t - l.t))[0]; if (c) l.p = c.p; }
  return { lines, heard: share, loose, lost: lost.size };
}
