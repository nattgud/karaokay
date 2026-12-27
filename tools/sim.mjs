// Ett simulerat vardagsrum för testerna.
import { chirp, CHIRPS } from '../public/js/chirp.js';
import { FFT } from '../server/dsp/fft.js';
import { RATE } from '../server/dsp/singer.js';

export function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1; }
// Rumseko: direktljud, sedan tätt eko som klingar av på cirka 0,35 s
export function roomIR(seed = 7, rt = 0.35) {
  const r = rng(seed), h = new Float32Array(Math.round(RATE * rt)); h[0] = 1;
  for (let i = 40; i < h.length; i++) h[i] = r() * 0.13 * Math.exp((-6.9 * i) / h.length);
  return h;
}
export function convolve(x, h) { // via FFT, i bitar
  const n = 32768, step = n - h.length, f = new FFT(n), hr = new Float64Array(n), hi = new Float64Array(n), y = new Float32Array(x.length); hr.set(h); f.fwd(hr, hi);
  for (let o = 0; o < x.length; o += step) {
    const a = new Float64Array(n), b = new Float64Array(n); a.set(x.subarray(o, o + step)); f.fwd(a, b);
    for (let i = 0; i < n; i++) { const r = a[i] * hr[i] - b[i] * hi[i]; b[i] = a[i] * hi[i] + b[i] * hr[i]; a[i] = r; }
    f.inv(a, b); for (let i = 0; i < n && o + i < y.length; i++) y[o + i] += a[i];
  }
  return y;
}
// Rösten: ton med övertoner, vibrato och lite brus. notes: [{t,d,m}], shift i halvtoner
export function voice(notes, len, pre, { shift = 0, cents = 0, vib = 0.2, rate = 5.5, amp = 0.25, seed = 3, drift = 0 } = {}) {
  const y = new Float32Array(len), r = rng(seed);
  for (const n of notes) {
    let ph = 0; const a = Math.round((n.t + pre) * RATE), l = Math.round(n.d * RATE);
    for (let i = 0; i < l && a + i < len; i++) {
      const u = i / RATE, m = n.m + shift + cents / 100 + vib * Math.sin(2 * Math.PI * rate * u) + drift * (u / n.d - 0.5); ph += (2 * Math.PI * 440 * 2 ** ((m - 69) / 12)) / RATE;
      const e = Math.min(1, u / 0.03, (n.d - u) / 0.04); y[a + i] += amp * e * (0.5 * Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph) + 0.12 * Math.sin(4 * ph) + 0.02 * r());
    }
  }
  return y;
}
// TV-ljudet som en ström som börjar `pre` sekunder före låten
export function tvStream(back, pre, len) {
  const y = new Float32Array(len), c = chirp(RATE); for (const t of CHIRPS) y.set(c, Math.round((t + pre) * RATE));
  const a = Math.round(pre * RATE); for (let i = 0; i < back.length && a + i < len; i++) y[a + i] = back[i] / 32768; return y;
}
export const mix = (...l) => { const y = new Float32Array(l[0][0].length); for (const [x, g] of l) for (let i = 0; i < y.length; i++) y[i] += x[i] * g; return y; };
export const delay = (x, s) => { const d = Math.round(s * RATE), y = new Float32Array(x.length); y.set(x.subarray(0, x.length - d), d); return y; };
export const toPcm = (x) => Int16Array.from(x, (v) => Math.max(-1, Math.min(1, v)) * 32767);
