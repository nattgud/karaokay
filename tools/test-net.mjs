// Hela kedjan över nätet: riktig server, en låtsas-TV och två låtsasmobiler med simulerat rumsljud i realtid.
import { Mic } from '../public/js/mic.js';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { io } from 'socket.io-client';
import { demoSong, demoAudio, down } from '../server/demo.js';
import { roomIR, convolve, voice, tvStream, mix, delay, toPcm, rng } from './sim.mjs';

const RATE = 16000, PORT = 3299, U = `http://localhost:${PORT}`, KEY = 'k'.repeat(24), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaokay-test-'));
const srv = spawn(process.execPath, ['server/server.js'], { env: { ...process.env, PORT, HTTPS_PORT: '', DEMO: '1', DATA_DIR: dir, SITE_PASSWORD: 'hemligt', WORKER_KEY: KEY }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r));
let bad = 0; const check = (ok, s) => { console.log(`${ok ? '  ok ' : ' FEL '} ${s}`); if (!ok) bad++; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const socks = [], conn = (opt) => { const s = io(U, { transports: ['websocket'], forceNew: true, reconnection: false, ...opt }); socks.push(s); return s; }, call = (s, e, d) => new Promise((r) => s.emit(e, d, r));
try {
  // Inloggning
  check((await fetch(`${U}/songs/demo/song.json`)).status === 403, 'låtar kräver inloggning');
  check((await fetch(`${U}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"fel"}' })).status === 403, 'fel lösenord nekas');
  const cookie = (await fetch(`${U}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"hemligt"}' })).headers.get('set-cookie').split(';')[0];
  check((await fetch(`${U}/songs/demo/song.json`, { headers: { cookie } })).ok, 'rätt lösenord släpps in');
  check((await fetch(`${U}/worker/next/song`, { method: 'POST' })).status === 403, 'analysgränssnittet kräver nyckel');
  check(await new Promise((r) => { const s = conn({}); s.on('connect_error', () => r(true)); s.on('connect', () => r(false)); }), 'anslutning utan nyckel nekas');
  const a = conn({ extraHeaders: { cookie } }), A = await call(a, 'join', { name: 'Anna' }), k = A.room.key, code = A.room.code;
  const b = conn({ auth: { k } }), B = await call(b, 'join', { name: 'Bo', code }), tv = conn({ auth: { k } }), T = await call(tv, 'tv', { code }); check(A.ok && B.ok && T.ok, 'QR-nyckeln räcker för mobil och TV'); { let R; a.on('room', (r) => { R = r; }); a.emit('trim', { v: -0.06 }); b.emit('trim', { v: 0.3 }); await wait(150); check(R?.trim === -0.06 && !!R.kind, 'värden, och ingen annan, flyttar bilden på TV:n'); a.emit('trim', { v: 0 }); }
  check((await fetch(`${U}/songs/demo/backing.wav?k=${k}`)).ok, 'TV:n får hämta ljudet med rumsnyckeln');
  // Analysjobb
  const H = { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, nx = fetch(`${U}/worker/next/search`, { method: 'POST', headers: H, body: '{"name":"Test"}' }).then((r) => r.json()); await wait(150);
  const sr = call(a, 'search', { q: 'test' }), job = await nx; await fetch(`${U}/worker/job/${job.id}/done`, { method: 'POST', headers: H, body: JSON.stringify({ result: [{ yt: 'abcdefghijk' }] }) }); check(job.q === 'test' && (await sr).hits.length === 1, 'sökning går via analysdatorn');
  // Koppla en dator: kod, egen nyckel, uppdatering och bortkoppling
  { check(!(await call(b, 'pair')).ok && !(await call(b, 'computers')).ok, 'gäster kan inte koppla eller se datorer'); const { code: c } = await call(a, 'pair'), ps = await (await fetch(`${U}/dator/${c}`)).text(); check(ps.includes(`$url = '${U}'; $code = '${c}'`), 'installationsraden ger ett färdigt skript');
    check((await (await fetch(`${U}/dator/FELKOD2345`)).text()).includes('gått ut') && (await fetch(`${U}/dator/FELKOD2345`, { method: 'POST' })).status === 403, 'fel kod nekas');
    const pc = await (await fetch(`${U}/dator/${c}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Speldatorn"}' })).json(), P = { authorization: `Bearer ${pc.key}`, 'content-type': 'application/json' }, ask = (v) => fetch(`${U}/worker/next/song`, { method: 'POST', headers: P, body: JSON.stringify({ name: 'Speldatorn', gpu: 'RTX', speed: 0.3, load: 0, v }) });
    const bun = await (await fetch(`${U}/worker/bundle`, { headers: P })).json(); check(!!bun.files['worker.py'] && !!bun.files['runner.py'], 'datorn får programfilerna'); check(!!bun.files['tray.py'] && /KaraokayAnalysdator/.test(bun.files['uninstall.txt'] || ''), 'och ikonen och avinstallationen'); check((await (await ask('gammal')).json()).kind === 'update', 'en gammal version får uppdatera sig');
    const w1 = ask(bun.v); await wait(150); check((await call(a, 'computers')).list.some((x) => x.id === pc.id && x.on && x.gpu === 'RTX'), 'datorn syns som ansluten'); check((await call(a, 'computers')).list.find((x) => x.id === pc.id).fresh === true, 'adminpanelen visar att datorn har senaste versionen'); check((await fetch(`${U}/worker/song/demo/song.json`, { method: 'PUT', headers: P, body: '{}' })).status === 409, 'en dator kan inte skriva över låtar den inte har fått');
    await call(a, 'unpair', { id: pc.id }); await w1; check((await ask(bun.v)).status === 410, 'en bortkopplad dator släpps inte in'); }
  // Behörighet och redigering
  const J = { 'content-type': 'application/json' }, orig = await (await fetch(`${U}/songs/demo/song.json`, { headers: { cookie } })).json(), edit = { ...orig, key: { root: 0, minor: false } }, put = (body, h) => fetch(`${U}/songs/demo`, { method: 'PUT', headers: { ...J, ...h }, body: JSON.stringify(body) });
  check((await put(edit, {})).status === 403 && !(await call(b, 'delete', { id: 'demo' })).ok, 'gäster kan inte ändra eller ta bort låtar');
  check((await put({ ...edit, title: 'Ny <i>titel' }, { cookie })).ok && (await (await fetch(`${U}/songs/demo/song.json`, { headers: { cookie } })).json()).title === 'Ny ititel', 'inloggad kan redigera, och text tvättas');
  check((await put({ ...edit, notes: [{ t: -5, d: 1, m: 60 }] }, { cookie })).status === 400 && (await put({ ...edit, chords: [{ t: 0, d: 1, name: 'Xyz' }] }, { cookie })).status === 400, 'ogiltiga ändringar nekas');
  check([403, 404].includes((await fetch(`${U}/songs/..%2F..%2Fscores.json/song.json?k=${k}`)).status), 'filer utanför biblioteket går inte att nå');
  check(await new Promise((r) => { const s = conn({ auth: { k }, extraHeaders: { origin: 'https://annan.example' } }); s.on('connect_error', () => r(true)); s.on('connect', () => r(false)); }), 'andra webbplatser kan inte ansluta');
  check((await call(b, 'level', { v: 'hard' })).ok && !(await call(b, 'level', { v: 'constructor' })).ok, 'svårighetsgrad');
  // Telefonen pausar ljudet i två sekunder: löpnumret ska hoppa fram lika långt
  { const sent = [], m = new Mic({ joined: true, toServer: (x) => x, sock: { emit: (_, n, at) => sent.push([n, at]) } }), real = performance.now; let now = 0, au = 0; m.ac = { get currentTime() { return au; } }; m.off = null; m.late = []; m.sending = true;
    performance.now = () => now; try { for (let i = 0; i < 400; i++) { if (i === 200) now += 2000; now += 16; au += 0.016; m.chunk({ at: au - 0.016, pcm: new Int16Array(256).buffer }); } } finally { performance.now = real; }
    const [n0, t0] = sent[100], [n1, t1] = sent.at(-1); check(Math.abs((n1 - n0) / 16 - (t1 - t0)) < 2 && Math.abs(t1 - t0 - 299 * 16 - 2000) < 5, 'en paus i telefonens ljud rubbar inte takten'); }
  // Låten
  const song = demoSong(), { back } = demoAudio(song), PRE = 5, LEN = Math.round((PRE + song.duration) * RATE), r = rng(9), noise = Float32Array.from({ length: LEN }, () => r() * 0.003);
  const LAG = 0.15, room = delay(convolve(tvStream(down(back), PRE, LEN), roomIR()), LAG), mics = [mix([room, 0.3], [noise, 1], [delay(voice(song.notes, LEN, PRE), LAG), 1]), mix([room, 0.3], [noise, 1])].map(toPcm);
  await call(b, 'pick', { id: 'demo' }); check(!(await call(a, 'pick', { id: 'demo' })).ok, 'samma låt hamnar inte två gånger i kön'); check(!(await call(b, 'singers', { id: 'demo', ids: [A.me, B.me, 99] })).ok && (await call(b, 'singers', { id: 'demo', ids: [A.me, B.me] })).ok, 'duett med högst två'); await call(a, 'mic', { on: true }); await call(b, 'mic', { on: true });
  check(!(await call(b, 'start')).ok, 'bara värden kan starta');
  let live = null, res = null, done = null; tv.on('live', (d) => { live = d; }); a.on('room', (x) => { if (x.phase === 'result') res = x.result, done = x.done; });
  tv.on('load', (d) => tv.emit('tvReady', { run: d.run })); let run; const go = new Promise((ok) => tv.on('go', (d) => { run = d.run; ok(); })); check((await call(a, 'start')).ok, 'låten startar'); await go;
  const t0 = Date.now() + PRE * 1000; tv.emit('started', { run, t0 }); await wait(100);
  let i = 0; const STOP = (PRE + 26) * RATE; // en dryg halv minut i realtid räcker för att pröva flödet
  while (i < STOP) { const now = ((Date.now() - t0) / 1000 + PRE) * RATE; const hold = i > 15 * RATE && now < 17 * RATE; if (!hold) while (i + 640 <= now && i < STOP) { [a, b].forEach((s, j) => s.emit('a', i, t0 + (i / RATE - PRE) * 1000, Buffer.from(mics[j].slice(i, i + 640).buffer))); i += 640; } await wait(20); } // två sekunders nätavbrott mitt i
  await wait(300); check(!!live, 'TV:n får poängen live'); tv.emit('ended', { run }); await wait(2000);
  const x = res?.find((p) => p.name === 'Anna'), y = res?.find((p) => p.name === 'Bo'); console.log('      ', JSON.stringify(res));
  check(x?.cal && Math.abs(x.delay - LAG * 1000) < 8, 'fördröjningen mäts över nätet'); check(x?.id === res[0].id && done?.duo?.total === Math.round((x.total + y.total) * 5) / 10, 'duetten får ett gemensamt resultat'); check(x?.pct > 60 && y?.total < 10, 'sångaren får poäng, den tysta får nästan inga');
  check(res?.every((p) => p.rank === undefined), 'en avbruten låt hamnar inte på topplistan');
} finally { socks.forEach((s) => s.close()); srv.kill(); await wait(300); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
