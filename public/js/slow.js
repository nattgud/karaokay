// Långsammare uppspelning med samma tonhöjd (WSOLA): korta bitar läggs om varandra där vågorna passar ihop.
// Alla spår klipps på samma ställen, så att sång och komp aldrig glider isär.
export class Slow {
  // tracks: [[kanal, …], …] med samma samplingstakt. rate: 0.5 är halva farten. pos: sekunder in i låten
  constructor(tracks, sr, rate, pos = 0) {
    this.x = tracks.map((c) => c.slice(0, 2)); this.sr = sr; this.rate = rate; this.start = Math.round(pos * sr); this.hop = Math.round(sr * 0.03); this.reach = Math.round(sr * 0.012); this.n = 0; this.last = null;
    this.fade = Float32Array.from({ length: this.hop }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.hop)); this.len = Math.max(...this.x.map((c) => c[0].length));
  }
  // Var nästa bit ska tas, nära want, så att den fortsätter vågen från from
  best(from, want) {
    const S = 6, H = this.hop, at = (p) => { let v = 0; for (const c of this.x) v += c[0][p] || 0; return v; }, a = []; for (let i = 0; i < H; i += S) a.push(at(from + i));
    const R = this.reach, b = new Float32Array(2 * R + H + 1), lo = want - R; for (let i = 0; i < b.length; i++) b[i] = at(lo + i);
    const fit = (o) => { let s = 0, e = 1e-6; for (let i = 0, k = o + R; i < a.length; i++, k += S) { s += a[i] * b[k]; e += b[k] * b[k]; } return s / Math.sqrt(e); }; let top = -Infinity, off = 0;
    for (let o = -R; o <= R; o += 4) { const f = fit(o); if (f > top) { top = f; off = o; } } const c = off; for (let o = Math.max(-R, c - 3); o <= Math.min(R, c + 3); o++) { const f = fit(o); if (f > top) { top = f; off = o; } } return want + off;
  }
  // Nästa bit ljud, minst secs sekunder. null när låten är slut
  next(secs) {
    const k = Math.ceil((secs * this.sr) / this.hop), H = this.hop; if (this.start + this.n * H * this.rate >= this.len) return null; const out = this.x.map((c) => c.map(() => new Float32Array(k * H)));
    for (let j = 0; j < k; j++, this.n++) { const want = Math.round(this.start + this.n * H * this.rate), p = this.last === null ? want : this.best(this.last, want), q = this.last;
      this.x.forEach((c, t) => c.forEach((x, h) => { const o = out[t][h], b = j * H; for (let i = 0; i < H; i++) { const w = this.fade[i]; o[b + i] = q === null ? x[p + i] || 0 : (x[q + i] || 0) * (1 - w) + (x[p + i] || 0) * w; } })); this.last = p + H; }
    return out;
  }
}
