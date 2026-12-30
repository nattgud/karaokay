// Adminpanelens åtgärder. Alla kräver att man är inloggad med lösenordet.
import fs from 'fs';
import path from 'path';
import { twins } from './alike.js';
const size = (p) => { let n = 0; try { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); n += e.isDirectory() ? size(f) : fs.statSync(f).size; } } catch {} return n; };

export class Settings {
  constructor(file) { this.file = file; this.d = { guests: true, rec: true, keys: true }; try { this.d = { ...this.d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {} }
  set(k, v) { this.d[k] = v; fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); }
}

export function admin(lobby, s, on) {
  const { jobs, lib, scores, settings } = lobby, add = (ev, f) => on(ev, (d) => { if (!s.data.full) throw new Error('Det kräver att du är inloggad'); return f(d); });
  add('admin', async () => {
    const v = await fs.promises.statfs(lib.dir).catch(() => null), n = { active: 0, failed: 1, queued: 2 };
    return { pass: lobby.auth.need, guests: settings.d.guests, up: Math.round(process.uptime()), songs: lib.list().length, disk: v ? { free: v.bavail * v.bsize, total: v.blocks * v.bsize } : null, rec: settings.d.rec, keys: settings.d.keys, takes: lobby.store.takes(), wiping: !!lobby.store.d.wipe?.length, learn: lobby.learn.view(lib), place: process.env.SONGS_PLACE || (process.env.SONGS_DIR === '/songs' ? '' : lib.dir), how: process.env.KARAOKAY_HOME ? 'windows' : 'SONGS_PLACE' in process.env ? 'linux' : '',
      store: lobby.store.view(), jobs: jobs.songs().sort((a, b) => n[a.state] - n[b.state]).slice(0, 500), online: jobs.online, lists: lobby.lists.d.lists.map((l) => ({ id: l.id, name: l.name, n: l.tracks.length })),
      rooms: [...lobby.rooms.values()].map((r) => ({ code: r.code, phase: r.phase, tv: r.tvs.size, queue: r.queue.length, song: ['load', 'play'].includes(r.phase) ? r.song?.title || '' : '', players: r.players.map((p) => ({ name: p.name, on: !!p.sock })) })) };
  });
  add('admin-songs', () => { const all = lib.list(), dup = twins(all.filter((x) => x.id !== 'demo')); return { songs: all.map((x) => { const d = path.join(lib.dir, x.id); let at = 0; try { at = fs.statSync(path.join(d, 'ref_b.pcm')).mtimeMs; } catch {} return { id: x.id, title: x.title, artist: x.artist, duration: x.duration, text: x.text, rec: x.rec, sure: x.sure, ok: x.ok, want: x.want, off: !!x.off, away: lobby.store.d.songs[x.id] ? lobby.store.nameOf(lobby.store.d.songs[x.id].pc) : '', size: Math.max(size(d), Object.values(lobby.store.d.songs[x.id]?.files || {}).reduce((n, f) => n + f.size, 0)), at, top: scores.top(x.id)[0] || null, dup: dup[x.id] }; }) }; });
  // Någon har lyssnat och godkänner klippet som rätt, eller ångrar det
  add('admin-ok', (d) => { const id = String(d.id), s = /^yt-/.test(id) && lib.raw(id); if (!s) throw new Error('Låten finns inte'); const { ok, ...x } = s; if (x.rec === 'vald') delete x.rec; lib.put(id, d.on ? { ...x, ok: true } : x); lobby.io.emit('library', lib.list()); });
  add('admin-delete', (d) => { const ids = (Array.isArray(d.ids) ? d.ids : []).slice(0, 5000).map(String), bad = []; let n = 0; for (const id of ids) try { lobby.removeSong(id); n++; } catch (e) { bad.push(`${lib.get(id)?.title || id}: ${e.message}`); } lobby.io.emit('library', lib.list()); return { n, bad }; });
  add('admin-cancel', (d) => { const own = [...jobs.jobs.values()].filter((j) => j.kind === 'song' && !j.data.group), l = d.what === 'queued' || d.what === 'failed' ? own.filter((j) => j.state === d.what) : own.filter((j) => j.id === d.id); for (const j of l) j.state === 'failed' ? jobs.dismiss(j.id) : jobs.cancel(j.id); jobs.onPcs(); return { n: l.length }; });
  add('admin-close', (d) => { const r = lobby.rooms.get(String(d.code)); if (!r) throw new Error('Rummet finns inte'); lobby.close(r); });
  add('admin-scores', (d) => { if (d.id) scores.remove(String(d.id)); else { scores.d = {}; scores.save(); } });
  add('admin-takes', () => { lobby.store.wipe(); });
  add('admin-rec', (d) => { settings.set('rec', !!d.on); for (const r of lobby.rooms.values()) r.sync(); });
  add('admin-keys', (d) => { settings.set('keys', !!d.on); for (const r of lobby.rooms.values()) r.sync(); });
  add('admin-unlearn', () => { lobby.learn.reset(); });
  add('admin-store', (d) => { lobby.store.set({ pc: d.pc ? String(d.pc) : null, place: d.place, limit: d.limit }); });
  add('admin-guests', (d) => settings.set('guests', !!d.on) || {});
}
