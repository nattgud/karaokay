// Taktrader (growl och rap): den som är tyst ska inte få poäng för att mobilen hör TV:n, men den som growlar i takt ska få det.
import { Match } from '../server/match.js';
import { Quiet } from '../server/dsp/quiet.js';
import { RATE } from '../server/dsp/singer.js';
import { chirp, CHIRPS } from '../public/js/chirp.js';
import { roomIR, convolve, rng } from './sim.mjs';

let bad = 0; const check = (ok, s) => { console.log(`${ok ? '  ok ' : ' FEL '} ${s}`); if (!ok) bad++; };
const D = 45, PRE = 5, len = (D + PRE) * RATE, r = rng(3), music = new Float32Array(len), hits = [];
for (let t = 0; t < D; t += 0.5) for (let i = 0, a = Math.round((t + PRE) * RATE); i < 0.25 * RATE && a + i < len; i++) music[a + i] += (0.35 * r() + 0.3 * Math.sin(2 * Math.PI * 90 * i / RATE)) * Math.exp(-i / 1500); // trummor på varje taktslag
for (let i = PRE * RATE; i < len; i++) music[i] += 0.12 * Math.sin(2 * Math.PI * 220 * i / RATE) + 0.08 * Math.sin(2 * Math.PI * 330 * i / RATE);
const C = chirp(RATE); for (const t of CHIRPS) music.set(C, Math.round((t + PRE) * RATE));
for (let t = 6; t < 40; t += 0.5) if (Math.floor(t / 6) % 2) hits.push(t); // growlen ligger på trummorna, med uppehåll emellan
const song = { id: 'x', duration: D, tuning: 0, key: { pcs: [0, 2, 4, 5, 7, 9, 11] }, beats: Array.from({ length: D * 2 }, (_, i) => i / 2), chords: [], lyrics: [], contour: null, notes: hits.map((t) => ({ t, d: 0.4, m: 60, g: 1 })) };
const ref = (i, o) => { for (let j = 0; j < o.length; j++) o[j] = music[i + j + PRE * RATE] || 0; }, room = convolve(music.map((x) => Math.tanh(x * 3) / 3), roomIR(7)), LAG = Math.round(0.3 * RATE); // högtalaren förvränger, så allt går inte att räkna bort
function play({ sing = 0, gain = 0.5, lift = 1 }) {
  const n = rng(9), mic = new Float32Array(len); for (let i = 0; i < len; i++) mic[i] = ((i >= LAG ? room[i - LAG] : 0) * gain + n() * 0.004) * (i > len / 2 ? lift : 1);
  if (sing) for (const t of hits) for (let i = 0, a = Math.round((t + PRE) * RATE) + LAG; i < 0.35 * RATE; i++) mic[a + i] += n() * sing * Math.exp(-i / 4000);
  const m = new Match(song, ref, 1e6); m.add(1, 'normal'); for (let i = 0; i + 256 <= len; i += 256) m.push(1, i, 1e6 - PRE * 1000 + i / 16, Int16Array.from(mic.subarray(i, i + 256), (x) => Math.max(-1, Math.min(1, x)) * 32767)); m.step(0, true); return m.p.get(1).scorer.score(Infinity).total;
}
const a = play({}), b = play({ gain: 1 }), c = play({ lift: 3 }), d = play({ sing: 0.7 });
check(a < 8, `tyst: ${a} %`); check(b < 8, `tyst med hög volym på TV:n: ${b} %`); check(c < 12, `tyst, mobilen skruvar upp ljudet mitt i: ${c} %`); check(d > 75, `growl i takt: ${d} %`);
{ const q = new Quiet(), x = rng(4); let n = 0, on = 0; for (let i = 0; i < 4000; i++) { const v = 0.5 * (1 + 0.5 * x()); q.add(v, i % 1000 < 300); if (i > 500) { n++; on += q.voice(v); } } check(on / n < 0.02, `rester av TV-ljudet räknas som röst ${(100 * on / n).toFixed(1)} % av tiden`); check(q.voice(2), 'en klart starkare röst hörs'); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
