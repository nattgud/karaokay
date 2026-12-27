// Redigerarens analys: rutnät efter låtens takt, och jämförelse mellan tonerna och originalsångarens röst (contour).
import { NAMES } from './chords.js';
import { flat } from './vibrato.js';
export const r3 = (x) => Math.round(x * 1000) / 1000, name = (m) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], end = (n) => n.t + n.d, clampM = (m) => Math.max(24, Math.min(100, m));
export const signed = (d) => ((((d + 6) % 12) + 12) % 12) - 6;

// ---------- Rutnätet ----------
export class Grid {
  constructor(s) {
    const B = [...(s.beats || [])].sort((a, b) => a - b), gap = B.length > 1 ? mid(B.slice(1).map((b, i) => b - B[i])) : 60 / (s.bpm || 120); if (!B.length) B.push(0); let front = 0;
    while (B[0] > 0) { B.unshift(B[0] - gap); front++; } while (B.at(-1) < s.duration + gap) B.push(B.at(-1) + gap); this.b = B;
    // Takten börjar oftast där ackorden byts
    const w = [0, 0, 0, 0]; for (const c of s.chords || []) { const i = this.at(c.t + gap / 2); if (Math.abs(B[i] - c.t) < gap * 0.3) w[i % 4] += Math.min(c.d, gap * 4); } this.first = w.indexOf(Math.max(...w));
  }
  at(t) { let a = 0, z = this.b.length - 2; while (a < z) { const m = (a + z + 1) >> 1; if (this.b[m] <= t) a = m; else z = m - 1; } return a; }
  near(t, div) { const i = this.at(t), l = this.b[i + 1] - this.b[i]; return this.b[i] + (Math.round(((t - this.b[i]) / l) * div) / div) * l; }
  step(t, div) { const i = this.at(t); return (this.b[i + 1] - this.b[i]) / div; }
  bar(i) { return (((i - this.first) % 4) + 4) % 4 === 0; }
  place(t) { const i = this.at(t + 1e-4), k = i - this.first; return `takt ${Math.floor(k / 4) + 1 + (this.first ? 1 : 0)}, slag ${(((k % 4) + 4) % 4) + 1}`; }
  lines(a, z, div) { const out = []; for (let i = this.at(Math.max(this.b[0], a)); i < this.b.length - 1 && this.b[i] < z; i++) for (let k = 0; k < div; k++) { const t = this.b[i] + ((this.b[i + 1] - this.b[i]) * k) / div; if (t >= a && t <= z) out.push({ t, k: k ? 0 : this.bar(i) ? 2 : 1, i }); } return out; }
}

// ---------- Sången ----------
const words = (s) => (s.lyrics || []).flatMap((l) => l.words);
export function sung(s, a, b) { const v = []; if (!s.contour) return v; const c = flat(s.contour); // vibrato räknas efter sin mitt
  for (let i = Math.max(0, Math.ceil(a / c.hop)); i < c.midi.length && i * c.hop < b; i++) if (c.midi[i] !== null) v.push(c.midi[i] - (s.tuning || 0)); return v; }
// Tonen som sjungs under en ton: { m, cover: så stor del som hörs, wide: hur mycket den rör sig }
export function heard(s, n) { const e = Math.min(0.05, n.d / 5), v = sung(s, n.t + e, end(n) - e * 0.5); if (v.length < 3) return { m: null, cover: 0, wide: 9 }; const m = mid(v); return { m, cover: (v.length * s.contour.hop) / Math.max(0.02, n.d - 1.5 * e), wide: mid(v.map((x) => Math.abs(x - m))) }; }
// Sammanhängande sång mellan a och b. Små glapp är konsonanter.
export function runs(s, a = 0, b = s.duration, hole = 0.06) { const c = s.contour, out = []; if (!c) return out; let r = null; for (let i = Math.max(0, Math.ceil(a / c.hop)); i < c.midi.length && i * c.hop < b; i++) { if (c.midi[i] === null) continue; const t = i * c.hop; if (r && t - r.z <= hole + c.hop * 1.01) r.z = t; else out.push((r = { a: t, z: t })); } return out.map((x) => ({ a: r3(x.a), z: r3(Math.min(b, x.z + c.hop)) })); }
export function edges(s) { const e = runs(s).flatMap((r) => [r.a, r.z]); for (const w of words(s)) e.push(w.t); return e.sort((x, y) => x - y); }

// Gör toner av sången mellan a och b: ny ton när rösten byter ton, efter en paus eller vid ett nytt ord
export function transcribe(s, a, b) {
  const out = []; if (!s.contour) return out; const c = flat(s.contour), W = words(s).map((w) => w.t);
  for (const r of runs(s, a, b)) {
    let cur = null, off = []; const put = () => { if (cur?.v.length) out.push({ t: cur.t, z: cur.z, v: cur.v }); };
    for (let i = Math.round(r.a / c.hop); i * c.hop < r.z - 1e-6; i++) {
      const v = c.midi[i]; if (v === null) continue; const t = i * c.hop, x = v - (s.tuning || 0); if (cur && t - cur.t > 0.12 && W.some((w) => w > t - c.hop && w <= t)) { cur.v.push(...off.map((o) => o.x)); off = []; put(); cur = null; }
      if (!cur) { cur = { t, z: t + c.hop, v: [x] }; continue; } const m = mid(cur.v.slice(-15));
      if (Math.abs(x - m) > 0.65) { off.push({ t, x }); if (off.length >= 4 && Math.max(...off.map((o) => o.x)) - Math.min(...off.map((o) => o.x)) < 1.2) { cur.z = off[0].t; put(); cur = { t: off[0].t, z: t + c.hop, v: off.map((o) => o.x) }; off = []; } else if (off.length > 8) off.shift(); } else { cur.v.push(x); off = []; }
      cur.z = t + c.hop;
    } put();
  }
  const L = out.map((n) => ({ t: r3(n.t), d: r3(n.z - n.t), m: clampM(Math.round(mid(n.v))), e: 1 })), join = [];
  for (const n of L) { const p = join.at(-1), near = p && n.t - end(p) < 0.05; if (near && (n.d < 0.09 || (p.m === n.m && !W.some((w) => Math.abs(w - n.t) < 0.05)))) p.d = r3(end(n) - p.t); else if (near && p.d < 0.09) { n.d = r3(end(n) - p.t); n.t = p.t; join[join.length - 1] = n; } else join.push(n); }
  return join.filter((n) => n.d >= 0.08);
}

// ---------- Verktyg ---------- L: tonerna som ska ändras (samma objekt som i s.notes). Ger antalet ändrade.
export function tidy(s) { s.notes.sort((a, b) => a.t - b.t); for (let i = 1; i < s.notes.length; i++) { const p = s.notes[i - 1], n = s.notes[i]; if (end(p) > n.t + 1e-6) p.d = r3(n.t - p.t); } s.notes = s.notes.filter((n) => n.d >= 0.03); }
const put = (n, x) => { let c = false; for (const k in x) if (Math.abs(n[k] - x[k]) > 0.004) { n[k] = k === 'm' ? x[k] : r3(x[k]); c = true; } if (c && 'm' in x) { n.e = 1; delete n.u; } return c; }; // e = rättad: sätts bara när tonhöjden ändras, för sådana toner låter spelet vara i fred
export const toVoice = (n, h) => { const d = h.m - n.m; return clampM(n.m + Math.round(Math.abs(d) < 6 ? d : signed(d))); }; // en hel oktav fel spelar ingen roll för poängen, så oktaven får vara kvar
export function pitch(s, L) { let k = 0; for (const n of L) { if (n.g) continue; const h = heard(s, n); if (h.cover > 0.4 && h.wide < 0.6 && Math.abs(signed(h.m - n.m)) > 0.6 && put(n, { m: toVoice(n, h) })) k++; } return k; }
export function timing(s, L) { // börjar och slutar där rösten gör det
  const R = runs(s), W = words(s).map((w) => w.t), all = [...s.notes].sort((a, b) => a.t - b.t); let k = 0; for (const n of L) {
    const i = all.indexOf(n), lo = i > 0 ? end(all[i - 1]) : 0, hi = all[i + 1]?.t ?? s.duration, near = (t, list, w) => { let b = null; for (const x of list) if (Math.abs(x - t) < w && (b === null || Math.abs(x - t) < Math.abs(b - t))) b = x; return b; };
    const a = near(n.t, [...R.map((r) => r.a), ...W], 0.16) ?? n.t, z = near(end(n), R.map((r) => r.z), 0.2) ?? end(n), t = Math.max(a, Math.min(lo, n.t)), e = Math.min(z, Math.max(hi, end(n))); if (e - t > 0.08 && put(n, { t, d: e - t })) k++;
  } tidy(s); return k;
}
export function quantize(s, L, grid, div) { let k = 0; for (const n of L) { const t = Math.max(0, grid.near(n.t, div)), z = Math.max(grid.near(end(n), div), t + grid.step(t, div)); if (put(n, { t, d: z - t })) k++; } const S = new Map(); for (const n of [...s.notes].sort((a, b) => b.d - a.d)) if (L.includes(n)) { const q = `${n.t}`; if (S.has(q)) s.notes = s.notes.filter((x) => x !== n); else S.set(q, n); } tidy(s); return k; } // två på samma plats: den längsta blir kvar
export function toKey(s, L) { const S = new Set(s.key.pcs), ok = (m) => S.has(((m % 12) + 12) % 12); let k = 0; for (const n of L) { if (n.g || ok(n.m)) continue; const h = heard(s, n), up = ok(n.m + 1), dn = ok(n.m - 1), to = up && (!dn || (h.m !== null && signed(h.m - n.m) > 0)) ? 1 : dn ? -1 : 0; if (to && put(n, { m: n.m + to })) k++; } return k; }
export function join(s, L) { const l = L.filter((n) => !n.g).sort((a, b) => a.t - b.t); if (l.length < 2) return null; const w = l.reduce((a, n) => a + n.d, 0); let h = 0; const m = [...l].sort((a, b) => a.m - b.m).find((n) => (h += n.d) >= w / 2).m, n = { t: l[0].t, d: r3(end(l.at(-1)) - l[0].t), m, e: 1 }; s.notes = s.notes.filter((x) => !l.includes(x) && !(x.t >= n.t && end(x) <= end(n))); s.notes.push(n); tidy(s); return n; }
export function smooth(s, L) { // korta spillror går in i grannen, och delade likadana toner blir hela
  const S = new Set(L), W = words(s).map((w) => w.t); let k = 0; s.notes.sort((a, b) => a.t - b.t); for (let i = 0; i < s.notes.length; i++) {
    const n = s.notes[i], p = s.notes[i - 1], q = s.notes[i + 1]; if (!S.has(n) || n.g) continue; const word = W.some((w) => Math.abs(w - n.t) < 0.08), pOk = p && !p.g && n.t - end(p) < 0.08, qOk = q && !q.g && q.t - end(n) < 0.08;
    if (pOk && ((p.m === n.m && !word) || n.d < 0.1)) { p.d = r3(end(n) - p.t); s.notes.splice(i--, 1); k++; } else if (qOk && n.d < 0.1) { q.d = r3(end(q) - n.t); q.t = n.t; s.notes.splice(i--, 1); k++; }
  } return k;
}
// Samma text sjungs oftast likadant. Kopierar tonerna i de markerade raderna till de andra ställena med samma text.
export function repeats(s, L) {
  if (!L.length) return []; const key = (l) => l.words.map((w) => w.w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).join(' '), Y = s.lyrics || [], a = Math.min(...L.map((n) => n.t)), z = Math.max(...L.map(end)), I = Y.map((l, i) => (L.some((n) => { const o = Math.min(end(n), l.t + l.d) - Math.max(n.t, l.t); return o > n.d * 0.4; }) ? i : -1)).filter((i) => i >= 0); if (!I.length) return []; const f = I[0], k = I.at(-1) - f + 1, out = [];
  for (let i = 0; i + k <= Y.length; i++) { if (i + k > f && i < f + k) continue; if (!Array.from({ length: k }, (_, j) => key(Y[i + j]) === key(Y[f + j])).every(Boolean)) continue; const d = mid(Array.from({ length: k }, (_, j) => Y[i + j].words.map((w, q) => w.t - Y[f + j].words[q].t)).flat()); if (a + d >= 0 && z + d <= s.duration) { out.push({ d, a: r3(a + d), z: r3(z + d) }); i += k - 1; } } return out;
}
export function spread(s, L, R) { for (const r of R) { s.notes = s.notes.filter((n) => { const m = n.t + n.d / 2; return m < r.a || m > r.z; }); for (const n of L) { const { u, ...x } = n; s.notes.push({ ...x, t: r3(n.t + r.d), e: 1 }); } } tidy(s); return R.length; }

// ---------- Hur säker är tonen? ---------- { v: 4 rättad, 3 säker, 2 ganska säker, 1 osäker, 0 går inte att bedöma, why }.
export function trust(s, n) {
  if (n.g) return { v: 0, why: 'bara rytmen räknas' }; if (n.e) return { v: 4, why: 'ändrad i redigeraren' }; if (!s.contour) return n.u ? { v: 1, why: 'analysen var osäker' } : { v: 0, why: 'går inte att bedöma' };
  const h = heard(s, n); if (h.m === null || h.cover < 0.3) return { v: 1, why: 'sången hörs knappt här' }; const off = Math.abs(signed(h.m - n.m)), why = [off > 0.8 && 'sången ligger på en annan ton', n.u && 'analysen var osäker', off > 0.4 && off <= 0.8 && 'sången ligger mellan två toner', h.wide > 0.45 && 'rösten glider', h.cover < 0.65 && 'sången hörs bara delvis', n.d < 0.12 && 'mycket kort ton'].filter(Boolean);
  return { v: off > 0.8 || n.u || why.length > 1 ? 1 : why.length ? 2 : 3, why: why[0] || 'sången hörs tydligt på tonen' };
}

// ---------- Troliga fel ---------- { id, t, d, text, sure, n: tonen, fix(s): rättar }
export function review(s) {
  const out = [], W = words(s), said = (a, b) => W.some((w) => w.t < b + 0.1 && w.t + w.d > a - 0.1), S = new Set(s.key.pcs), add = (type, t, d, text, sure, n, fix) => out.push({ id: `${type}:${t.toFixed(2)}:${n?.m ?? ''}`, type, t, d, text, sure, n, fix }); if (!s.contour) return out;
  s.notes.forEach((n, i) => {
    if (n.g || n.e) return; const h = heard(s, n), diff = h.m === null ? 0 : signed(h.m - n.m), p = s.notes[i - 1], q = s.notes[i + 1];
    if (h.cover < 0.1 && !said(n.t, end(n))) return add('extra', n.t, n.d, 'Här finns en ton, men ingen sjunger.', n.d < 0.4, n, (x) => { x.notes = x.notes.filter((y) => y !== n); });
    if (n.d < 0.09 && ((p && n.t - end(p) < 0.06) || (q && q.t - end(n) < 0.06))) return add('short', n.t, n.d, 'En mycket kort ton. Den hör nog ihop med grannen.', true, n, (x) => smooth(x, [n]));
    if (h.cover > 0.5 && n.d >= 0.12 && h.wide < 0.5 && Math.abs(diff) >= 0.8) return add('pitch', n.t, n.d, `Tonen är ${name(n.m)}, men det låter som ${name(toVoice(n, h))}.`, h.cover > 0.7 && h.wide < 0.3 && Math.abs(diff) < 5, n, (x) => pitch(x, [n]));
    if (!S.has(((n.m % 12) + 12) % 12) && h.m !== null && Math.abs(diff) > 0.35) { const to = n.m + Math.sign(diff); if (S.has(((to % 12) + 12) % 12)) add('key', n.t, n.d, `${name(n.m)} ligger utanför tonarten. Det är nog ${name(to)}.`, false, n, () => put(n, { m: to })); }
  });
  let i = 0; const N = [...s.notes].sort((a, b) => a.t - b.t); for (const r of runs(s, 0, s.duration, 0.1)) { // sång utan toner
    let a = r.a; const gap = (z) => { if (z - a < 0.25) return; const v = sung(s, a, z), L = v.length * s.contour.hop > (z - a) * 0.6 && said(a, z) ? transcribe(s, a, z) : []; if (L.length && L.length <= Math.ceil((z - a) / 0.15)) add('miss', a, z - a, `Här sjungs det, men ${L.length > 1 ? 'tonerna saknas' : 'tonen saknas'}.`, false, null, (x) => { x.notes.push(...L.map((n) => ({ ...n }))); tidy(x); }); };
    while (i < N.length && end(N[i]) <= r.a) i++; for (let k = i; k < N.length && N[k].t < r.z; k++) { gap(N[k].t); a = Math.max(a, end(N[k])); } gap(r.z);
  }
  return out.sort((a, b) => a.t - b.t);
}
