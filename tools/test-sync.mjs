// Prövar synken i telefonen: ljudklockan, bildens fördröjning, synktestet och taktmätaren. node tools/test-sync.mjs
import assert from 'node:assert/strict';
import { Clock, picture, judge, onTv, VIEW } from '../public/js/sync.js'; import { sweep, trip, GAP, LAST } from '../public/js/gauge.js';
import { Match } from '../server/match.js';
import { demoSong } from '../server/demo.js';
let x = 7; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
{ // Klockan: läses den av upp till 30 ms för sent blir tiden ändå rätt, och står ljudet still följer den med
  const ac = { currentTime: 0 }; let pc = 0, stop = 0; const c = new Clock(ac, () => pc); let worst = 0;
  for (let i = 0; i < 2000; i++) { pc = i * 16; ac.currentTime = (pc - stop - rnd() * 30) / 1000; const e = Math.abs(c.now() - (pc - stop) / 1000); if (i > 60) worst = Math.max(worst, e); } assert.ok(worst < 0.004, `klockan ${worst}`);
  stop = 500; for (let i = 2000; i < 2200; i++) { pc = i * 16; ac.currentTime = (pc - stop - rnd() * 30) / 1000; c.now(); } assert.ok(Math.abs(c.now() - (pc - stop) / 1000) < 0.006, 'uppehåll i ljudet'); }
{ // Bilden: mikrofonens del räknas inte, och det man själv ställt in gäller
  assert.equal(picture(-0.05, null), 0); assert.ok(Math.abs(picture(0.197, null) - 0.197) < 1e-9); assert.equal(picture(0.267, 0.04), 0.04); assert.equal(picture(2, null), 0.35); }
{ // Synktestet: rätt fördröjning trots ojämna tryck, och slarv godkänns inte
  const K = Array.from({ length: 14 }, (_, i) => 1 + i * 0.6);
  for (const d of [-0.04, 0, 0.12, 0.28, 0.4]) { const r = judge(K.map((c) => c + d + (rnd() - 0.5) * 0.08), K); assert.ok(r.ok && Math.abs(r.delay - d) < 0.02, `tryck ${d}: ${r.delay}`); }
  assert.ok(judge(K.filter((_, i) => i !== 5).map((c, i) => c + 0.1 + (i === 8 ? 0.2 : 0)), K).ok, 'ett missat och ett fel tryck'); assert.ok(!judge(K.slice(0, 5), K).ok, 'för få'); assert.ok(!judge(K.map((c) => c + rnd() * 0.45), K).ok, 'slumpvis'); }
{ // Mobilen mäter sin egen mikrofon, även i ett rum som ekar och med musik i bakgrunden
  const x = (lag, amp, noise) => { let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1, o = new Float32Array(Math.round((LAST + 0.6) * 16000)), w = sweep(16000); for (let i = 0; i < o.length; i++) o[i] = noise * (rnd() + Math.sin(i * 0.13) * 2 + Math.sin(i * 0.9)); for (const t of [0.4, 0.4 + GAP]) for (const [d, g] of [[0, 1], [0.013, 0.5], [0.04, 0.35]]) { const a = Math.round((t + lag + d) * 16000); for (let i = 0; i < w.length; i++) if (a + i < o.length) o[a + i] += w[i] * g * amp; } return o; };
  for (const lag of [0.06, 0.17, 0.42]) assert.ok(Math.abs(trip(x(lag, 0.3, 0.02), 7, 7.4) - lag) < 0.003, `mikrofonens tid ${lag}`); assert.equal(trip(x(0.1, 0, 0.05), 7, 7.4), null); // hörs inget svep gissar den inte
  assert.ok(Math.abs(onTv(0.4, null) - (0.4 - VIEW)) < 1e-9 && Math.abs(onTv(0.4, 0.06) - onTv(0.4, 0) - 0.06) < 1e-9);
  const m = new Match({ notes: [], duration: 10, tuning: 0, key: { pcs: [0] }, chords: [], beats: [] }, () => {}, 0); m.add(1, 'normal', null, false, 0.12); m.p.get(1).cal = { ok: true, delay: 0.5 }; assert.ok(Math.abs(m.lag() - 0.5) < 1e-9 && Math.abs(m.air() - 0.38) < 1e-9, 'mikrofonens del räknas bort för bilden, men inte för poängen'); }
{ // Taktmätaren och telefonens första klockslag
  const s = demoSong(), m = new Match(s, (i, o) => o.fill(0), 0); m.add(1, 'normal'); const c = m.p.get(1).scorer, tu = s.tuning || 0, off = (late) => { const k = new (c.constructor)(s, 'normal'); let v = null; for (let t = 0; t < 40; t += 0.016) { const n = s.notes.find((n) => t >= n.t + late && t < n.t + n.d * 0.8 + late); k.frame({ t, midi: n ? n.m + tu : null }); v = k.beatOff() ?? v; } return v; };
  assert.ok(Math.abs(off(0)) < 0.05, `i takt ${off(0)}`); assert.ok(off(0.2) > 0.14, `sent ${off(0.2)}`); assert.ok(off(-0.15) < -0.08, `tidigt ${off(-0.15)}`);
  const p = m.p.get(1); for (let i = 0; i < 700; i++) m.push(1, i * 256, -4600 + i * 16 + (i < 300 ? 40 : 0) + rnd() * 5, new Int16Array(256)); p.cal = { ok: true, delay: 0.3 }; assert.ok(Math.abs(m.lag() - 0.26) < 0.011, `rummets fördröjning ${m.lag()}`); }
console.log('ok  synken: klockan, bilden, synktestet och taktmätaren');
