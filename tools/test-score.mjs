// Testar poängreglerna utan ljud: lönar det sig att sjunga låten, och går det att fuska?   node tools/test-score.mjs [låt-id]
import fs from 'fs';
import { demoSong } from '../server/demo.js';
import { Match } from '../server/match.js';
import { rhythm } from '../server/rhythm.js';
import { Library } from '../server/library.js';
import os from 'os';
import path from 'path';
import { simplify } from '../server/simplify.js';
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
ok('rätt toner, 0,4 s för sent', run((t) => mel(t - 0.4)), (r) => r.time < 95 && r.total < 100);
ok('en halvton fel: förlåts delvis på lätt', run((t) => mel(t) && mel(t) + 1, 'easy'), (r) => r.total > 25 && r.total < 60);
ok('en halvton fel: kostar mycket på medel', run((t) => mel(t) && mel(t) + 1), (r) => r.total < 40);
ok('en halvton fel: inget värt på svår', run((t) => mel(t) && mel(t) + 1, 'hard'), (r) => r.total < 15);
ok('en kvarts halvton fel: kostar på svår', run((t) => mel(t) && mel(t) + 0.25, 'hard'), (r) => r.pct > 45 && r.pct < 90);
ok('två halvtoner fel', run((t) => mel(t) && mel(t) + 2), (r) => r.total < 35);
ok('mikrofonen tappar var tredje bit av sången', run((t) => (t % 0.3 < 0.1 ? null : mel(t))), (r) => r.total >= 97);
ok('hoppar mellan slumptoner, lätt', (() => { let x = 7, k = 0, m = 60; return run(() => { if (k-- < 1) { k = 20; x = (x * 16807) % 2147483647; m = 52 + (x % 18); } return m; }, 'easy'); })(), (r) => r.total < 75);
ok('var fjärde ton byts mot en egen i ackordet', run(alt(4)), (r) => r.total > 103);
ok('varannan ton byts mot en egen i ackordet', run(alt(2)), (r) => r.total > 70);
ok('alla toner byts, melodin sjungs aldrig', run(alt(1)), (r) => r.total < 60);
ok('perfekt sång med utsmyckning i pauserna', run(extra), (r) => r.total >= 100);
ok('ackordtoner i introt, sedan tyst', run((t) => (t < first - 1.2 ? arp(0.5)(t) : null)), (r) => r.total === 0);
ok('en enda ton i introt, sedan tyst', run((t) => (t < first - 1.2 ? 60 + tu : null)), (r) => r.total === 0);
ok('ackordtoner bara utanför sången', run((t) => (sung(t) ? null : arp(0.5)(t))), (r) => r.total === 0);
ok('perfekt sång + freestyle i uppehållen', run((t) => mel(t) ?? (sung(t) ? null : arp(0.5)(t))), (r) => r.total > 110 && r.total <= 122);
ok('en enda ton hela låten', run(() => 60 + tu + s.key.pcs[0]), (r) => r.total < 40);
for (const st of [0.25, 0.5, 1]) ok(`struntar i sången, ackordtoner var ${st} s`, run(arp(st)), (r) => r.total < 75 && r.total < R['varannan ton byts mot en egen i ackordet'].total);
{ const h = (t) => (t < (first + s.notes.at(-1).t) / 2 ? alt(4)(t) : null), a = run(h), b = R['var fjärde ton byts mot en egen i ackordet']; ok('halva sången med egna toner: ungefär halva stilen', a, () => a.style < b.style * 0.6); }
{ const a = run((t) => mel(t) && mel(t) + 0.6, 'easy').pct, b = run((t) => mel(t) && mel(t) + 0.6).pct, c = run((t) => mel(t) && mel(t) + 0.6, 'hard').pct; if (!(a > b && b > c)) bad++; console.log(`${a > b && b > c ? '  ok ' : ' FEL '} 0,6 halvtoner fel: lätt ${a} %, medel ${b} %, svår ${c} %`); }
{ // Rensning och förenkling
  const w = (t, d) => ({ t, d, w: 'x' }), N = [], W = []; for (let i = 0; i < 40; i++) { N.push({ t: i, d: 0.3, m: 60 + (i % 3) }, { t: i + 0.3, d: 0.08, m: 63 }, { t: i + 0.4, d: 0.4, m: 62 }); W.push(w(i, 0.8)); } N.push({ t: 45, d: 0.1, m: 71 }, { t: 50, d: 0.12, m: 48 }, { t: 60, d: 0.9, m: 64 }, { t: 61, d: 0.6, m: 65 }); N.splice(4, 0, { t: 1.29, d: 0.09, m: 80 }); N.sort((a, b) => a.t - b.t);
  const x = { notes: N, lyrics: [{ words: W }] }, [e, n, h] = ['easy', 'normal', 'hard'].map((l) => simplify(x, l)), say = (c, m) => { if (!c) bad++; console.log(`${c ? '  ok ' : ' FEL '} ${m}`); };
  say(e.notes.length < n.notes.length && n.notes.length <= h.notes.length && h.notes.length < N.length, `lättare nivå ger färre toner: ${e.notes.length}, ${n.notes.length}, ${h.notes.length} av ${N.length}`); say(![45, 50].some((t) => h.notes.some((y) => y.t === t)) && !h.notes.some((y) => y.m === 80), 'ensamma korta toner och hopp försvinner'); say(h.notes.some((y) => y.t === 60), 'en längre ramsa utan text är kvar'); say([e, n, h].every((s) => s.notes.every((y, i) => !i || y.t >= s.notes[i - 1].t + s.notes[i - 1].d - 0.002)), 'tonerna överlappar inte'); say(N[4].m === 80 || N.some((y) => y.m === 80), 'originalet ändras inte'); }
{ // Bruset i mikrofonen: korta knäpp ritas och räknas inte, en hållen ton gör det
  const m = new Match(s, null, 0); m.add(1, 'normal'); const p = m.p.get(1), n0 = s.notes[0], put = (t, midi) => p.frames.push({ t, midi, m0: midi, rms: 0.1, trust: 99, quick: { t, midi } }); let t = n0.t; for (let i = 0; i < 40; i++) put(t += HOP, i % 4 < 2 ? 50 + ((i * 7) % 20) : null); const a = m.fresh(1); m.step(99, true); const good = m.p.get(1).scorer.score(Infinity).hit; for (let i = 0; i < 10; i++) put(t += HOP, n0.m + tu); const b = m.fresh(1);
  const c = a.every((f) => f[1] === null) && good === 0 && b.filter((f) => f[1] !== null).length === 10; if (!c) bad++; console.log(`${c ? '  ok ' : ' FEL '} knäpp och brus syns inte och ger inga poäng, en hållen ton syns från början`); }
{ // Growl och rap: takten räknas i stället för tonen
  const RT = 16000, D = 40, V = new Int16Array(D * RT), hits = [], words = []; let x = 5; const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647) * 2 - 1; for (let t = 1; t < D - 2; t += [0.6, 0.45, 0.8, 0.55][hits.length % 4]) { hits.push(t); words.push({ t: t + 0.06, d: 0.35, w: 'x' }); for (let i = 0; i < 0.32 * RT; i++) V[Math.round(t * RT) + i] = rnd() * 9000 * Math.exp(-i / 3000); }
  const lyrics = []; for (let i = 0; i < words.length; i += 5) lyrics.push({ t: words[i].t, d: 2, words: words.slice(i, i + 5) }); const base = { ...s, duration: D, lyrics, notes: [{ t: 3, d: 0.1, m: 60, u: 1 }], contour: { hop: 0.02, midi: Array(D * 50).fill(null) } }, g = await rhythm(base, V), G = g.notes.filter((n) => n.g), say = (c, m) => { if (!c) bad++; console.log(`${c ? '  ok ' : ' FEL '} ${m}`); };
  say(hits.every((t) => G.some((n) => Math.abs(n.t - t) < 0.04)) && G.length <= hits.length + 1, `varje growlat ord får ett taktslag där rösten slår till (${G.length} av ${hits.length})`); say((await rhythm({ ...base, contour: { hop: 0.02, midi: Array(D * 50).fill(60) } }, V)).notes.length === 1, 'sjungna låtar rörs inte');
  { // En ny version av regeln får aldrig kosta originaltoner
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krhythm-')), lib = new Library(dir), P = (f) => path.join(dir, 'x', f), read = () => JSON.parse(fs.readFileSync(P('song.json'), 'utf8')), put = (o) => fs.writeFileSync(P('song.json'), JSON.stringify(o)); fs.mkdirSync(path.join(dir, 'x')); put({ ...base, id: 'x' }); fs.writeFileSync(P('ref_v.pcm'), Buffer.from(V.buffer));
    const one = await lib.rhythm('x'), A = read(), again = await lib.rhythm('x'); put({ ...A, rhythm: 0 }); await lib.rhythm('x'); const B = read(); say(one && !again && A.notes.some((n) => n.g) && JSON.stringify(A.was) === JSON.stringify(base.notes), 'biblioteket gör taktrader en gång och sparar originaltonerna'); say(JSON.stringify(B) === JSON.stringify(A), 'en ny genomgång ger samma toner, inget försvinner');
    put({ ...base, id: 'x', notes: [{ t: 3, d: 1, m: 60, e: 1 }] }); fs.writeFileSync(path.join(dir, 'x', 'original.json'), '{}'); say(!(await lib.rhythm('x')) && read().notes.length === 1, 'låtar som ändrats i redigeraren rörs inte'); fs.rmSync(dir, { recursive: true, force: true }); }
  const play = (f, midi = null) => { const c = new Scorer(simplify(g, 'normal'), 'normal'); for (let t = 0; t < D; t += HOP) { const a = f(t); c.frame({ t, midi: a ? midi : null, voice: a > 0, amp: a }); } c.close(); return c.score(Infinity).total; }, env = (o) => (t) => { const h = hits.find((q) => t >= q + o && t < q + o + 0.3); return h === undefined ? 0 : Math.exp(-(t - h - o) * 5); };
  const r = [play(env(0)), play(env(0), 47), play(env(0.22)), play(() => 1), play(() => 0)]; say(r[0] > 90 && r[1] > 90 && r[2] < 65 && r[3] < 45 && r[4] === 0, `i takt ${r[0]} %, i takt på valfri ton ${r[1]} %, 0,22 s för sent ${r[2]} %, vrål utan uppehåll ${r[3]} %, tyst ${r[4]} %`); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exitCode = bad ? 1 : 0;
