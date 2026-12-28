// Sångaren kan spara sin egen sång: rösten från mobilens mikrofon blandas med låtens musik till en ljudfil.
// Rösten finns bara i mobilens minne, i tio minuter efter låten. Inget skickas någonstans.
export const KEEP = 600000; const MOST = 3, OUT = 44100, GAP = 0.03;

export class Keep {
  constructor(onChange = () => {}) { this.now = null; this.list = []; this.onChange = onChange; }
  start(song, t0) { this.now = { id: song.id, title: song.title, artist: song.artist, song, t0, rate: 0, parts: [], n: 0 }; }
  // t: serverns klocka (ms) för bitens första sampel
  add(t, x, rate) { const k = this.now; if (!k || t < k.t0 - 500 || k.n > 15 * 60 * rate) return; if (k.rate && k.rate !== rate) { k.parts = []; k.n = 0; } k.rate = rate; k.parts.push([t, x]); k.n += x.length; } // en ny mikrofon kan byta takt: då börjar det om
  drop() { this.now = null; }
  // lag: så sent hördes musiken i mikrofonen (s)
  finish(lag, at = Date.now()) {
    const k = this.now; this.now = null; if (!k || !k.rate || k.n < 15 * k.rate) return null; k.lag = lag ?? 0.15; k.until = at + KEEP;
    this.list = [k, ...this.list].slice(0, MOST); setTimeout(() => this.clean(), KEEP + 50); this.onChange(); return k;
  }
  clean(at = Date.now()) { const n = this.list.length; this.list = this.list.filter((k) => k.until > at); if (n !== this.list.length) this.onChange(); }
}

// Bitarna i rad på låtens tidslinje. Ett litet hopp i klockan är brus, ett stort är en paus i ljudet.
export function line(k, len) {
  const y = new Float32Array(Math.ceil(len * k.rate)); let p = null;
  for (const [t, x] of k.parts) { const at = Math.round(((t - k.t0) / 1000 - k.lag) * k.rate); if (p === null || Math.abs(at - p) > GAP * k.rate) p = at; for (let i = Math.max(0, -p); i < x.length && p + i < y.length; i++) y[p + i] = x[i] / 32768; p += x.length; }
  return y;
}
// Styrkan där det låter, inte i pauserna
export function loud(x, rate) { const n = Math.round(rate * 0.05), l = []; for (let i = 0; i + n <= x.length; i += n) { let s = 0; for (let j = 0; j < n; j += 2) s += x[i + j] * x[i + j]; l.push(Math.sqrt((2 * s) / n)); } l.sort((a, b) => a - b); return l[Math.floor(l.length * 0.8)] || 0; }

// k: inspelningen. music: låtens ljudfil. gain: hur stark rösten ska vara mot musiken
// on: får veta hur långt det har kommit, 0–1
export async function blend(k, music, gain = 1, on = () => {}) {
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext, len = music.duration, voice = line(k, len), ac = new Off(2, Math.ceil(len * OUT), OUT);
  const vb = ac.createBuffer(1, voice.length, k.rate); vb.getChannelData(0).set(voice); const src = (b) => { const s = ac.createBufferSource(); s.buffer = b; return s; }, vol = (g) => { const n = ac.createGain(); n.gain.value = g; return n; };
  const lv = loud(voice, k.rate), lm = loud(music.getChannelData(0), music.sampleRate), M = 0.6, up = Math.min(40, ((lm || 0.1) * 1.15 * M) / Math.max(lv, 1e-4));
  const v = src(vb), hp = ac.createBiquadFilter(), press = ac.createDynamicsCompressor(), end = ac.createDynamicsCompressor(), room = ac.createConvolver(); hp.type = 'highpass'; hp.frequency.value = 95; // skrammel från handen
  press.threshold.value = -22; press.ratio.value = 3; press.attack.value = 0.005; press.release.value = 0.15; end.threshold.value = -3; end.knee.value = 0; end.ratio.value = 20; end.attack.value = 0.002; end.release.value = 0.1;
  const ir = ac.createBuffer(2, OUT * 0.9, OUT); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 700; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-5.5 * i) / d.length); } room.buffer = ir; // lite rum runt rösten
  const boost = vol(up), dry = vol(gain), wet = vol(gain * 0.22); v.connect(hp); hp.connect(boost); boost.connect(press); press.connect(dry); dry.connect(end); press.connect(room); room.connect(wet); wet.connect(end);
  const m = src(music), mg = vol(M); m.connect(mg); mg.connect(end); end.connect(ac.destination); v.start(); m.start();
  const out = await new Promise((ok, no) => { ac.oncomplete = (e) => ok(e.renderedBuffer); if (ac.suspend) for (let i = 1; i < 20; i++) ac.suspend((len * i) / 20).then(() => { on(i / 20); return ac.resume(); }).catch(() => {}); const r = ac.startRendering(); r?.catch?.(no); }); let top = 0; for (let c = 0; c < 2; c++) for (const s of out.getChannelData(c)) if (Math.abs(s) > top) top = Math.abs(s);
  if (top > 0.98) for (let c = 0; c < 2; c++) { const d = out.getChannelData(c), g = 0.98 / top; for (let i = 0; i < d.length; i++) d[i] *= g; } return out;
}

export async function pack(b, title = '', on = () => {}) { try { const m = await aac(b, on); if (m) return new Blob([mp4(m, b.sampleRate, title)], { type: 'audio/mp4' }); } catch {} return new Blob([wav(b)], { type: 'audio/wav' }); }

async function aac(b, on) {
  if (!window.AudioEncoder || !window.AudioData) return null; const cfg = { codec: 'mp4a.40.2', sampleRate: b.sampleRate, numberOfChannels: 2, bitrate: 160000 }; if (!(await AudioEncoder.isConfigSupported(cfg).catch(() => null))?.supported) return null;
  const F = []; let desc = null, bad = null; const enc = new AudioEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); F.push(d); if (m?.decoderConfig?.description) { const s = m.decoderConfig.description; desc = new Uint8Array(s.buffer ? s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength) : s.slice(0)); } }, error: (e) => { bad = e; } }); enc.configure(cfg);
  const N = 8192, L = b.getChannelData(0), R = b.getChannelData(1); for (let i = 0; i < L.length && !bad; i += N) { const n = Math.min(N, L.length - i), d = new Float32Array(n * 2); d.set(L.subarray(i, i + n)); d.set(R.subarray(i, i + n), n); const a = new AudioData({ format: 'f32-planar', sampleRate: b.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / b.sampleRate), data: d }); enc.encode(a); a.close(); on(i / L.length); while (enc.encodeQueueSize > 40 && !bad) await new Promise((r) => setTimeout(r, 4)); }
  await enc.flush(); enc.close(); return bad || !F.length ? null : { F, desc: desc || new Uint8Array([0x12, 0x10]) }; // 44,1 kHz stereo
}

// En vanlig m4a-fil runt de packade ljudbitarna
export function mp4({ F, desc }, rate, title = '') {
  const u32 = (...a) => a.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]), u16 = (...a) => a.flatMap((n) => [(n >> 8) & 255, n & 255]), str = (s) => [...new TextEncoder().encode(s)], join = (l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
  const box = (type, ...l) => { const b = join(l); return join([u32(b.length + 8), str(type), b]); }, dur = F.length * 1024, unity = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), tag = (id, b) => [id, 0x80, 0x80, 0x80, b.length, ...b];
  const es = tag(3, [...u16(1), 0, ...tag(4, [0x40, 0x15, 0, 0, 0, ...u32(192000, 160000), ...tag(5, [...desc])]), ...tag(6, [2])]);
  const entry = box('mp4a', [0, 0, 0, 0, 0, 0, ...u16(1), ...u32(0, 0), ...u16(2, 16, 0, 0), ...u32(rate * 65536)], box('esds', u32(0), es));
  const moov = (at) => box('moov', box('mvhd', u32(0, 0, 0, rate, dur, 0x10000), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], unity, u32(0, 0, 0, 0, 0, 0, 2)),
    box('trak', box('tkhd', u32(7, 0, 0, 1, 0, dur, 0, 0), u16(0, 0, 0x100, 0), unity, u32(0, 0)), box('mdia', box('mdhd', u32(0, 0, 0, rate, dur), u16(0x55c4, 0)), box('hdlr', u32(0, 0), str('soun'), u32(0, 0, 0), str('Ljud\0')),
      box('minf', box('smhd', u32(0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), box('stbl', box('stsd', u32(0, 1), entry), box('stts', u32(0, 1, F.length, 1024)), box('stsc', u32(0, 1, 1, F.length, 1)), box('stsz', u32(0, 0, F.length), join(F.map((f) => u32(f.length)))), box('stco', u32(0, 1, at)))))),
    box('udta', box('meta', u32(0), box('hdlr', u32(0, 0), str('mdirappl'), u32(0, 0), [0]), box('ilst', box('#nam', box('data', u32(1, 0), str(title)))))));
  const head = box('ftyp', str('M4A '), u32(512), str('M4A isommp42')), fix = (m) => { for (let i = 0; i < m.length - 4; i++) if (m[i] === 35 && m[i + 1] === 110 && m[i + 2] === 97 && m[i + 3] === 109) m[i] = 0xa9; return m; }, size = moov(0).length; // © är ett enda tecken i filen
  return join([head, fix(moov(head.length + size + 8)), box('mdat', join(F))]);
}
export function wav(b) {
  const n = b.length, o = new DataView(new ArrayBuffer(44 + n * 4)), s = (p, t) => { for (let i = 0; i < t.length; i++) o.setUint8(p + i, t.charCodeAt(i)); }, L = b.getChannelData(0), R = b.getChannelData(1), r = b.sampleRate; s(0, 'RIFF'); o.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, 2, true); o.setUint32(24, r, true); o.setUint32(28, r * 4, true); o.setUint16(32, 4, true); o.setUint16(34, 16, true); s(36, 'data'); o.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { o.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); o.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); } return o.buffer;
}
