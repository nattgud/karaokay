// Prövar hur servern väljer analysdator: node tools/test-jobs.mjs
import { Jobs } from '../server/jobs.js';
let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); }, tick = () => new Promise((r) => setTimeout(r, 5));
const FAST = { name: 'Snabb', speed: 0.3 }, SLOW = { name: 'Långsam', speed: 3 }, MID = { name: 'Mellan', speed: 0.5 };
const setup = (l, speeds) => { const j = new Jobs(speeds), got = {}; for (const [id, i] of Object.entries(l)) { j.hello(id, { load: 0, ...i }); poll(j, got, id); } return { j, got }; };
const poll = (j, got, id) => { j.next('song', j.pcs.get(id), 1e6, () => {}).then((x) => { if (x) (got[id] ||= []).push(x); }); }, song = (n) => ({ songId: n, title: n });
{ const { j, got } = setup({ a: SLOW, b: FAST, c: MID }); j.add('song', song('1')); await tick(); check(got.b?.length === 1 && !got.a && !got.c, 'den snabbaste lediga får låten');
  j.add('song', song('2')); await tick(); check(got.c?.length === 1, 'nästa låt går till den näst snabbaste'); j.add('song', song('3')); await tick(); check(!got.a, 'en mycket långsam dator får inte låten när en snabb snart är ledig');
  j.finish(got.b[0].id, 'b', null, 200); poll(j, got, 'b'); await tick(); check(got.b.length === 2 && got.b[1].songId === '3', 'den snabba tar nästa när den är klar'); }
{ const { j, got } = setup({ a: { ...FAST, load: 0.95 }, b: MID }); j.add('song', song('1')); await tick(); check(!!got.b && !got.a, 'en dator som används till annat får vänta'); }
{ const { j, got } = setup({ a: { ...FAST, cramped: true }, b: MID }); j.add('song', song('1')); await tick(); check(!!got.b, 'fullt grafikminne väljs bort'); }
{ const { j, got } = setup({ a: SLOW }); j.add('song', song('1')); await tick(); check(!!got.a, 'ensam långsam dator får låten'); }
{ const { j, got } = setup({ a: FAST, b: SLOW }), x = j.add('song', song('1')); await tick(); j.fail(x.id, 'a', 'minnet tog slut'); await tick(); check(got.b?.length === 1, 'misslyckas en dator får nästa försöka'); check(!j.progress(x.id, 'a', 'x', 1) && j.progress(x.id, 'b', 'x', 1), 'den första får inte längre röra låten'); j.fail(x.id, 'b', 'trasig fil'); check(x.state === 'failed' && x.step === 'trasig fil', 'har alla misslyckats visas felet'); }
{ const { j, got } = setup({ a: FAST, b: SLOW }), x = j.add('song', song('1')); await tick(); x.at -= 95000; j.sweep(); await tick(); check(got.b?.length === 1, 'stängs datorn av flyttas låten'); }
{ const { j, got } = setup({ a: FAST, b: SLOW }); j.add('song', song('1')); await tick(); j.drop('a'); await tick(); check(got.b?.length === 1 && !j.pcs.has('a'), 'kopplas datorn bort flyttas låten'); }
{ const m = new Map([['a', 5]]), { j, got } = setup({ a: FAST, b: MID }, { get: (i) => m.get(i), set: (i, v) => m.set(i, v) }); const x = j.add('song', song('1')); await tick(); check(!!got.b, 'uppmätt fart går före provkörningen'); x.start -= 120000; j.finish(x.id, 'b', null, 200); check(Math.abs(m.get('b') - 0.5) < 0.01, 'farten mäts på riktiga låtar'); }
{ const j = new Jobs(), x = j.add('song', song('1')); check(!j.online && x.state === 'queued', 'utan dator väntar låten'); const got = {}; j.hello('a', FAST); poll(j, got, 'a'); await tick(); check(!!got.a && j.online, 'och startar när en dator ansluter'); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
