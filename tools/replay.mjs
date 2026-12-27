// Räknar om poängen för en sparad inspelning, till exempel efter en ändring i poängreglerna.
//   node tools/replay.mjs <inspelningens mapp> [<låtens mapp>]
import fs from 'fs';
import path from 'path';
import { replay } from '../server/replay.js';
const [dir, songs] = process.argv.slice(2); if (!dir) { console.log('Ange mappen med inspelningen, den ligger i Karaokay-inspelningar bredvid låtarna'); process.exit(1); }
const t = JSON.parse(fs.readFileSync(path.join(dir, 'take.json'), 'utf8')), from = songs || path.join(dir, '../../Karaokay-låtar', t.song.id), pcm = (f) => { const b = fs.readFileSync(path.join(from, f)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); };
const mics = new Map(t.players.filter((p) => fs.existsSync(path.join(dir, `${p.id}.mic`))).map((p) => [p.id, fs.readFileSync(path.join(dir, `${p.id}.mic`))])), m = replay(t, mics, pcm('ref_b.pcm'), t.guide ? pcm('ref_v.pcm') : null);
console.log(t.song.title); for (const p of t.players) { const q = m.p.get(p.id); if (q) console.log(p.name, JSON.stringify(q.scorer.score(Infinity)), q.cal ? `fördröjning ${(q.cal.delay * 1000).toFixed(0)} ms, TV-styrka ${q.cal.gain.toFixed(3)}, startsignal ${q.cal.ok ? 'hittad' : 'EJ hittad'}` : 'ingen kalibrering'); }
