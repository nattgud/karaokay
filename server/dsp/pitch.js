// Tonhöjd med YIN. Ger { midi, clear } där clear är 0–1, eller null om ingen ton hörs.
const RATE = 16000, MIN = 16, MAX = 230; // 70–1000 Hz
export const WINDOW = 1024, QUICK = 640; // poängen mäts noggrant på 64 ms, bilden snabbt på 40 ms
const d = new Float64Array(MAX + 2);

export function pitch(x) {
  const w = x.length - MAX - 1; let sum = 0, best = -1;
  d[0] = 1;
  for (let l = 1; l <= MAX + 1; l++) {
    let s = 0; for (let i = 0; i < w; i++) { const e = x[i] - x[i + l]; s += e * e; }
    sum += s; d[l] = sum > 0 ? (s * l) / sum : 1;
  }
  for (let l = MIN; l <= MAX; l++) if (d[l] < 0.15) { while (l < MAX && d[l + 1] < d[l]) l++; best = l; break; }
  if (best < 0) { let m = 0.35; for (let l = MIN; l <= MAX; l++) if (d[l] < m) { m = d[l]; best = l; } }
  if (best < 0) return null;
  const a = d[best - 1], b = d[best], c = d[best + 1], q = a - 2 * b + c, lag = best + (q > 0 ? (0.5 * (a - c)) / q : 0);
  return { midi: 69 + 12 * Math.log2(RATE / lag / 440), clear: 1 - b };
}
