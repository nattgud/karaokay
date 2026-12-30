// Karaokays server. Miljövariabler: PORT, HTTPS_PORT (lokalt), SITE_PASSWORD, WORKER_KEY, DATA_DIR, SONGS_DIR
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
import { Auth } from './auth.js';
import { Catalog, NAMES as GENRES } from './catalog.js';
import { Computers } from './computers.js';
import { MAX, Member, cap, hub } from './group.js';
import { Jobs } from './jobs.js';
import { Learn } from './learn.js';
import { Browse } from './browse.js';
import { Ready } from './ready.js';
import { named, split, version } from './versions.js';
import { Lobby } from './rooms.js';
import { Scores } from './scores.js';
import { Store } from './store.js';
import { writeDemo } from './demo.js';
import { fit, parse } from '../public/js/ultrastar.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT) || 3200, SPORT = Number(process.env.HTTPS_PORT) || 0, PASS = process.env.SITE_PASSWORD || '', WKEY = process.env.WORKER_KEY || '';
if (process.env.NODE_ENV === 'production' && (!PASS || WKEY.length < 16)) { console.error('SITE_PASSWORD och WORKER_KEY (minst 16 tecken) måste vara satta i drift.'); process.exit(1); }

const songs = path.resolve(process.env.SONGS_DIR || path.join(DATA, 'songs')), uploads = path.join(DATA, 'uploads'); fs.mkdirSync(uploads, { recursive: true }); fs.mkdirSync(songs, { recursive: true });
if (process.env.DEMO) writeDemo(songs); else fs.rmSync(path.join(songs, 'demo'), { recursive: true, force: true }); // testlåten finns bara i testerna
const lib = new Library(songs), pcs = new Computers(path.join(DATA, 'computers.json'), path.join(ROOT, 'analyzer')), jobs = new Jobs(pcs.speeds, path.join(DATA, 'queue.json')); jobs.latest = () => pcs.bundle().v;
const store = new Store({ file: path.join(DATA, 'store.json'), lib, known: (id) => id.startsWith('egen-') || pcs.list().some((c) => c.id === id), using: () => lobby.using(), onChange: () => { clearTimeout(store.t); store.t = setTimeout(() => io.emit('library', lib.list()), 1000); } });
const learn = new Learn(path.join(DATA, 'learn.json'));
const catalog = new Catalog(path.join(DATA, 'catalog.json'), lib, { onChange: () => io.emit('library', lib.list()) }); lib.names = (id, s) => catalog.names(id, s); if (!process.env.DEMO) catalog.start(); // genre, teman och popularitet
(async () => { let n = 0; for (const id of lib.ids()) try { if (await lib.rhythm(id)) n++; } catch (e) { console.log(`Taktrader: ${id}: ${e.message}`); } if (n) console.log(`Letade efter taktrader i ${n} låtar`); })(); // låtar från före taktraderna
lib.mark = (r) => { const x = catalog.row(r); return store.can(r.id) ? x : { ...x, off: true }; };
const same = (a, b) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const auth = new Auth(path.join(DATA, 'password.json'), PASS), full = (headers) => auth.full(headers), cookie = (q, r) => r.cookie('karaokay', auth.token, { httpOnly: true, sameSite: 'lax', secure: q.secure, maxAge: 180 * 864e5 });
const lan = () => { const all = Object.entries(os.networkInterfaces()).flatMap(([n, a]) => (a || []).map((x) => ({ ...x, n }))).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')); return (all.find((a) => !/virtual|vethernet|wsl|docker|vmware|vbox|tailscale|vpn/i.test(a.n)) || all[0])?.address || null; };

const app = express(); app.disable('x-powered-by'); app.set('trust proxy', 'loopback, uniquelocal');
app.get('/health', (q, r) => r.json({ ok: true }));
app.get('/config.json', (q, r) => r.json({ login: full(q.headers), lan: SPORT && lan() ? `https://${lan()}:${SPORT}/` : null }));

let tries = [];
app.post('/login', express.json({ limit: '2kb' }), (q, r) => {
  const now = Date.now(); tries = tries.filter((t) => now - t < 60000); if (tries.length >= 10) return r.status(429).json({ error: 'För många försök. Vänta en minut.' });
  if (!auth.check(q.body?.password || '')) { tries.push(now); return r.status(403).json({ error: 'Fel lösenord' }); }
  cookie(q, r); r.json({ ok: true });
});
app.post('/logout', (q, r) => { r.clearCookie('karaokay'); r.json({ ok: true }); });
// Byta lösenord: alla andra loggas ut, den som byter är kvar
app.post('/password', express.json({ limit: '2kb' }), (q, r) => {
  if (!full(q.headers) || !q.is('json')) return r.sendStatus(403); if ([...lobby.rooms.values()].some((x) => ['load', 'play'].includes(x.phase))) return r.status(409).json({ error: 'Någon sjunger just nu. Vänta tills låten är slut.' });
  try { auth.set(q.body?.password); } catch (e) { return r.status(400).json({ error: e.message }); } cookie(q, r); r.json({ ok: true });
  setTimeout(() => { for (const s of io.sockets.sockets.values()) if (s.data.full) s.conn.close(); }, 700);
});

app.get('/songs/:id/:file', async (q, r) => {
  if (!full(q.headers) && !lobby.keyOk(q.query.k)) return r.sendStatus(403);
  if (!ID.test(q.params.id) || !FILES.has(q.params.file)) return r.sendStatus(404);
  if (q.params.file === 'song.json') { const s = lib.get(q.params.id); r.set('Cache-Control', 'no-cache'); if (!s) return r.sendStatus(404); const { genre, auto } = catalog.row(s); return r.json({ ...s, genre, auto }); }
  if (lib.has(q.params.id)) try { await store.need(q.params.id); } catch (e) { return r.status(503).json({ error: e.message }); }
  r.sendFile(lib.path(q.params.id, q.params.file), { maxAge: q.query.v ? '30d' : 0, dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); });
});
app.get('/preview/:id', async (q, r) => { // Lyssna på en låt som inte finns i spelet än
  if (!full(q.headers) && !lobby.keyOk(q.query.k)) return r.sendStatus(403); const t = lobby.lists.track(q.params.id); r.set('Cache-Control', 'no-store'); if (!t) return r.sendStatus(404);
  const u = await browse.clip(t).catch(() => ''); if (u) r.redirect(302, u); else r.sendStatus(404);
});
// Titel, artist och genre, utan att öppna redigeraren
app.get('/genres', (q, r) => (full(q.headers) ? r.json([...new Set([...GENRES, ...lib.list().map((s) => s.genre)])]) : r.sendStatus(403)));
app.patch('/songs/:id', express.json(), (q, r) => {
  if (!full(q.headers)) return r.sendStatus(403);
  try { lib.about(q.params.id, q.body || {}); io.emit('library', lib.list()); r.json({ ok: true }); } catch (e) { r.status(400).json({ error: e.message }); }
});
app.put('/songs/:id', express.json({ limit: '3mb' }), (q, r) => {
  if (!full(q.headers)) return r.sendStatus(403);
  try { const s = lib.edit(q.params.id, q.body || {}); lobby.retext(q.params.id); io.emit('library', lib.list()); r.json({ ok: true, v: s.v }); } catch (e) { r.status(400).json({ error: e.message }); }
});
// Uppladdade låtar väntar på disk, så att kön överlever en omstart. En UltraStar-fil läggs på när analysen är klar.
const us = new Map();
function queue(id, u) {
  const to = path.join(uploads, id), clean = () => { fs.rmSync(to, { force: true }); fs.rmSync(`${to}.json`, { force: true }); };
  jobs.add('song', { songId: id, upload: id, title: u.title, bulk: !!u.bulk }).done.then(() => { if (u.us) try { const m = lay(id, u.us); console.log(`UltraStar ${Math.round(m * 100)} %: ${u.title}`); } catch (e) { console.log(`UltraStar passade inte: ${u.title}. ${e.message}`); } io.emit('library', lib.list()); }, () => {}).finally(clean);
}
// Finns låten med färdiga toner och text används de, om de stämmer med sången i videon. Annars gäller analysens egna.
const ready = new Ready(path.join(DATA, 'ready')); if (!process.env.DEMO) ready.start();
jobs.onDone = ({ data: d }) => {
  if (d.from) lobby.replace(d);
  if (d.upload || d.again) return; const s = lib.get(d.songId), pick = ready.track(d.us), x = pick || (s && ready.find(s.artist, split(s.title).core)); if (!s || !x) return;
  try { const m = lay(d.songId, ready.text(x.id), pick ? 0.35 : 0.5); console.log(`Färdiga toner ${Math.round(m * 100)} %: ${x.artist} - ${x.title}`); } catch (e) { console.log(`Färdiga toner passade inte: ${x.artist} - ${x.title}. ${e.message}`); }
};
function lay(id, text, least = 0.35) { const s = lib.get(id); if (!s) throw new Error('Låten finns inte'); const x = parse(text), f = fit(s, x); if (f.match < least || !f.notes.length) throw new Error(`Filen stämmer bara med ${Math.round(f.match * 100)} % av sången`); const root = s.key.pcs[0]; lib.edit(id, { title: named(x.title || s.title, version(s.title)), artist: x.artist || s.artist, key: { root, minor: / moll$/.test(s.key.name) }, notes: f.notes, chords: s.chords, lyrics: f.lyrics.length ? f.lyrics : s.lyrics || [] }); return f.match; }
app.post('/ultrastar', express.text({ type: () => true, limit: '2mb' }), (q, r) => {
  if (!full(q.headers)) return r.sendStatus(403); const text = String(q.body || ''); try { parse(text); } catch (e) { return r.status(400).json({ error: e.message }); }
  if (q.query.id) { try { const m = lay(String(q.query.id), text); io.emit('library', lib.list()); return r.json({ ok: true, match: m }); } catch (e) { return r.status(400).json({ error: e.message }); } }
  if (us.size > 50) us.clear(); const id = crypto.randomBytes(9).toString('base64url'); us.set(id, text); r.json({ ok: true, us: id });
});
app.post('/upload', async (q, r) => { // filen skickas rå i anropet
  if (!full(q.headers) && !lobby.keyOk(q.query.k)) return r.sendStatus(403); if (!full(q.headers) && !lobby.settings.d.guests) return r.status(403).json({ error: 'Gäster får inte lägga till låtar här' });
  const bulk = q.query.bulk === '1' && full(q.headers); if (bulk ? jobs.count(true) >= 1000 : !jobs.free) return r.status(429).json({ error: 'Kön är full. Välj fler när en låt är klar.' });
  const disk = await fs.promises.statfs(uploads).catch(() => null); if (disk && disk.bavail * disk.bsize < 3e9) return r.status(507).json({ error: 'Servern har för lite ledigt utrymme' });
  const tmp = path.join(uploads, `ny-${crypto.randomBytes(6).toString('hex')}.part`), sum = crypto.createHash('sha256'), title = String(q.query.name || 'Låt').replace(/\.\w{2,4}$/, '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 100); let n = 0;
  try { await pipeline(q, async function* (src) { for await (const c of src) { n += c.length; if (n > 150e6) throw new Error('Filen är för stor (högst 150 MB)'); sum.update(c); yield c; } }, fs.createWriteStream(tmp)); } catch (e) { fs.rmSync(tmp, { force: true }); return r.status(400).json({ error: e.message }); }
  const id = `up-${sum.digest('hex').slice(0, 12)}`, to = path.join(uploads, id); if (lib.has(id) || fs.existsSync(to)) { fs.rmSync(tmp, { force: true }); return r.json({ ok: true, songId: id, had: true }); } // samma fil igen
  fs.renameSync(tmp, to); const u = { title, bulk, us: bulk && us.get(q.query.us) || null }; us.delete(q.query.us); fs.writeFileSync(`${to}.json`, JSON.stringify(u)); queue(id, u); r.json({ ok: true, songId: id });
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
w.use((q, r, next) => { r.set('X-Power', pcs.power(who(q))); next(); }); // datorn får veta hur mycket den får användas med varje svar
w.post('/power', express.json({ limit: '1kb' }), (q, r) => { try { pcs.setPower(who(q), q.body?.level); } catch (e) { return r.status(400).json({ error: e.message }); } jobs.onPcs(); jobs.deal(); r.json({ ok: true }); }); // valt i ikonen vid klockan
w.post('/next/:kind', express.json({ limit: '4kb' }), async (q, r) => {
  const { kind } = q.params, b = q.body || {}; if (!['search', 'song'].includes(kind)) return r.sendStatus(404); const p = jobs.hello(who(q), b);
  if (q.pc && kind === 'song' && b.v !== pcs.bundle().v) return r.json({ kind: 'update' });
  if (q.pc && kind === 'search' && jobs.hangs(p)) { p.asked = Date.now(); return r.json({ kind: 'update' }); } // låttråden har hängt sig: söktråden hämtar programmet på nytt och startar om
  const j = await jobs.next(kind, p, 10000, (f) => r.on('close', () => { if (!r.writableEnded) f(); })); if (!r.destroyed) r.json(j); else if (j) jobs.fail(j.id, p.id, 'Analysdatorn tappade kontakten');
});
w.post('/job/:id/:what', express.json({ limit: '2mb' }), (q, r) => {
  const { id, what } = q.params, b = q.body, by = who(q); jobs.hello(by);
  if (what === 'progress') return r.json({ ok: jobs.progress(id, by, b.step, b.pct, b.free, b.left) });
  if (what === 'swap') return r.json(jobs.owns(id, by) ? lobby.swap(jobs.jobs.get(id), b.yt) : {});
  if (what === 'fail') jobs.fail(id, by, b.error); else if (what === 'done') jobs.finish(id, by, b.result, b.secs); else return r.sendStatus(404); r.json({ ok: true });
});
// Låtbiblioteket på en analysdator
w.post('/files/next', express.json({ limit: '8kb' }), async (q, r) => { if (q.pc) q.body.name = q.pc.name; const x = await store.next(who(q), q.body || {}, 10000, (f) => r.on('close', () => { if (!r.writableEnded) f(); })); if (!r.destroyed) r.json(x); });
w.post('/files/:op/:what', express.json({ limit: '1mb' }), (q, r) => { if (q.params.what === 'alive') return r.json({ ok: !!store.op(q.params.op, who(q)) }); if (q.params.what !== 'done') return r.sendStatus(404); store.finish(q.params.op, who(q), q.body || {}); r.json({ ok: true }); });
w.get('/files/:op/:file', (q, r) => { const o = store.op(q.params.op, who(q), q.params.file); if (o?.op === 'take') return r.type('application/octet-stream').send(o.bufs[q.params.file]); if (o?.op !== 'put') return r.sendStatus(409); r.sendFile(lib.path(o.song, q.params.file), { dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); }); });
w.put('/files/:op/:file', async (q, r) => { const o = store.op(q.params.op, who(q), q.params.file); if (o?.op !== 'get') return r.sendStatus(409); try { await store.receive(o, q.params.file, q); r.json({ ok: true }); } catch (e) { r.status(500).json({ error: e.message }); } });
// Lärandet: datorn hämtar programmet som lyssnar igenom inspelningarna, och skickar tillbaka siffrorna
w.get('/learn', (q, r) => r.json(learn.prog));
w.post('/learned', express.json({ limit: '1mb' }), (q, r) => { const b = q.body || {}; if (who(q) !== store.d.pc) return r.sendStatus(409); if (b.v !== learn.prog.v) return r.json({ again: true }); learn.add(b); r.json({ ok: true }); });
// Gamla låtar får bättre toner när datorn är ledig. Inte medan någon sjunger.
w.get('/retune', (q, r) => r.json(who(q) === store.d.pc && ![...lobby.rooms.values()].some((x) => ['load', 'play'].includes(x.phase)) ? lib.old() : null));
w.post('/retuned', express.json({ limit: '3mb' }), (q, r) => { const b = q.body || {}; if (who(q) !== store.d.pc) return r.sendStatus(409); if (b.kind === 'pace') { const ok = ID.test(b.id) && lib.pace(b.id, b); if (ok) { console.log(`Ny takt: ${lib.raw(b.id).title}`); io.emit('library', lib.list()); } return r.json({ ok }); } const ok = ID.test(b.id) && lib.retune(b.id, b); if (ok) { console.log(`Nya toner: ${lib.raw(b.id).title}`); lib.rhythm(b.id).catch(() => {}); io.emit('library', lib.list()); } r.json({ ok: !!ok }); });
w.post('/leave', (q, r) => { if (!q.pc) return r.sendStatus(400); try { pcs.remove(q.pc.id); } catch {} jobs.drop(q.pc.id); r.json({ ok: true }); }); // avinstallerad dator
w.get('/bundle', (q, r) => r.json(pcs.bundle()));
w.get('/upload/:id', (q, r) => (/^up-[0-9a-f]{12}$/.test(q.params.id) ? r.sendFile(path.join(uploads, q.params.id), { dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); }) : r.sendStatus(404)));
w.put('/song/:id/:file', async (q, r) => {
  const { id, file } = q.params; if (!ID.test(id) || !FILES.has(file)) return r.sendStatus(400); const jd = jobs.owns(q.headers['x-job'], who(q)) && jobs.jobs.get(q.headers['x-job']).data; if (jd?.songId !== id) return r.sendStatus(409); const to = jd.group ? path.join(GDIR, id, file) : lib.path(id, file), tmp = `${to}.part`;
  try { fs.mkdirSync(path.dirname(to), { recursive: true }); await pipeline(q, cap(MAX), fs.createWriteStream(tmp)); if (file === 'song.json' && !jd.group) lib.carry(id, tmp); fs.renameSync(tmp, to); r.json({ ok: true }); } catch (e) { fs.rmSync(tmp, { force: true }); r.status(500).json({ error: e.message }); }
});

app.get('/vendor/socket.io.js', (q, r) => r.sendFile(path.join(ROOT, 'node_modules/socket.io-client/dist/socket.io.esm.min.js')));
app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0 }));

const server = http.createServer(app), io = new Server({ serveClient: false, pingInterval: 10000, pingTimeout: 10000, maxHttpBufferSize: 200000,
  allowRequest: (q, cb) => { const o = q.headers.origin; let ok = !o; try { ok ||= new URL(o).host === q.headers.host; } catch {} cb(null, ok); } });
io.attach(server);
io.use((s, next) => { s.data.full = full(s.handshake.headers); s.data.key = s.handshake.auth?.k; next(s.data.full || lobby.keyOk(s.data.key) ? undefined : new Error('login')); });
const lobby = new Lobby(io, lib, jobs, new Scores(path.join(DATA, 'scores.json')), DATA, pcs, group, auth, store, learn); lobby.lists.ready = ready; lobby.keys.routes({ app, worker: w, who, may: (q) => full(q.headers) || lobby.keyOk(q.query.k), json: express.json({ limit: '4kb' }) }); const browse = lobby.lists.browse = new Browse(path.join(DATA, 'browse.json')); browse.ready = ready; if (!process.env.DEMO) { setTimeout(() => browse.warm(), 20000).unref(); setInterval(() => browse.warm(), 864e5).unref(); }
jobs.restore((d) => ID.test(d.songId) && (!d.upload || fs.existsSync(path.join(uploads, d.upload))));
for (const f of fs.readdirSync(uploads)) { const m = /^(up-[0-9a-f]{12})\.json$/.exec(f); if (m && fs.existsSync(path.join(uploads, m[1])) && !lib.has(m[1])) try { queue(m[1], JSON.parse(fs.readFileSync(path.join(uploads, f), 'utf8'))); } catch {} else if (f.endsWith('.part')) fs.rmSync(path.join(uploads, f), { force: true }); }
server.listen(PORT, () => console.log(`Karaokay: http://localhost:${PORT}   TV: http://localhost:${PORT}/?tv`));

if (SPORT) { // mobilens mikrofon kräver https, även hemma. Certifikatet är eget, så mobilen varnar första gången.
  const f = path.join(DATA, 'lan-cert.json'), ip = lan() || '127.0.0.1'; let c = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  if (!c || c.ip !== ip || Date.now() > c.until) { const { default: ss } = await import('selfsigned'); const p = ss.generate([{ name: 'commonName', value: 'karaokay.local' }], { days: 365, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip }, { type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] }] }); c = { ip, until: Date.now() + 360 * 864e5, key: p.private, cert: p.cert }; fs.writeFileSync(f, JSON.stringify(c), { mode: 0o600 }); }
  const sec = https.createServer({ key: c.key, cert: c.cert }, app); io.attach(sec); sec.listen(SPORT, () => console.log(`Mobiler på samma wifi: https://${ip}:${SPORT}`));
}
