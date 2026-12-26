// Karaokays server. Miljövariabler: PORT, HTTPS_PORT (lokalt), SITE_PASSWORD, WORKER_KEY, DATA_DIR
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import express from 'express';
import { Server } from 'socket.io';
import { FILES, ID, Library } from './library.js';
import { Computers } from './computers.js';
import { MAX, Member, cap, hub } from './group.js';
import { Jobs } from './jobs.js';
import { Lobby } from './rooms.js';
import { Scores } from './scores.js';
import { writeDemo } from './demo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT) || 3200, SPORT = Number(process.env.HTTPS_PORT) || 0, PASS = process.env.SITE_PASSWORD || '', WKEY = process.env.WORKER_KEY || '';
if (process.env.NODE_ENV === 'production' && (!PASS || WKEY.length < 16)) { console.error('SITE_PASSWORD och WORKER_KEY (minst 16 tecken) måste vara satta i drift.'); process.exit(1); }

const songs = path.join(DATA, 'songs'), uploads = path.join(DATA, 'uploads'); fs.mkdirSync(uploads, { recursive: true }); writeDemo(songs);
const lib = new Library(songs), pcs = new Computers(path.join(DATA, 'computers.json'), path.join(ROOT, 'analyzer')), jobs = new Jobs(pcs.speeds);
const same = (a, b) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const TOKEN = crypto.createHmac('sha256', PASS).update('karaokay-login').digest('base64url');
const full = (headers) => !PASS || same((/(?:^|;\s*)karaokay=([^;]+)/.exec(headers.cookie || '') || [])[1] || '', TOKEN);
const lan = () => { const all = Object.entries(os.networkInterfaces()).flatMap(([n, a]) => (a || []).map((x) => ({ ...x, n }))).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')); return (all.find((a) => !/virtual|vethernet|wsl|docker|vmware|vbox|tailscale|vpn/i.test(a.n)) || all[0])?.address || null; };

const app = express(); app.disable('x-powered-by'); app.set('trust proxy', 'loopback, uniquelocal');
app.get('/health', (q, r) => r.json({ ok: true }));
app.get('/config.json', (q, r) => r.json({ login: full(q.headers), lan: SPORT && lan() ? `https://${lan()}:${SPORT}/` : null }));

let tries = [];
app.post('/login', express.json({ limit: '2kb' }), (q, r) => {
  const now = Date.now(); tries = tries.filter((t) => now - t < 60000); if (tries.length >= 10) return r.status(429).json({ error: 'För många försök. Vänta en minut.' });
  if (!same(q.body?.password || '', PASS)) { tries.push(now); return r.status(403).json({ error: 'Fel lösenord' }); }
  r.cookie('karaokay', TOKEN, { httpOnly: true, sameSite: 'lax', secure: q.secure, maxAge: 180 * 864e5 }); r.json({ ok: true });
});

app.get('/songs/:id/:file', (q, r) => {
  if (!full(q.headers) && !lobby.keyOk(q.query.k)) return r.sendStatus(403);
  if (!ID.test(q.params.id) || !FILES.has(q.params.file)) return r.sendStatus(404);
  r.sendFile(lib.path(q.params.id, q.params.file), { maxAge: q.query.v ? '30d' : 0, dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); });
});
app.put('/songs/:id', express.json({ limit: '3mb' }), (q, r) => {
  if (!full(q.headers)) return r.sendStatus(403);
  try { const s = lib.edit(q.params.id, q.body || {}); io.emit('library', lib.list()); r.json({ ok: true, v: s.v }); } catch (e) { r.status(400).json({ error: e.message }); }
});
app.post('/upload', async (q, r) => { // filen skickas rå i anropet
  if (!full(q.headers) && !lobby.keyOk(q.query.k)) return r.sendStatus(403);
  if (jobs.songs().filter((j) => j.state !== 'failed').length >= 10) return r.status(429).json({ error: 'Kön är full' });
  const id = `up-${crypto.randomBytes(6).toString('hex')}`, to = path.join(uploads, id), title = String(q.query.name || 'Låt').replace(/\.\w{2,4}$/, '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 100); let n = 0;
  try { await pipeline(q, async function* (src) { for await (const c of src) { n += c.length; if (n > 150e6) throw new Error('Filen är för stor (högst 150 MB)'); yield c; } }, fs.createWriteStream(to)); } catch (e) { fs.rmSync(to, { force: true }); return r.status(400).json({ error: e.message }); }
  jobs.add('song', { songId: id, upload: id, title }).done.catch(() => {}).finally(() => fs.rmSync(to, { force: true })); r.json({ ok: true, songId: id });
});

// Processorgruppen
const HUB = process.env.GROUP_HUB === '1', GDIR = path.join(DATA, 'group'), group = HUB ? null : new Member({ jobs, pcs, lib, dir: GDIR, url: process.env.GROUP_URL || 'https://anderssondavid.se/karaokay' });
if (HUB) app.use('/group', hub({ jobs, lib, dir: GDIR, file: path.join(DATA, 'group.json'), who: (id) => `grupp-${id}` }));
if (group && process.env.GROUP === '1' && !pcs.d.group) group.set(true, process.env.GROUP_NAME).catch((e) => console.log(e.message));

// Koppla en ny analysdator: en rad i PowerShell hämtar installationen, som byter koden mot en egen nyckel
const site = (q) => `${q.protocol}://${q.headers.host}${/^\/[\w/-]*$/.test(q.headers['x-karaokay-path'] || '') ? q.headers['x-karaokay-path'] : ''}`;
app.get('/dator/:code', (q, r) => {
  r.type('text/plain; charset=utf-8').set('cache-control', 'no-store'); if (!/^[\w.:-]+$/.test(q.headers.host || '')) return r.sendStatus(400); if (!pcs.codeOk(q.params.code)) return r.send("Write-Host 'Koden har gått ut. Hämta en ny i Karaokay, under Analysdatorer.' -ForegroundColor Yellow\n");
  r.send(fs.readFileSync(path.join(ROOT, 'analyzer/install.ps1'), 'utf8').replace(/^\uFEFF/, '').replace('@URL@', site(q)).replace('@CODE@', q.params.code));
});
app.post('/dator/:code', express.json({ limit: '2kb' }), (q, r) => (pcs.codeOk(q.params.code) ? r.json(pcs.pair(q.body?.name)) : r.sendStatus(403)));

// Analysdatorernas gränssnitt
const w = express.Router(); app.use('/worker', w);
w.use((q, r, next) => { // huvudnyckeln (deploy.json) eller en kopplad dators egen nyckel
  const k = /^Bearer (.+)$/.exec(q.headers.authorization || '')?.[1] || ''; if (WKEY && same(k, WKEY)) return next(); const c = k && pcs.find(k); if (!c) return r.sendStatus(403); if (c.gone) return r.sendStatus(410); q.pc = c; next();
});
const who = (q) => q.pc?.id || `egen-${String(q.headers['x-dator'] || 'dator').replace(/[^\w-]/g, '').slice(0, 40)}`;
w.post('/next/:kind', express.json({ limit: '4kb' }), async (q, r) => {
  const { kind } = q.params, b = q.body || {}; if (!['search', 'song'].includes(kind)) return r.sendStatus(404); const p = jobs.hello(who(q), b);
  if (q.pc && kind === 'song' && b.v !== pcs.bundle().v) return r.json({ kind: 'update' });
  const j = await jobs.next(kind, p, 10000, (f) => r.on('close', () => { if (!r.writableEnded) f(); })); if (!r.destroyed) r.json(j); else if (j) jobs.fail(j.id, p.id, 'Analysdatorn tappade kontakten');
});
w.post('/job/:id/:what', express.json({ limit: '2mb' }), (q, r) => {
  const { id, what } = q.params, b = q.body, by = who(q); jobs.hello(by);
  if (what === 'progress') return r.json({ ok: jobs.progress(id, by, b.step, b.pct) });
  if (what === 'fail') jobs.fail(id, by, b.error); else if (what === 'done') jobs.finish(id, by, b.result, b.secs); else return r.sendStatus(404); r.json({ ok: true });
});
w.get('/bundle', (q, r) => r.json(pcs.bundle()));
w.get('/upload/:id', (q, r) => (/^up-[0-9a-f]{12}$/.test(q.params.id) ? r.sendFile(path.join(uploads, q.params.id), { dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); }) : r.sendStatus(404)));
w.put('/song/:id/:file', async (q, r) => {
  const { id, file } = q.params; if (!ID.test(id) || !FILES.has(file)) return r.sendStatus(400); const jd = jobs.owns(q.headers['x-job'], who(q)) && jobs.jobs.get(q.headers['x-job']).data; if (jd?.songId !== id) return r.sendStatus(409); const to = jd.group ? path.join(GDIR, id, file) : lib.path(id, file), tmp = `${to}.part`;
  try { fs.mkdirSync(path.dirname(to), { recursive: true }); await pipeline(q, cap(MAX), fs.createWriteStream(tmp)); fs.renameSync(tmp, to); r.json({ ok: true }); } catch (e) { fs.rmSync(tmp, { force: true }); r.status(500).json({ error: e.message }); }
});

app.get('/vendor/socket.io.js', (q, r) => r.sendFile(path.join(ROOT, 'node_modules/socket.io-client/dist/socket.io.esm.min.js')));
app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0 }));

const server = http.createServer(app), io = new Server({ serveClient: false, pingInterval: 10000, pingTimeout: 10000, maxHttpBufferSize: 200000,
  allowRequest: (q, cb) => { const o = q.headers.origin; let ok = !o; try { ok ||= new URL(o).host === q.headers.host; } catch {} cb(null, ok); } });
io.attach(server);
io.use((s, next) => { s.data.full = full(s.handshake.headers); s.data.key = s.handshake.auth?.k; next(s.data.full || lobby.keyOk(s.data.key) ? undefined : new Error('login')); });
const lobby = new Lobby(io, lib, jobs, new Scores(path.join(DATA, 'scores.json')), DATA, pcs, group);
server.listen(PORT, () => console.log(`Karaokay: http://localhost:${PORT}   TV: http://localhost:${PORT}/?tv`));

if (SPORT) { // mobilens mikrofon kräver https, även hemma. Certifikatet är eget, så mobilen varnar första gången.
  const f = path.join(DATA, 'lan-cert.json'), ip = lan() || '127.0.0.1'; let c = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  if (!c || c.ip !== ip || Date.now() > c.until) { const { default: ss } = await import('selfsigned'); const p = ss.generate([{ name: 'commonName', value: 'karaokay.local' }], { days: 365, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip }, { type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] }] }); c = { ip, until: Date.now() + 360 * 864e5, key: p.private, cert: p.cert }; fs.writeFileSync(f, JSON.stringify(c), { mode: 0o600 }); }
  const sec = https.createServer({ key: c.key, cert: c.cert }, app); io.attach(sec); sec.listen(SPORT, () => console.log(`Mobiler på samma wifi: https://${ip}:${SPORT}`));
}
