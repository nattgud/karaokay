// Processorgruppen: servrar som hjälper varandra att analysera låtar från YouTube. Uppladdade filer skickas aldrig hit.
// Navet (GROUP_HUB=1) tar emot låtar och delar ut dem till lediga datorer. Övriga servrar är medlemmar och når navet på GROUP_URL.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import express from 'express';
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), DAY = 864e5, YT = /^[\w-]{11}$/;
export const PARTS = ['backing.ogg', 'vocals.ogg', 'ref_b.pcm', 'ref_v.pcm', 'song.json'], MAX = 45e6;
export const cap = (max) => { let n = 0; return new Transform({ transform(c, e, cb) { n += c.length; cb(n > max ? new Error('Filen är för stor') : null, c); } }); };
const str = (x, n) => String(x ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

// ---------- Navet ----------
export function hub({ jobs, lib, dir, file, who }) {
  let d = { list: [] }; try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {} fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const save = () => { fs.writeFileSync(`${file}.part`, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(`${file}.part`, file); }, use = new Map(), mine = new Map();
  const limit = (k, max, ms = DAY) => { const now = Date.now(); if (use.size > 5000) for (const [x, l] of use) if (now - l.at(-1) > DAY) use.delete(x); const l = (use.get(k) || []).filter((t) => now - t < ms); if (l.length >= max) return false; l.push(now); use.set(k, l); return true; };
  const drop = (id) => { const s = mine.get(id); if (!s) return; mine.delete(id); jobs.cancel(s.job.id); fs.rm(path.join(dir, s.job.data.songId), { recursive: true, force: true }, () => {}); };
  setInterval(() => { for (const [id, s] of mine) if (Date.now() - s.seen > 15 * 60e3) drop(id); }, 60000).unref(); // servern slutade fråga
  const r = express.Router(), json = express.json({ limit: '4kb' });
  r.post('/join', json, (q, s) => { const ip = q.headers['cf-connecting-ip'] || q.ip; if (!limit(`ip ${ip}`, 5) || !limit('alla', 200) || d.list.length > 5000) return s.status(429).json({ error: 'För många nya servrar just nu' }); const key = crypto.randomBytes(32).toString('base64url'), id = crypto.randomBytes(6).toString('hex'); d.list.push({ id, name: str(q.body?.name, 40) || 'Server', hash: sha(key), at: new Date().toISOString().slice(0, 10) }); save(); s.json({ id, key }); });
  r.use((q, s, next) => { const k = /^Bearer (.+)$/.exec(q.headers.authorization || '')?.[1], m = k && d.list.find((x) => x.hash === sha(k)); if (!m) return s.sendStatus(403); q.m = m; next(); });
  r.get('/status', (q, s) => s.json({ online: jobs.helpers(who(q.m.id)) }));
  r.post('/search', json, async (q, s) => { const t = str(q.body?.q, 120); if (!t || !limit(`sök ${q.m.id}`, 300)) return s.status(429).json({ error: 'För många sökningar i dag' }); try { s.json({ hits: await jobs.add('search', { q: t, group: q.m.id }).done }); } catch (e) { s.status(503).json({ error: e.message }); } });
  r.post('/song', json, (q, s) => {
    const { yt, title } = q.body || {}; if (!YT.test(yt || '')) return s.status(400).json({ error: 'Ogiltig låt' });
    if ([...mine.values()].filter((x) => x.by === q.m.id).length >= 3 || mine.size >= 40) return s.status(429).json({ error: 'Gruppens kö är full. Försök om en stund.' }); if (!limit(`låt ${q.m.id}`, 40)) return s.status(429).json({ error: 'Gruppen tar högst 40 låtar per dygn från varje server' });
    const id = crypto.randomUUID(), job = jobs.add('song', { songId: `grp-${crypto.randomBytes(8).toString('hex')}`, yt, title: str(title, 100), group: q.m.id }); mine.set(id, { by: q.m.id, job, seen: Date.now() }); s.json({ id });
  });
  const own = (q, s, next) => { const x = mine.get(q.params.id); if (x?.by !== q.m.id) return s.sendStatus(404); x.seen = Date.now(); q.x = x; next(); };
  r.get('/song/:id', own, (q, s) => { const { state, step, pct } = q.x.job; s.json({ state, step, pct }); });
  r.get('/song/:id/:file', own, (q, s) => (q.x.job.state === 'done' && PARTS.includes(q.params.file) ? s.sendFile(path.join(dir, q.x.job.data.songId, q.params.file), { dotfiles: 'allow' }, (e) => { if (e && !s.headersSent) s.sendStatus(404); }) : s.sendStatus(404)));
  r.delete('/song/:id', own, (q, s) => { drop(q.params.id); s.json({ ok: true }); });
  // Medlemsservrar som erbjuder sina lediga datorer
  r.post('/next', json, async (q, s) => { const p = jobs.hello(who(q.m.id), { ...q.body, name: q.m.name, away: true }), j = await jobs.next('song', p, 10000, (f) => s.on('close', () => { if (!s.writableEnded) f(); })); if (!s.destroyed) s.json(j && { id: j.id, yt: j.yt, title: j.title }); else if (j) jobs.fail(j.id, p.id, 'Tappade kontakten'); });
  r.post('/job/:id/:what', express.json({ limit: '4kb' }), (q, s) => { const { id, what } = q.params, by = who(q.m.id), b = q.body || {}; jobs.hello(by); if (what === 'progress') return s.json({ ok: jobs.progress(id, by, b.step, b.pct, undefined, b.left) }); if (what === 'done') { if (!jobs.owns(id, by)) return s.sendStatus(409); const { songId, yt, group } = jobs.jobs.get(id).data, from = path.join(dir, songId); try { if (!group) { lib.adopt(songId, from, yt); fs.rmSync(from, { recursive: true, force: true }); } jobs.finish(id, by, null, b.secs); } catch (e) { jobs.fail(id, by, e.message); } } else jobs.fail(id, by, str(b.error, 200)); s.json({ ok: true }); });
  r.put('/job/:id/:file', async (q, s) => { const { id, file: f } = q.params; if (!PARTS.includes(f) || !jobs.owns(id, who(q.m.id))) return s.sendStatus(409); const to = path.join(dir, jobs.jobs.get(id).data.songId); try { fs.mkdirSync(to, { recursive: true }); await pipeline(q, cap(MAX), fs.createWriteStream(path.join(to, f))); s.json({ ok: true }); } catch { s.sendStatus(413); } });
  return r;
}

// ---------- Medlem ----------
export class Member {
  constructor({ jobs, pcs, lib, dir, url }) { Object.assign(this, { jobs, pcs, lib, dir, url: url.replace(/\/$/, ''), online: 0 }); fs.rmSync(dir, { recursive: true, force: true }); if (pcs.d.group?.key && pcs.d.group.on) this.start(); }
  get on() { return !!this.pcs.d.group?.on; }
  async api(p, body, method = body === undefined ? 'GET' : 'POST', ms = 20000) {
    const r = await fetch(`${this.url}/group${p}`, { method, signal: AbortSignal.timeout(ms), headers: { authorization: `Bearer ${this.pcs.d.group?.key || ''}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `Gruppen svarade ${r.status}`); return r.json();
  }
  async set(on, name) {
    if (on && !this.pcs.d.group?.key) { let g; try { g = await this.api('/join', { name }); } catch (e) { throw new Error(`Gruppen gick inte att nå: ${e.message}`); } this.pcs.d.group = { key: g.key }; }
    if (this.pcs.d.group) { this.pcs.d.group.on = on; this.pcs.save(); } if (on) this.start(); else { this.run = null; this.online = 0; this.jobs.drop('gruppen'); }
  }
  start() { const run = (this.run = {}), go = (f) => (async () => { while (this.run === run) { try { await f.call(this); } catch (e) { await wait(10000); } } })(); go(this.status); go(this.ask); go(this.find); go(this.help); }
  async status() { try { this.online = (await this.api('/status')).online; } catch { this.online = 0; } await wait(20000); }
  // Gruppen syns som en dator i vår egen kö, men används bara när ingen egen dator är igång
  me() { return this.jobs.hello('gruppen', { name: 'Gruppen', speed: 0.6, load: 0, away: true }); }
  async ask() {
    if (!this.online) return wait(2000); const p = this.me(), j = await this.jobs.next('song', p, 10000, () => {}); if (!j) return; const tmp = path.join(this.dir, j.songId); let id = null;
    try {
      ({ id } = await this.api('/song', { yt: j.yt, title: j.title })); let s, miss = 0;
      do { await wait(2500); this.me(); try { s = await this.api(`/song/${id}`); miss = 0; } catch (e) { if (++miss > 8) throw e; continue; } if (!this.jobs.progress(j.id, 'gruppen', s.state === 'done' ? 'Hämtar från gruppen' : s.step, s.pct)) return; } while (!s || !['done', 'failed'].includes(s.state));
      if (s.state === 'failed') throw new Error(s.step); fs.mkdirSync(tmp, { recursive: true });
      for (const f of PARTS) { const r = await fetch(`${this.url}/group/song/${id}/${f}`, { headers: { authorization: `Bearer ${this.pcs.d.group.key}` }, signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error('Gruppen lämnade inte ut låten'); await pipeline(Readable.fromWeb(r.body), cap(MAX), fs.createWriteStream(path.join(tmp, f))); this.jobs.progress(j.id, 'gruppen', 'Hämtar från gruppen', 95); }
      this.lib.adopt(j.songId, tmp, j.yt); this.jobs.finish(j.id, 'gruppen', null, 0);
    } catch (e) { this.jobs.fail(j.id, 'gruppen', e.message); } finally { fs.rmSync(tmp, { recursive: true, force: true }); if (id) this.api(`/song/${id}`, undefined, 'DELETE').catch(() => {}); }
  }
  async find() { if (!this.online) return wait(2000); const j = await this.jobs.next('search', this.me(), 10000, () => {}); if (!j) return; try { if (!j.q) throw new Error('Texten kräver en egen analysdator'); const { hits } = await this.api('/search', { q: j.q }, 'POST', 30000); this.jobs.finish(j.id, 'gruppen', (Array.isArray(hits) ? hits : []).filter((h) => YT.test(h?.yt)).slice(0, 12).map((h) => ({ yt: h.yt, title: str(h.title, 200), channel: str(h.channel, 100), duration: Number(h.duration) || 0, views: Number(h.views) || 0, real: h.real === true, image: `https://i.ytimg.com/vi/${h.yt}/mqdefault.jpg` }))); } catch (e) { this.jobs.fail(j.id, 'gruppen', e.message); } }
  // Lånar ut en ledig dator till gruppen
  async help() {
    const p = this.jobs.spare(); if (!p) return wait(5000); const g = await this.api('/next', { gpu: p.gpu, speed: this.jobs.speed(p), load: p.load, cramped: p.cramped }, 'POST', 25000); if (!g || !YT.test(g.yt || '')) return;
    const j = this.jobs.add('song', { songId: `grp-${crypto.randomBytes(8).toString('hex')}`, yt: g.yt, title: str(g.title, 100), group: 'navet' }), dir = path.join(this.dir, j.data.songId); let open = true; j.done.catch(() => {}).then(() => { open = false; });
    try { while (open) { await Promise.race([j.done.catch(() => {}), wait(5000)]); if (open) { const r = await this.api(`/job/${g.id}/progress`, { step: j.step, pct: j.pct, left: j.left }).catch(() => ({ ok: true })); if (!r.ok) { this.jobs.cancel(j.id); return; } } } await j.done;
      for (const f of PARTS) { const r = await fetch(`${this.url}/group/job/${g.id}/${f}`, { method: 'PUT', duplex: 'half', body: Readable.toWeb(fs.createReadStream(path.join(dir, f))), headers: { authorization: `Bearer ${this.pcs.d.group.key}` }, signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error('Uppladdningen till gruppen misslyckades'); }
      await this.api(`/job/${g.id}/done`, {});
    } catch (e) { await this.api(`/job/${g.id}/fail`, { error: e.message }).catch(() => {}); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
}
