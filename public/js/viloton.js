// Vilotonen: tonen rösten hamnar på av sig själv i ett avslappnat Aah. Av den och låtens toner räknas ut vilken tonart som passar. Allt görs i telefonen.
const RATE = 16000, WIN = 1024, LO = 32, HI = 228; // 70 till 500 Hz
export const NEED = 1.6; // så många sekunder i följd ska tonen hållas
const UP = 5; // de flesta sjunger bekvämast ungefär fem halvtoner över vilotonen
const NEAR = 2; // mindre skillnad än så märks knappt: då får låten vara som den är

const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
// Tonhöjden i en bit ljud (MIDI, med decimaler), eller null om det inte är en tydlig ton
export function pitch(x) {
  let e = 0; for (const v of x) e += v * v; if (Math.sqrt(e / x.length) < 60) return null; // tyst
  const r = new Float32Array(HI + 2); let top = 0;
  for (let k = LO - 1; k <= HI + 1; k++) { let s = 0, m = 0; for (let i = 0; i + k < x.length; i++) { s += x[i] * x[i + k]; m += x[i] * x[i] + x[i + k] * x[i + k]; } r[k] = m ? (2 * s) / m : 0; }
  for (let k = LO; k <= HI; k++) if (r[k] >= r[k - 1] && r[k] > r[k + 1]) top = Math.max(top, r[k]);
  if (top < 0.8) return null; for (let k = LO; k <= HI; k++) if (r[k] >= r[k - 1] && r[k] > r[k + 1] && r[k] > top * 0.92) { const d = r[k - 1] - 2 * r[k] + r[k + 1], p = k + (d ? (r[k - 1] - r[k + 1]) / (2 * d) : 0); return 69 + 12 * Math.log2(RATE / p / 440); } // den första höga toppen: annars hamnar det en oktav fel
  return null;
}
// Lyssnar tills en ton hållits stadigt. add() tar 16 kHz-ljud och ger { part: 0–1, midi: svaret när det är klart }
export class Steady {
  constructor() { this.x = new Float32Array(WIN); this.n = 0; this.run = []; this.miss = 0; this.time = 0; }
  add(pcm) {
    for (const v of pcm) { this.x[this.n++] = v; if (this.n < WIN) continue; const m = pitch(this.x); this.x.copyWithin(0, WIN / 2); this.n = WIN / 2; this.time += WIN / 2 / RATE; this.step(m); }
    const all = (NEED * RATE) / (WIN / 2), done = this.run.length >= all; return { part: Math.min(1, this.run.length / all), midi: done ? mid(this.run.slice(this.run.length >> 2)) : null }; // början räknas bort: där glider rösten in
  }
  step(m) {
    if (m === null || (this.run.length && Math.abs(m - mid(this.run.slice(-12))) > 1.5)) { if (++this.miss > 5) { this.run = []; this.miss = 0; } return; }
    this.miss = 0; this.run.push(m); if (this.run.length > 12 && Math.abs(m - this.run.at(-12)) > 1.5) this.run = this.run.slice(-6); // glider för mycket
  }
}
// Mitten av låtens toner. Långa toner väger mer, och enstaka ytterligheter räknas inte.
export function middle(notes) {
  const l = (notes || []).filter((n) => !n.g && Number.isFinite(n.m) && n.d > 0).sort((a, b) => a.m - b.m), sum = l.reduce((a, n) => a + n.d, 0); if (!l.length) return null;
  const at = (p) => { let c = 0; for (const n of l) { c += n.d; if (c >= sum * p) return n.m; } return l.at(-1).m; }; return +((at(0.1) + at(0.95)) / 2).toFixed(1);
}
// Så många halvtoner bör låten flyttas. Spelet struntar i oktaver, så närmaste håll räcker.
export function fit(center, voice) { const d = (((voice + UP - center) % 12) + 18) % 12 - 6, k = Math.round(d); return Math.abs(d) <= NEAR ? 0 : k; }
