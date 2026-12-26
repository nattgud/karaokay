// En sångares ljudkedja: mikrofonljud in, tonhöjd per 16 ms i låttid ut.
import { EchoCanceller, BLOCK } from './echo.js';
import { VoicePitch } from './voice.js';
import { findChirps, findMusic } from './calibrate.js';

export const RATE = 16000, HOP = BLOCK / RATE;
const FROM = -4.6, TRY = [-0.6, 0.3, 6]; // mätningen görs tidigt om TV:n är snabb, annars när även ett sent ljud hunnit fram, och sist med hjälp av musiken
const WINDOW = 1024, QUICK = 640;  // poängen mäts noggrant på 64 ms, bilden snabbt på 40 ms
// Rösten mot resterna av TV-ljudet: så mycket för att börja räknas, och för att fortsätta. För djupa toner (under DEEP) räknas bara övertonerna: dem har en mörk röst, men knappt musikens bas.
const DEEP = 50, START = 1.2, KEEP = 0.4, SAID = 0.9;
const LEAD = 128;                  // TV-ljudet får ligga 8 ms före, så att filtret hinner

export class Singer {
  // ref(i, out): fyller out med TV-ljudet från sampel i. t0: servertid (ms) då låttid 0 hörs.
  constructor({ ref, t0, onFrame, onCalibrated, fallback = null }) {
    Object.assign(this, { ref, t0, onFrame, onCalibrated, fallback });
    this.aec = new EchoCanceller(); this.pre = []; this.preLen = 0; this.preAt = null; this.cal = null;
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
    this.mic.set(x); this.ref(at + LEAD, this.r);
    this.aec.process(this.mic, this.r, this.e);
    for (let i = 0; i <= BLOCK / 2; i++) this.new[i] = this.aec.unheard(i);
    let e = 0; for (let i = 0; i < BLOCK; i++) e += this.e[i] ** 2; this.level = Math.max(Math.sqrt(e / BLOCK), this.level * 0.7);
    this.win.copyWithin(0, BLOCK); this.win.set(this.e, WINDOW - BLOCK); this.tvw.copyWithin(0, BLOCK); for (let i = 0; i < BLOCK; i++) this.tvw[WINDOW - BLOCK + i] = this.mic[i] - this.e[i];
    const t = (at + BLOCK - WINDOW / 2) / RATE, p = this.tone(this.slow, WINDOW), q = this.tone(this.fast, QUICK); // t: fönstrets mitt
    if (t >= 0) this.onFrame({ t, midi: p, weak: this.slow.weak, voice: this.voice(this.slow.v),  rms: this.slow.amp, trust: this.slow.snr, blocked: false, quick: { t: (at + BLOCK - QUICK / 2) / RATE, midi: q } });
  }
  // Hörs en röst alls, även utan ton? Så räknas growl, rap och tal.
  voice(v) { this.on = this.level > this.floor * 3 && v.snr > (this.on ? SAID / 2 : SAID); return this.on; }
  // Tonhöjden, om det säkert är en röst. s minns om tonen redan räknas: då räcker en lägre gräns.
  tone(s, n) {
    const p = s.v.run(this.win.subarray(WINDOW - n), this.tvw.subarray(WINDOW - n), this.new); s.amp = s.v.amp; s.snr = s.v.snr; if (!p) { s.sure = false; return null; }
    const clear = p.clear > (s.sure ? 0.24 : 0.3); s.sure = clear && this.level > this.floor * 3 && (p.midi < DEEP ? p.high : p.snr) > (s.sure ? KEEP : START);
    s.weak = p.midi < DEEP && p.snr < START * 2 ** ((48 - p.midi) / 3); return s.sure ? p.midi : null; // weak: kan vara ett basanslag, måste hållas längre
  }
}
