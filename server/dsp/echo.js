// Räknar bort TV-ljudet ur mikrofonen. Vi vet exakt vad TV:n spelar, så filtret lär sig hur
// rummet färgar ljudet och drar ifrån det. Kalmanvarianten bromsar inlärningen när någon sjunger.
import { FFT } from './fft.js';

export const BLOCK = 256;
const N = BLOCK * 2, BINS = BLOCK + 1;

export class EchoCanceller {
  constructor(parts = 16) { // 16 delar = 256 ms rumseko
    this.P = parts; this.fft = new FFT(N); this.k = 0;
    this.gain = 1; this.noise = 0; // TV:ns styrka i mikrofonen och rummets brus per frekvens, från kalibreringen
    const mk = () => Array.from({ length: parts }, () => new Float64Array(BINS));
    this.Xr = mk(); this.Xi = mk(); this.Wr = mk(); this.Wi = mk(); this.C = mk();
    for (const c of this.C) c.fill(0.1);
    this.psi = new Float64Array(BINS); this.held = new Float64Array(BINS); this.top = new Float64Array(BINS).fill(1e-9); this.heard = new Float64Array(BINS); this.prev = new Float64Array(BLOCK);
    this.a = new Float64Array(N); this.b = new Float64Array(N);
  }
  start(gain, floor) { // från kalibreringen
    this.gain = gain; this.noise = 10 * floor * floor * BLOCK;
    for (const c of this.C) c.fill(1.1 * gain * gain + 1e-7);
  }
  full(re, im) { // speglar halva spektrumet till ett helt
    for (let i = 1; i < BLOCK; i++) { re[N - i] = re[i]; im[N - i] = -im[i]; }
  }
  // TV-ljudet flyttas i tiden: även det som redan spelats och ännu ekar i rummet måste flyttas. get(p, out): biten som spelades p steg tidigare.
  shift(get) {
    const { P, fft, a, b } = this, x = Array.from({ length: P + 1 }, (_, p) => { const o = new Float64Array(BLOCK); get(p + 1, o); return o; });
    for (let p = 0; p < P; p++) { a.set(x[p + 1]); a.set(x[p], BLOCK); b.fill(0); fft.fwd(a, b); const j = (this.k + p) % P; for (let i = 0; i < BINS; i++) { this.Xr[j][i] = a[i]; this.Xi[j][i] = b[i]; } } this.prev.set(x[0]);
  }
  // mic och ref: BLOCK sampel. Skriver resten i out och ger tillbaka TV-ljudets uppskattade styrka (rms).
  process(mic, ref, out) {
    const { P, fft, a, b, psi } = this;
    a.set(this.prev); a.set(ref, BLOCK); b.fill(0); this.prev.set(ref); fft.fwd(a, b);
    this.k = (this.k + P - 1) % P;
    for (let i = 0; i < BINS; i++) { this.Xr[this.k][i] = a[i]; this.Xi[this.k][i] = b[i]; }
    a.fill(0); b.fill(0);
    for (let p = 0; p < P; p++) {
      const xr = this.Xr[(this.k + p) % P], xi = this.Xi[(this.k + p) % P], wr = this.Wr[p], wi = this.Wi[p];
      for (let i = 0; i < BINS; i++) { a[i] += xr[i] * wr[i] - xi[i] * wi[i]; b[i] += xr[i] * wi[i] + xi[i] * wr[i]; }
    }
    this.full(a, b); fft.inv(a, b);
    let echo = 0;
    for (let i = 0; i < BLOCK; i++) { const y = a[BLOCK + i]; echo += y * y; out[i] = mic[i] - y; }
    a.fill(0); b.fill(0); for (let i = 0; i < BLOCK; i++) a[BLOCK + i] = out[i];
    fft.fwd(a, b);
    const Er = a.slice(0, BINS), Ei = b.slice(0, BINS), den = new Float64Array(BINS);
    for (let i = 0; i < BINS; i++) { psi[i] = 0.8 * psi[i] + 0.2 * (Er[i] * Er[i] + Ei[i] * Ei[i]); den[i] = psi[i] + 1e-6; }
    for (let p = 0; p < P; p++) {
      const xr = this.Xr[(this.k + p) % P], xi = this.Xi[(this.k + p) % P], c = this.C[p];
      for (let i = 0; i < BINS; i++) den[i] += 0.5 * c[i] * (xr[i] * xr[i] + xi[i] * xi[i]);
    }
    const xr0 = this.Xr[this.k], xi0 = this.Xi[this.k];
    for (let i = 0; i < BINS; i++) { // hur starkt TV:n spelar här, och hur länge filtret fått öva på det
      const x = xr0[i] * xr0[i] + xi0[i] * xi0[i];
      this.held[i] = Math.max(x, this.held[i] * 0.9); this.top[i] = Math.max(x, this.top[i]); const p = this.gain * this.gain * x; this.heard[i] += ((x / this.top[i]) * p) / (p + this.noise);
    }
    const A2 = 0.9997;
    for (let p = 0; p < P; p++) {
      const xr = this.Xr[(this.k + p) % P], xi = this.Xi[(this.k + p) % P], wr = this.Wr[p], wi = this.Wi[p], c = this.C[p];
      a.fill(0); b.fill(0);
      for (let i = 0; i < BINS; i++) {
        const g = c[i] / den[i];
        a[i] = g * (xr[i] * Er[i] + xi[i] * Ei[i]); b[i] = g * (xr[i] * Ei[i] - xi[i] * Er[i]);
        c[i] = A2 * Math.max(0, 1 - 0.5 * g * (xr[i] * xr[i] + xi[i] * xi[i])) * c[i];
      }
      this.full(a, b); fft.inv(a, b); // filtret får bara vara BLOCK långt per del
      for (let i = BLOCK; i < N; i++) a[i] = 0; b.fill(0);
      fft.fwd(a, b);
      for (let i = 0; i < BINS; i++) { wr[i] += a[i]; wi[i] += b[i]; c[i] += (1 - A2) * (wr[i] * wr[i] + wi[i] * wi[i]) + 1e-9; }
    }
    return Math.sqrt(echo / BLOCK);
  }
  // TV-ljud på frekvenser som filtret knappt har hört än, och därför inte kan räkna bort. Läggs till det som rösten måste överrösta.
  unheard(k) { return 0.5 * this.gain * this.gain * this.held[k] * Math.exp(-this.heard[k] / 60); }
}
