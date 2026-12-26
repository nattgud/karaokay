// Synkljudet som TV:n spelar före låten: ett svagt, ljust glitter, som ett vindspel långt bort. Servern letar upp det i varje
// mobils mikrofonljud och mäter då hur sent TV:ns ljud kommer och hur starkt TV:n hörs i just den mobilen.
// Varje ton är lite ostämd, som i ett riktigt vindspel: annars liknar ljudet sig självt några millisekunder bort och mäts fel.
// Tonernas ordning upprepas aldrig, så ljudet passar bara på ett ställe även när det knappt hörs.
export const CHIRPS = [-4.0]; // sekunder i låttid
export const BAND = [2000, 6500]; // Hz: ovanför det mesta av prat och muller
const TONES = [2093, 2349.3, 2637, 3136, 3520, 4186, 4698.6, 5274, 6271.9], N = 56, STEP = 0.04, LEN = 0.09, AMP = 0.05, AIR = 0.015; // C-dur pentatonisk
// En svag vindpust under tonerna. Den täcker även de låga tonerna, så att servern hinner lära sig hur TV:n låter i rummet och kan räkna bort musiken från början.
function air() {
  const x = new Float32Array(Math.round((N * STEP + LEN) * 16000)); let s = 11, a = 0, b = 0, e = 0;
  for (let i = 0; i < x.length; i++) { s = (s * 16807) % 2147483647; a += 0.4 * ((s / 2147483647) * 2 - 1 - a); b += 0.03 * (a - b); x[i] = a - b; e += x[i] ** 2; }
  const g = AIR / Math.sqrt(e / x.length); for (let i = 0; i < x.length; i++) x[i] *= g * Math.sin((Math.PI * (i + 0.5)) / x.length) ** 0.5; return x; // mjukt in och ut
}

export function chirp(rate) {
  const out = new Float32Array(Math.round((N * STEP + LEN) * rate)); let s = 7, last = -1;
  for (let k = 0; k < N; k++) {
    let i; do { s = (s * 16807) % 2147483647; i = s % TONES.length; } while (i === last); last = i; s = (s * 16807) % 2147483647; const hz = TONES[i] * (1 + 0.026 * ((s / 2147483647) * 2 - 1)), swell = 0.5 + 0.5 * Math.sin((Math.PI * (k + 0.5)) / N), a = Math.ceil(k * STEP * rate), b = Math.min(out.length, Math.floor((k * STEP + LEN) * rate));
    for (let j = a; j < b; j++) { const t = j / rate - k * STEP; out[j] += AMP * swell * Math.min(1, t / 0.006) * (1 - t / LEN) ** 2 * Math.sin(2 * Math.PI * hz * t); }
  }
  const w = air(); for (let j = 0; j < out.length; j++) { const p = (j / rate) * 16000, i = Math.floor(p), f = p - i; out[j] += (w[i] || 0) * (1 - f) + (w[i + 1] || 0) * f; }
  return out;
}
