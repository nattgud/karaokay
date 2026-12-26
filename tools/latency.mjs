// Mäter tiden från att rösten når mikrofonen tills TV:n fått tonen. Riktig server, simulerat rum, i realtid (cirka 20 s).
//   node tools/latency.mjs [sampel per ljudbit] [1 eller 2 sångare] [port]
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { io } from 'socket.io-client';
import { demoSong, demoAudio, down } from '../server/demo.js';
import { roomIR, convolve, voice, tvStream, mix, delay, toPcm, rng } from './sim.mjs';
const SIZE = Number(process.argv[2]) || 256, NUM = Math.min(2, Number(process.argv[3]) || 1), PORT = Number(process.argv[4]) || 3298, RATE = 16000, LAG = 0.05, PRE = 5, END = 15, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaokay-lat-'));
const srv = spawn(process.execPath, ['server/server.js'], { env: { ...process.env, PORT, HTTPS_PORT: '', DEMO: '1', DATA_DIR: dir, SITE_PASSWORD: '', WORKER_KEY: '' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r));
const conn = () => io(`http://localhost:${PORT}`, { transports: ['websocket'], forceNew: true }), call = (s, e, d) => new Promise((r) => s.emit(e, d, r));
const song = demoSong(), { back } = demoAudio(song), LEN = (PRE + END + 1) * RATE, r = rng(9), noise = Float32Array.from({ length: LEN }, () => r() * 0.003);
const pcm = toPcm(mix([delay(convolve(tvStream(down(back), PRE, LEN), roomIR()), LAG), 0.3], [noise, 1], [delay(voice(song.notes, LEN, PRE), LAG), 1]));
const ids = [], ph = [], tv = conn(); let code; for (let i = 0; i < NUM; i++) { const s = conn(), j = await call(s, 'join', { name: `S${i}`, code }); code = j.room.code; await call(s, 'mic', { on: true }); ph.push(s); ids.push(j.me); }
await call(tv, 'tv', { code }); await call(ph[0], 'pick', { id: 'demo' }); if (NUM === 2) await call(ph[0], 'singers', { id: 'demo', ids }); tv.on('load', (d) => tv.emit('tvReady', { run: d.run })); const go = new Promise((ok) => tv.on('go', ok)); await call(ph[0], 'start'); const { run } = await go;
const now = () => performance.timeOrigin + performance.now(), t0 = Date.now() + PRE * 1000, L = []; let msgs = 0;
const got = (frames) => { const n = now(); for (const [t, m] of frames) if (m !== null && t > 0.5) L.push(n - (t0 + (t + LAG) * 1000)); };
tv.on('live', (d) => { msgs++; for (const k in d) if (d[k].f) got(d[k].f); }); tv.on('now', (d) => { msgs++; for (const k in d) got(d[k]); });
tv.emit('started', { run, t0 }); await new Promise((ok) => setTimeout(ok, 100));
let i = 0; while (i < (PRE + END) * RATE) { const n = (now() - t0 + PRE * 1000) * 16; while (i + SIZE <= n) { for (const s of ph) s.emit('a', i, t0 + (i / RATE - PRE) * 1000, Buffer.from(pcm.slice(i, i + SIZE).buffer)); i += SIZE; } await new Promise((ok) => setImmediate(ok)); }
L.sort((a, b) => a - b); const q = (p) => L[Math.floor(p * L.length)]?.toFixed(0); console.log(`${SIZE} sampel, ${NUM} sångare: median ${q(0.5)} ms, 95 % under ${q(0.95)} ms, längst ${q(0.999)} ms (${L.length} toner, ${Math.round(msgs / (END + PRE))} utskick/s)`);
[...ph, tv].forEach((s) => s.close()); srv.kill(); await new Promise((ok) => setTimeout(ok, 300)); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0);
