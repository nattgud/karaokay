// Mobilen mäter sin egen mikrofon: den spelar två korta svep och ser hur lång tid det tar innan de hörs i mikrofonen.
// Servern mäter hela vägen från TV:n till mobilens ljud. Dras mikrofonens del bort återstår när ljudet faktiskt hörs i rummet, och då ska bilden visas.
const RATE = 16000, LEN = 0.3, F0 = 1500, F1 = 5500, AMP = 0.3, FAR = 0.7;
export const GAP = 0.8, LAST = GAP + FAR + LEN; // sekunder mellan svepen, och så länge behöver mikrofonen lyssna
export const LOW = 0.03, HIGH = 0.2; // rimliga värden för en telefons mikrofon

export function sweep(rate) {
  const x = new Float32Array(Math.round(LEN * rate)); for (let i = 0; i < x.length; i++) { const t = i / rate; x[i] = AMP * Math.sin(Math.PI * i / x.length) ** 2 * Math.sin(2 * Math.PI * (F0 * t + ((F1 - F0) * t * t) / (2 * LEN))); } return x;
}
// x: ljudet från mikrofonen (16 kHz) från och med tiden from. at: när svepet började spelas, samma klocka. Ger tiden då det hörs, eller null
function find(x, from, at) {
  const s = sweep(RATE), a = Math.round((at - from) * RATE), n = Math.round(FAR * RATE); if (a < 0 || a + n + s.length > x.length) return null;
  let best = 0, k = 0, sum = 0; for (let i = 0; i < n; i++) { let c = 0; for (let j = 0; j < s.length; j++) c += x[a + i + j] * s[j]; c = Math.abs(c); sum += c; if (c > best) { best = c; k = i; } }
  return best > (sum / n) * 9 ? from + (a + k) / RATE : null; // ett tydligt svep, inte brus eller prat
}
// Tiden från det att svepet spelas till att det syns i mikrofonens ljud, i sekunder. Båda svepen måste ge samma svar.
export function trip(x, from, at) {
  const a = find(x, from, at), b = find(x, from, at + GAP); if (a === null || b === null) return null; const p = a - at, q = b - at - GAP; return Math.abs(p - q) < 0.012 ? (p + q) / 2 : null;
}
