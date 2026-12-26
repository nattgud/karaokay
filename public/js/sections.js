// Hittar vers, refräng och mellanspel, för markörerna på TV:ns tidslinje. Bara det som går att lita på får ett namn.
// Refrängen är det stycke som kommer tillbaka med samma ord. Verser är stycken som bara sjungs en gång och leder fram till en refräng.
const words = (l) => l.words.map((w) => w.w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
function like(a, b) { // hur lika två rader är, 0 till 1
  if (!a.length || !b.length) return 0; let p = new Array(b.length + 1).fill(0); for (const x of a) { const c = [0]; for (let j = 1; j <= b.length; j++) c[j] = x === b[j - 1] ? p[j - 1] + 1 : Math.max(p[j], c[j - 1]); p = c; } return (2 * p[b.length]) / (a.length + b.length);
}
export function sections(song) {
  const L = song.lyrics || [], out = [], D = song.duration; if (L.length < 8 || L.filter((l) => l.b).length < 3) return out; // utan styckeindelning blir det gissningar
  const W = L.map(words), id = []; W.forEach((w, i) => { let k = i; for (let j = 0; j < i; j++) if (id[j] === j && like(W[j], w) >= 0.7) { k = j; break; } id.push(k); });
  const end = (i) => L[i].t + L[i].d; let B = [];
  L.forEach((l, i) => { const gap = i ? l.t - end(i - 1) : 9; if (!i || l.b || gap > 8) B.push([]); B[B.length - 1].push(i); });
  // Likhet mellan stycken: andelen rader som finns i båda
  const share = (a, b) => { const x = new Set(a.map((i) => id[i])), y = new Set(b.map((i) => id[i])); let n = 0; for (const k of x) if (y.has(k)) n++; return n >= 3 ? Math.max(0.6, n / Math.min(x.size, y.size)) : n / Math.max(1, Math.min(x.size, y.size)); }; // tre gemensamma rader räcker: resten kan vara en vers i samma stycke
  const size = (b) => new Set(b.map((i) => id[i])).size, title = (song.title || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const named = (b) => title.length > 0 && b.some((i) => title.every((w) => W[i].includes(w)));
  let best = null; B.forEach((b, i) => { const same = B.filter((c, j) => j !== i && share(b, c) >= 0.6 && Math.min(size(b), size(c)) >= Math.min(2, size(b))); if (!same.length || (size(b) < 2 && !named(b))) return; const runs = B.filter((c, j) => share(b, c) >= 0.6 && (!j || share(b, B[j - 1]) < 0.6 || !b.concat(B[j - 1]).some((i) => id[i] === id[c[0]]))).length; if (runs < 2 || (runs < 3 && share(B[0], b) >= 0.6 && size(B[0]) <= size(b) + 1)) return; /* låten börjar med stycket och det kommer bara en gång till: en vers som sjungs igen */ const v = (same.length + 1) * Math.min(4, size(b)) * (named(b) ? 2 : 1); if (!best || v > best.v) best = { v, b }; });
  if (!best) return out;
  // Ibland är vers och refräng ett enda stycke i texten: dela där den gemensamma delen börjar och slutar
  const all = B.filter((b) => share(b, best.b) >= 0.6), core = new Set(best.b.map((i) => id[i]).filter((k) => all.filter((b) => b.some((i) => id[i] === k)).length > all.length / 2)); if (!core.size) return out;
  best.b = L.map((_, i) => i).filter((i) => core.has(id[i]));
  B = B.flatMap((b) => { if (share(b, best.b) < 0.6) return [b]; let a = 0, z = b.length; while (a < z && !core.has(id[b[a]])) a++; while (z > a && !core.has(id[b[z - 1]])) z--; if (a < 2) a = 0; if (b.length - z < 2) z = b.length; return [b.slice(0, a), b.slice(a, z), b.slice(z)].filter((x) => x.length); });
  const chorus = B.map((b) => share(b, best.b) >= 0.6), first = chorus.indexOf(true), last = chorus.lastIndexOf(true); if (first === last) return out;
  const once = B.map((b, i) => !chorus[i] && B.every((c, j) => j === i || share(b, c) < 0.4));
  B.forEach((b, i) => { const k = chorus[i] ? 'Refräng' : once[i] && i < last && size(b) >= 2 && chorus.filter((x, j) => x && j < i).length < 2 ? 'Vers' : ''; out.push({ t: L[b[0]].t, e: end(b[b.length - 1]), k }); });
  // Slå ihop grannar av samma sort, och lägg in långa partier utan sång
  const R = []; for (const x of out) { const p = R[R.length - 1]; if (p && p.k === x.k && x.t - p.e < 8) p.e = x.e; else R.push({ ...x }); }
  const S = []; let at = 0; for (const x of [...R, { t: D, e: D, k: null }]) { const sung = song.notes.some((n) => n.t > at + 1 && n.t + n.d < x.t - 1 && !n.u); if (at > 0 && x.t < D && x.t - at > 10 && !sung) S.push({ t: at, e: x.t, k: 'Mellanspel' }); if (x.k !== null) S.push(x); at = x.e; } return S.map((x) => ({ t: +x.t.toFixed(2), e: +x.e.toFixed(2), k: x.k }));
}
