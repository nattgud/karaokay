// Komplex radix-2 FFT på plats. inv() skalar med 1/n.
export class FFT {
  constructor(n) {
    if (n & (n - 1)) throw new Error('FFT-längden måste vara en tvåpotens');
    this.n = n;
    this.cos = new Float64Array(n / 2); this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / n); this.sin[i] = Math.sin((2 * Math.PI * i) / n); }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
  }
  fwd(re, im) {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = i, k = 0; j < i + half; j++, k += step) {
        const c = cos[k], s = -sin[k], l = j + half;
        const xr = re[l] * c - im[l] * s, xi = re[l] * s + im[l] * c;
        re[l] = re[j] - xr; im[l] = im[j] - xi; re[j] += xr; im[j] += xi;
      }
    }
  }
  inv(re, im) {
    this.fwd(im, re);
    for (let i = 0; i < this.n; i++) { re[i] /= this.n; im[i] /= this.n; }
  }
}
