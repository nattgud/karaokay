// Spelar upp en sparad inspelning på nytt genom samma ljudkedja och poängräkning som i spelet, och ser vad den kan lära oss.
import { Match, makeRef } from './match.js';
import { simplify } from './simplify.js';
import { fold } from './score.js';
import { noteParts } from '../public/js/parts.js';

export const STEPS = [0.85, 1, 1.2, 1.4]; // så känsligt mikrofonen kan ställas in. 1 är grundläget, lägre hör svagare röster. Under 0,85 får den som är tyst men går runt med telefonen poäng
const HOP = 0.016, mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
export const signed = (d) => ((((d + 6) % 12) + 12) % 12) - 6; // närmaste vägen i halvtoner, oavsett oktav

// t: take.json. mics: spelarens id -> filen med mikrofonljud. back, voc: låtens ljud på 16 kHz
export function replay(t, mics, back, voc, tune = 1) {
  const lv = t.players.map((p) => p.level), song = simplify(t.song, ['easy', 'normal', 'hard'].find((l) => lv.includes(l))), m = new Match(song, makeRef(back, t.guide ? voc : null, t.guide), t.t0, t.lag ?? null, !!t.own, { tv: tune, own: tune }), all = [];
  for (const p of t.players) { const b = mics.get(p.id); if (!b) continue; m.add(p.id, p.level, p.part || null, !!p.ext); for (let i = 0; i + 16 <= b.length;) { const n = b.readUInt32LE(i + 12), e = i + 16 + n * 2; if (e > b.length) break; all.push([b.readDoubleLE(i + 4), p.id, b.readUInt32LE(i), new Int16Array(b.buffer.slice(b.byteOffset + i + 16, b.byteOffset + e))]); i = e; } }
  all.sort((a, b) => a[0] - b[0]); for (const [at, id, first, x] of all) m.push(id, first, at, x); m.step(0, true); return m;
}

// Hur väl rösten hörs utan att annat ljud räknas som sång. sing: rätt toner, minus det som slumpen ger. noise: ljud där ingen ska sjunga
function hearing(m, p) {
  const N = m.song.notes.filter((n) => !n.g); let i = 0, due = 0, ok = 0, off = 0, quiet = 0, loud = 0;
  for (const f of p.frames.slice(0, p.done)) {
    while (i < N.length - 1 && N[i].t + N[i].d <= f.t) i++; const n = N[i]; if (!n) break;
    if (f.t >= n.t && f.t < n.t + n.d) { due++; if (f.midi !== null) (fold(f.midi - n.m - (m.song.tuning || 0)) < 0.7 ? ok++ : off++); }
    else if ((f.t < n.t - 1 && (!i || f.t > N[i - 1].t + N[i - 1].d + 1)) || f.t > n.t + n.d + 1) { quiet++; if (f.midi !== null) loud++; }
  }
  return due > 600 ? { sing: +((ok - 0.132 * off) / due).toFixed(4), noise: quiet > 300 ? +(loud / quiet).toFixed(4) : 0 } : null;
}

// Hur sångaren sjöng varje ton i låten, i halvtoner från analysens ton. Bara från den som annars sjunger rätt och i tid.
function tones(t, p, part) {
  if (!p.cal?.ok) return null; const S = t.song, parts = part && noteParts(S), F = p.frames.slice(0, p.done), out = {}; let i = 0, good = 0, n = 0;
  S.notes.forEach((x, k) => {
    if (x.g || x.d < 0.16 || (parts && !parts[k].includes(part))) return; const edge = Math.min(0.06, x.d / 5), a = x.t + edge, b = x.t + x.d - edge * 0.5; while (i < F.length && F[i].t < a) i++;
    const v = []; for (let j = i; j < F.length && F[j].t < b; j++) if (F[j].midi !== null) v.push(signed(F[j].midi - x.m - (S.tuning || 0))); if (v.length < Math.max(6, (0.5 * (b - a)) / HOP)) return;
    const c = v[v.length >> 1], w = v.map((y) => signed(y - c)), d = mid(w); if (mid(w.map((y) => Math.abs(y - d))) > 0.45) return; // glider eller hoppar: säger inget om tonen
    const s = signed(c + d); out[k] = +s.toFixed(2); n++; if (Math.abs(s) < 0.7) good++;
  });
  return n >= 20 && good / n >= 0.6 ? out : null;
}

export function study(t, mics, back, voc) {
  const people = t.players.filter((p) => mics.has(p.id)), res = people.map((p) => ({ who: p.who, own: !!(t.own || p.ext), hear: [], notes: null }));
  STEPS.forEach((k) => { const m = replay(t, mics, back, voc, k); people.forEach((p, i) => { const q = m.p.get(p.id); res[i].hear.push(hearing(m, q)); if (k === 1) { res[i].notes = tones(t, q, p.part); res[i].total = q.scorer.score(Infinity).total; } }); });
  return res.map((r) => ({ ...r, hear: r.hear.every(Boolean) ? r.hear : null }));
}
