// Vibrato bedöms efter sin mitt och kan ge extrapoäng, delarna av låten får egna procent, och tonfönstret visar tonerna som sjungs
import assert from 'node:assert/strict';
import { centre, settle } from '../public/js/vibrato.js';
import { trust } from '../public/js/notes.js';
import { Scorer } from '../server/score.js';
import { Lane } from '../public/js/lane.js';
const HOP = 0.016, vib = (w, hz, m = 60, n = 80) => Array.from({ length: n }, (_, i) => m + (w / 2) * Math.sin(2 * Math.PI * hz * i * HOP + 1)), get = (l, i = 40, ...a) => centre((k) => l[k] ?? null, i, ...a);
for (const hz of [4.5, 5.5, 7]) for (const w of [0.6, 1.5, 3]) { const c = get(vib(w, hz)); assert.ok(c && Math.abs(c.m - 60) < 0.2, `mitten vid ${hz} Hz, bredd ${w}`); const l = get(vib(w, hz), 40, 24, 0); assert.ok(l && Math.abs(l.m - 60) < 0.3, 'även när bara det förflutna är känt'); }
assert.equal(get(Array(80).fill(60)), null, 'en rak ton'); assert.equal(get(Array.from({ length: 80 }, (_, i) => 60 + i * 0.1)), null, 'en glidning'); assert.equal(get(Array.from({ length: 80 }, (_, i) => 60 + 2 * (Math.floor(i / 12) % 7))), null, 'en löpning'); assert.equal(get(vib(2, 1.5)), null, 'långsamt vingel är inget vibrato');
// Poäng
const song = (d = 1.8) => ({ duration: 30, tuning: 0, key: { name: 'C dur', pcs: [0, 2, 4, 5, 7, 9, 11] }, beats: Array.from({ length: 60 }, (_, i) => i / 2), chords: [{ t: 0, d: 30, name: 'C', pcs: [0, 4, 7] }], notes: Array.from({ length: Math.floor(28 / (d + 0.2)) }, (_, i) => ({ t: 1 + i * (d + 0.2), d, m: [60, 64, 67, 65][i % 4] })) });
function sing(s, f, off = 0) { const c = new Scorer(s, 'normal'); for (let t = 0; t < 30; t += HOP) { const n = s.notes.find((x) => t >= x.t && t < x.t + x.d), u = n && (t - n.t) / n.d, v = n && f(u); c.frame({ t, midi: n ? n.m + off : null, mid: v ? n.m + off : null, vib: !!v }); } c.close(); return c; }
const plain = sing(song(), () => false).score(Infinity), late = sing(song(), (u) => u > 0.25).score(Infinity), start = sing(song(), (u) => u < 0.25).score(Infinity), half = sing(song(), (u) => u > 0.6).score(Infinity), wrong = sing(song(), (u) => u > 0.25, 2).score(Infinity), short = sing(song(0.4), () => true).score(Infinity);
console.log(`rak ${plain.total}, vibrato sista 75 % ${late.total}, sista 40 % ${half.total}, bara i början ${start.total}, fel ton ${wrong.total}, korta toner ${short.total}`);
assert.equal(plain.style, 0); assert.ok(late.style >= 5 && late.style <= 9, 'extra, men med tak'); assert.ok(half.style >= 2); assert.equal(start.style, 0); assert.ok(wrong.total < 15); assert.equal(short.style, 0);
{ const s = song(), c = sing(s, () => false), k = new Scorer(s, 'normal'); assert.equal(c.part(1, 9), 100); assert.equal(k.part(1, 9), 0); assert.equal(c.part(29.4, 29.8), null); }
// Tonfönstret
for (const [name, tune] of [['liten', [60, 62, 64, 62]], ['stor', [48, 50, 52, 53, 55, 57, 60, 62, 64, 67, 64, 62, 60, 57, 55, 52]], ['hopp', [50, 50, 50, 50, 62, 62, 62, 62]]]) {
  const N = Array.from({ length: 64 }, (_, i) => ({ t: 1 + i * 0.6, d: 0.5, m: tune[i % tune.length] })), l = new Lane({}); l.load({ notes: N, duration: 42, tuning: 0 }); let out = 0, fast = 0, last = null; for (let t = 0; t < 40; t += 0.05) { l.look(t); for (const n of N) if (n.t < t + 1.5 && n.t + n.d > t && (n.m > l.hi + 0.3 || n.m < l.lo - 0.3)) out++; if (last !== null) fast = Math.max(fast, Math.abs(l.lo - last) / 0.05); last = l.lo; }
  console.log(`fönster ${name}: ${l.span} halvtoner, snabbast ${fast.toFixed(1)} halvtoner/s, utanför ${out}`); assert.equal(out, 0); assert.ok(fast < 14); if (name === 'liten') assert.ok(fast < 0.1, 'står still när allt redan syns');
}
{ const l = new Lane({}); l.load({ notes: [{ t: 0, d: 9, m: 60 }], duration: 10, tuning: 0 }); const o = {}, n = l.song.notes[0]; let last = l.near(o, 48, 0, n, true); for (let i = 1; i <= 8; i++) { const y = l.near(o, 48 + i, i * 0.05, n, false); assert.ok(y > last, 'rösten ritas uppåt hela vägen'); last = y; } }
{ // Originalsångarens vibrato: fel ton rättas, delade toner läggs ihop, och redigeraren kallar inte tonen osäker
  const hop = 0.02, midi = Array.from({ length: 500 }, (_, i) => (i * hop < 1 || i * hop > 4 ? null : 60 + 0.9 * Math.sin(2 * Math.PI * 5.5 * i * hop))), s = { duration: 10, contour: { hop, midi }, lyrics: [{ t: 1, d: 3, words: [{ t: 1, d: 3, w: 'x' }] }], notes: [{ t: 1, d: 1, m: 61 }, { t: 2, d: 1, m: 60 }, { t: 3, d: 1, m: 59 }] }, r = settle(s);
  assert.deepEqual(r.notes, [{ t: 1, d: 3, m: 60 }]); assert.equal(s.notes.length, 3, 'originalet rörs inte'); assert.equal(trust(s, r.notes[0]).v, 3); assert.equal(settle({ ...s, notes: [{ t: 1, d: 1, m: 61, e: 1 }] }).notes[0].m, 61, 'ändrat i redigeraren gäller'); }
{ // Skenet och pilen: blinkar inte när rösten vinglar runt gränsen, men följer med när tonen byts eller tystnar
  const l = new Lane({}); l.load({ notes: [{ t: 0, d: 20, m: 60 }], duration: 20, tuning: 0 }); const p = { id: 1 }, run = (a, b, f) => { const o = []; for (let t = a; t < b; t += 1 / 60) { p.at = f(t); o.push({ t, ...l.calm(p, t) }); } return o; }, turns = (o, k) => o.filter((x, i) => i && (x[k] > 0.5) !== (o[i - 1][k] > 0.5)).length, at = (t, hit, y = 60) => ({ u: t - 0.08, y, hit, kind: hit ? 'hit' : 'miss' });
  const a = run(0, 5, (t) => at(t, Math.floor(t * 12) % 3 > 0, Math.floor(t * 12) % 3 ? 60 : 60.9)); assert.ok(turns(a, 'fill') <= 1 && turns(a, 'arrow') === 0 && turns(a, 'on') <= 1, 'lugn när rösten vinglar');
  const b = run(5, 7, (t) => at(t, false, 57)); assert.ok(b.find((x) => x.fill < 0.5).t < 5.35 && b.at(-1).arrow > 0.9 && b.at(-1).dir === 1, 'fel ton syns, med pil uppåt'); const c = run(7, 8, (t) => at(t, true)); assert.ok(c.find((x) => x.fill > 0.5).t < 7.1, 'rätt ton syns direkt'); const d = run(8, 9, () => ({ u: 7.9, y: 60, hit: true, kind: 'hit' })); assert.ok(d[15].on > 0.9 && d.at(-1).on < 0.1, 'slocknar mjukt'); }
console.log('ok  vibrato, delarnas procent, tonfönstret, skenet och pilen');
