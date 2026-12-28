// Testar ljudkedjan i ett simulerat rum: ger rätt person poäng, och ger TV:n inga?
import { demoSong, demoAudio, down } from '../server/demo.js';
import { Match, makeRef } from '../server/match.js';
import { RATE } from '../server/dsp/singer.js';
import { VoicePitch } from '../server/dsp/voice.js';
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { noteParts } from '../public/js/parts.js';
import { roomIR, convolve, voice, tvStream, mix, delay, toPcm, rng } from './sim.mjs';

const song = demoSong(), { back, voc } = demoAudio(song), B = down(back), V = down(voc), PRE = 5, LEN = Math.round((PRE + song.duration) * RATE), LAG = 0.17;
const tv = delay(convolve(tvStream(B, PRE, LEN), roomIR()), LAG), r = rng(9), noise = Float32Array.from({ length: LEN }, () => r() * 0.003);
const sing = (o) => delay(voice(song.notes, LEN, PRE, o), LAG);
const chordNotes = []; for (const c of song.chords) c.pcs.forEach((p, i) => { if (c.d < 2) chordNotes.push({ t: c.t + i * 0.3, d: 0.28, m: 60 + p }); });

function run(mics, parts = []) {
  const m = new Match(song, makeRef(B, V, 0), 0); mics.forEach((_, i) => m.add(i, 'normal', parts[i])); const pcm = mics.map(toPcm);
  for (let i = 0; i + 640 <= LEN; i += 640) { pcm.forEach((x, k) => m.push(k, i, (i / RATE - PRE) * 1000, x.subarray(i, i + 640))); if (i % 6400 === 0) m.step(i / RATE - PRE); }
  m.step(0, true); return mics.map((_, k) => { const p = m.p.get(k); return { ...p.scorer.score(Infinity), cal: p.cal }; });
}
const far = (lag, sync) => { const x = tvStream(B, PRE, LEN); if (!sync) x.fill(0, 0, PRE * RATE); return run([mix([delay(convolve(x, roomIR()), lag), 0.3], [noise, 1], [delay(voice(song.notes, LEN, PRE), lag), 1])]); };
const show = (s) => `${s.total} % = ${s.pct} % + stil ${s.style} (ton ${s.hit}, takt ${s.time})`;
const one = (o, g = 0.3) => () => run([mix([tv, g], [noise, 1], [sing(o), 1])]);
const free = (notes) => () => run([mix([tv, 0.3], [noise, 1], [delay(voice(notes, LEN, PRE), LAG), 1])]);
const silent = (g) => () => run([mix([tv, g], [noise, 1])]);
// Telefonens och TV:ns klockor går olika fort (miljondelar), och en belastad telefon hoppar över ljud (sampel, var åttonde sekund)
const warp = (x, ppm, cut = 0) => { const y = new Float32Array(LEN); let j = 0; for (let i = 0; i < LEN; i++) { if (cut && i > PRE * RATE && i % (8 * RATE) === 0) j += cut; const a = Math.floor(j); y[i] = (x[a] || 0) + (j - a) * ((x[a + 1] || 0) - (x[a] || 0)); j += 1 + ppm / 1e6; } return y; };
const odd = (ppm, cut, on = 0) => () => run([warp(mix([tv, 0.4], [noise, 1], [sing({}), on]), ppm, cut)]);
// Varje fall är oberoende och körs i en egen tråd, några i taget
const CASES = {
  tyst1: silent(0.1), tyst3: silent(0.3), tyst6: silent(0.6), klocka: odd(80, 0), hopp: odd(0, 48), klockaSang: odd(80, 0, 1), hoppSang: odd(0, 48, 1), bra: one({}), hog: one({}, 0.6), oktav: one({ shift: -12 }), cent45: one({ cents: 45 }), glid: one({ drift: 1.4, vib: 0 }), halvton: one({ shift: 1 }), tva: one({ shift: 2 }),
  ackord: free(chordNotes), drone: free([{ t: 1, d: song.duration - 2, m: 60 }]),
  egna: free(song.notes.map((n, i) => { const c = song.chords.find((x) => n.t + n.d / 2 < x.t + x.d), o = c.pcs.filter((p) => p !== n.m % 12); return i % 4 ? n : { ...n, m: 60 + o[i % o.length] }; })),
  duett: () => { const P = noteParts(song), of = (c) => delay(voice(song.notes.filter((_, i) => P[i].includes(c)), LEN, PRE, { seed: c === 'a' ? 3 : 5 }), LAG), x = of('a'), y = of('b'); return run([mix([tv, 0.3], [noise, 1], [x, 1], [y, 0.12]), mix([tv, 0.3], [noise, 1], [y, 1], [x, 0.12])], ['a', 'b']); },
  allt: () => { const v = sing({}); return run([mix([tv, 0.3], [noise, 1], [v, 1])], ['a']); },
  // En TV som är långt efter (Chromecast, TV och högtalare i rad), och en där synkljudet inte hörs alls: då mäts musiken
  sen: () => far(1.2, true), stum: () => far(0.9, false),
  granne: () => { const v = sing({}); return run([mix([tv, 0.3], [noise, 1], [v, 1]), mix([tv, 0.3], [noise, 1], [v, 0.15])]); },
};
if (!isMainThread) { for (const n of workerData) parentPort.postMessage([n, CASES[n]()]); }
else {
let bad = 0; const check = (ok, s) => { console.log(`${ok ? '  ok ' : ' FEL '} ${s}`); if (!ok) bad++; };
for (const m of [40, 52, 60, 69, 76]) { const f = 440 * 2 ** ((m - 69) / 12), x = Float64Array.from({ length: 1024 }, (_, i) => Math.sin((2 * Math.PI * f * i) / RATE) + 0.5 * Math.sin((4 * Math.PI * f * i) / RATE)); const v = new VoicePitch(1024), tyst = new Float64Array(1024); let p; for (let i = 0; i < 4; i++) p = v.run(x, tyst); check(p && Math.abs(p.midi - m) < 0.15, `ton ${m} mäts som ${p?.midi.toFixed(2)}`); }

  console.time('  tid');
  const names = Object.keys(CASES), T = 4, R = {};
  await Promise.all(Array.from({ length: T }, (_, k) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: names.filter((_, i) => i % T === k) }); w.on('message', ([n, r]) => { R[n] = r; }); w.on('error', no); w.on('exit', ok); })));
  for (const [n, g] of [['tyst1', 0.1], ['tyst3', 0.3], ['tyst6', 0.6]]) { const [s] = R[n]; check(Math.abs(s.cal.delay - LAG) < 0.006 && s.cal.ok, `TV-styrka ${g}: fördröjning ${(s.cal.delay * 1000).toFixed(1)} ms (rätt: ${LAG * 1000})`); check(s.total < 5, `tyst spelare, TV-styrka ${g}: ${show(s)}`); }
  for (const [n, s] of [['klocka', 'klockorna går olika fort'], ['hopp', 'telefonen hoppar över ljud']]) { check(R[n][0].total < 4, `tyst spelare, ${s}: ${show(R[n][0])}`); check(R[`${n}Sang`][0].pct > 80, `sång, ${s}: ${show(R[`${n}Sang`][0])}`); }
  const [good] = R.bra, t = (n, ok, s) => check(ok(R[n][0]), `${s}: ${show(R[n][0])}`);
  t('bra', (s) => s.pct > 90, 'bra sångare');
  t('hog', (s) => s.pct > 75, 'bra sångare, hög TV');
  for (const [n, lag, s] of [['sen', 1.2, 'TV:n är 1,2 s sen'], ['stum', 0.9, 'synkljudet hörs inte, musiken mäts']]) { const c = R[n][0].cal; check(c.ok && Math.abs(c.delay - lag) < 0.006, `${s}: fördröjning ${(c.delay * 1000).toFixed(1)} ms (skärpa ${c.sharp.toFixed(0)})`); t(n, (x) => x.pct > 85, s); }
  t('oktav', (s) => s.pct > 90, 'en oktav under');
  t('cent45', (s) => s.pct > 35 && s.pct < 85, '45 cent för högt förlåts delvis');
  t('glid', (s) => s.pct <= good.pct, 'glidande toner');
  t('halvton', (s) => s.pct < 45, 'en halvton fel kostar mycket på medel'); t('tva', (s) => s.total < 25, 'två halvtoner fel');
  t('ackord', (s) => s.total < 60, 'struntar i sången, improviserar på ackorden');
  t('egna', (s) => s.total > 105, 'sjunger sången, men var fjärde ton är en egen i ackordet');
  t('drone', (s) => s.total < 40, 'en enda lång ton');
  { const [x, y] = R.duett; check(x.pct > 90 && y.pct > 90, `duett, varsin stämma: ${show(x)} | ${show(y)}`); }
  { const P = noteParts(song); check(P.includes('a') && P.includes('b'), `stämmorna delas upp (${P.filter((x) => x === 'a').length} + ${P.filter((x) => x === 'b').length} toner)`); }
  t('allt', (s) => s.pct > 90 && s.style < 10, 'sjunger även den andres rader (ger inget extra)');
  const [a, b] = R.granne; check(a.pct > 85 && b.total < 10, `grannen sjunger, jag är tyst: ${show(b)}`);
  console.timeEnd('  tid'); console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exitCode = bad ? 1 : 0;
}
