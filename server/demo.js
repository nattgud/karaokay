// En egen liten testlåt (Blinka lilla stjärna, fri melodi) som testerna använder. Servern skapar den bara när DEMO=1.
import fs from 'fs';
import path from 'path';

const RATE = 32000, BEAT = 0.6;
const CH = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2] };
const A = [[60, 1], [60, 1], [67, 1], [67, 1], [69, 1], [69, 1], [67, 2], [65, 1], [65, 1], [64, 1], [64, 1], [62, 1], [62, 1], [60, 2]], AC = 'CCFCFCGC';
const B = [[67, 1], [67, 1], [65, 1], [65, 1], [64, 1], [64, 1], [62, 2]], BC = 'CFCG';

export function demoSong() {
  const notes = [], chords = []; let t = 4 * BEAT;
  const mel = (l) => { let u = t; for (const [m, b] of l) { notes.push({ t: u, d: b * BEAT * 0.92, m }); u += b * BEAT; } };
  const har = (s) => { for (const c of s) { chords.push({ t, d: 2 * BEAT, name: c, pcs: CH[c] }); t += 2 * BEAT; } };
  chords.push({ t: 0, d: t, name: 'C', pcs: CH.C });
  mel(A); har(AC); mel(B); har(BC); mel(B); har(BC); mel(A); har(AC);
  har('CFGCCFGC'); // mellanspel: här är det fritt fram för stil
  mel(A); har(AC);
  const duration = t + 1.5, beats = []; for (let b = 0; b < t; b += BEAT) beats.push(+b.toFixed(3));
  const SOL = { 0: 'do', 2: 're', 4: 'mi', 5: 'fa', 7: 'so', 9: 'la' }, lyrics = [];
  for (let i = 0; i < notes.length; i += 7) { const l = notes.slice(i, i + 7); lyrics.push({ t: l[0].t, d: l[6].t + l[6].d - l[0].t, words: l.map((n) => ({ t: n.t, d: n.d, w: SOL[n.m % 12] })) }); }
  return { id: 'demo', v: 2, lyrics, title: 'Blinka lilla stjärna', artist: 'Testlåt', duration, bpm: 60 / BEAT, tuning: 0, key: { name: 'C dur', pcs: [0, 2, 4, 5, 7, 9, 11] }, beats, chords, notes, contour: null,
    files: { backing: 'backing.wav', vocals: 'vocals.wav' } };
}
export function demoAudio(song) {
  const n = Math.ceil(song.duration * RATE), back = new Float32Array(n), voc = new Float32Array(n), hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const add = (buf, t, d, f, amp, parts, decay) => {
    const a = Math.round(t * RATE), l = Math.min(n - a, Math.round(d * RATE));
    for (let i = 0; i < l; i++) { const u = i / RATE, env = Math.min(1, u / 0.01, (d - u) / 0.04) * (decay ? Math.exp(-u * decay) : 1); let s = 0; for (let k = 0; k < parts.length; k++) s += parts[k] * Math.sin(2 * Math.PI * f * (k + 1) * u); buf[a + i] += amp * env * s; }
  };
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const c of song.chords) for (let b = c.t; b < c.t + c.d - 0.01; b += BEAT) {
    for (const p of c.pcs) add(back, b, BEAT, hz(60 + p), 0.09, [1, 0.5, 0.25, 0.12], 3);
    add(back, b, BEAT * 0.9, hz(36 + c.pcs[0]), 0.2, [1, 0.5, 0.3], 2);
    const a = Math.round((b + BEAT / 2) * RATE); for (let i = 0; i < 1200 && a + i < n; i++) back[a + i] += rnd() * 0.06 * Math.exp(-i / 250);
  }
  for (const x of song.notes) add(voc, x.t, x.d, hz(x.m), 0.18, [1, 0.6, 0.35, 0.2, 0.1], 0);
  return { back, voc };
}
export const down = (x) => { const y = new Int16Array(x.length >> 1); for (let i = 0; i < y.length; i++) y[i] = Math.max(-1, Math.min(1, (x[2 * i] + x[2 * i + 1]) / 2)) * 32767; return y; };
function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF'); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}
export function writeDemo(dir) {
  const to = path.join(dir, 'demo'); if (fs.existsSync(path.join(to, 'song.json')) && JSON.parse(fs.readFileSync(path.join(to, 'song.json'), 'utf8')).v) return;
  fs.mkdirSync(to, { recursive: true }); const s = demoSong(), { back, voc } = demoAudio(s);
  fs.writeFileSync(path.join(to, 'backing.wav'), wav(back)); fs.writeFileSync(path.join(to, 'vocals.wav'), wav(voc));
  fs.writeFileSync(path.join(to, 'ref_b.pcm'), Buffer.from(down(back).buffer)); fs.writeFileSync(path.join(to, 'ref_v.pcm'), Buffer.from(down(voc).buffer));
  fs.writeFileSync(path.join(to, 'song.json'), JSON.stringify(s));
}
