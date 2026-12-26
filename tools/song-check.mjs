// Kontrollerar en analyserad låt: originalsångaren får "sjunga" i ett simulerat rum, och en tyst spelare jämförs.
//   node tools/song-check.mjs <låt-id>
import path from 'path';
import { fileURLToPath } from 'url';
import { Library } from '../server/library.js';
import { Match, makeRef } from '../server/match.js';
import { roomIR, convolve, tvStream, mix, delay, toPcm, rng } from './sim.mjs';
const lib = new Library(path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/songs')), id = process.argv[2], s = lib.get(id), B = await lib.pcm(id, 'ref_b.pcm'), V = await lib.pcm(id, 'ref_v.pcm');
const names = s.chords.reduce((m, c) => ((m[c.name] = (m[c.name] || 0) + c.d), m), {}), sung = s.notes.reduce((a, n) => a + n.d, 0);
console.log(`${s.title}: ${s.key.name}, ${s.bpm} bpm, stämning ${Math.round(s.tuning * 100)} cent, ${s.notes.length} toner (${sung.toFixed(0)} s sång av ${s.duration.toFixed(0)} s)`);
console.log('Vanligaste ackorden:', Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, d]) => `${n} ${d.toFixed(0)} s`).join(', '));
const RATE = 16000, PRE = 5, LEN = Math.round((PRE + s.duration) * RATE), r = rng(5), noise = Float32Array.from({ length: LEN }, () => r() * 0.003), tv = delay(convolve(tvStream(B, PRE, LEN), roomIR()), 0.15), v = new Float32Array(LEN);
for (let i = 0; i < V.length && PRE * RATE + i < LEN; i++) v[PRE * RATE + i] = V[i] / 32768;
const m = new Match(s, makeRef(B, null, 0), 0), mics = [mix([tv, 0.3], [noise, 1], [delay(v, 0.15), 1]), mix([tv, 0.3], [noise, 1])].map(toPcm); m.add(0); m.add(1);
for (let i = 0; i + 640 <= LEN; i += 640) { mics.forEach((x, k) => m.push(k, i, (i / RATE - PRE) * 1000, x.subarray(i, i + 640))); if (i % 6400 === 0) m.step(i / RATE - PRE); } m.step(0, true);
['Originalsångaren', 'Tyst spelare'].forEach((n, k) => console.log(n, JSON.stringify(m.p.get(k).scorer.score(Infinity))));
