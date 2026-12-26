// Testar felrättningen av melodin på en påhittad låt i C-dur.
import { purify } from '../server/purify.js';
let bad = 0; const check = (ok, s) => { console.log(`${ok ? '  ok ' : ' FEL '} ${s}`); if (!ok) bad++; };
const C = [0, 2, 4, 5, 7, 9, 11], tune = Array.from({ length: 60 }, (_, i) => 60 + C[(i * 3) % 7]);
// sung(i, m): vad som verkligen hördes, noted(i, m): tonen analysen skrev upp
function make(sung = (i, m) => m, noted = (i, m) => m, extra = {}) {
  const notes = tune.map((m, i) => ({ t: i * 0.5, d: 0.4, m: noted(i, m), ...(extra[i] || {}) })), midi = new Array(1600).fill(null); tune.forEach((m, i) => { for (let k = 0; k < 20; k++) midi[i * 25 + k] = sung(i, m); });
  const s = { key: { pcs: C }, chords: [], tuning: 0, contour: { hop: 0.02, midi }, notes }; return purify(s, notes);
}
check(make().every((n, i) => n.m === tune[i]), 'rätt toner rörs inte');
{ const at = tune.findIndex((m, i) => i > 9 && m === 60), N = make((i, m) => (i === at ? 60.55 : m), (i, m) => (i === at ? 61 : m)); check(N[at].m === 60, 'en ton som sjöngs lite högt rättas till tonarten'); check(N.every((n, i) => n.t === i * 0.5 && n.d === 0.4), 'tiderna är orörda'); }
{ const blue = (i, m) => (m === 64 ? 63 : m), N = make(blue, blue); check(N.every((n, i) => n.m === blue(i, tune[i])), 'en ton utanför tonarten som sjungs ofta och tydligt får vara kvar'); }
{ const at = tune.findIndex((m, i) => i > 9 && m === 60), N = make((i, m) => (i === at ? 60.55 : m), (i, m) => (i === at ? 61 : m), { [at]: { e: 1 } }); check(N[at].m === 61, 'det som ändrats i redigeraren rörs inte'); }
check(purify({ key: { pcs: C }, chords: [], notes: [] }, []).length === 0, 'låt utan toner');
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exitCode = bad ? 1 : 0;
