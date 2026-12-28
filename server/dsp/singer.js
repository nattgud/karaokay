// En sångares ljudkedja: mikrofonljud in, tonhöjd per 16 ms i låttid ut.
import { EchoCanceller, BLOCK } from './echo.js';
import { Drift } from './drift.js';
import { VoicePitch } from './voice.js';
import { findChirps, findMusic } from './calibrate.js';

export const RATE = 16000, HOP = BLOCK / RATE;
export const FROM = -4.6; const TRY = [-0.6, 0.3, 6]; // mätningen görs tidigt om TV:n är snabb, annars när även ett sent ljud hunnit fram, och sist med hjälp av musiken
const WINDOW = 1024, QUICK = 640;  // poängen mäts noggrant på 64 ms, bilden snabbt på 40 ms
// Rösten mot resterna av TV-ljudet: så mycket för att börja räknas, och för att fortsätta. För djupa toner (under DEEP) räknas bara övertonerna: dem har en mörk röst, men knappt musikens bas.
const DEEP = 50, START = 1.2, KEEP = 0.4, SAID = 0.9;
const LEAD = 128;                  // TV-ljudet får ligga 8 ms före, så att filtret hinner

const BACK = 40, SNAP = 8; // så många bitar (drygt 0,6 s) räknas om när telefonen hoppat över ljud, och så ofta sparas läget
const copy = (o) => { if (ArrayBuffer.isView(o)) return o.slice(); if (Array.isArray(o)) return o.map(copy); return o; };
const grab = (o) => { const r = {}; for (const k in o) if (typeof o[k] !== 'object' || ArrayBuffer.isView(o[k]) || (Array.isArray(o[k]) && ArrayBuffer.isView(o[k][0]))) r[k] = copy(o[k]); return r; };

export class Singer {
  // ref(i, out): fyller out med TV-ljudet från sampel i. t0: servertid (ms) då låttid 0 hörs.
  constructor({ ref, t0, onFrame, onCalibrated, fallback = null, onRedo = null, tune = 1 }) { // tune: hur mycket som krävs för att räknas som en röst (server/learn.js)
    Object.assign(this, { tune, ref, t0, onFrame, onCalibrated, fallback, onRedo }); this.past = []; this.snaps = [];
    this.aec = new EchoCanceller(); this.drift = new Drift(ref); this.pre = []; this.preLen = 0; this.preAt = null; this.cal = null;
    this.next = null;    // mobilens nästa väntade sampel
    this.q = new Float32Array(0); this.at = 0; // oanvänt ljud och dess låttid i sampel
    this.win = new Float64Array(WINDOW); this.tvw = new Float64Array(WINDOW); this.new = new Float64Array(BLOCK / 2 + 1); this.mic = new Float64Array(BLOCK); this.r = new Float64Array(BLOCK); this.e = new Float64Array(BLOCK);
    this.slow = { v: new VoicePitch(WINDOW) }; this.fast = { v: new VoicePitch(QUICK) }; this.floor = 0.003; this.last = -Infinity; this.level = 0;
  }
  // first: löpnummer för första samplet, t: servertid (ms) då det spelades in
  push(first, t, pcm) {
    const x = new Float32Array(pcm.length); for (let i = 0; i < x.length; i++) x[i] = pcm[i] / 32768;
    const song = (t - this.t0) / 1000;
    if (!this.cal) {
      if (song < FROM) return;
      if (this.preAt === null) this.preAt = { song, first };
      this.pre.push([first, x]);
      this.tries ||= 0; if (song > TRY[this.tries]) this.calibrate(this.tries++);
      return;
    }
    this.feed(first, x);
  }
  calibrate(k) {
    const { song, first } = this.preAt, [lf, lx] = this.pre.at(-1);
    const all = new Float32Array(Math.min(RATE * 12, lf + lx.length - first));
    for (const [f, x] of this.pre) if (f - first + x.length <= all.length) all.set(x, f - first);
    let c = findChirps(all, song); if (!c.ok && k === 0) return; // vänta in ett senare ljud
    if (!c.ok && this.fallback === null) { if (k === 1) return; c = findMusic(all, song, this.ref); }
    if (!c.ok) c.delay = this.fallback ?? 0.12;
    this.cal = c; this.onCalibrated?.(c);
    this.base = Math.round((song - c.delay) * RATE) - first; // låttid i sampel = löpnummer + base
    // Bakgrundsljudet mäts i den tystaste delen
    const lv = []; for (let i = 0; i + BLOCK <= all.length; i += BLOCK) { let s = 0; for (let j = 0; j < BLOCK; j++) s += all[i + j] ** 2; lv.push(Math.sqrt(s / BLOCK)); }
    lv.sort((a, b) => a - b); this.floor = Math.min(0.02, Math.max(0.0015, lv[Math.floor(lv.length * 0.1)] || 0));
    this.aec.start(c.gain, this.floor);
    this.at = first + this.base; this.next = first; this.feed(first, all); this.pre = [];
  }
  feed(first, x) {
    if (first < this.next) return;
    const gap = first - this.next;
    if (gap > 0) { // tappat ljud: fyll med tystnad så att tiden stämmer
      if (gap > RATE * 20) { // mycket långt avbrott: hoppa över det i stället för att räkna på tystnad
        const skip = Math.floor(gap / BLOCK) * BLOCK; this.at += skip; this.next += skip; this.q = new Float32Array(0); this.slow.sure = this.fast.sure = false; return this.feed(first, x);
      }
      const y = new Float32Array(gap + x.length); y.set(x, gap); x = y; first = this.next;
    }
    this.next = first + x.length;
    const q = new Float32Array(this.q.length + x.length); q.set(this.q); q.set(x, this.q.length);
    let i = 0;
    for (; i + BLOCK <= q.length; i += BLOCK) { this.block(q.subarray(i, i + BLOCK), this.at); this.at += BLOCK; }
    this.q = q.slice(i);
  }
  block(x, at) {
    if (at > 0) { if (this.past.length % SNAP === 0) this.snaps.push(this.save(this.past.length)); this.past.push({ x: Float64Array.from(x), at, off: this.drift.off, rate: this.drift.rate }); if (this.past.length >= BACK + 2 * SNAP) { this.past.splice(0, SNAP); this.snaps.shift(); for (const s of this.snaps) s.i -= SNAP; } }
    this.mic.set(x); this.drift.read(at + LEAD, this.r); if (at > 0) this.drift.add(this.mic, this.r);
    this.hear(at, this.drift.off, this.onFrame); if (this.drift.jump) { const d = this.drift.jump; this.drift.jump = 0; this.redo(d); }
  }
  save(i) { return { i, aec: grab(this.aec), slow: grab(this.slow.v), fast: grab(this.fast.v), s: { ...this.slow, v: null }, f: { ...this.fast, v: null }, me: { win: this.win.slice(), tvw: this.tvw.slice(), level: this.level, on: this.on, music: this.music } }; }
  back(s) { const put = (o, r) => { for (const k in r) o[k] = copy(r[k]); }; put(this.aec, s.aec); put(this.slow.v, s.slow); put(this.fast.v, s.fast); Object.assign(this.slow, s.s, { v: this.slow.v }); Object.assign(this.fast, s.f, { v: this.fast.v }); put(this, s.me); }
  // Telefonen hoppade över d sampel för en stund sedan. Gå tillbaka till före hoppet, hitta var det skedde och räkna om därifrån.
  redo(d) {
    const s = this.snaps[0], L = this.past.slice(s?.i ?? 0); if (!s || !L.length || L.at(-1).at < (this.calm || 0)) return; this.calm = L.at(-1).at + 1.5 * RATE; // omräkningen tar en tiondels sekund för servern, så den görs inte hur ofta som helst
    const ref = (b, off) => this.drift.at(b.at + LEAD, this.r, b.off + off, b.rate);
    const move = (b, off) => this.aec.shift((p, o) => this.drift.at(b.at + LEAD - p * BLOCK, o, b.off + off - p * BLOCK * b.rate, b.rate));
    const run = (off) => { this.back(s); if (off) move(L[0], off); return L.map((b) => { this.mic.set(b.x); ref(b, off); this.aec.process(this.mic, this.r, this.e); let e = 0; for (const v of this.e) e += v * v; return e; }); }, A = run(0), B = run(-d);
    let sum = B.reduce((a, b) => a + b, 0), best = sum, cut = 0; for (let i = 0; i < L.length; i++) { sum += A[i] - B[i]; if (sum < best) { best = sum; cut = i + 1; } }
    this.back(s); const F = []; L.forEach((b, i) => { if (i === cut) move(b, -d); const off = i < cut ? b.off : b.off - d; this.mic.set(b.x); ref(b, i < cut ? 0 : -d); this.hear(b.at, off, (f) => F.push(f)); b.off = off; }); this.onRedo?.(F); this.past = []; this.snaps = [];
  }
  hear(at, off, out) {
    this.aec.process(this.mic, this.r, this.e);
    for (let i = 0; i <= BLOCK / 2; i++) this.new[i] = this.aec.unheard(i);
    let e = 0; for (let i = 0; i < BLOCK; i++) e += this.e[i] ** 2; this.level = Math.max(Math.sqrt(e / BLOCK), this.level * 0.7);
    this.win.copyWithin(0, BLOCK); this.win.set(this.e, WINDOW - BLOCK); this.tvw.copyWithin(0, BLOCK); for (let i = 0; i < BLOCK; i++) this.tvw[WINDOW - BLOCK + i] = this.mic[i] - this.e[i];
    let m = 0, w = 0; for (const v of this.r) m += v * v; for (let i = WINDOW - 2 * BLOCK; i < WINDOW; i++) w += this.win[i] ** 2; this.music = Math.max(Math.sqrt(m / BLOCK), (this.music || 0) * 0.85); // music: musikens styrka, med rummets eko
    at += off; const t = (at + BLOCK - WINDOW / 2) / RATE, p = this.tone(this.slow, WINDOW), q = this.tone(this.fast, QUICK); // t: fönstrets mitt
    if (t >= 0) out({ t, midi: p, weak: this.slow.weak, voice: this.voice(this.slow.v),  rms: this.slow.amp, trust: this.slow.snr, over: Math.sqrt(w / (2 * BLOCK)) / Math.max(this.music, 0.02), blocked: false, quick: { t: (at + BLOCK - QUICK / 2) / RATE, midi: q } });
  }
  // Hörs en röst alls, även utan ton? Så räknas growl, rap och tal.
  voice(v) { this.on = this.level > this.floor * 3 && v.snr > (this.on ? SAID / 2 : SAID) * this.tune; return this.on; }
  // Tonhöjden, om det säkert är en röst. s minns om tonen redan räknas: då räcker en lägre gräns.
  tone(s, n) {
    const p = s.v.run(this.win.subarray(WINDOW - n), this.tvw.subarray(WINDOW - n), this.new); s.amp = s.v.amp; s.snr = s.v.snr; if (!p) { s.sure = false; return null; }
    const clear = p.clear > (s.sure ? 0.24 : 0.3); s.sure = clear && this.level > this.floor * 3 && (p.midi < DEEP ? p.high : p.snr) > (s.sure ? KEEP : START) * this.tune;
    s.weak = p.midi < DEEP && p.snr < START * 2 ** ((48 - p.midi) / 3); return s.sure ? p.midi : null; // weak: kan vara ett basanslag, måste hållas längre
  }
}
