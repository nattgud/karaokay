// Hittar startsignalen i mikrofonljudet.
import { FFT } from './fft.js';
import { chirp, CHIRPS } from '../../public/js/chirp.js';

const RATE = 16000;

// mic: ljud från låttiden `from` (sekunder, enligt klockorna) och framåt.
// Ger { ok, delay (sekunder), gain (TV:ns styrka i mikrofonen), sharp }
export function findChirps(mic, from, maxDelay = 0.8) {
  const c = chirp(RATE), t0 = CHIRPS[0];
  const len = Math.round((CHIRPS.at(-1) - t0) * RATE) + c.length;
  const tpl = new Float64Array(len);
  for (const t of CHIRPS) tpl.set(c, Math.round((t - t0) * RATE));
  let n = 1; while (n < mic.length + len) n *= 2;
  const f = new FFT(n), ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(mic); br.set(tpl); f.fwd(ar, ai); f.fwd(br, bi);
  for (let i = 0; i < n; i++) {
    // Bara signalens eget band räknas, så att dovt muller inte stör
    const hz = (Math.min(i, n - i) * RATE) / n, w = hz > 450 && hz < 3700 ? 1 : 0;
    const r = (ar[i] * br[i] + ai[i] * bi[i]) * w, m = (ai[i] * br[i] - ar[i] * bi[i]) * w;
    ar[i] = r; ai[i] = m;
  }
  f.inv(ar, ai);
  const zero = Math.round((t0 - from) * RATE); // här ligger toppen vid noll fördröjning
  const a = Math.max(0, zero - Math.round(0.25 * RATE)), b = Math.min(mic.length - 1, zero + Math.round(maxDelay * RATE));
  let max = 0; for (let i = a; i <= b; i++) max = Math.max(max, Math.abs(ar[i]));
  if (!max) return { ok: false, delay: 0, gain: 0, sharp: 0 };
  // Direktljudet är den första tydliga toppen. Senare toppar är rummets eko.
  let at = a; while (Math.abs(ar[at]) < max * 0.6) at++;
  while (at < b && Math.abs(ar[at + 1]) > Math.abs(ar[at])) at++;
  let sum = 0, cnt = 0;
  for (let i = a; i <= b; i++) if (Math.abs(i - at) > 1600) { sum += ar[i] * ar[i]; cnt++; }
  const sharp = max / Math.sqrt(sum / Math.max(1, cnt) + 1e-20);
  let e = 0; for (const x of tpl) e += x * x;
  return { ok: sharp > 9, delay: (at - zero) / RATE, gain: max / e, sharp };
}
