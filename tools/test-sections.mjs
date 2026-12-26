// Testar markörerna för vers och refräng på påhittade texter.
import { sections } from '../public/js/sections.js';
let bad = 0; const check = (ok, s) => { console.log(`${ok ? '  ok ' : ' FEL '} ${s}`); if (!ok) bad++; };
const V = (n) => ['röd bil', 'grön båt', 'gul buss', 'blå tåg'].map((x, i) => `${x} nummer${n} rad${n}${i} ord${n * 7 + i}`), C = ['nu dansar vi hela natten', 'månen lyser över sjön', 'ingen går hem än', 'nu dansar vi igen'];
function make(blocks, title = 'Provet', cut = true) { // varje rad tar 3 s. Ett tal är en paus i sekunder.
  let t = 5; const lyrics = [], notes = []; for (const b of blocks) { if (typeof b === 'number') { t += b; continue; } b.forEach((s, i) => { const w = s.split(' '); lyrics.push({ t, d: 2.6, ...(i || !cut ? {} : { b: 1 }), words: w.map((x, k) => ({ t: t + k * 0.4, d: 0.35, w: x })) }); notes.push({ t, d: 2.5, m: 60 }); t += 3; }); }
  return { title, duration: t + 5, lyrics, notes };
}
const kinds = (s) => sections(s).map((x) => x.k || '-').join(' ');
{ const s = make([V(1), C, V(2), C, 15, V(3), C]), r = sections(s); check(kinds(s) === 'Vers Refräng Vers Refräng Mellanspel - Refräng', `vanlig låt: ${kinds(s)}`); check(r[1].t === 17 && Math.abs(r[1].e - 28.6) < 0.01, `refrängen ligger rätt (${r[1].t} till ${r[1].e} s)`); check(r.every((x, i) => !i || x.t >= r[i - 1].e - 0.01), 'markörerna går inte in i varandra'); }
{ const k = kinds(make([[...V(1), ...C], [...V(2), ...C], [...V(3), ...C]])); check(k === 'Vers Refräng Vers Refräng - Refräng', `vers och refräng i samma stycke delas: ${k}`); }
{ const x = C.map((s, i) => (i === 1 ? s.replace('sjön', 'staden') : s)), k = kinds(make([V(1), C, V(2), x])); check(k === 'Vers Refräng Vers Refräng', `ett ändrat ord i refrängen: ${k}`); }
check(kinds(make([V(1), V(2), V(3), V(4)])) === '', 'inget upprepas: inga markörer'); check(kinds(make([V(1), C, V(2), C], 'Provet', false)) === '', 'ingen styckeindelning: inga markörer');
check(kinds(make([V(1), V(2), V(3), V(1)])) === '', 'första versen sjungs igen på slutet: inte en refräng'); check(sections({ title: '', duration: 10, notes: [], lyrics: [] }).length === 0, 'låt utan text');
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exitCode = bad ? 1 : 0;
