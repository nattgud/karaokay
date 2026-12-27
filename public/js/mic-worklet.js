// Tar mikrofonljudet, räknar om det till 16 kHz och skickar 16 ms-bitar till huvudtråden.
const OUT = 16000, SIZE = 256, HALF = 16; // HALF: filtrets halva längd i utsampel

class Mic extends AudioWorkletProcessor {
  constructor() {
    super(); this.step = sampleRate / OUT; this.half = Math.ceil(HALF * this.step);
    this.buf = new Float32Array(this.half * 2 + 8192); this.len = this.half; this.pos = this.half; // tystnad före start
    this.out = new Int16Array(SIZE); this.n = 0; this.ch = 0; this.lv = [0, 0]; this.full = null; this.fn = 0; this.port.onmessage = ({ data }) => { this.full = data.full ? new Int16Array(2048) : null; this.fn = 0; }; // full: även ljudet i full kvalitet, till sångarens egen fil
    // Lågpassfilter med tabell: 32 steg mellan varje insampel
    this.tab = new Float32Array(this.half * 32 + 34); const fc = 0.9 / this.step;
    for (let i = 0; i < this.tab.length; i++) { const x = i / 32, w = x < this.half ? 0.5 + 0.5 * Math.cos((Math.PI * x) / this.half) : 0, a = Math.PI * x * fc; this.tab[i] = w * fc * (x ? Math.sin(a) / a : 1); }
  }
  process([input]) {
    if (!input[0]) return true;
    if (input.length > 1) { for (let c = 0; c < 2; c++) { let s = 0; for (const v of input[c]) s += v * v; this.lv[c] += 0.02 * (s - this.lv[c]); } if (this.lv[1 - this.ch] > this.lv[this.ch] * 4 + 1e-9) this.ch = 1 - this.ch; } else this.ch = 0; // ljudkort: den ingång där mikrofonen sitter
    const x = input[this.ch];
    if (this.full) { for (const v of x) this.full[this.fn++] = Math.max(-1, Math.min(1, v)) * 32767; if (this.fn >= 2048) { const o = this.full; this.port.postMessage({ at: currentTime + (x.length - 2048) / sampleRate, full: o.buffer }, [o.buffer]); this.full = new Int16Array(2048); this.fn = 0; } }
    this.buf.set(x, this.len); this.len += x.length;
    while (this.pos + this.half + 1 < this.len) {
      const p = this.pos, a = Math.ceil(p - this.half), b = Math.floor(p + this.half); let s = 0;
      for (let i = a; i <= b; i++) { const d = Math.abs(i - p) * 32, k = d | 0; s += this.buf[i] * (this.tab[k] + (this.tab[k + 1] - this.tab[k]) * (d - k)); }
      this.out[this.n++] = Math.max(-1, Math.min(1, s)) * 32767; this.pos += this.step;
      if (this.n === SIZE) { // at: ljudklockans tid för bitens första sampel
        const last = currentTime + (x.length - (this.len - this.pos)) / sampleRate, o = this.out; this.port.postMessage({ at: last - SIZE / OUT, pcm: o.buffer }, [o.buffer]); this.out = new Int16Array(SIZE); this.n = 0;
      }
    }
    const drop = Math.floor(this.pos) - this.half - 2; if (drop > 2048) { this.buf.copyWithin(0, drop, this.len); this.len -= drop; this.pos -= drop; }
    return true;
  }
}
registerProcessor('mic', Mic);
