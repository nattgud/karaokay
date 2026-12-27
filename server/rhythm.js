// Growl, skrik, rap och tal har ingen ton att pricka. Sådana rader blir taktrader (g): där räknas det att rösten kommer in rätt, inte vilken ton den har.
import { VoicePitch } from './dsp/voice.js';

export const VERSION = 2;
const NOISE = 0.18; // så otydlig är tonen i growl. Stämsång ligger på 0,22 eller mer
const PITCHED = 0.45; // i sjungna rader finns en tydlig ton minst 65 % av tiden, i growlade oftast under 40 %

// Hittar när rösten slår till: efter tystnad, eller tydligt starkare än nyss. Samma regel för originalet och för den som sjunger.
export class Strikes {
  constructor() { this.e = [0, 0, 0]; this.last = -9; }
  add(t, voice, amp) {
    const e = this.e, now = voice ? amp : 0, low = Math.min(...e), up = now > 0 && now > low * RISE && now >= e.at(-1) && t - this.last > 0.13; e.push(now); if (e.length > 7) e.shift(); if (up) { this.last = t; e.fill(now); } return up; // efter ett slag måste rösten sjunka innan nästa räknas
  }
}
const RISE = 1.6, HOP = 256, WIN = 1024;

// ear: tonkurvan för all sång, innan huvudsångaren skildes från kören. Den modellen hittar toner även i growl, så här duger bara den gamla.
// V: sångspåret, 16 kHz. Ger låten med nya toner.
export async function rhythm(song, V) {
  const c = song.ear || song.contour, done = { ...song, rhythm: VERSION }; if (!c?.midi?.length || !song.lyrics?.length || !V?.length) return done;
  const h = c.hop, M = c.midi, n = Math.round(h * 16000), R = new Float32Array(M.length); for (let i = 0; i < R.length; i++) { let e = 0; for (let k = i * n; k < (i + 1) * n && k < V.length; k++) e += V[k] * V[k]; R[i] = Math.sqrt(e / n); }
  const loud = Float32Array.from(R).sort()[Math.floor(R.length * 0.9)] * 0.2, k = Math.max(1, Math.round(0.05 / h)), still = (i) => M[i] && M[i - k] && M[i + k] && Math.abs(M[i] - M[i - k]) < 0.7 && Math.abs(M[i] - M[i + k]) < 0.7; if (!loud) return done;
  const look = (a, b) => { let all = 0, tone = 0, calm = 0; for (let i = Math.max(0, Math.round(a / h)); i < b / h && i < M.length; i++) if (R[i] > loud) { all++; if (M[i]) tone++; if (still(i)) calm++; } return { all, tone: tone / Math.max(1, all), calm: calm / Math.max(1, all) }; };
  const L = song.lyrics.map((l) => { const x = { all: 0, tone: 0, calm: 0 }; for (const w of l.words) { const q = look(w.t, w.t + w.d); x.all += q.all; x.tone += q.tone * q.all; x.calm += q.calm * q.all; } return { ...x, tone: x.tone / Math.max(1, x.all), calm: x.calm / Math.max(1, x.all) }; });
  const near = (i) => { let a = 0, s = 0; for (let j = Math.max(0, i - 4); j <= i + 4 && j < L.length; j++) { a += L[j].all; s += L[j].calm * L[j].all; } return s / Math.max(1, a); };
  // Flera stämmor på en gång saknar också en tydlig ton, men klingar ändå. Growl och viskningar är brus.
  const ear = new VoicePitch(WIN), x = new Float64Array(WIN), none = new Float64Array(WIN), rough = [];
  for (let i = 0; i < L.length; i++) { rough[i] = false; if (L[i].all < 6 || L[i].tone >= PITCHED) continue; const c = []; for (const w of song.lyrics[i].words) for (let j = Math.round(w.t / h); j < (w.t + w.d) / h; j++) { const a = Math.round(j * h * 16000) - WIN / 2; if (!(R[j] > loud) || a < 0 || a + WIN > V.length) continue; for (let q = 0; q < WIN; q++) x[q] = V[a + q] / 32768; const r = ear.run(x, none); if (r) c.push(r.clear); } rough[i] = c.length > 4 && c.sort((a, b) => a - b)[c.length >> 1] < NOISE; if (i % 4 === 0) await new Promise((ok) => setImmediate(ok)); }
  const toneless = L.map((x, i) => x.all >= 6 && (rough[i] || (x.calm < 0.12 && near(i) < 0.05))); if (toneless.filter(Boolean).length < Math.max(2, L.length * 0.2)) return done; // rap: tonen glider hela tiden, rad efter rad. Enstaka rader är bara andning och konsonanter
  const words = []; song.lyrics.forEach((l, i) => { const x = L[i], line = toneless[i]; if (x.all < 6) return;
    for (const w of l.words) { const q = look(w.t, w.t + w.d); if (q.all * h < 0.05) continue; if (line || (x.tone < 0.65 && q.tone < 0.2)) words.push(w); } });
  if (words.length < 6) return done; // enstaka ord är andning eller konsonanter
  words.sort((a, b) => a.t - b.t);
  const sung = song.notes.filter((x) => x.e || !words.some((w) => x.t + x.d / 2 > w.t - 0.05 && x.t + x.d / 2 < w.t + w.d + 0.05)), ms = sung.filter((x) => !x.u).map((x) => x.m).sort((a, b) => a - b), mid = ms.length > 8 ? ms[ms.length >> 1] : 57, out = [];
  // Ett taktslag för varje gång originalsångaren slår till, funnet med samma lyssnare som hör den som sjunger
  const hit = new Strikes(); let q = 0, on = false, count = 0, open = null;
  for (let a = Math.max(0, Math.round((words[0].t - 1) * 16000 / HOP)) * HOP; a + WIN <= V.length; a += HOP) {
    const t = (a + WIN / 2) / 16000; while (q < words.length && words[q].t + words[q].d + 0.1 < t) q++; if (q >= words.length && !open) break; if (words[q] && words[q].t - 0.6 > t && !open) continue; // hoppa över det som inte är growl
    let e = 0; for (let i = 0; i < WIN; i++) { x[i] = V[a + i] / 32768; if (i >= WIN - 2 * HOP) e += V[a + i] ** 2; } ear.run(x, none); on = Math.sqrt(e / (2 * HOP)) > loud * (on ? 0.6 : 1); const up = hit.add(t, on, ear.amp), inside = words[q] && words[q].t - 0.15 <= t && t <= words[q].t + words[q].d + 0.1;
    if (open && (up || !on || t - open.t > 2)) { open.d = +(t - open.t - (up ? 0.03 : 0)).toFixed(3); if (open.d >= 0.08) out.push(open); open = null; }
    if (up && inside) { const ch = song.chords.find((y) => t < y.t + y.d && t >= y.t - 0.1), root = ch?.pcs?.[0] ?? song.key?.root ?? 0; open = { t: +t.toFixed(3), d: 0, m: mid + ((((root - mid) % 12) + 18) % 12) - 6, g: 1 }; } // höjden följer bara ackordet, så att det ser rimligt ut
    if (++count % 200 === 0) await new Promise((ok) => setImmediate(ok)); // den som sjunger just nu ska inte störas
  }
  const free = sung.filter((x) => !out.some((g) => x.t < g.t + g.d && x.t + x.d > g.t)); return { ...done, was: song.notes, notes: [...free, ...out].sort((a, b) => a.t - b.t) };
}
// Färre slag på lättare nivåer: ord som kommer tätt blir ett
export function fewer(G, level) {
  const gap = { easy: 0.45, normal: 0.25, hard: 0 }[level] ?? 0.25, out = []; for (const n of G) { const p = out.at(-1); if (p && n.t - p.t < gap && n.t - p.t - p.d < 0.15) p.d = +(n.t + n.d - p.t).toFixed(3); else out.push({ ...n }); } return out;
}
