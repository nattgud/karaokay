// Tonhöjd ur mikrofonen när TV:n låter samtidigt. Resterna av TV-ljudet och rummets brus uppskattas per frekvens och dras bort innan tonen mäts.
// Värdena är framtagna genom att låta originalsången i riktiga låtar sjunga i simulerade rum, med analysens tonhöjd som facit.
import { FFT } from './fft.js';

const N = 2048, BINS = 1025, MIN = 16, MAX = 230, TOP = 480; // toner 70–1000 Hz, övertoner upp till 3,7 kHz
const HIGH = 24; // 190 Hz: ovanför musikens bas, men där en röst fortfarande har övertoner
const BAND = 24, KEEP = 0.9, MOVE = 0.8; // läckaget när telefonen rör sig: mäts i band om 190 Hz, över ungefär en sjättedels sekund
const OVER = 2, COMP = 0.4; // hur mycket extra som dras bort, och hur jämnt övertonerna vägs
export class VoicePitch {
  constructor(win) {
    this.win = win; this.fft = new FFT(N); const W = win; this.w = Float64Array.from({ length: W }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / W));
    this.snr = this.amp = 0; this.a = new Float64Array(N); this.b = new Float64Array(N); this.Y = new Float64Array(BINS); this.Es = new Float64Array(BINS); this.L = new Float64Array(BINS).fill(0.05); this.Nf = new Float64Array(BINS).fill(1e-3); this.S = new Float64Array(BINS);
    this.Pr = new Float64Array(BINS); this.Pi = new Float64Array(BINS); this.Q = new Float64Array(BINS).fill(1e-9); this.leak = new Float64Array(Math.ceil(TOP / BAND)); this.tmp = new Float64Array(BAND);
    this.norm = new Float64Array(MAX + 3); let z = 0; for (let l = 0; l <= MAX + 2; l++) { let s = 0; for (let i = 0; i + l < W; i++) s += this.w[i] * this.w[i + l]; if (!l) z = s; this.norm[l] = s / z; }
  }
  // Ger { midi, clear: hur ren tonen är 0–1, snr: rösten mot TV-rester och brus, amp: röstens styrka } eller null.
  // e: det som är kvar i mikrofonen, y: TV-ljudet som räknades bort. Båda har win sampel.
  run(e, y, unheard = null) {
    const { a, b, w, fft, S, L, Nf, Y, Es } = this, W = this.win; a.fill(0); b.fill(0);
    for (let i = 0; i < W; i++) { a[i] = e[i] * w[i]; b[i] = y[i] * w[i]; } fft.fwd(a, b); // två verkliga signaler i en transform
    let voice = 0, rest = 1e-9, hv = 0, hr = 1e-9;
    for (let k = 1; k < TOP; k++) {
      const j = N - k, er = (a[k] + a[j]) / 2, ei = (b[k] - b[j]) / 2, yr = (b[k] + b[j]) / 2, yi = (a[j] - a[k]) / 2, E = er * er + ei * ei, Yp = yr * yr + yi * yi;
      this.Pr[k] = KEEP * this.Pr[k] + (1 - KEEP) * (er * yr + ei * yi); this.Pi[k] = KEEP * this.Pi[k] + (1 - KEEP) * (ei * yr - er * yi); this.Q[k] = KEEP * this.Q[k] + (1 - KEEP) * Yp;
      Y[k] = Math.max(Yp, Y[k] * 0.6); Es[k] = 0.7 * Es[k] + 0.3 * E;
      const r = Math.max(0, Es[k] - Nf[k]) / (Y[k] + 1e-6); // läckaget: låg percentil, eftersom rösten bara finns ibland
      if (Y[k] > Nf[k]) L[k] = Math.min(1, Math.max(1e-4, r < L[k] ? L[k] * 0.9 + r * 0.1 : L[k] * 1.012)); Nf[k] = Es[k] < Nf[k] ? 0.9 * Nf[k] + 0.1 * Es[k] : Nf[k] * 1.003;
      const R = OVER * (Math.max(L[k], MOVE * this.leak[(k / BAND) | 0]) * Y[k] + Nf[k]) + (unheard ? unheard[k >> 2] : 0), G = Math.max(0, 1 - R / (E + 1e-12)); S[k] = G * G * E; voice += S[k]; rest += R; if (k >= HIGH) { hv += S[k]; hr += R; }
    }
    // Rör sig telefonen följer resterna TV-ljudet på alla frekvenser samtidigt. En röst gör det bara på sina egna toner, så medianen i varje band är läckaget.
    for (let g = 0; g < this.leak.length; g++) { const m = this.tmp; for (let i = 0; i < BAND; i++) { const k = g * BAND + i; m[i] = k ? (this.Pr[k] ** 2 + this.Pi[k] ** 2) / (this.Q[k] ** 2 + 1e-12) : 0; } m.sort(); this.leak[g] = Math.min(1, m[BAND >> 1]); }
    this.snr = voice / rest; this.high = hv / hr; this.amp = Math.sqrt(voice) / W;
    a.fill(0); b.fill(0); for (let k = 5; k < TOP; k++) { const v = S[k] ** COMP; a[k] = v; a[N - k] = v; } fft.fwd(a, b); // självkorrelation av det rensade spektrumet
    const z = a[0]; if (!(z > 1e-9)) return null; const c = (l) => a[l] / z / Math.max(0.2, this.norm[l]);
    let m = 0; for (let l = MIN; l <= MAX; l++) { const v = c(l); if (v > m && v >= c(l - 1) && v >= c(l + 1)) m = v; } if (m <= 0) return null;
    let best = 0; for (let l = MIN; l <= MAX; l++) { const v = c(l); if (v > 0.88 * m && v >= c(l - 1) && v >= c(l + 1)) { best = l; break; } } if (!best) return null;
    const p = c(best - 1), q = c(best), r = c(best + 1), h = p - 2 * q + r; return { midi: 69 + 12 * Math.log2(16000 / (best + (h < 0 ? (0.5 * (p - r)) / h : 0)) / 440), clear: q, snr: this.snr, high: this.high, amp: this.amp };
  }
}
