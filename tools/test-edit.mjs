// Redigerarens analys: rutnät, verktyg, felsökning och säkerhet, på en påhittad låt med känt facit
import assert from 'node:assert/strict';
import { Grid, pitch, quantize, timing, transcribe, review, trust, repeats, spread, smooth, join, toKey, tidy } from '../public/js/notes.js';
const hop = 0.02, D = 32, beats = Array.from({ length: 64 }, (_, i) => +(0.25 + i * 0.5).toFixed(3));
function song() {
  const tune = [60, 62, 64, 65, 67, 65, 64, 62], T = Array.from({ length: 48 }, (_, i) => ({ t: +(0.25 + i * 0.5 + Math.floor(i / 8) * 1).toFixed(3), d: 0.4, m: tune[i % 8] }));
  const midi = Array(Math.round(D / hop)).fill(null); for (const n of T) for (let i = Math.ceil(n.t / hop); i * hop < n.t + n.d; i++) midi[i] = n.m + 0.1 * Math.sin(i);
  const lyrics = Array.from({ length: 6 }, (_, r) => ({ t: T[r * 8].t, d: 4, words: T.slice(r * 8, r * 8 + 8).map((n, i) => ({ t: n.t, d: n.d, w: `${'abcabc'[r]}${i}` })) }));
  return { duration: D, beats, bpm: 120, tuning: 0, key: { name: 'C dur', pcs: [0, 2, 4, 5, 7, 9, 11] }, chords: [2.25, 4.25, 6.25].map((t) => ({ t, d: 2, name: 'C' })), notes: T.map((n) => ({ ...n })), contour: { hop, midi }, lyrics };
}
let s = song(), g = new Grid(s); assert.equal(g.near(1.3, 1), 1.25); assert.equal(g.near(1.39, 4), 1.375); assert.ok(g.bar(g.at(2.26)), 'takten börjar där ackorden byts');
assert.equal(review(s).length, 0, 'en rätt låt har inga fel'); assert.ok(s.notes.every((n) => trust(s, n).v === 3));
s.notes[3].m += 3; assert.equal(trust(s, s.notes[3]).v, 1); let f = review(s); assert.equal(f.length, 1); assert.equal(f[0].type, 'pitch'); f[0].fix(s); assert.equal(s.notes[3].m, 65); assert.equal(trust(s, s.notes[3]).v, 4); assert.equal(review(s).length, 0);
s = song(); s.notes[5].m += 12; assert.equal(pitch(s, s.notes), 0, 'oktaven spelar ingen roll'); s.notes.splice(10, 1); f = review(s); assert.equal(f.length, 1); assert.equal(f[0].type, 'miss'); f[0].fix(s); assert.equal(s.notes.length, 48); assert.equal(s.notes[10].m, 64); assert.equal(review(s).length, 0);
s = song(); s.notes.push({ t: 4.4, d: 0.3, m: 70 }); tidy(s); f = review(s); assert.equal(f[0].type, 'extra'); f[0].fix(s); assert.equal(s.notes.length, 48);
s = song(); for (const n of s.notes) n.t = +(n.t + 0.05).toFixed(3); assert.equal(quantize(s, [...s.notes], g, 4), 48); assert.ok(s.notes.every((n, i) => Math.abs(n.t - song().notes[i].t) < 0.002 && !n.e), 'takten rättas utan att tonen räknas som rättad');
s = song(); for (const n of s.notes) { n.t = +(n.t + 0.08).toFixed(3); n.d = 0.3; } timing(s, [...s.notes]); assert.ok(s.notes.every((n, i) => Math.abs(n.t - song().notes[i].t) < 0.03 && Math.abs(n.d - 0.4) < 0.05));
s = song(); const N = transcribe(s, 0, D); assert.equal(N.length, 48); assert.ok(N.every((n, i) => n.m === s.notes[i].m));
s = song(); const L = s.notes.slice(0, 8), R = repeats(s, L); assert.equal(R.length, 1); L[0].m = 61; L[2].m = 63; spread(s, L, R); assert.equal(s.notes.length, 48); assert.equal(s.notes[24].m, 61); assert.equal(s.notes[8].m, 60);
s = song(); s.notes[0].d = 0.2; s.notes.push({ t: 0.45, d: 0.2, m: 60 }); assert.equal(smooth(s, [...s.notes].sort((a, b) => a.t - b.t)), 1); assert.equal(s.notes.length, 48);
s = song(); join(s, s.notes.slice(0, 3)); assert.equal(s.notes.length, 46); assert.equal(+(s.notes[0].t + s.notes[0].d).toFixed(3), 1.65);
s = song(); s.notes[0].m = 61; assert.equal(toKey(s, s.notes), 1); assert.equal(s.notes[0].m, 60);
const e = { duration: 10, beats: [], notes: [], chords: [], lyrics: [], key: s.key }; assert.ok(new Grid(e).b.length > 10); assert.equal(review(e).length, 0); assert.equal(trust(e, { t: 0, d: 1, m: 60, u: 1 }).v, 1);
console.log('ok  redigerarens rutnät, verktyg, felsökning och säkerhet');
