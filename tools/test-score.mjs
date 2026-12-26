// Testar poängreglerna utan ljud: lönar det sig att sjunga låten, och går det att fuska?   node tools/test-score.mjs [låt-id]
import fs from 'fs';
import { demoSong } from '../server/demo.js';
import { Scorer } from '../server/score.js';
import { HOP } from '../server/dsp/singer.js';
const intro = (() => { const s = structuredClone(demoSong()), D = 30, mv = (l) => l.map((x) => ({ ...x, t: x.t + D })); return { ...s, duration: s.duration + D, beats: [...Array.from({ length: 60 }, (_, i) => i / 2), ...s.beats.map((b) => b + D)], notes: mv(s.notes), lyrics: [], chords: [...Array.from({ length: 15 }, (_, i) => ({ ...s.chords[i % 3], t: i * 2, d: 2 })), ...mv(s.chords)] }; })(); // testlåten med 30 s intro
const s = process.argv[2] ? JSON.parse(fs.readFileSync(new URL(`../data/songs/${process.argv[2]}/song.json`, import.meta.url))) : intro, tu = s.tuning || 0;
const chord = (t) => s.chords.find((c) => t >= c.t && t < c.t + c.d), idx = (t) => s.notes.findIndex((n) => t >= n.t && t < n.t + n.d - Math.min(0.05, n.d * 0.2)), mel = (t) => { const i = idx(t); return i < 0 ? null : s.notes[i].m + tu; };
const first = s.notes[0].t, sung = (t) => s.notes.some((n) => t > n.t - 1.2 && t < n.t + n.d + 1.2);
const run = (f, lv, part) => { const x = new Scorer(s, lv, part); for (let t = 0; t < s.duration; t += HOP) x.frame({ t, midi: f(t) }); x.close(); return x.score(Infinity); };
const arp = (step) => (t) => { const c = chord(t); return c && t % step < step * 0.9 ? 60 + tu + c.pcs[Math.floor(t / step) % c.pcs.length] : null; };
const alt = (every) => (t) => { const i = idx(t); if (i < 0) return null; const n = s.notes[i], c = chord(n.t + n.d / 2); if (!c || i % every) return n.m + tu; const o = c.pcs.filter((p) => p !== ((n.m % 12) + 12) % 12); return 60 + tu + o[i % o.length]; }; // egna ackordtoner i sångens rytm
const extra = (t) => { const m = mel(t); if (m !== null) return m; const p = s.notes.findLast((n) => n.t + n.d <= t), x = s.notes.find((n) => n.t > t); return p && x && x.t - p.t - p.d > 0.5 && t - p.t - p.d < 0.6 ? arp(0.3)(t) : null; };
let bad = 0; const R = {}, ok = (n, r, c, why) => { R[n] = r; if (!c(r)) bad++; console.log(`${c(r) ? '  ok ' : ' FEL '} ${n.padEnd(46)} ${String(r.total).padStart(3)} % = ${r.pct} % + stil ${r.style}  (ton ${r.hit}, takt ${r.time})`); };
ok('perfekt sång', run(mel), (r) => r.pct === 100 && r.total === 100);
ok('perfekt sång, en oktav ner', run((t) => mel(t) && mel(t) - 12), (r) => r.pct === 100);
ok('halva sången, sedan tyst', run((t) => (t < (first + s.notes.at(-1).t) / 2 ? mel(t) : null)), (r) => r.pct > 35 && r.pct < 65);
ok('rätt toner, 0,3 s för sent', run((t) => mel(t - 0.3)), (r) => r.total < 95);
ok('en halvton fel', run((t) => mel(t) && mel(t) + 1), (r) => r.total < 35);
ok('var fjärde ton byts mot en egen i ackordet', run(alt(4)), (r) => r.total > 103);
ok('varannan ton byts mot en egen i ackordet', run(alt(2)), (r) => r.total > 70);
ok('alla toner byts, melodin sjungs aldrig', run(alt(1)), (r) => r.total < 60);
ok('perfekt sång med utsmyckning i pauserna', run(extra), (r) => r.total >= 100);
ok('ackordtoner i introt, sedan tyst', run((t) => (t < first - 1.2 ? arp(0.5)(t) : null)), (r) => r.total === 0);
ok('en enda ton i introt, sedan tyst', run((t) => (t < first - 1.2 ? 60 + tu : null)), (r) => r.total === 0);
ok('ackordtoner bara utanför sången', run((t) => (sung(t) ? null : arp(0.5)(t))), (r) => r.total === 0);
ok('perfekt sång + ackordtoner utanför sången', run((t) => mel(t) ?? (sung(t) ? null : arp(0.5)(t))), (r) => r.total <= 101);
ok('en enda ton hela låten', run(() => 60 + tu + s.key.pcs[0]), (r) => r.total < 40);
for (const st of [0.25, 0.5, 1]) ok(`struntar i sången, ackordtoner var ${st} s`, run(arp(st)), (r) => r.total < 75 && r.total < R['varannan ton byts mot en egen i ackordet'].total);
{ const h = (t) => (t < (first + s.notes.at(-1).t) / 2 ? alt(4)(t) : null), a = run(h), b = R['var fjärde ton byts mot en egen i ackordet']; ok('halva sången med egna toner: ungefär halva stilen', a, () => a.style < b.style * 0.6); }
{ const a = run((t) => mel(t) && mel(t) + 0.5, 'easy').pct, b = run((t) => mel(t) && mel(t) + 0.5).pct, c = run((t) => mel(t) && mel(t) + 0.5, 'hard').pct; if (!(a > b && b > c)) bad++; console.log(`${a > b && b > c ? '  ok ' : ' FEL '} 50 cent fel: lätt ${a} %, medel ${b} %, svår ${c} %`); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exitCode = bad ? 1 : 0;
