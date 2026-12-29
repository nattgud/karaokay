// Tonarten: samma låt högre eller lägre, så att den passar rösten. Allt som hör till funktionen ligger här och i analyzer/pitch.py.
// Kopiorna görs av datorn där låten ligger och sparas i data/tonarter i högst ett dygn. Originalet ändras aldrig.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
const MADE = 2; // höjs när omvandlingen blir bättre: då görs gamla kopior om
export const STEPS = 6; // en halv oktav åt varje håll. Spelet struntar i oktaver, så det räcker till alla röster
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'], ROOT = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11, B: 11 }, FILES = ['backing.ogg', 'vocals.ogg', 'ref_b.pcm', 'ref_v.pcm'], MOST = 1e9, DAY = 864e5, MAX = 60e6;
const turn = (name, k) => String(name).replace(/^([A-H])([#b]?)/, (_, a, b) => NAMES[(ROOT[a] + (b === '#' ? 1 : b === 'b' ? -1 : 0) + k + 24) % 12]), pc = (l, k) => l?.map((p) => (p + k + 12) % 12).sort((a, b) => a - b);

// Toner, ackord och uppmätt sång flyttas lika långt som ljudet
export function transpose(s, k) {
  if (!k) return s; const N = (l) => l?.map((n) => ({ ...n, m: n.m + k })), C = (c) => c && { ...c, midi: c.midi.map((m) => (m === null ? null : m + k)) }, key = s.key && { ...s.key, name: turn(s.key.name, k), pcs: pc(s.key.pcs, k) }; if (Number.isFinite(key?.root)) key.root = (key.root + k + 12) % 12;
  return { ...s, v: `${s.v || 1}.${MADE}`, notes: N(s.notes), ...(s.was && { was: N(s.was) }), ...(s.contour && { contour: C(s.contour) }), ...(s.ear && { ear: C(s.ear) }), chords: s.chords?.map((c) => ({ ...c, name: turn(c.name, k), pcs: pc(c.pcs, k) })), key, shift: k, files: { backing: `t${k}/backing.ogg`, vocals: `t${k}/vocals.ogg` } };
}

export class Keys {
  // on(): är funktionen påslagen? using(): låtar i kö eller som spelas, som `id t2`
  constructor({ dir, lib, store, on, using, onChange }) { Object.assign(this, { dir, lib, store, want: on, using, onChange, jobs: [], pcs: new Map(), bad: new Map() }); setInterval(() => this.sweep(), 5000).unref(); }
  up(p) { const x = this.pcs.get(p); return !!x && (!!x.go || Date.now() - x.seen < 60000); }
  on() { return this.want() && [...this.pcs.keys()].some((p) => this.up(p)); }
  home(id) { return this.store.d.songs[id]?.pc || null; } // datorn där ljudet ligger. null: på servern, då kan vilken som helst göra det
  can(id) { const h = this.home(id); return this.want() && this.lib.has(id) && (h ? this.up(h) : this.on()); }
  at(id, k) { return path.join(this.dir, id, `t${k}`); }
  file(id, k, f) { return path.join(this.at(id, k), f); }
  mark(id) { const s = this.lib.raw(id), f = this.store.d.songs[id]?.files; const name = s?.files.backing; if (f?.[name]) return `${f[name].sha.slice(0, 16)}.${MADE}`; try { const x = fs.statSync(this.lib.path(id, name)); return `${x.size}-${Math.round(x.mtimeMs)}.${MADE}`; } catch { return ''; } }
  ready(id, k) { try { return fs.readFileSync(this.file(id, k, 'klar'), 'utf8') === this.mark(id); } catch { return false; } } // en låt som gjorts på nytt får nya kopior
  pct(id, k) { return this.jobs.find((j) => j.song === id && j.semis === k)?.pct ?? 0; }
  failed(id, k) { return (this.bad.get(`${id} t${k}`) || 0) > Date.now() - 60000; }
  // Ser till att låten finns i tonarten
  need(id, k) {
    if (this.ready(id, k)) return Promise.resolve(); if (!this.can(id)) return Promise.reject(new Error('Tonarten går inte att byta just nu: datorn där låten ligger är avstängd'));
    let j = this.jobs.find((x) => x.song === id && x.semis === k); if (!j) { const s = this.lib.raw(id); j = { id: crypto.randomUUID(), song: id, semis: k, title: s.title, files: s.files, mark: this.mark(id), pct: 0, at: Date.now(), pc: null }; j.done = new Promise((ok, no) => { j.ok = ok; j.no = no; }); j.done.catch(() => {}); this.jobs.push(j); this.deal(); } return j.done;
  }
  drop(id, k) { const j = this.jobs.find((x) => x.song === id && x.semis === k && !x.pc); if (j) this.end(j, 'Ändrad'); } // någon valde om innan den börjat
  next(p, ms, gone) { const x = this.pcs.get(p) || {}; this.pcs.set(p, x); x.go?.(null); x.seen = Date.now(); for (const j of this.jobs) if (j.pc === p) this.end(j, 'Datorn startade om'); return new Promise((ok) => { const fn = (j) => { clearTimeout(t); if (x.go === fn) x.go = null; x.seen = Date.now(); ok(j); }, t = setTimeout(() => fn(null), ms); x.go = fn; gone(() => fn(null)); this.deal(); }); }
  deal() { for (const [p, x] of this.pcs) { if (!x.go) continue; const j = this.jobs.find((y) => !y.pc && [p, null].includes(this.home(y.song))); if (j) { j.pc = p; j.at = Date.now(); x.go({ id: j.id, song: j.song, semis: j.semis, title: j.title, files: j.files, mark: j.mark }); } } }
  job(id, p) { const j = this.jobs.find((x) => x.id === id && x.pc === p); if (j) { j.at = Date.now(); const x = this.pcs.get(p); if (x) x.seen = j.at; } return j; }
  end(j, error) { if (!this.jobs.includes(j)) return; this.jobs = this.jobs.filter((x) => x !== j); if (error) { fs.rmSync(this.at(j.song, j.semis), { recursive: true, force: true }); if (error !== 'Ändrad') this.bad.set(`${j.song} t${j.semis}`, Date.now()); j.no(new Error(`Tonarten gick inte att byta. ${error}`)); } else j.ok(); this.onChange(); }
  async receive(j, f, stream) { const to = this.file(j.song, j.semis, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.rmSync(this.file(j.song, j.semis, 'klar'), { force: true }); let n = 0; await pipeline(stream, async function* (src) { for await (const c of src) { n += c.length; if (n > MAX) throw new Error('Filen är för stor'); j.at = Date.now(); yield c; } }, fs.createWriteStream(to)); }
  finish(j, error) { if (!error && !FILES.every((f) => fs.existsSync(this.file(j.song, j.semis, f)))) error = 'Filerna kom inte fram'; if (!error && this.mark(j.song) !== j.mark) error = 'Låten ändrades under tiden'; if (!error) fs.writeFileSync(this.file(j.song, j.semis, 'klar'), j.mark); this.end(j, error); this.tidy(); }
  sweep() { for (const j of [...this.jobs]) if (Date.now() - j.at > 60000 && !(!j.pc && this.can(j.song) && Date.now() - j.at < 900000)) this.end(j, 'Datorn svarar inte'); if (Date.now() - (this.last || 0) > 600000) this.tidy(); }
  // Kopiorna behövs bara tills låten är sjungen och har kunnat sparas av den som sjöng
  tidy() {
    this.last = Date.now(); const l = [], busy = this.using(), size = (d) => fs.readdirSync(d).reduce((a, f) => a + fs.statSync(path.join(d, f)).size, 0);
    try { for (const id of fs.readdirSync(this.dir)) { const d = path.join(this.dir, id), ks = fs.readdirSync(d); for (const t of ks) { const at = path.join(d, t), k = +t.slice(1); if (busy.has(`${id} ${t}`) && this.lib.has(id) || this.jobs.some((j) => j.song === id && j.semis === k)) continue; l.push({ at, time: fs.statSync(at).mtimeMs, n: size(at) }); } if (!ks.length) fs.rmdirSync(d); } } catch (e) { if (e.code !== 'ENOENT') console.log(`Tonarter: ${e.message}`); }
    let sum = l.reduce((a, x) => a + x.n, 0); for (const x of l.sort((a, b) => a.time - b.time)) if (Date.now() - x.time > DAY || sum > MOST) { fs.rmSync(x.at, { recursive: true, force: true }); sum -= x.n; }
  }
  async pcm(id, k, f) { const b = await fs.promises.readFile(this.file(id, k, f)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); }

  routes({ app, worker, who, may, json }) {
    app.get('/songs/:id/:key/:file', (q, r) => { const { id, key, file } = q.params, m = /^t(-?\d)$/.exec(key); if (!may(q)) return r.sendStatus(403); if (!m || !FILES.includes(file) || !this.lib.has(id) || !this.ready(id, +m[1])) return r.sendStatus(404); r.sendFile(this.file(id, +m[1], file), { maxAge: q.query.v ? '1d' : 0, dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); }); });
    const job = (f) => (q, r) => { const j = this.job(q.params.op, who(q)); return j ? f(j, q, r) : r.sendStatus(409); };
    worker.post('/keys/next', json, async (q, r) => { const j = await this.next(who(q), 20000, (f) => r.on('close', () => { if (!r.writableEnded) f(); })); if (!r.destroyed) r.json(j); });
    worker.post('/keys/:op/alive', json, job((j, q, r) => { const p = Math.max(0, Math.min(99, Math.round(+q.body?.pct || 0))); if (p !== j.pct) { j.pct = p; this.onChange(); } r.json({ ok: true }); }));
    worker.post('/keys/:op/done', json, job((j, q, r) => { this.finish(j, q.body?.error ? String(q.body.error).slice(0, 200) : null); r.json({ ok: true }); }));
    worker.get('/keys/:op/:what', job((j, q, r) => { const f = Object.hasOwn(j.files, q.params.what) && j.files[q.params.what]; if (!f) return r.sendStatus(404); r.sendFile(this.lib.path(j.song, f), { dotfiles: 'allow' }, (e) => { if (e && !r.headersSent) r.sendStatus(404); }); }));
    worker.put('/keys/:op/:file', job(async (j, q, r) => { if (!FILES.includes(q.params.file)) return r.sendStatus(400); try { await this.receive(j, q.params.file, q); r.json({ ok: true }); } catch (e) { r.status(500).json({ error: e.message }); } }));
  }
}
