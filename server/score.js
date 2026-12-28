// Poängen är procent av låten: varje ton i sången är värd sin längd, och ger full pott om den träffas rätt och i takt.
// 100 % = hela sången prickad. Stil läggs ovanpå: egna toner som passar ackordet eller skalan, medan det sjungs
// och i uppehållen (solon, intro, mellanspel). Stilen skalas med procenten, så den som prickar halva låten får halva stilen, och den som bara hittar på eget får ingen.
import { Strikes } from './rhythm.js';
import { HOP } from './dsp/singer.js';
import { noteParts } from '../public/js/parts.js';

// Svårighetsgrad. Lätt förlåter mest. Svår kräver att man kan sjunga. Inställt efter en riktig inspelning där drygt en tredjedel av tonerna var mer eller mindre falska: 90 på lätt, 70 på medel, 49 på svår.
// zero: så många halvtoner fel ger noll. ramp: från noll till full poäng. pure: hur snällt renheten bedöms. beat: hur snällt takten bedöms.
// curve: hur mycket en halvbra ton kostar (1 = i proportion, högre = mer). fill: så stor del av tonen måste höras (konsonanter och andning får plats). hole: så långa luckor (s) fylls i. bad: minus för fel ton mitt i melodins. snap: så mycket av felet som syns på TV:n
export const LEVELS = {
  easy: { zero: 1.5, ramp: 1.1, curve: 1.5, pure: 1.6, beat: 1.5, fill: .55, hole: .2, bad: 1, snap: 0.2 },
  normal: { zero: .8, ramp: .6, curve: 2, pure: 1, beat: 1, fill: .6, hole: .14, bad: 1, snap: 0.45 },
  hard: { zero: .5, ramp: .32, curve: 2, pure: .7, beat: .6, fill: .7, hole: .08, bad: 1.5, snap: 1 },
};
const VIB = { share: 0.25, most: 0.05, min: 0.5, from: 0.25, hold: 0.25 }; // vibrato på melodins ton: vad det är värt mot en egen stämma, taket som del av låten, kortaste tonen (s), var i tonen det börjar räknas, och hur länge det måste hållas (s)
export const STYLE = 30; // så många procent kan stil och vibrato som mest ge ovanpå
export const OPEN = 2.5; // så långt uppehåll i sången (s) är fritt fram: där får man hitta på eget till ackorden
const SOLO = { worth: 0.6, most: 0.2, loud: 0.5 }; // i uppehållen finns ingen melodi att hålla emot: där är en egen ton värd lite mindre, och bara så stor del av sången kan fyllas på så. loud: så stark mot sångarens vanliga röst, annars kan det vara TV:ns musik som hörs
const FAR = 2.3; // en egen ton ligger minst så långt (halvtoner) från melodins. Närmare än så är det en falsk ton, inte en stämma
const PITCH = 0.75, BEAT = 0.3, OWN = { chord: 0.95, scale: 0.6 }; // tonens del av varje ton (resten är takten), och vad en egen ton i rätt takt är värd i stället för melodins
const clamp = (x) => Math.max(0, Math.min(1, x));
export const fold = (d) => { d = ((d % 12) + 12) % 12; return Math.min(d, 12 - d); }; // oktaven spelar ingen roll
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

// Sista elementet med .t (eller värdet) <= t
const at = (list, t, get = (x) => x.t) => {
  let a = 0, b = list.length - 1, r = -1;
  while (a <= b) { const m = (a + b) >> 1; if (get(list[m]) <= t) { r = m; a = m + 1; } else b = m - 1; }
  return r;
};

export class Scorer {
  constructor(song, level = 'normal', part = null) { // part: 'a' eller 'b' i en duett
    this.lv = LEVELS[level] || LEVELS.normal;
    this.s = song; this.tuning = song.tuning || 0; this.scale = new Set(song.key.pcs);
    const parts = part && noteParts(song); this.mine = part ? song.notes.filter((_, i) => parts[i].includes(part)) : song.notes; this.theirs = part ? song.notes.filter((_, i) => !parts[i].includes(part)) : [];
    // Osäkra toner (u) från analysen räknas varken för eller emot
    this.slots = this.mine.filter((n) => !n.u).map((n, i, l) => ({ n, w: Math.min(1.5, Math.max(0.15, n.d)), gap: !i || n.t - l[i - 1].t - l[i - 1].d > 0.15, good: 0, len: 0, bad: 0, own: 0, on: null })); this.slot = new Map(this.slots.map((x) => [x.n, x]));
    this.total = Math.max(1, this.slots.reduce((a, x) => a + x.w, 0));
    this.t = 0; this.style = this.vib = 0; this.solo = []; this.loud = []; this.note = null; this.recent = []; this.starts = [];  this.env = new Strikes();
    this.count = { styleNotes: 0, chordNotes: 0, pureNotes: 0 };
    this.half = []; for (let i = 0; i < song.beats.length; i++) { const b = song.beats[i], n = song.beats[i + 1]; this.half.push(b); if (n) this.half.push((b + n) / 2); }
    const gaps = song.beats.slice(1).map((b, i) => b - song.beats[i]); this.beat = gaps.length ? median(gaps) : 0.5; this.side = Math.min(0.8, Math.max(0.4, this.beat));
  }
  melodyAt(t, list = this.mine) { const i = at(list, t), n = list[i]; return n && t < n.t + n.d ? n : null; }
  // 1 = mitt i tonen, 0 = en halvton fel eller mer. Upp till 80 ms för tidigt eller sent är okej, mindre för korta toner.
  melody(t, midi) {
    const x = this.melodyAt(t); if (!x) return 0; const raw = !x.e && this.s.raw; // förenklad melodi: originalets toner är också rätt
    let d = 12; const c = this.s.contour, own = x.e, z = Math.min(0.08, x.d * 0.25); // e: ändrad i redigeraren, då gäller inte originalsången
    for (const o of [-z, -z / 2, 0, z / 2, z]) {
      const n = this.melodyAt(t + o); if (n) d = Math.min(d, fold(midi - n.m - this.tuning));
      const w = raw && this.melodyAt(t + o, raw); if (w) d = Math.min(d, fold(midi - w.m - this.tuning));
      const v = c && !own && c.midi[Math.round((t + o) / c.hop)]; if (v && Math.abs(v - this.tuning - x.m) < 0.35) d = Math.min(d, fold(midi - v)); // originalsångarens egen ton, men inte glidningar till andra toner
    }
    return clamp((this.lv.zero - d) / this.lv.ramp);
  }
  // Sjungs det här, eller strax före eller efter? Bara där finns det stilpoäng.
  sung(t) { const l = this.s.notes, i = at(l, t), n = l[i], x = l[i + 1]; return !!(n && t < n.t + n.d + this.side) || !!(x && x.t - t < this.side); }
  // Så stark att det är sångaren och inte TV:ns musik. Innan man sjungit något går det inte att säga
  clear(amp) { return !this.loud.length || amp >= median(this.loud.slice(-600)) * SOLO.loud; }
  // Uppehåll i sången, även före och efter: fritt fram
  open(t) { const l = this.s.notes, i = at(l, t), n = l[i], x = l[i + 1], a = n ? n.t + n.d : 0, b = x ? x.t : this.s.duration ?? a; return l.length > 0 && t >= a && b - a >= OPEN && t < b; }
  // Den andres melodi i en duett ger inga poäng. En egen stämma till den ger stilpoäng.
  other(t, midi) { return this.theirs.length > 0 && [-0.08, 0, 0.08].some((o) => { const n = this.melodyAt(t + o, this.theirs); return n && fold(midi - n.m - this.tuning) < 0.6; }); }
  harmony(t, midi) { // 'chord' | 'scale' | null
    if (this.other(t, midi)) return null; const o = this.melodyAt(t); if (o && !o.g && fold(midi - o.m - this.tuning) < FAR) return null;
    const m = midi - this.tuning, pc = ((Math.round(m) % 12) + 12) % 12, i = at(this.s.chords, t), c = this.s.chords[i];
    if (c && t < c.t + c.d && c.pcs.includes(pc)) return 'chord';
    return this.scale.has(pc) ? 'scale' : null;
  }
  // Varje insats hör till det taktslag som ligger närmast, och bara det
  strike(t) { let b = null; for (let i = Math.max(0, at(this.slots, t - 0.5, (x) => x.n.t)); i < this.slots.length && this.slots[i].n.t < t + 0.5; i++) { const x = this.slots[i]; if (x.n.g && (!b || Math.abs(t - x.n.t) < Math.abs(t - b.n.t))) b = x; } if (b && (b.on === null || Math.abs(t - b.n.t) < Math.abs(b.on - b.n.t))) { b.on = t; this.starts.push({ at: t, d: t - b.n.t }); } }
  // Ger { kind, fx }: kind färgar strecket på TV:n, fx är en eventuell utmärkelse
  // mid: vibratots mitt, när rösten vibrerar. Då är det den som gäller
  frame({ t, midi: raw, mid = null, vib = false, trust = Infinity, voice = raw !== null, amp = 1 }) {
    const midi = raw === null ? null : mid ?? raw;
    let kind = null, fx = null; const target = this.melodyAt(t), slot = this.slot.get(target); this.t = t;
    if (this.env.add(t, voice, amp)) this.strike(t); // rösten slår till
    if (target?.g) { // growl, rap och tal: vilken ton som helst, men i takt
      if (this.note) fx = this.close(); if (!voice) return { kind, fx };
      if (slot) { const g = t - slot.last - HOP, w = HOP + (g > HOP / 2 && g <= this.lv.hole ? g : 0); slot.good += w; slot.len += w; slot.last = t; } return { kind: 'hit', fx };
    }
    if (midi !== null) {
      const cr = this.melody(t, midi), h = this.harmony(t, midi);
      const free = this.open(t), room = free || this.sung(t); kind = cr > 0.4 ? 'hit' : (room && h) || 'miss';
      const n = this.note;
      if (n && (t - n.last > 0.06 || Math.abs(midi - median(n.f.slice(-7).map((x) => x.midi))) > 0.75)) fx = this.close();
      if (!this.note) this.note = { t, f: [] };
      this.note.f.push({ vib, trust, midi, cr, h: room ? h : null, free, amp, slot }); if (kind === 'hit') this.loud.push(amp); this.note.last = t;
      if (slot && cr > 0) { const g = t - slot.last - HOP; if (g > HOP / 2 && g <= this.lv.hole) { slot.good += cr * g; slot.len += g; } slot.last = t; } // mikrofonen tappade en bit av tonen
      if (slot && vib && cr > 0.4 && slot.n.d >= VIB.min && t >= slot.n.t + slot.n.d * VIB.from) { const a = slot.vib || 0; slot.vib = a + HOP; if (slot.vib >= VIB.hold) this.vib += a >= VIB.hold ? HOP : slot.vib; }
      if (slot) { slot.good += cr * HOP; if (cr > 0) slot.len += HOP; else if (t > slot.n.t + 0.08) slot.bad += HOP * this.lv.bad; if (cr > 0.4) slot.on ??= slot.gap ? this.note.t : t; } // efter en paus räknas när man verkligen började. bad: fel toner mitt i melodins ton drar ner den
    } else if (this.note && t - this.note.last > 0.06) fx = this.close();
    return { kind, fx };
  }
  close() {
    const n = this.note; this.note = null; if (!n) return null;
    const dur = n.f.length * HOP; if (dur < 0.14) return null;
    // Vibrato jämnas ut (cirka 180 ms), så att det inte räknas som ostadigt
    const m = n.f.map((x) => x.midi - this.tuning), sm = m.map((_, i) => avg(m.slice(Math.max(0, i - 5), i + 6)));
    const c = median(sm), off = Math.abs(c - Math.round(c)), drift = avg(sm.map((x) => Math.abs(x - c)));
    let s0 = null; for (let i = Math.max(0, at(this.slots, n.t - 0.4, (x) => x.n.t)); i < this.slots.length && this.slots[i].n.t < n.t + 0.35; i++) { const x = this.slots[i]; if (!x.n.g && fold(c - x.n.m) < 1 && Math.abs(n.t - x.n.t) < 0.35 && (!s0 || Math.abs(n.t - x.n.t) < Math.abs(n.t - s0.n.t))) s0 = x; } if (s0 && !s0.begun) { s0.begun = true; this.starts.push({ at: n.t, d: n.t - s0.n.t }); } // hur långt från tonens start rösten slog an den
    const q = clamp(1 - (off - 0.12) / (0.33 * this.lv.pure)) * clamp(1 - (drift - 0.1) / (0.45 * this.lv.pure));
    const mel = n.f.filter((x) => x.cr > 0.4).length / n.f.length, fits = n.f.filter((x) => x.cr > 0.4 || x.h).length / n.f.length;
    const pc = ((Math.round(c) % 12) + 12) % 12, free = n.f[0].free && n.f.at(-1).free, sure = median(n.f.map((x) => x.trust)) > 2 && (!free || this.clear(avg(n.f.map((x) => x.amp)))); // egna toner måste säkert vara en röst och inte TV-ljud
    // Samma egna ton om och om igen tappar i värde, om inte melodin också upprepar sig
    const first = n.f.find((x) => x.slot)?.slot, k = first ? this.slots.indexOf(first) : -1, same = k < 0 ? 0 : this.slots.slice(Math.max(0, k - 4), k).filter((x) => x.n.m === first.n.m).length;
    const again = 0.5 ** Math.max(0, this.recent.filter((x) => x === pc).length - same);
    let fx = null;
    if (q > 0.85 && dur > 0.5 && fits > 0.8) { this.count.pureNotes++; fx = 'Kristallklart!'; }
    if (mel > 0.7 && n.f.some((x) => x.vib && x.slot?.vib >= VIB.hold)) fx = 'Snyggt vibrato!';
    if (mel < 0.3 && q > 0.3 && sure) {
      // En egen ton som börjar med melodins, eller medan den pågår, fyller den tonens plats. Så får även en egen slinga plats. Att bara hålla kvar en ton från tidigare gör det inte.
      for (const x of n.f) if (x.slot && x.cr <= 0.4 && x.h && n.t > x.slot.n.t - 0.2 * this.lv.beat) { x.slot.own += OWN[x.h] * again * q * HOP; x.slot.on ??= n.t; }
      const chord = n.f.filter((x) => x.cr <= 0.4 && x.h === 'chord').length / n.f.length, sc = n.f.filter((x) => x.cr <= 0.4 && x.h === 'scale').length / n.f.length;
      let w = (chord + 0.35 * sc) * Math.min(dur, this.beat * 2) * again * q;
      const i = at(this.half, n.t, (x) => x), near = Math.min(...[this.half[i], this.half[i + 1]].filter((x) => x !== undefined).map((x) => Math.abs(x - n.t)), 9);
      if (near < 0.09) w *= 1.25;
      if (free) { this.solo.push([w * SOLO.worth, avg(n.f.map((x) => x.amp))]); w = 0; }
      this.recent.push(pc); if (this.recent.length > 4) this.recent.shift();
      this.style += w;
      if (chord + sc > 0.6) this.count.styleNotes++;
      if (chord > 0.6) { this.count.chordNotes++; if (dur > 0.25) fx = n.f.some((x) => x.slot) ? 'Snygg stämma!' : 'Stilfullt!'; }
    }
    return fx;
  }
  // Så långt före (minus) eller efter (plus) takten man ligger just nu, i sekunder: mitten av de senaste insatserna. null när det inte går att säga
  beatOff() {
    const l = this.starts.filter((x) => this.t - x.at < 12).slice(-6).map((x) => x.d); return l.length < 3 ? null : +median(l).toFixed(3);
  }
  // Procent för en vers eller refräng, null om inget sjungs där
  part(a, b) { return this.slots.some((x) => x.n.t >= a - 0.2 && x.n.t + x.n.d <= b + 0.5) ? this.score(b + 0.5, a - 0.2).pct : null; }
  // Procent av de toner som passerat vid tiden t (hela låten: Infinity)
  score(t = this.t, from = -Infinity) {
    let w = 0, hit = 0, time = 0, sum = 0; const L = this.slots, m = L.map((x) => (x.len ? clamp(x.len / (x.n.d * this.lv.fill)) * clamp(x.good / (x.len + x.bad) / 0.88) : 0)), N = 6; let near = 0, nw = 0;
    const add = (k, s) => { if (k >= 0 && k < L.length) { if (m[k] > 0.7) near += s * L[k].w; nw += s * L[k].w; } }; for (let k = 0; k < N; k++) add(k, 1);
    for (let k = 0; k < L.length; k++) {
      const x = L[k]; add(k + N, 1); add(k - N - 1, -1);
      if (x.n.t + x.n.d > t) break; if (x.n.t < from) continue;
      const anchor = clamp((near / Math.max(nw, 0.01) - 0.4) / 0.3), a = clamp((x.n.g ? m[k] * clamp((near / Math.max(nw, 0.01) - 0.1) / 0.25) : m[k] ** this.lv.curve) + (x.own * anchor) / (x.n.d * this.lv.fill)); // m: hur stor del av tonen som sjöngs gånger hur ren den var. Konsonanter och andning får plats. Enstaka taktslag när det annars är tyst är inte sång. anchor: egna toner fyller bara ut en melodi som sjungs runt omkring
      const b = x.on === null ? 0 : clamp(1 - (Math.abs(x.on - x.n.t) - (x.n.g ? 0.05 + 0.02 * this.lv.beat : 0.12 * this.lv.beat)) / (x.n.g ? 0.08 * this.lv.beat : 0.25 * this.lv.beat)) * Math.min(1, a * 2);
      w += x.w; hit += a * x.w; time += b * x.w; const p = x.n.g ? BEAT : PITCH; sum += (p * a + (1 - p) * b) * x.w;
    }
    const floor = this.loud.length ? median(this.loud) * SOLO.loud : 0, solo = Math.min(this.total * SOLO.most, this.solo.reduce((a, [v, amp]) => a + (amp >= floor ? v : 0), 0));
    const pct = (v) => Math.round((100 * v) / Math.max(w, 0.01)), p = w ? sum / w : 0;
    const one = (v) => Math.round(v * 10) / 10, style = one(STYLE * (1 - Math.exp(-(this.style + solo + Math.min(this.vib * VIB.share, this.total * VIB.most)) / Math.max(3, this.total * 0.2))) * p);
    return { hit: pct(hit), time: pct(time), pct: pct(sum), style, total: one(100 * p + style) };
  }
}
