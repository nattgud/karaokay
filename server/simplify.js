// Rensar bort brustoner ur melodin och förenklar den efter svårigheten. Både bilden och poängen utgår från resultatet.
// Originalets toner ligger kvar i song.raw: den som sjunger precis som på skivan har alltid rätt.
// min: kortare toner går ihop med grannen. tol: så olika toner får vara (halvtoner) och ändå bli en. rep: så korta uppehåll försvinner. max: längsta sammanslagna ton
import { purify } from './purify.js';
import { settle } from '../public/js/vibrato.js';
import { fewer } from './rhythm.js';
export const SIMPLE = { easy: { min: 0.4, tol: 2.2, rep: 0.12, max: 1.6 }, normal: { min: 0.26, tol: 1.2, rep: 0.06, max: 1.2 }, hard: { min: 0.14, tol: 0.5, rep: 0.03, max: 9 } };
const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], end = (n) => n.t + n.d;

// Toner som troligen är instrument, andning eller efterklang
export function denoise(song) {
  const words = (song.lyrics || []).flatMap((l) => l.words).sort((a, b) => a.t - b.t), N = song.notes; if (N.length < 8) return N.map((n) => ({ ...n }));
  const said = (n) => words.some((w) => n.t < w.t + w.d + 0.25 && end(n) > w.t - 0.25), inWord = N.map((n) => !words.length || said(n)), trust = words.length > 20 && inWord.filter(Boolean).length > N.length * 0.4; // stämmer texten dåligt säger den inget om tonerna
  const out = []; let i = 0;
  while (i < N.length) { // en följd av toner utan ord är en ramsa ("oh oh") om den är lång nog, annars brus
    let j = i, sum = 0; while (j < N.length && inWord[j] === inWord[i] && (j === i || N[j].t - end(N[j - 1]) < 0.4)) sum += N[j++].d;
    const keep = !trust || inWord[i] || sum > 0.8; for (let k = i; k < j; k++) { const n = N[k]; if (n.e || (keep && !(n.u && (n.d < 0.3 || !inWord[k])))) out.push({ ...n }); } i = j;
  }
  // Enstaka hopp långt från melodin runt omkring: fel oktav rättas, resten försvinner
  const kept = out.filter((n, k) => {
    if (n.e) return true; const near = out.filter((x, q) => q !== k && Math.abs(x.t - n.t) < 4 && !x.u).map((x) => x.m); if (near.length < 4) return n.d >= 0.15; const c = mid(near);
    const o = Math.round((c - n.m) / 12) * 12; if (Math.abs(n.m - c) > 8 && o) n.m += o; const a = out[k - 1], b = out[k + 1], joined = (a && n.t - end(a) < 0.25) || (b && b.t - end(n) < 0.25);
    return !(n.d < 0.3 && Math.abs(n.m - c) > 7) && !(n.d < 0.2 && !joined);
  });
  return kept.length < N.length * 0.3 ? N.map((n) => ({ ...n })) : kept;
}

export function simplify(given, level = 'normal', pure = purify) {
  const full = settle(given), beat = full.notes.filter((n) => n.g), song = beat.length ? { ...full, notes: full.notes.filter((n) => !n.g) } : full, o = SIMPLE[level] || SIMPLE.normal, clean = denoise(song); /* taktslagen (g) är redan rensade */ let L = pure(song, clean).map((n) => ({ ...n, of: [n] }));
  const join = (a, b) => { const of = [...a.of, ...b.of], w = of.reduce((s, x) => s + x.d, 0); let h = 0; const m = [...of].sort((x, y) => x.m - y.m).find((x) => (h += x.d) >= w / 2).m; const t = Math.min(a.t, b.t); return { t, d: Math.max(end(a), end(b)) - t, m, of, ...(of.some((x) => x.e) ? { e: 1 } : {}), ...(of.every((x) => x.u) ? { u: 1 } : {}) }; };
  // Korta toner går in i den närmaste grannen, den kortaste först
  for (;;) {
    let k = -1; for (let i = 0; i < L.length; i++) if (!L[i].done && L[i].d < o.min && (k < 0 || L[i].d < L[k].d)) k = i; if (k < 0) break;
    const n = L[k], c = [k - 1, k + 1].filter((i) => L[i] && (i < k ? n.t - end(L[i]) : L[i].t - end(n)) < 0.15 && L[i].d + n.d <= o.max).sort((a, b) => Math.abs(L[a].m - n.m) - Math.abs(L[b].m - n.m) || L[a].d - L[b].d)[0];
    if (c === undefined) { n.done = true; continue; } const a = Math.min(k, c); L.splice(a, 2, join(L[a], L[a + 1]));
  }
  // Nästan samma ton efter varandra blir en
  for (let i = 1; i < L.length;) { const a = L[i - 1], b = L[i], gap = b.t - end(a); if (Math.abs(a.m - b.m) <= o.tol && gap < (a.m === b.m ? o.rep : 0.1) && end(b) - a.t <= o.max) L.splice(i - 1, 2, join(a, b)); else i++; }
  for (let i = 1; i < L.length; i++) if (end(L[i - 1]) > L[i].t) L[i - 1].d = Math.max(0.03, L[i].t - L[i - 1].t); // överlappande toner i originalet
  for (let i = 1; i < L.length; i++) { const a = L[i - 1], gap = L[i].t - end(a); if (!a.e && gap > 0 && gap < 0.15 && gap < a.d * 0.35) a.d += gap; } // små hål mellan tonerna är konsonanter: låt tonen räcka fram till nästa
  if (level !== 'hard') L = L.filter((n) => n.e || n.d >= 0.12);
  const notes = L.map(({ of, done, ...n }) => ({ ...n, t: +n.t.toFixed(3), d: +n.d.toFixed(3) }));
  if (beat.length) { notes.push(...fewer(beat, level)); notes.sort((a, b) => a.t - b.t); for (let i = notes.length - 1; i > 0; i--) if (end(notes[i - 1]) > notes[i].t) { notes[i - 1].d = +(notes[i].t - notes[i - 1].t).toFixed(3); if (notes[i - 1].d < 0.06) notes.splice(i - 1, 1); } }
  return { ...song, notes, raw: clean };
}
