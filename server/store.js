// Låtarnas ljudfiler kan ligga på en analysdator i stället för på servern. Servern har kvar listan med toner och text (song.json)
// och hämtar ljudet när en låt läggs i kön. En fil tas aldrig bort från servern förrän datorn har bekräftat samma kontrollsumma.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
export const MEDIA = ['backing.ogg', 'vocals.ogg', 'backing.wav', 'vocals.wav', 'ref_b.pcm', 'ref_v.pcm'];
const GB = 1e9, KEEP = 1.5 * GB; // så mycket ledigt utrymme lämnar vi alltid på servern

export class Store {
  // known(id): datorn är fortfarande kopplad. using(): låtar som ligger i kö eller spelas
  constructor({ file, lib, known, using, onChange }) {
    Object.assign(this, { file, lib, known, using, onChange, ops: [], pcs: new Map(), used: new Map(), wait: new Map(), checked: new Set(), n: 0 });
    this.d = { pc: null, name: '', place: '', limit: 2, songs: {}, dels: [] }; try { this.d = { ...this.d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') { fs.copyFileSync(file, `${file}.trasig`); throw new Error('store.json gick inte att läsa. En kopia sparades.'); } } // hellre stopp än bortglömda låtar
    setInterval(() => this.sweep(), 2000).unref();
  }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); }
  up(pc) { const p = this.pcs.get(pc); return !!p && (!!p.go || Date.now() - p.seen < (this.ops.some((o) => o.pc === pc && o.active) ? 60000 : 15000)); }
  nameOf(pc) { return this.pcs.get(pc)?.name || (pc === this.d.pc && this.d.name) || 'Datorn'; }
  size(id, f) { try { return fs.statSync(path.join(this.lib.dir, id, f)).size; } catch { return -1; } }
  ready(id) { const r = this.d.songs[id]; return !r || Object.entries(r.files).every(([f, x]) => this.size(id, f) === x.size); } // ljudet finns på servern just nu
  can(id) { return this.ready(id) || (this.up(this.d.songs[id].pc) && !this.pcs.get(this.d.songs[id].pc).lost); }
  off() { return Object.keys(this.d.songs).filter((id) => !this.can(id)); }
  pct(id) { const o = this.ops.find((x) => x.op === 'get' && x.song === id); return o ? Math.min(99, Math.round((100 * o.bytes) / o.total)) : null; }

  // Datorns fråga efter arbete (long poll)
  next(pc, info, ms, gone) {
    const p = this.pcs.get(pc) || {}, was = this.up(pc); this.pcs.set(pc, p); p.go?.(null); Object.assign(p, { name: String(info.name || 'Dator').slice(0, 40), place: String(info.place || '').slice(0, 300), free: Number(info.free) || 0, error: String(info.error || '').slice(0, 200), lost: !!info.lost, takes: info.takes && typeof info.takes === 'object' ? { n: Number(info.takes.n) || 0, size: Number(info.takes.size) || 0 } : null, seen: Date.now() });
    for (const o of this.ops) if (o.pc === pc && o.active) this.end(o, 'Datorn startade om'); // datorn gör en sak i taget
    if (!was) this.onChange(); const mine = pc === this.d.pc, set = { store: mine, want: mine ? this.d.place : '' };
    return new Promise((ok) => { const fn = (job) => { clearTimeout(t); if (p.go === fn) p.go = null; p.seen = Date.now(); ok({ ...set, job }); }, t = setTimeout(() => fn(null), ms); p.go = fn; gone(() => fn(null)); this.deal(); });
  }
  deal() { for (const [pc, p] of this.pcs) { if (!p.go) continue; const o = this.ops.filter((x) => x.pc === pc && !x.active).sort((a, b) => b.pri - a.pri || a.n - b.n)[0]; if (o) { o.active = true; o.at = Date.now(); p.go({ id: o.id, op: o.op, song: o.song, songs: o.songs, files: o.files }); } } }
  run(op, pc, x = {}, pri = 0) { const o = { id: crypto.randomUUID(), op, pc, pri, n: this.n++, bytes: 0, total: Object.values(x.files || {}).reduce((a, f) => a + f.size, 1), at: Date.now(), ...x }; o.done = new Promise((ok, no) => { o.ok = ok; o.no = no; }); o.done.catch(() => {}); this.ops.push(o); this.deal(); return o; }
  // Inspelningar ligger bara i serverns minne tills datorn har tagit emot dem, aldrig på serverns disk
  takes() { const p = this.pcs.get(this.d.pc); return this.d.pc && this.up(this.d.pc) && p.takes && !p.lost && !p.error && p.free > 3 * GB ? p.takes : null; }
  take(name, bufs) {
    const files = {}; let sum = 0; for (const [f, b] of Object.entries(bufs)) { files[f] = { size: b.length, sha: crypto.createHash('sha256').update(b).digest('hex') }; sum += b.length; }
    const had = this.ops.filter((o) => o.op === 'take'); while (had.length && sum + had.reduce((a, o) => a + o.total, 0) > 150e6) { const i = had.findIndex((o) => !o.active); if (i < 0) break; this.end(had.splice(i, 1)[0], 'Fick inte plats i minnet'); }
    return this.run('take', this.d.pc, { song: name, files, bufs }, -1).done;
  }
  wipe() { for (const o of this.ops.filter((x) => x.op === 'take')) this.end(o, 'Borttagen'); if (this.d.pc) { this.d.wipe = [...new Set([...(this.d.wipe || []), this.d.pc])]; this.save(); this.tidy(); } } // görs när datorn är på
  end(o, error, r) { if (!this.ops.includes(o)) return; this.ops = this.ops.filter((x) => x !== o); error ? o.no(new Error(error)) : o.ok(r); }
  op(id, pc, file) { const o = this.ops.find((x) => x.id === id && x.pc === pc && x.active); if (o) { o.at = Date.now(); const p = this.pcs.get(pc); if (p) p.seen = o.at; } return o && (!file || o.files?.[file]) ? o : null; }
  finish(id, pc, b) { const o = this.op(id, pc); if (o) this.end(o, b.error ? String(b.error).slice(0, 200) : null, b.result); }
  async receive(o, file, stream) { // en ljudfil kommer hem till servern
    const to = path.join(this.lib.dir, o.song, file), tmp = `${to}.hem`, sum = crypto.createHash('sha256'), want = o.files[file]; let n = 0;
    try { await pipeline(stream, async function* (src) { for await (const c of src) { n += c.length; if (n > want.size) throw new Error('Fel storlek'); sum.update(c); o.bytes += c.length; o.at = Date.now(); yield c; } }, fs.createWriteStream(tmp)); if (n !== want.size || sum.digest('hex') !== want.sha) throw new Error('Filen kom inte fram hel'); fs.renameSync(tmp, to); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  }
  sweep() {
    for (const o of [...this.ops]) if (o.active ? Date.now() - o.at > 60000 : o.op === 'get' ? !this.up(o.pc) : Date.now() - o.at > 120000 && !this.up(o.pc)) this.end(o, `${this.nameOf(o.pc)} svarar inte`);
    const on = [...this.pcs.keys()].filter((p) => this.up(p)).map((p) => p + this.pcs.get(p).lost).join(); if (on !== this.on) { this.on = on; this.onChange(); } this.deal(); this.tidy();
  }

  // Ser till att låtens ljud finns på servern
  async need(id, pri = 10) { try { await this.fetch(id, pri); } catch (e) { if (this.ready(id)) return; if (!this.d.songs[id] || !this.up(this.d.songs[id].pc) || !/startade om|inte fram/.test(e.message)) throw e; await this.fetch(id, pri); } }
  async fetch(id, pri) {
    this.used.set(id, Date.now()); if (this.ready(id)) return; const r = this.d.songs[id]; if (!this.up(r.pc)) throw new Error(`${this.nameOf(r.pc)} är avstängd, och låten ligger där`); if (!this.can(id)) throw new Error(`${this.nameOf(r.pc)} når inte mappen med låtarna. Är disken ansluten?`);
    let o = this.ops.find((x) => x.op === 'get' && x.song === id); if (o) { o.pri = Math.max(o.pri, pri); this.deal(); } else { this.evict(Object.values(r.files).reduce((a, f) => a + f.size, 0)); if (await this.free() < KEEP / 3) throw new Error('Servern har för lite ledigt utrymme'); o = this.ops.find((x) => x.op === 'get' && x.song === id) || this.run('get', r.pc, { song: id, files: r.files }, pri); }
    await o.done; if (!this.ready(id)) throw new Error('Låten kom inte fram'); this.used.set(id, Date.now()); this.evict(); this.onChange();
  }
  async free() { const v = await fs.promises.statfs(this.lib.dir).catch(() => null); return v ? v.bavail * v.bsize : Infinity; }
  cached() { return Object.entries(this.d.songs).filter(([id, r]) => Object.keys(r.files).some((f) => this.size(id, f) >= 0)); }
  // Tar bort serverns kopior av låtar som finns på datorn, de äldsta först
  evict(extra = 0) {
    const l = this.cached().map(([id, r]) => ({ id, r, n: Object.values(r.files).reduce((a, f) => a + f.size, 0) })), busy = this.using(); let sum = extra + l.reduce((a, x) => a + x.n, 0);
    for (const x of l.sort((a, b) => (this.used.get(a.id) || 0) - (this.used.get(b.id) || 0))) { if (sum <= this.d.limit * GB) break; if (busy.has(x.id) || x.r.pc !== this.d.pc || this.ops.some((o) => o.song === x.id)) continue; for (const f of Object.keys(x.r.files)) fs.rmSync(path.join(this.lib.dir, x.id, f), { force: true }); sum -= x.n; }
  }
  removed(id) { const r = this.d.songs[id]; for (const o of this.ops.filter((x) => x.song === id)) this.end(o, 'Låten är borttagen'); if (r) { delete this.d.songs[id]; this.d.dels.push({ pc: r.pc, id }); this.save(); } }
  changed(id) { this.wait.delete(id); const r = this.d.songs[id]; if (r) { delete this.d.songs[id]; if (r.pc !== this.d.pc) this.d.dels.push({ pc: r.pc, id }); this.save(); } this.tidy(); } // låten är gjord på nytt: servern har den rätta
  set({ pc, place, limit }) {
    if (pc !== null && !this.up(pc)) throw new Error('Datorn är inte igång'); place = String(place || '').trim(); if (place && !/^([A-Za-z]:\\|\/)[^<>"|?*\u0000-\u001f]*$/.test(place)) throw new Error('Skriv hela sökvägen till mappen, till exempel D:\\Karaoke');
    Object.assign(this.d, { pc, name: pc ? this.nameOf(pc) : '', place: pc ? place : '', limit: Math.max(0.5, Math.min(1000, Number(limit) || 2)) }); this.wait.clear(); this.checked.clear(); this.problem = ''; this.save(); for (const p of this.pcs.values()) p.go?.(null); this.evict(); this.tidy();
  }

  // Flyttar en låt i taget dit den ska ligga
  async tidy() {
    if (this.busy) return; this.busy = true;
    try {
      for (const pc of (this.d.wipe || []).filter((x) => this.up(x) && this.pcs.get(x).takes)) { await this.run('forget', pc, {}, 5).done; this.d.wipe = this.d.wipe.filter((x) => x !== pc); this.save(); }
      const dels = this.d.dels.filter((x) => this.up(x.pc)); if (dels.length) { const { pc } = dels[0], ids = dels.filter((x) => x.pc === pc && this.d.songs[x.id]?.pc !== pc).map((x) => x.id).slice(0, 200); if (ids.length) await this.run('del', pc, { songs: ids }).done; this.d.dels = this.d.dels.filter((x) => x.pc !== pc || !(ids.includes(x.id) || this.d.songs[x.id]?.pc === pc)); this.save(); }
      const pc = this.d.pc; if (pc && this.up(pc)) await this.recheck(pc);
      for (const id of this.lib.ids()) { if (id === 'demo' || (this.d.songs[id]?.pc || null) === this.d.pc || (this.wait.get(id) || 0) > Date.now()) continue; if (!this.possible(id)) continue; try { await this.move(id); this.problem = ''; } catch (e) { this.problem = e.message; this.wait.set(id, Date.now() + 120000); } if (this.d.dels.length > 20) break; }
    } catch (e) { this.problem = e.message; } finally { this.busy = false; }
  }
  possible(id) { const r = this.d.songs[id], to = this.pcs.get(this.d.pc); return !(r && !this.can(id)) && (!this.d.pc || (this.up(this.d.pc) && !to.error && !!to.place && to.free > GB)); }
  // En dator som kopplats om har fått ett nytt namn på servern, men låtarna ligger kvar i mappen
  async recheck(pc) {
    const lost = Object.entries(this.d.songs).filter(([id, r]) => r.pc !== pc && !this.known(r.pc) && !this.checked.has(id)).slice(0, 8); if (!lost.length) return; for (const [id] of lost) this.checked.add(id);
    const ok = await this.run('check', pc, { songs: Object.fromEntries(lost.map(([id, r]) => [id, r.files])) }).done; for (const id of Array.isArray(ok) ? ok : []) if (this.d.songs[id] && lost.some(([x]) => x === id)) this.d.songs[id].pc = pc; this.save(); this.onChange();
  }
  async move(id) {
    const r = this.d.songs[id], to = this.d.pc; if (r && !this.ready(id)) { if (await this.free() < KEEP) throw new Error('Servern har för lite ledigt utrymme'); await this.need(id, 1); }
    if (to) {
      const files = {}, dir = path.join(this.lib.dir, id), stamp = () => MEDIA.map((f) => { try { const s = fs.statSync(path.join(dir, f)); return `${s.size}:${s.mtimeMs}`; } catch { return ''; } }).join(), before = stamp();
      for (const f of MEDIA) if (this.size(id, f) >= 0) { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(path.join(dir, f))) h.update(c); files[f] = { size: this.size(id, f), sha: h.digest('hex') }; } if (!Object.keys(files).length) throw new Error('Låten saknar ljudfiler');
      await this.run('put', to, { song: id, files }).done; if (stamp() !== before || !this.lib.has(id) || this.d.pc !== to) { if (this.d.songs[id]?.pc !== to && (!this.lib.has(id) || this.d.pc !== to)) { this.d.dels.push({ pc: to, id }); this.save(); } return; } this.d.songs[id] = { pc: to, files };
    } else delete this.d.songs[id];
    if (r && r.pc !== to) this.d.dels.push({ pc: r.pc, id }); this.d.dels = this.d.dels.filter((x) => !(x.pc === to && x.id === id)); this.save(); this.evict(); this.onChange();
  }
  view() {
    const ids = this.lib.ids().filter((x) => x !== 'demo'), p = this.pcs.get(this.d.pc), here = Object.values(this.d.songs), sum = (l) => l.reduce((a, r) => a + Object.values(r.files).reduce((b, f) => b + f.size, 0), 0);
    return { pc: this.d.pc, name: this.d.name, limit: this.d.limit, want: this.d.place, on: this.up(this.d.pc), place: p?.place || '', free: p?.free || 0, error: p?.error || this.problem || '', total: ids.length, done: ids.filter((id) => (this.d.songs[id]?.pc || null) === this.d.pc).length, size: sum(here), cached: this.cached().reduce((a, [id, r]) => a + sum([r]), 0), off: this.off().length, choices: [...this.pcs].filter(([id]) => this.up(id)).map(([id, x]) => ({ id, name: x.name, free: x.free, place: x.place })) };
  }
}
