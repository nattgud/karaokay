// Vilotonen: rätt ton ur ett Aah, inget svar på tystnad, brus eller tal som far omkring, och rätt förslag på tonart: node tools/test-viloton.mjs
import { Steady, middle, fit } from '../public/js/viloton.js'; import { voice, rng } from './sim.mjs';
let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); }, RATE = 16000;
const hear = (y) => { const s = new Steady(); for (let i = 0; i + 256 <= y.length; i += 256) { const r = s.add(Int16Array.from(y.subarray(i, i + 256), (v) => Math.max(-1, Math.min(1, v)) * 32767)); if (r.midi !== null) return r.midi; } return null; };
for (const m of [40, 45, 50.4, 57, 62, 69]) for (const amp of [0.02, 0.25]) { const y = voice([{ t: 0.5, d: 3, m }], RATE * 4, 0, { amp, drift: 0.6 }), r = rng(5); for (let i = 0; i < y.length; i++) y[i] += r() * 0.002; const got = hear(y); check(got !== null && Math.abs(got - m) < 0.4, `ton ${m}, styrka ${amp}: ${got?.toFixed(2)}`); }
// svag grundton, som i en liten telefonmikrofon
{ const y = new Float32Array(RATE * 3); for (let i = 0; i < y.length; i++) for (const [h, a] of [[1, 0.02], [2, 0.2], [3, 0.15], [4, 0.1]]) y[i] += a * Math.sin((2 * Math.PI * 110 * h * i) / RATE); check(Math.abs(hear(y) - 45) < 0.3, 'svag grundton ger inte fel oktav'); }
check(hear(new Float32Array(RATE * 4)) === null, 'tystnad ger inget svar'); { const r = rng(9); check(hear(Float32Array.from({ length: RATE * 4 }, () => r() * 0.2)) === null, 'brus ger inget svar'); }
check(hear(voice(Array.from({ length: 16 }, (_, i) => ({ t: i * 0.25, d: 0.23, m: 50 + ((i * 5) % 9) })), RATE * 4, 0)) === null, 'tal som far upp och ner ger inget svar');
check(middle([{ m: 50, d: 5 }, { m: 60, d: 5 }, { m: 90, d: 0.01 }, { m: 20, d: 9, g: 1 }]) === 55 && middle([]) === null, 'låtens mitt utan ytterligheter och growl');
check(fit(50, 45) === 0 && fit(62, 45) === 0 && fit(54, 45) === -4 && fit(47, 45) === 3 && fit(51.5, 45) === 0, 'förslaget, oavsett oktav'); let ok = true; for (let c = 40; c < 80; c += 0.5) for (let v = 38; v < 70; v += 0.7) { const k = fit(c, v); if (!Number.isInteger(k) || Math.abs(k) > 6) ok = false; } check(ok, 'aldrig mer än en halv oktav');
process.exit(bad ? 1 : 0);
