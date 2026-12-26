// En sångares ljudkedja: mikrofonljud in, tonhöjd per 16 ms i låttid ut.
import { EchoCanceller, BLOCK } from './echo.js';
import { pitch, WINDOW, QUICK } from './pitch.js';
import { findChirps } from './calibrate.js';

export const RATE = 16000, HOP = BLOCK / RATE;
const FROM = -4.6, CAL_END = -0.6; // ljudet i det här spannet används till kalibreringen
const TRUST = Number(process.env.TRUST) || 14; // så många gånger starkare än kvarvarande TV-ljud måste tonen vara för att börja räknas
const LEAD = 128;                  // TV-ljudet får ligga 8 ms före, så att filtret hinner

export class Singer {
  // ref(i, out): fyller out med TV-ljudet från sampel i. t0: servertid (ms) då låttid 0 hörs.
  constructor({ ref, t0, onFrame, onCalibrated, fallback = null }) {
    Object.assign(this, { ref, t0, onFrame, onCalibrated, fallback });
    this.aec = new EchoCanceller(); this.pre = []; this.preLen = 0; this.preAt = null; this.cal = null;
    this.next = null;    // mobilens nästa väntade sampel
    this.q = new Float32Array(0); this.at = 0; // oanvänt ljud och dess låttid i sampel
    this.win = new Float64Array(WINDOW); this.mic = new Float64Array(BLOCK); this.r = new Float64Array(BLOCK); this.e = new Float64Array(BLOCK);
    this.slow = {}; this.fast = {}; this.floor = 0.003; this.last = -Infinity; this.level = 0;
  }
  // first: löpnummer för första samplet, t: servertid (ms) då det spelades in
  push(first, t, pcm) {
    const x = new Float32Array(pcm.length); for (let i = 0; i < x.length; i++) x[i] = pcm[i] / 32768;
    const song = (t - this.t0) / 1000;
    if (!this.cal) {
      if (song < FROM) return;
      if (this.preAt === null) this.preAt = { song, first };
      this.pre.push([first, x]);
      if (song > CAL_END) this.calibrate();
      return;
    }
    this.feed(first, x);
  }
  calibrate() {
    const { song, first } = this.preAt, [lf, lx] = this.pre.at(-1);
    const all = new Float32Array(Math.min(RATE * 12, lf + lx.length - first));
    for (const [f, x] of this.pre) if (f - first + x.length <= all.length) all.set(x, f - first);
    const c = findChirps(all, song);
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
    this.mic.set(x); this.ref(at + LEAD, this.r);
    const echo = this.aec.process(this.mic, this.r, this.e);
    let e = 0, rr = 0; for (let i = 0; i < BLOCK; i++) { e += this.e[i] ** 2; rr += this.r[i] ** 2; }
    const rms = Math.sqrt(e / BLOCK), tv = Math.max(echo, this.cal.gain * Math.sqrt(rr / BLOCK));
    this.tv = Math.max(tv, (this.tv || 0) * 0.94); this.level = Math.max(rms, this.level * 0.7);
    this.win.copyWithin(0, BLOCK); this.win.set(this.e, WINDOW - BLOCK);
    const t = (at + BLOCK - WINDOW / 2) / RATE; // fönstrets mitt
    if (t < 0) return;
    // Spärren: rösten måste vara klart starkare än rummet och än det TV-ljud som kan finnas kvar
    const loud = this.level > this.floor * 3 && this.level > this.tv * 0.5;
    const p = loud ? this.tone(this.win, this.slow) : null;
    if (!loud) this.slow.sure = false;
    const q = loud ? this.tone(this.win.subarray(WINDOW - QUICK), this.fast) : null; if (!loud) this.fast.sure = false;
    this.onFrame({ t, midi: p, rms: this.level, trust: this.slow.trust, blocked: !loud && this.level > this.floor * 3, quick: { t: (at + BLOCK - QUICK / 2) / RATE, midi: q } });
  }
  // Tonhöjden, om det säkert är en röst. s minns om tonen redan räknas: då räcker en lägre gräns.
  tone(x, s) {
    const p = pitch(x); if (!p) { s.sure = false; return null; }
    s.trust = this.aec.trust(440 * 2 ** ((p.midi - 69) / 12)); s.sure = s.trust > (s.sure ? TRUST / 4 : TRUST);
    return s.sure && p.clear > 0.72 ? p.midi : null;
  }
}
