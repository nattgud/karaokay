// Telefonens och TV:ns klockor går aldrig exakt lika fort. Redan några hundradels promille gör att TV-ljudet glider undan för filtret som
// räknar bort det, och resterna låter då som en röst. Samma sak händer när en hårt belastad telefon hoppar över några millisekunder ljud.
// Här mäts båda på musiken, och TV-ljudet spelas upp i telefonens takt för filtret.
import { FFT } from './fft.js';

const N = 4096, HOP = 2048, LO = 40, HI = 1000, FRAMES = 24; // 150 Hz till 3,9 kHz, en mätning var tredje sekund
const PROOF = 12; // så tydligt måste musiken höras på det nya stället. Ekot i ett rum når 7–10, äkta hopp 10–25
const LAST = 3, FAR = 1600; // hopp söks på en knapp halv sekund ljud, upp till 100 ms bort
const TAPS = 16, PHASES = 256, MAX = 4e-4;
const SINC = Array.from({ length: PHASES + 1 }, (_, p) => { const f = p / PHASES, h = Float64Array.from({ length: TAPS }, (_, i) => { const x = i - TAPS / 2 + 1 - f, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / (TAPS / 2 + 0.5)); return (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w; }); const s = h.reduce((a, b) => a + b, 0); return h.map((v) => v / s); });

export class Drift {
  constructor(ref, rate = 0) {
    this.ref = ref; this.rate = rate; this.off = 0; this.sure = false; // rate: sampel per sampel, off: så långt TV-ljudet hittills har flyttats
    this.fft = new FFT(N); this.w = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / N)); this.a = new Float64Array(N); this.b = new Float64Array(N);
    this.x = new Float64Array(N); this.y = new Float64Array(N); this.n = 0; this.t = 0; this.D = []; this.steps = 0; this.maybe = null; this.near = []; this.buf = new Float64Array(0); this.clear();
  }
  clear() { this.k = 0; this.sr = new Float64Array(HI); this.si = new Float64Array(HI); this.xx = new Float64Array(HI); this.yy = new Float64Array(HI); }
  // TV-ljudet från sampel i, i telefonens takt
  read(i, out) { this.at(i, out, this.off, this.rate); this.off += this.rate * out.length; }
  at(i, out, off, rate) {
    const n = out.length, whole = Math.floor(off), H = TAPS / 2; if (this.buf.length !== n + TAPS + 2) this.buf = new Float64Array(n + TAPS + 2);
    if (!off && !rate) return this.ref(i, out); this.ref(i + whole - H + 1, this.buf);
    for (let j = 0; j < n; j++) { const o = off - whole + rate * j, s = Math.floor(o), h = SINC[Math.round((o - s) * PHASES)]; let v = 0; for (let q = 0; q < TAPS; q++) v += h[q] * (this.buf[j + s + q] ?? 0); out[j] = v; }
  }
  // mic och tv: samma sampel från mikrofonen och från read()
  add(mic, tv) {
    this.x.set(tv, this.n); this.y.set(mic, this.n); this.n += mic.length; this.t += mic.length; if (this.n < N) return;
    const { a, b, w } = this, f = { sr: new Float64Array(HI), si: new Float64Array(HI), xx: new Float64Array(HI), yy: new Float64Array(HI) }; for (let i = 0; i < N; i++) { a[i] = this.x[i] * w[i]; b[i] = this.y[i] * w[i]; } this.fft.fwd(a, b);
    for (let k = LO; k < HI; k++) { const j = N - k, xr = (a[k] + a[j]) / 2, xi = (b[k] - b[j]) / 2, yr = (b[k] + b[j]) / 2, yi = (a[j] - a[k]) / 2; f.sr[k] = yr * xr + yi * xi; f.si[k] = yi * xr - yr * xi; f.xx[k] = xr * xr + xi * xi; f.yy[k] = yr * yr + yi * yi; }
    this.x.copyWithin(0, HOP); this.y.copyWithin(0, HOP); this.n = N - HOP; this.near.push(f); if (this.near.length < LAST) return; if (this.jumped()) return;
    const o = this.near.shift(); for (let k = LO; k < HI; k++) { this.sr[k] += o.sr[k]; this.si[k] += o.si[k]; this.xx[k] += o.xx[k]; this.yy[k] += o.yy[k]; } if (++this.k >= (this.D.length < 3 ? FRAMES / 2 : FRAMES)) this.measure();
  }
  // Har telefonen hoppat över ljud ligger musiken plötsligt någon annanstans. Samma svar två gånger i rad räcker, sedan flyttas TV-ljudet lika långt.
  jumped() {
    const T = this.D.at(-1); if (!T) return false; const S = { r: new Float64Array(HI), i: new Float64Array(HI) }; for (let k = LO; k < HI; k++) { let r = 0, i = 0, x = 0, y = 0; for (const o of this.near) { r += o.sr[k]; i += o.si[k]; x += o.xx[k]; y += o.yy[k]; } const g = 1 / (Math.sqrt(x * y) + 1e-9); S.r[k] = r * g; S.i[k] = i * g; }
    const was = this.maybe; const old = this.proof || 0; this.maybe = this.peak(T, S); if (this.maybe === null || was === null || Math.abs(this.maybe - was) > 2 || Math.max(old, this.proof) < PROOF) return false;
    const d = this.maybe; this.off -= d; this.steps -= d; this.jump = d; this.maybe = null; this.near = []; this.n = 0; return true;
  }
  peak(A, B) { // hoppets längd i sampel, om musiken tydligt passar bättre där än där den ska vara
    const z = this.cross(A, B); this.proof = 0; if (z < 1e-9) return null; const { a } = this, g = (d) => a[(d + N) % N]; let m = 0, here = 0; for (let d = -FAR; d <= FAR; d++) { if (g(d) > g(m)) m = d; if (Math.abs(d) <= 5) here = Math.max(here, g(d)); }
    let e = 0; for (let d = -FAR; d <= FAR; d++) e += g(d) ** 2; this.proof = g(m) / (Math.sqrt(e / (2 * FAR + 1)) + 1e-30); return Math.abs(m) > 5 && g(m) > 1.6 * here && g(m) > 7 * Math.sqrt(e / (2 * FAR + 1)) ? m + this.top(g(m - 1), g(m), g(m + 1)) : null;
  }
  measure() {
    const S = { r: new Float64Array(HI), i: new Float64Array(HI), t: this.t, off: this.off - this.steps - (this.rate * this.k * HOP) / 2 }; let sum = 0;
    for (let k = LO; k < HI; k++) { const p = Math.hypot(this.sr[k], this.si[k]), c = (p * p) / (this.xx[k] * this.yy[k] + 1e-12), g = Math.max(0, c - 0.15) / (p + 1e-12); S.r[k] = this.sr[k] * g; S.i[k] = this.si[k] * g; sum += Math.max(0, c - 0.15); }
    this.clear(); if (sum < 12) return; // musiken hörs inte tydligt nog
    const F = this.D; for (const o of F.slice(-12)) { const d = this.shift(o, S); if (d !== null) (this.V ||= []).push({ d: (d + o.off - S.off) / (S.t - o.t), w: S.t - o.t }); }
    F.push(S); if (F.length > 12) F.shift(); if (!this.V?.length) return; if (this.V.length > 160) this.V.splice(0, this.V.length - 160);
    // Vägd median: långa avstånd mäter bäst, och en telefon som flyttas stör inte
    const V = [...this.V].sort((p, q) => p.d - q.d), all = V.reduce((s, v) => s + v.w, 0); let h = 0; const m = V.find((v) => (h += v.w) >= all / 2).d; this.rate = Math.max(-MAX, Math.min(MAX, -m)); this.sure = true;
  }
  // Så många sampel senare kommer musiken i B än i A
  shift(A, B) {
    const { a } = this, z = this.cross(A, B); if (z < 1e-9) return null; const g = (d) => a[(d + N) % N]; let m = 0; for (let d = -24; d <= 24; d++) if (g(d) > g(m)) m = d; if (Math.abs(m) === 24 ) return null;
    if (g(m) < 0.4 * z * this.scale()) return null; return m + this.top(g(m - 1), g(m), g(m + 1));
  }
  top(p, q, r) { const h = p - 2 * q + r; return h < 0 ? (0.5 * (p - r)) / h : 0; }
  cross(A, B) { const { a, b } = this; a.fill(0); b.fill(0); let z = 0; for (let k = LO; k < HI; k++) { const r = B.r[k] * A.r[k] + B.i[k] * A.i[k], i = B.i[k] * A.r[k] - B.r[k] * A.i[k]; a[k] = r; b[k] = i; a[N - k] = r; b[N - k] = -i; z += 2 * Math.hypot(r, i); } this.fft.inv(a, b); return z; }
  scale() { return (this.sc ||= (() => { const a = new Float64Array(N), b = new Float64Array(N); a[5] = a[N - 5] = 0.5; this.fft.inv(a, b); return a[0]; })()); }
}
