// Prövar att dela mobiler: spelare utan egen mobil, och val av vilken mobil som är mikrofon. node tools/test-mics.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { io } from 'socket.io-client';
import { demoSong, demoAudio, down } from '../server/demo.js';
import { roomIR, convolve, voice, tvStream, mix, delay, toPcm, rng } from './sim.mjs';
const RATE = 16000, PORT = 20000 + (process.pid % 20000), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmics-')), wait = (ms) => new Promise((r) => setTimeout(r, ms)), socks = []; let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); };
const srv = spawn(process.execPath, ['server/server.js'], { env: { ...process.env, PORT, HTTPS_PORT: '', DEMO: '1', DATA_DIR: dir, SITE_PASSWORD: '', WORKER_KEY: '', GROUP: '' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r));
const conn = () => { const s = io(`http://localhost:${PORT}`, { transports: ['websocket'], forceNew: true, reconnection: false }); socks.push(s); s.on('room', (r) => { s.room = r; }); return s; }, call = (s, e, d) => new Promise((r) => s.emit(e, d, r)), P = (s, id) => s.room.players.find((p) => p.id === id);
const song = demoSong(), { back } = demoAudio(song), PRE = 5, SUNG = 14, AHEAD = 16, LEN = Math.round((PRE + SUNG) * RATE), r = rng(9), noise = Float32Array.from({ length: LEN }, () => r() * 0.003), LAG = 0.15, room = delay(convolve(tvStream(down(back), PRE, LEN), roomIR()), LAG);
const SING = toPcm(mix([room.slice(0, LEN), 0.3], [noise, 1], [delay(voice(song.notes, LEN, PRE), LAG), 1])), QUIET = toPcm(mix([room.slice(0, LEN), 0.3], [noise, 1]));
// Sjunger början av låten. Den räknas som startad för AHEAD sekunder sedan, så att nästan allt ljud kan skickas på en gång. feeds: [mobil, ljud]
let begun = 0; const SONGS = 6; // allt ljud på en gång tynger servern, så alla låtar startar först. Annars kan en start komma fram för sent och räknas inte.
async function sing(host, tv, feeds) {
  let res; host.on('room', (x) => { if (x.phase === 'result') res = x; }); tv.on('load', (d) => tv.emit('tvReady', { run: d.run })); const go = new Promise((ok) => tv.on('go', (d) => ok(d.run))), st = await call(host, 'start'); if (!st.ok) throw new Error(st.error); const run = await go, t0 = Date.now() + (PRE - AHEAD) * 1000; const plays = new Promise((ok) => tv.on('play', ok)); tv.emit('started', { run, t0 }); await plays; begun++; for (let i = 0; i < 200 && begun < SONGS; i++) await wait(50);
  for (let i = 0; i < LEN - 640;) { const now = ((Date.now() - t0) / 1000 + PRE) * RATE; for (; i + 640 <= now && i < LEN - 640; i += 640) for (const [s, pcm] of feeds) s.emit('a', i, t0 + (i / RATE - PRE) * 1000, Buffer.from(pcm.slice(i, i + 640).buffer)); await wait(20); }
  await wait(300); tv.emit('ended', { run }); for (let i = 0; i < 200 && !res; i++) await wait(100); await wait(200); return res;
}
async function one() { // en mobil till alla
  const h = conn(), tv = conn(), me = await call(h, 'join', { name: 'Värd' }), code = me.room.code; await call(tv, 'tv', { code }); const a = await call(h, 'add-player', { name: 'Alva' }), b = await call(h, 'add-player', { name: 'Olle' }); await wait(50);
  check(a.ok && b.ok && P(h, a.id).local && P(h, a.id).uses === me.me && P(h, a.id).on, 'spelare utan mobil läggs till och får den här mobilen'); check(!(await call(h, 'add-player', { name: 'alva' })).ok, 'samma namn går inte två gånger');
  check((await call(h, 'level', { id: a.id, v: 'easy' })).ok && (await call(h, 'pick', { id: 'demo', who: a.id })).ok && (await call(h, 'singers', { id: 'demo', ids: [a.id, b.id] })).ok, 'de kan stå i kön, i duett och med egen nivå'); await wait(50); check(!P(h, a.id).mic, 'mobilen visas som avstängd tills mikrofonen är på'); await call(h, 'mic', { on: true });
  const x = await sing(h, tv, [[h, SING]]), [p, q] = x?.result || []; check(x?.result.length === 2 && p.name === 'Alva' && p.level === 'easy' && p.pct > 60 && q.pct > 60, `en mobil räcker till en duett (${p?.pct} och ${q?.pct} %)`); await call(h, 'again');
  const c = conn(), j = await call(c, 'join', { name: 'ALVA', code }); check(j.me === a.id && j.room.players.length === 3, 'den som tar fram sin egen mobil tar över sin plats'); await wait(50); check(!P(h, a.id).local && P(h, a.id).uses === a.id, 'och använder den'); check((await call(h, 'kick', { id: b.id })).ok && h.room.players.length === 2, 'spelare utan mobil kan tas bort');
}
async function two() { // två mobiler, välj den som är närmast
  const h = conn(), c = conn(), d = conn(), tv = conn(), A = await call(h, 'join', { name: 'Anna' }), code = A.room.code, B = await call(c, 'join', { name: 'Bo', code }), D = await call(d, 'join', { name: 'Didi', code }); await call(tv, 'tv', { code }); const e = await call(c, 'add-player', { name: 'Elin' });
  check(!(await call(c, 'use-mic', { id: A.me, via: D.me })).ok && !(await call(h, 'use-mic', { id: A.me, via: e.id })).ok && !(await call(h, 'use-mic', { id: A.me, via: 99 })).ok, 'gäster väljer inte åt andra, och bara riktiga mobiler går att välja'); check((await call(c, 'use-mic', { id: A.me, via: B.me })).ok, 'men vem som helst får erbjuda sin egen mobil'); await wait(50); check(P(h, A.me).uses === B.me, 'valet syns för alla');
  await call(h, 'pick', { id: 'demo' }); await call(h, 'mic', { on: true }); await call(c, 'mic', { on: true }); let own = 0; h.on('now', (m) => { own += m[A.me]?.length || 0; });
  const x = await sing(h, tv, [[h, QUIET], [c, SING]]); check(x?.result.length === 1 && x.result[0].name === 'Anna' && x.result[0].pct > 60, `Anna får poäng från Bos mobil (${x?.result[0]?.pct} %)`); check(own > 100, 'Annas egen mobil visar också tonerna'); await call(h, 'again');
  await call(h, 'use-mic', { id: e.id, via: D.me }); await wait(50); check(P(h, e.id).uses === D.me, 'värden kan välja mobil åt andra'); d.close(); await wait(200); check(P(h, e.id).uses === B.me && P(h, e.id).on, 'försvinner mobilen tar nästa över');
}
// Extern mikrofon: ljudet är sent och smalt (Bluetooth), och TV:n hörs svagt eller inte alls
const thin = (x) => { const y = Float32Array.from(x); for (let k = 0; k < 4; k++) { let s = 0; for (let i = 0; i < y.length; i++) { s += 0.65 * (y[i] - s); y[i] = s; } } return y; };
async function ext(name, late, tvIn, on) {
  const h = conn(), tv = conn(), me = await call(h, 'join', { name }), T = 0.15; await call(tv, 'tv', { code: me.room.code }); await call(h, 'pick', { id: 'demo' }); await call(h, 'mic', { on: true, ext: on }); const lags = []; tv.on('sync', (d) => lags.push(d.lag));
  const pcm = toPcm(thin(mix([delay(room, Math.max(0, late)).slice(0, LEN), tvIn], [noise, 1], [delay(voice(song.notes, LEN, PRE), T + late), 1]))), x = await sing(h, tv, [[h, pcm]]); return { p: x?.result[0], lag: lags.at(-1) };
}
async function three() {
  const [a, b, c, d] = await Promise.all([ext('Tyst', 0.06, 0, true), ext('Svag', 0.05, 0.05, true), ext('Snabb', -0.05, 0, true), ext('Utan', 0.06, 0, false)]);
  for (const [o, ms, n] of [[a, 210, 'extern mikrofon som aldrig hör TV:n'], [b, 200, 'Bluetooth-mikrofon som hör TV:n svagt'], [c, 100, 'snabbare Bluetooth-mikrofon än väntat']]) check(o.p?.pct > 75 && Math.abs(o.p.delay - ms) < 50, `${n}: ${o.p?.pct} %, uppmätt ${o.p?.delay} ms (rätt: ${ms}), bilden väntar ${o.lag} s`);
  console.log(`      (utan stödet för externa mikrofoner: ${d.p?.pct} %)`);
}
setTimeout(() => { console.log(' FEL  testet hängde sig och avbröts efter en minut'); srv.kill(); process.exit(1); }, 60000).unref();
try { await Promise.all([one(), two(), three()]); } catch (e) { bad++; console.log(' FEL ', e); } finally { socks.forEach((s) => s.close()); srv.kill(); await wait(300); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
