// Mäter hur sent TV:ns ljud når mikrofonen: med synkljudet före låten, eller med själva musiken.
import { FFT } from './fft.js';
import { chirp, CHIRPS, BAND } from '../../public/js/chirp.js';

const RATE = 16000;
export const MAX = 1.6; // så sent kan ljudet komma: Chromecast, TV och högtalare efter varandra

// mic: ljud från låttiden `from` (sekunder, enligt klockorna) och framåt.
// Ger { ok, delay (sekunder), gain (TV:ns styrka i mikrofonen), sharp }
export function findChirps(mic, from, maxDelay = MAX) {
  const c = chirp(RATE), t0 = CHIRPS[0];
  const len = Math.round((CHIRPS.at(-1) - t0) * RATE) + c.length;
  const tpl = new Float64Array(len);
  for (const t of CHIRPS) tpl.set(c, Math.round((t - t0) * RATE));
  let n = 1; while (n < mic.length + len) n *= 2;
  const f = new FFT(n), ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(mic); br.set(tpl); f.fwd(ar, ai); f.fwd(br, bi);
  for (let i = 0; i < n; i++) {
    // Bara signalens eget band räknas, så att dovt muller inte stör
    const hz = (Math.min(i, n - i) * RATE) / n, w = hz > BAND[0] - 50 && hz < BAND[1] ? 1 : 0;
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

// Synkljudet hördes inte: jämför mikrofonen med musiken i stället. mic börjar vid låttiden `from`, ref(i, ut) ger musiken från sampel i.
export function findMusic(mic, from, ref) {
  const skip = Math.max(0, Math.round(-from * RATE)), x = mic.subarray(skip), len = x.length; if (len < RATE * 3) return { ok: false, delay: 0, gain: 0, sharp: 0 };
  let n = 1; while (n < len * 2) n *= 2; const f = new FFT(n), ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n), y = new Float64Array(len), start = Math.round(from * RATE) + skip; ref(start, y); ar.set(x); br.set(y); let ex = 0, ey = 0; for (let i = 0; i < len; i++) { ex += x[i] ** 2; ey += y[i] ** 2; } f.fwd(ar, ai); f.fwd(br, bi);
  for (let i = 0; i < n; i++) { const hz = (Math.min(i, n - i) * RATE) / n, r = ar[i] * br[i] + ai[i] * bi[i], m = ai[i] * br[i] - ar[i] * bi[i], w = hz > 150 && hz < 6500 ? 1 / (Math.hypot(r, m) ** 0.8 + 1e-12) : 0; ar[i] = r * w; ai[i] = m * w; } // alla frekvenser väger nästan lika: då blir toppen smal även i tonal musik
  f.inv(ar, ai); const b = Math.round(MAX * RATE); let at = 0; for (let i = 1; i <= b; i++) if (Math.abs(ar[i]) > Math.abs(ar[at])) at = i;
  let s = 0, c = 0; for (let i = 0; i <= b; i++) if (Math.abs(i - at) > 800) { s += ar[i] ** 2; c++; } const sharp = Math.abs(ar[at]) / Math.sqrt(s / c + 1e-30);
  return { ok: sharp > 12, delay: at / RATE, gain: Math.min(1, Math.sqrt(ex / (ey + 1e-9))), sharp, music: true };
}
