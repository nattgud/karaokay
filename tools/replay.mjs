// Räknar om poängen för en sparad inspelning, till exempel efter en ändring i poängreglerna.
//   node tools/replay.mjs data/takes/<mapp>
import { simplify } from '../server/simplify.js';
import fs from 'fs';
import path from 'path';
import { Library } from '../server/library.js';
import { Match, makeRef } from '../server/match.js';
const dir = process.argv[2]; if (!dir) { console.log('Ange en mapp i data/takes'); process.exit(1); }
const t = JSON.parse(fs.readFileSync(path.join(dir, 'take.json'), 'utf8')), lib = new Library(path.join(dir, '../../songs')), s = lib.get(t.song);
const lv = t.players.filter((p) => t.singers.includes(p.id)).map((p) => p.level), m = new Match(simplify(s, ["easy", "normal", "hard"].find((l) => lv.includes(l))), makeRef(await lib.pcm(t.song, 'ref_b.pcm'), t.guide ? await lib.pcm(t.song, 'ref_v.pcm') : null, t.guide), t.t0), all = [];
for (const p of t.players) { const f = path.join(dir, `${p.id}.mic`); if (!fs.existsSync(f)) continue; m.add(p.id, p.level, t.singers?.length === 2 ? 'ab'[t.singers.indexOf(p.id)] : null); const b = fs.readFileSync(f); for (let i = 0; i + 16 <= b.length;) { const n = b.readUInt32LE(i + 12); if (i + 16 + n * 2 > b.length) break; all.push([b.readDoubleLE(i + 4), p.id, b.readUInt32LE(i), new Int16Array(b.buffer.slice(b.byteOffset + i + 16, b.byteOffset + i + 16 + n * 2))]); i += 16 + n * 2; } }
all.sort((a, b) => a[0] - b[0]); for (const [at, id, first, x] of all) m.push(id, first, at, x); m.step(0, true);
console.log(s.title); for (const p of t.players) { const q = m.p.get(p.id); if (q) console.log(p.name, JSON.stringify(q.scorer.score(Infinity)), q.cal ? `fördröjning ${(q.cal.delay * 1000).toFixed(0)} ms, TV-styrka ${q.cal.gain.toFixed(3)}, startsignal ${q.cal.ok ? 'hittad' : 'EJ hittad'}` : 'ingen kalibrering'); }
