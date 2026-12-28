// Lär sig hur starkt mobilen hör TV:n och rummet när ingen sjunger. Growl, rap och tal har ingen ton att känna igen, så där måste rösten
// vara klart starkare än så. Annars räknas resterna av TV-ljudet som en röst, och den som är tyst får poäng.
const LO = 0.01, STEP = 1.06, N = 200; // styrkan mot musiken, i steg om en halv decibel
const ON = 2.4, STAY = 1.5, ENOUGH = 125; // så mycket starkare för att börja räknas och för att fortsätta, och så många mätningar (2 s) innan uppehållen räcker som mått
const FADE = 750; // var tolfte sekund väger det gamla hälften
const slot = (r) => Math.max(0, Math.min(N - 1, Math.round(Math.log(Math.max(r, LO) / LO) / Math.log(STEP))));
class Hist { constructor() { this.h = new Float64Array(N); this.n = 0; } fade() { for (let i = 0; i < N; i++) this.h[i] /= 2; this.n /= 2; } add(r) { this.h[slot(r)]++; this.n++; } at(q) { let c = 0; for (let i = 0; i < N; i++) if ((c += this.h[i]) > q * this.n) return LO * STEP ** i; return LO; } }
export class Quiet {
  constructor() { this.gaps = new Hist(); this.all = new Hist(); this.on = false; this.n = 0; this.base = this.known = null; }
  // r: ljudet som blev kvar mot musikens styrka. gap: ingen ska sjunga nu
  add(r, gap) { this.all.add(r); if (gap) this.gaps.add(r); if (this.n++ % FADE === FADE - 1) { this.all.fade(); this.gaps.fade(); } if (this.n % 16 || this.all.n < ENOUGH) return;
    const low = 1.5 * this.all.at(0.2); if (this.gaps.n >= ENOUGH) this.base = this.known = Math.min(this.gaps.at(0.5), 1.4 * low); // den som sjunger för sig själv i uppehållen höjer inte ribban
    else this.base = this.known === null ? low : Math.max(this.known, Math.min(low, this.known * 2.5)); } // utan uppehåll: mobilen kan ha skruvat upp ljudet sedan sist
  voice(r) { return (this.on = this.base === null ? this.on : r > this.base * (this.on ? STAY : ON)); }
}
