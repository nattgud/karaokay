// Startsignalen som TV:n spelar före låten. Servern letar upp samma signal i varje mobils
// mikrofonljud och mäter då både fördröjningen och hur starkt TV:n hörs i just den mobilen.
// Ojämna mellanrum gör att signalen bara passar på ett ställe.
export const CHIRPS = [-4.0, -3.3, -2.45, -1.75]; // sekunder i låttid
const DUR = 0.22, F0 = 500, F1 = 3500, AMP = 0.5;

export function chirp(rate) {
  const n = Math.round(DUR * rate), out = new Float32Array(n), k = Math.log(F1 / F0);
  for (let i = 0; i < n; i++) {
    const t = i / rate, fade = Math.min(1, t / 0.015, (DUR - t) / 0.03);
    out[i] = AMP * fade * Math.sin((2 * Math.PI * F0 * DUR / k) * (Math.exp((k * t) / DUR) - 1));
  }
  return out;
}
