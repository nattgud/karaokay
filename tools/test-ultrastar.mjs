// Prövar inläsning av UltraStar-filer: node tools/test-ultrastar.mjs [song.json] [annan song.json]
import fs from 'fs';
import { parse, fit, decode } from '../public/js/ultrastar.js';
import { demoSong } from '../server/demo.js';
let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); };
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), hop = 0.02;
const demo = () => { const s = demoSong(), midi = Array(Math.ceil(s.duration / hop)).fill(null); for (const n of s.notes) for (let i = Math.ceil(n.t / hop); i < (n.t + n.d - 0.04) / hop; i++) midi[i] = n.m + (s.tuning || 0) + 0.2 * Math.sin(i); return { ...s, contour: { hop, midi } }; };
const song = process.argv[2] ? read(process.argv[2]) : demo();
const make = (s, { late = 0, up = 0, fast = 1 } = {}) => { const q = 60 / (300 * 4); return `#TITLE:Prov\n#ARTIST:Å\n#BPM:300,00\n#GAP:${Math.round((s.notes[0].t + late) * 1000)}\n${s.notes.map((n, i) => `${i % 9 === 4 ? '*' : ':'} ${Math.round(((n.t - s.notes[0].t) * fast) / q)} ${Math.max(1, Math.round((n.d * fast) / q))} ${n.m - 60 + up} ${i % 2 ? 'la ' : 'tra'}${i % 8 === 7 ? `\n- ${Math.round(((n.t + n.d - s.notes[0].t) * fast) / q)}` : ''}`).join('\n')}\nE\n`; };
const near = (f, s) => s.notes.filter((n) => f.notes.some((x) => Math.abs(n.t - x.t) < 0.09 && Math.abs(n.m - x.m) % 12 === 0)).length / s.notes.length;
for (const [name, o] of [['samma version', {}], ['7,3 s längre intro', { late: 7.3 }], ['tre halvtoner upp', { up: 3 }], ['0,4 % långsammare och 12 s tidigare', { late: -Math.min(12, song.notes[0].t), fast: 1.004 }]]) { const a = performance.now(), f = fit(song, parse(make(song, o))), k = near(f, song); check(k > 0.95 && f.match > 0.5, `${name}: ${Math.round(k * 100)} % av tonerna på plats, stämmer ${Math.round(f.match * 100)} % (${Math.round(performance.now() - a)} ms)`); }
if (process.argv[3]) { const f = fit(song, parse(make(read(process.argv[3])))); check(f.match < 0.5, `fel låt avslöjas: stämmer bara ${Math.round(f.match * 100)} %`); }
const u = parse('#TITLE:X\r\n#BPM:300\r\n#GAP:1000\r\n: 0 4 0 Hej\r\n: 4 4 2  på\r\n: 8 4 4 ~\r\nF 12 4 0  dig\r\n- 18\r\n* 20 4 5 Slut\r\nE'); check(u.notes.length === 4 && u.lyrics.length === 2 && u.lyrics[0].words.map((w) => w.w).join('|') === 'Hej|på|dig' && Math.abs(u.lyrics[0].words[1].d - 0.4) < 1e-6 && u.notes[0].t === 1, 'stavelser, förlängda ord och fria toner');
const d = parse('#BPM:300\nP1\n: 0 4 0 Jag\n- 5\n: 20 4 5 Vi\nP2\n: 10 4 2 Du\n- 15\n: 20 4 5 Vi\nE'); check(d.lyrics.map((l) => l.p).join() === 'a,b,ab' && d.notes.length === 3, 'duett: varsin stämma och gemensamma rader');
const rel = parse('#BPM:300\n#RELATIVE:YES\n: 0 4 0 A\n- 8 10\n: 0 4 0 B\nE'); check(Math.abs(rel.notes[1].t - 0.5) < 1e-6, 'relativa tider');
check(decode(new Uint8Array([0xe5, 0xe4, 0xf6])) === 'åäö' && decode(new TextEncoder().encode('åäö')) === 'åäö', 'svenska tecken i äldre och nyare filer');
let err = ''; try { parse('hej'); } catch (e) { err = e.message; } check(/ingen UltraStar/.test(err), 'andra filer nekas');
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
