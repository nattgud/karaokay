// Rum, spelare och en låts förlopp: lobby → load → play → result
import crypto from 'crypto';
import { points } from '../public/js/points.js';
import fs from 'fs';
import path from 'path';
import { coming, names, shelf } from './alike.js';
import { NONE, artist as known } from '../public/js/artists.js';
import { clip, link } from './clip.js';
import { fileURLToPath } from 'url';
import { Settings, admin } from './admin.js';
import { Contest } from './contest.js';
import { place } from '../public/js/align.js';
import { Match, makeRef } from './match.js';
import { LEVELS } from './score.js';
import { sigOf } from './learn.js';
import { Keys, STEPS, transpose } from './keys.js';
import { simplify } from './simplify.js';
import { version } from './versions.js';
import { Playlists, others, query, rank, tell } from './playlist.js';

const LETTERS = 'ABCDEFGHJKLMNPRSTUVXYZ', COLORS = ['#ff4d6d', '#2ec4ff', '#ffd23f', '#5ee08a', '#c77dff', '#ff9f1c', '#f15bb5', '#9bf6ff'];
export const MAX_PLAYERS = 8;
const INPUT = 0.1, EXT = 0.03; // så sen är mikrofonen själv, i sekunder, när mobilen inte har mätt det (public/js/gauge.js). EXT: Bluetooth och ljudkort, där mobilen redan dragit bort det mesta
// Ändras när sidorna ändras. En skärm som var öppen under en uppdatering laddar då om sig själv.
const VERSION = (() => { const h = crypto.createHash('sha256'), walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(js|css|html)$/.test(e.name)) h.update(e.name).update(fs.readFileSync(f)); } }; walk(fileURLToPath(new URL('../public', import.meta.url))); return h.digest('hex').slice(0, 12); })();
const slim = (s) => s && { ...s, heard: undefined, raw: undefined, was: undefined, ear: undefined };
const text = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const fnOr = (f) => (typeof f === 'function' ? f : () => {});

export class Lobby {
  constructor(io, lib, jobs, scores, dataDir, pcs, group, auth, store, learn) {
    this.io = io; this.auth = auth; this.store = store; this.learn = learn; this.settings = new Settings(path.join(dataDir, 'settings.json')); this.pcs = pcs; this.group = group; this.scores = scores; this.lib = lib; this.jobs = jobs; this.lists = new Playlists(path.join(dataDir, 'playlists.json')); this.rooms = new Map(); let last = 0; setTimeout(() => this.grow(), 60000).unref();
    this.keys = new Keys({ dir: path.join(dataDir, 'tonarter'), lib, store, on: () => this.settings.d.keys, using: () => new Set([...this.rooms.values()].flatMap((r) => [...r.queue.map((q) => `${q.id} t${q.key || 0}`), ...(r.song ? [`${r.song.id} t${r.song.shift || 0}`] : [])])), onChange: () => { clearTimeout(this.keysT); this.keysT = setTimeout(() => { for (const r of this.rooms.values()) if (r.queue.some((q) => q.key)) r.sync(); }, 100); } });
    const tell = () => { last = Date.now(); io.emit('jobs', { ...jobs.brief(), online: jobs.online }); };
    jobs.onPcs = tell; jobs.onChange = (j) => { if (j.kind !== 'song') return; if (j.state !== 'active' || Date.now() - last > 300) tell(); if (j.state === 'done') lib.rhythm(j.data.songId).catch(() => {}).then(() => { if (!j.data.group) store.changed(j.data.songId); io.emit('library', lib.list()); }); };
    setInterval(tell, 10000).unref();
    io.on('connection', (s) => this.connect(s));
    setInterval(() => { for (const r of this.rooms.values()) if (!r.tvs.size && r.players.every((p) => !p.sock) && Date.now() - r.touched > 600000) this.rooms.delete(r.code); }, 60000).unref();
  }
  keeps() { return this.settings.d.rec && !!this.store.takes(); } // sparas mikrofonljudet på analysdatorn?
  keyOk(k) { return typeof k === 'string' && [...this.rooms.values()].some((r) => r.key === k); }
  create() {
    let code; do code = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const r = new Room(this, code); this.rooms.set(code, r); return r;
  }
  using() { return new Set([...this.rooms.values()].flatMap((r) => [...r.queue.slice(0, 3).map((q) => q.id), ...(['load', 'play'].includes(r.phase) && r.song ? [r.song.id] : [])])); }
  // Hämtar hem ljudet till de låtar som snart ska sjungas
  grow(id) { if (this.jobs.online) this.lists.grow((list) => this.jobs.add('search', { list }).done, () => this.io.emit('lists'), id); } // fyller på spellistor som inte är hela
  ahead(r) { for (const q of r.queue.slice(0, 3)) if (!this.store.ready(q.id) && !r.asked.has(q.id)) { r.asked.add(q.id); this.store.need(q.id, 5).catch(() => {}).finally(() => setTimeout(() => r.asked.delete(q.id), 15000)); } if (this.keys.on()) for (const q of r.queue.slice(0, 5)) if (q.key && !this.keys.failed(q.id, q.key)) this.keys.need(q.id, q.key).catch(() => {}); }
  // En ändrad text syns direkt, även om låten redan är laddad eller spelas
  retext(id) { const l = this.lib.get(id)?.lyrics || []; for (const r of this.rooms.values()) if (r.song?.id === id) { r.song.lyrics = l; r.emit('lyrics', { id, lyrics: l }); } }
  removeSong(id) {
    for (const r of this.rooms.values()) if (r.song?.id === id && ['load', 'play'].includes(r.phase)) throw new Error('Låten spelas just nu');
    this.lib.remove(id); this.store.removed(id); this.learn.forget(id); this.scores.remove(id); for (const r of this.rooms.values()) { const c = r.contest; if (!c && !r.queue.some((x) => x.id === id)) continue; c?.lost(id); r.queue = r.queue.filter((x) => x.id !== id); c?.check(); r.sync(); }
  }
  // Ett annat klipp har analyserats åt en låt: det tar över låtens plats i köer, tävlingar, topplista och spellistor. Spelas låten just nu väntar bytet.
  replace({ songId: to, from, keep }) {
    if (!this.lib.has(from) || !this.lib.has(to) || from === to) return; const live = [...this.rooms.values()].some((r) => r.song?.id === from && ['load', 'play'].includes(r.phase)); if (live) return void setTimeout(() => { try { this.replace({ songId: to, from, keep }); this.io.emit('library', this.lib.list()); } catch (e) { console.log(`Bytet av klipp: ${e.message}`); } }, 10000).unref();
    const s = this.lib.get(from), name = keep && known(s) !== NONE; if (name) { this.lib.put(to, { ...this.lib.raw(to), title: this.lib.raw(to).rec === 'studio' ? s.title.replace(/\s*\(Live\)$/i, '') : s.title, artist: s.artist, genre: this.lib.raw(from).genre, named: true }); if (this.scores.d[from]) this.scores.d[to] = this.scores.d[from]; }
    for (const [k, v] of Object.entries(this.lists.d.map)) if (v === from) this.lists.d.map[k] = to; this.lists.save();
    for (const r of this.rooms.values()) { if (r.fetching === from) r.fetching = null; const both = r.queue.some((q) => q.id === to); if (!both) for (const q of r.queue) if (q.id === from) q.id = to; if (r.contest) for (const l of Object.values(r.contest.picks)) if (!l.includes(to) && l.includes(from)) l[l.indexOf(from)] = to; r.sync(); }
    this.removeSong(from);
  }
  // Datorn jämförde ljudet och valde ett annat klipp än det servern föreslog
  swap(j, yt) {
    if (!/^[\w-]{11}$/.test(yt || '') || j.data.group) return {}; const songId = `yt-${yt}`, was = j.data.songId; for (const [k, v] of Object.entries(this.lists.d.map)) if (v === was) this.lists.d.map[k] = songId; this.lists.save();
    const busy = [...this.jobs.jobs.values()].some((x) => x !== j && x.data.songId === songId && ['queued', 'active'].includes(x.state)); if (this.lib.has(songId) || busy) return { error: `Studioversionen finns redan i spelet${busy ? ', eller är på väg' : ` som ”${this.lib.get(songId).title}”`}.` };
    j.data = { ...j.data, songId, yt, was: [...(j.data.was || []), was] }; this.jobs.changed(j); this.jobs.onPcs(); return { songId };
  }
  unqueue(f) { for (const j of [...this.jobs.jobs.values()]) if (j.kind === 'song' && !j.data.group && j.state !== 'done' && f(j)) this.jobs.cancel(j.id); }
  close(r) { // stänger rummet för alla
    if (r.phase !== 'lobby') { r.phase = r.phase === 'result' ? 'load' : r.phase; r.abort(null); } r.emit('kicked'); this.rooms.delete(r.code);
    for (const s of [...r.tvs, ...r.players.map((p) => p.sock).filter(Boolean)]) { s.data.player = null; s.data.room = null; s.leave(r.code); } r.tvs.clear(); for (const p of r.players) p.sock = null;
  }
  connect(s) {
    const on = (ev, f) => s.on(ev, async (d, cb) => { if (typeof d === 'function') { cb = d; d = {}; } try { fnOr(cb)({ ok: true, ...(await f(d || {})) }); } catch (e) { fnOr(cb)({ ok: false, error: e.message }); } });
    const room = () => { if (!s.data.room) throw new Error('Du är inte med i något rum'); return s.data.room; };
    const host = () => { const r = room(); if (r.host !== s.data.player?.id) throw new Error('Bara värden kan göra det'); return r; };
    // Den som bara har en rumsnyckel (QR-koden) kommer bara in i just det rummet
    const enter = (code) => { const r = this.rooms.get(text(code, 8).toUpperCase()); if (!r || (!s.data.full && s.data.key !== r.key)) throw new Error('Rummet finns inte'); return r; };
    s.on('time', (cb) => fnOr(cb)(Date.now()));
    s.emit('version', VERSION); s.emit('library', this.lib.list()); s.emit('jobs', { ...this.jobs.brief(), online: this.jobs.online });

    on('tv', (d) => { if (s.data.room) return {}; if (!d.code && !s.data.full) throw new Error('Logga in först'); const r = d.code ? enter(d.code) : this.create(); if (r.solo !== null) { if (['load', 'play'].includes(r.phase)) throw new Error('Någon sjunger i telefonen just nu'); r.alone(null); } s.data.room = r; r.tvs.add(s); const kind = text(d.kind || 'tv', 40); if (r.kind !== kind) { r.kind = kind; r.trim = null; } s.join(r.code); r.sync(); return { room: r.view(), resume: r.phase === 'load' ? r.loadMsg() : null }; });
    on('join', (d) => {
      if (s.data.player) return {};
      if (!d.code && !s.data.full) throw new Error('Logga in först');
      const r = d.code ? enter(d.code) : this.create(); let p = r.players.find((x) => d.token && x.token === d.token);
      if (!p && r.solo !== null && r.players.some((x) => x.id === r.solo && x.sock)) throw new Error('Någon spelar själv i det rummet');
      if (!p) { // finns namnet redan som spelare utan mobil är det samma person, som nu har tagit fram sin egen
        const name = text(d.name, 14); if (!name) throw new Error('Skriv ditt namn'); p = r.players.find((x) => x.local && x.name.toLowerCase() === name.toLowerCase()); if (p) Object.assign(p, { local: false, via: null, token: crypto.randomUUID() });
      }
      if (!p) {
        const name = text(d.name, 14); if (r.players.length >= MAX_PLAYERS) throw new Error('Rummet är fullt');
        const color = COLORS.find((c) => !r.players.some((x) => x.color === c));
        p = { id: r.nextId++, token: crypto.randomUUID(), name, color, mic: false, level: 'normal', sum: 0, songs: 0 }; r.players.push(p);
      }
      if (d.norec) p.rec = false; if (p.sock && p.sock !== s) { p.sock.data.player = null; p.sock.data.room = null; p.sock.disconnect(true); }
      p.sock = s; s.data.room = r; s.data.player = p; s.join(r.code); if (!r.players.some((x) => x.id === r.owner)) r.owner = p.id; if (p.id === r.owner || !r.players.some((x) => x.id === r.host && x.sock)) r.host = p.id; // den som startade rummet är värd igen så fort mobilen är tillbaka
      if (r.solo === p.id) r.tvs.add(s); r.heard(p, true); r.sync(); return { full: s.data.full, me: p.id, token: p.token, room: r.view(), song: slim(r.song), t0: r.t0, lag: r.seen() };
    });
    // Spelare utan egen mobil, och vilken mobil som är mikrofon åt vem
    const mine = (r, id) => id === s.data.player.id || r.players.some((p) => p.id === id && p.local && p.by === s.data.player.id), still = (r) => { if (['load', 'play'].includes(r.phase)) throw new Error('Vänta tills låten är slut'); };
    const who = (r, id) => { const p = r.players.find((x) => x.id === (id ?? s.data.player.id)); if (!p) throw new Error('Spelaren finns inte'); return p; };
    on('add-player', (d) => { const r = room(), name = text(d.name, 14); if (!name) throw new Error('Skriv ett namn'); if (r.players.length >= MAX_PLAYERS) throw new Error('Rummet är fullt'); if (r.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new Error('Namnet finns redan i rummet'); const p = { id: r.nextId++, token: null, name, color: COLORS.find((c) => !r.players.some((x) => x.color === c)), local: true, by: s.data.player.id, via: s.data.player.id, mic: false, level: 'normal', sum: 0, songs: 0 }; r.players.push(p); r.sync(); return { id: p.id }; });
    on('use-mic', (d) => { const r = room(); still(r); const p = who(r, d.id), t = who(r, d.via); if (t.local || !t.sock) throw new Error('Den mobilen är inte ansluten'); if (t !== s.data.player && r.host !== s.data.player.id && !mine(r, p.id)) throw new Error('Bara värden kan välja mikrofon åt andra'); p.via = t === p ? null : t.id; r.sync(); });
    // Spela själv: telefonen är både TV och mikrofon
    on('alone', (d) => {
      const r = host(), p = s.data.player; if (!!d.on === (r.solo === p.id)) return; still(r); if (!d.on) { r.alone(null); r.sync(); return; }
      if (r.contest) throw new Error('Det går inte under en tävling'); if (r.tvs.size) throw new Error('En TV är redan med i rummet'); if (r.players.some((x) => x !== p && x.sock)) throw new Error('Andra är med i rummet. Starta ett eget rum för att spela själv.');
      if (r.phase === 'result') r.phase = 'lobby'; r.error = null; r.alone(p); r.sync();
    });
    // Solo eller duett: vem som sjunger bestäms per låt i kön
    const calm = (r) => { if (r.contest) throw new Error('Det går inte under en tävling'); return r; }; // kön styrs av tävlingen
    const turn = () => { const r = room(), i = r.queue[0]?.singers[0]; if (!(r.contest?.stage === 'run' && i !== undefined && mine(r, i))) host(); return r; }; // i en tävling får även den som står på tur starta
    on('contest', (d) => { const r = host(); if (r.solo !== null && d.on) throw new Error('Tävlingen behöver en TV'); if (d.on === false) { if (['load', 'play'].includes(r.phase)) throw new Error('Vänta tills låten är slut'); if (r.contest) { r.phase = 'lobby'; const c = r.contest; r.contest = null; c.close(); r.tidy(); } } else { if (r.phase !== 'lobby') throw new Error('Vänta tills låten är slut'); if (d.on && (!r.contest || r.contest.stage === 'done')) { r.error = null; r.contest = new Contest(r, r.contest); } else if (!r.contest) throw new Error('Ingen tävling är igång'); if (d.set) r.contest.set(d.set); if (d.go) r.contest.go(); if (d.skip) r.contest.skip(); } r.sync(); });
    on('choose', (d) => { const r = room(), p = who(r, d.who); if (!r.contest) throw new Error('Ingen tävling är igång'); if (!mine(r, p.id) && !(p.local && r.host === s.data.player.id)) throw new Error('Du kan bara välja åt dig själv'); r.contest.choose(p, String(d.id)); r.sync(); });
    on('swap', () => { const r = turn(); if (!r.contest || r.phase !== 'lobby') throw new Error('Det går inte att byta låt nu'); r.fetching = null; r.contest.swap(); r.sync(); });
    on('singers', (d) => {
      const r = calm(room()), me = s.data.player.id, q = r.queue.find((x) => x.id === d.id); if (!q) throw new Error('Låten ligger inte i kön'); if (r.busy(q)) throw new Error('Låten spelas just nu');
      const ids = Array.isArray(d.ids) ? [...new Set(d.ids)] : []; if (!ids.length || ids.length > 2 || !ids.every((i) => r.players.some((p) => p.id === i))) throw new Error('Välj en eller två sångare');
      const join = !q.singers.includes(me) && q.singers.length === 1 && ids.length === 2 && ids[0] === q.singers[0] && mine(r, ids[1]); // vem som helst får hoppa in som andra sångare
      if (r.host !== me && q.by !== me && !q.singers.some((i) => mine(r, i)) && !join) throw new Error('Bara värden kan ändra andras låtar'); q.singers = ids; r.sync();
    });
    on('level', (d) => { const r = room(), p = who(r, d.id); if (r.phase !== 'lobby') throw new Error('Vänta tills låten är slut'); if (!Object.hasOwn(LEVELS, d.v)) throw new Error('Okänd nivå'); if (!mine(r, p.id) && !(p.local && r.host === s.data.player.id)) throw new Error('Bara värden kan ändra andras nivå'); p.level = d.v; r.sync(); });
    on('kick', (d) => { const r = room(), p = r.players.find((x) => x.id === d.id); if (!p?.local || !mine(r, p.id)) host(); if (!p || p.id === r.host || r.phase !== 'lobby') return; r.drop(p); if (p.sock) { p.sock.emit('kicked'); p.sock.data.player = null; p.sock.data.room = null; p.sock.leave(r.code); } r.sync(); });
    const full = () => { if (!s.data.full) throw new Error('Det kräver att du är inloggad'); };
    const free = (id) => { for (const r of this.rooms.values()) if (r.song?.id === id && ['load', 'play'].includes(r.phase)) throw new Error('Låten spelas just nu'); };
    on('delete', (d) => { full(); this.removeSong(String(d.id)); this.io.emit('library', this.lib.list()); });
    on('again-analyze', (d) => { full(); free(d.id); const m = /^yt-([\w-]{11})$/.exec(d.id || ''), x = this.lib.get(d.id); if (!m || !x) throw new Error('Bara låtar från YouTube kan analyseras om'); this.jobs.add('song', { songId: d.id, yt: m[1], title: x.title, again: true }); });
    on('words', async (d) => { // en inklistrad låttext synkas med sången och sparas
      if (!s.data.full) throw new Error('Det kräver att du är inloggad'); const id = String(d.id), t = String(d.text ?? ''); if (!this.lib.has(id)) throw new Error('Låten finns inte'); if (t.length > 30000) throw new Error('Texten är för lång'); await this.lib.rhythm(id).catch(() => {});
      const x = this.lib.get(id), r = place(x, t); if (!r.lines.length) throw new Error('Klistra in låttexten först'); if (r.heard < 0.2 && !d.force) return { ask: Math.round(r.heard * 100) };
      this.lib.edit(id, { title: x.title, artist: x.artist, key: { root: x.key.pcs[0], minor: / moll$/.test(x.key.name) }, notes: x.notes, chords: x.chords, lyrics: r.lines }); this.retext(id); this.io.emit('library', this.lib.list()); return { lost: r.lost, lines: r.lines.length, heard: Math.round(r.heard * 100), loose: r.loose.length };
    });
    on('lyrics', async (d) => { if (!s.data.full) throw new Error('Det kräver att du är inloggad'); const x = this.lib.get(String(d.id)), title = text(d.title, 100); if (!x || !title) throw new Error('Skriv låtens titel först'); if (!this.jobs.online) throw new Error('Analysdatorn är inte igång'); const heard = x.heard || (x.lyrics || []).flatMap((l) => l.words.map((w) => [w.t, w.d, w.w])); return this.jobs.add('search', { lyrics: { artist: text(d.artist, 100), title, duration: x.duration, heard } }).done; });
    admin(this, s, on); const may = () => { if (!s.data.full) room(); /* adminpanelen är inte med i något rum */ if (!s.data.full && !this.settings.d.guests) throw new Error('Gäster får inte lägga till låtar här'); };
    // Analysdatorerna
    const own = () => { if (!s.data.full) throw new Error('Det kräver att du är inloggad'); };
    on('computers', () => { own(); const l = this.pcs.list(), extra = [...this.jobs.pcs.values()].filter((p) => p.id.startsWith('egen-') && this.jobs.up(p)).map((p) => ({ id: p.id, name: p.name || 'Dator', fixed: true })); return { list: [...extra, ...l].map((c) => ({ ...c, share: !this.pcs.d.keep[c.id], power: this.pcs.power(c.id), ...this.jobs.state(c.id), ...(!c.fixed && this.jobs.pcs.get(c.id)?.v !== undefined ? { fresh: this.jobs.pcs.get(c.id).v === this.pcs.bundle().v } : {}) })), group: { on: !!this.pcs.d.group?.on, hub: !this.group, n: this.group ? this.group.online : this.jobs.helpers() } }; });
    on('group', async (d) => { own(); if (this.group) await this.group.set(!!d.on, 'Server'); else { this.pcs.d.group = { on: !!d.on }; this.pcs.save(); } this.jobs.onPcs(); });
    on('share', (d) => { own(); if (d.on) delete this.pcs.d.keep[d.id]; else if (this.pcs.list().some((c) => c.id === d.id) || this.jobs.pcs.has(d.id)) this.pcs.d.keep[d.id] = 1; this.pcs.save(); });
    on('pair', () => { own(); return { code: this.pcs.code() }; });
    on('power', (d) => { own(); const id = String(d.id); if (!this.pcs.list().some((c) => c.id === id) && !this.jobs.pcs.has(id)) throw new Error('Datorn finns inte'); this.pcs.setPower(id, d.level); this.jobs.onPcs(); this.jobs.deal(); });
    on('unpair', (d) => { own(); if (!d.force && Object.values(this.store.d.songs).some((x) => x.pc === d.id)) throw new Error('Låtar ligger på den datorn. Flytta dem först, i Adminpanel, Datorer.'); this.pcs.remove(String(d.id)); this.jobs.drop(String(d.id)); });
    on('dismiss', (d) => { room(); this.jobs.dismiss(d.id); });
    on('top', (d) => ({ top: this.scores.top(String(d.id)) }));
    on('trim', (d) => { const r = host(), v = Number(d.v); if (!r.kind || !Number.isFinite(v)) return; r.trim = Math.max(-0.4, Math.min(0.4, v)); r.sync(); });
    on('keep', (d) => { const r = room(), p = who(r, d.id); if (!mine(r, p.id) && !(p.local && r.host === s.data.player.id)) throw new Error('Var och en väljer själv'); p.rec = !!d.on; if (!p.rec && r.singers?.includes(p.id)) r.take = null; r.sync(); }); // får mikrofonljudet sparas när spelaren sjunger?
    on('mic', (d) => { s.data.player.mic = !!d.on; s.data.player.ext = !!d.ext; s.data.player.late = d.late > 0 && d.late < 0.4 ? +d.late : null; const r = room(); r.sync(); r.tryGo(); });
    on('set', (d) => { const r = host(); if (r.phase !== 'lobby') return; if ('guide' in d) r.guide = [0, 0.25, 0.6].includes(d.guide) ? d.guide : 0; if ('rec' in d) r.rec = !!d.rec; r.sync(); });
    const alike = () => { const x = shelf([...this.lib.list(), ...coming([...this.jobs.jobs.values()])]); return (h) => { const like = names(x.clip(h.title, h.channel).filter((s) => s.id !== `yt-${h.yt}`)); return { ...tell(h), ...(like.length && { like }) }; }; };
    on('search', async (d) => { may(); const q = text(d.q, 120); if (!q) throw new Error('Skriv något att söka efter'); const at = link(text(d.q, 300)); if (at === '') throw new Error('Länken går inte till ett klipp'); if (at) return { hits: [await clip(at)].map(alike()) }; if (!this.jobs.online) throw new Error('Analysdatorn är inte igång'); if (s.data.searching) throw new Error('Vänta på förra sökningen'); s.data.searching = true; try { return { hits: (await this.jobs.add('search', { q }).done).map(alike()) }; } finally { s.data.searching = false; } });
    // Spellistor: en låt görs i ordning först när någon väljer den
    const lists = () => ({ lists: this.lists.view(this.lib.list(), coming([...this.jobs.jobs.values()])) }), space = () => { if (!this.jobs.free) throw new Error('Kön är full. Välj fler när en låt är klar.'); };
    on('lists', () => { room(); this.grow(); return lists(); });
    on('list-add', async (d) => { may(); if (s.data.adding) throw new Error('Vänta på förra spellistan'); s.data.adding = true; try { const open = await this.lists.add(text(d.url, 300), this.jobs.online); this.grow(open); return { ...lists(), open }; } finally { s.data.adding = false; } });
    // Bläddra efter genre, tema, årtionde, språk eller fria ord
    on('browse', () => { room(); return { menu: this.lists.browse.menu() }; });
    on('browse-open', async (d) => { room(); const x = await this.lists.browse.open(String(d.id || ''), text(d.word, 60)), see = this.lists.see(this.lib.list(), coming([...this.jobs.jobs.values()])); return { id: x.k, name: x.name, tracks: x.tracks.map(see) }; });
    on('list-refresh', async (d) => { may(); if (s.data.adding) throw new Error('Vänta på förra spellistan'); s.data.adding = true; try { const id = String(d.id); if (await this.lists.refresh(id, this.jobs.online)) this.grow(id); this.io.emit('lists'); return { ...lists(), open: id }; } finally { s.data.adding = false; } });
    on('list-drop', (d) => { if (!s.data.full) throw new Error('Det kräver att du är inloggad'); this.lists.drop(String(d.id)); return lists(); });
    on('track', async (d) => {
      may(); const t = this.lists.track(String(d.id)); if (!t) throw new Error('Låten finns inte i spellistan'); if (!this.jobs.online) throw new Error('Analysdatorn är inte igång'); space();
      let yt = /^[\w-]{11}$/.test(d.yt || '') ? d.yt : null, alts = []; if (!yt) { if (s.data.searching) throw new Error('Vänta på förra sökningen'); s.data.searching = true; try { const { hits, best } = rank(t, await this.jobs.add('search', { q: query(t) }).done); if (!best) return { hits: hits.filter((h) => h.p > 0).slice(0, 5).map(tell) }; yt = best.yt; if (!version(t.title)) alts = others(hits, best); } finally { s.data.searching = false; } space(); }
      const songId = `yt-${yt}`, was = this.lists.d.map[t.id]; if (d.yt && was && was !== songId && !this.lib.has(was)) this.unqueue((j) => j.data.songId === was); /* ett annat klipp valdes innan det förra var klart */ this.lists.set(t.id, songId); if (this.lib.has(songId)) return { songId }; this.jobs.add('song', { songId, yt, title: `${t.artist.split(',')[0]} - ${t.title}`.slice(0, 100), artist: t.artist.slice(0, 100), name: t.title.slice(0, 100), want: version(t.title), ...(alts.length && { alts, duration: t.duration }), ...(d.yt && { own: true }), list: true, us: t.ready ? t.id : this.lists.ready?.find(t.artist, t.title)?.id }); return { songId, queued: true };
    });
    on('import', (d) => { may(); if (!/^[\w-]{11}$/.test(d.yt || '')) throw new Error('Ogiltig låt'); const songId = `yt-${d.yt}`; if (this.lib.has(songId)) return { songId }; space(); const old = [...this.jobs.jobs.values()].find((j) => j.state === 'failed' && j.data.songId === songId && !j.data.group); this.jobs.add('song', old?.data || { songId, yt: d.yt, title: text(d.title, 100), own: true }); return { songId, queued: true }; });
    // Välj klipp själv: för en låt i spelet (song), som då analyseras på nytt, eller för en som inte gick att göra i ordning (job)
    on('match', (d) => {
      if (!/^[\w-]{11}$/.test(d.yt || '')) throw new Error('Ogiltigt klipp'); const songId = `yt-${d.yt}`, used = () => { if (this.lib.has(songId)) throw new Error(`Klippet används redan av ”${this.lib.get(songId).title}”`); };
      if (d.job) { may(); const j = this.jobs.jobs.get(String(d.job)); if (j?.state !== 'failed' || j.data.group || j.data.upload) throw new Error('Låten väntar inte på ett nytt klipp'); used(); space(); const { upload, bulk, again, studio, alts, was, ...x } = j.data; for (const [k, v] of Object.entries(this.lists.d.map)) if (v === x.songId) this.lists.set(k, songId); this.unqueue((o) => o === j); this.jobs.add('song', { ...x, songId, yt: d.yt, own: true }); return { songId }; }
      full(); const id = String(d.song), s = this.lib.get(id); if (!s || id === 'demo') throw new Error('Låten finns inte'); if (!/^yt-/.test(id)) throw new Error('En uppladdad fil byts inte mot ett klipp på YouTube'); if (!this.jobs.online) throw new Error('Analysdatorn är inte igång'); if (id === songId) throw new Error('Låten använder redan det klippet. Välj Analysera om i stället.'); used();
      if ([...this.jobs.jobs.values()].some((j) => j.state === 'active' && !j.data.group && [j.data.from, j.data.songId, ...(j.data.was || [])].includes(id))) throw new Error('Låten analyseras just nu. Vänta tills den är klar.');
      this.unqueue((j) => j.data.from === id || j.data.songId === songId || j.data.songId === id); space(); this.jobs.add('song', { songId, yt: d.yt, title: s.title, own: true, from: id, keep: !!d.keep, ...(d.keep && known(s) !== NONE && { artist: s.artist, name: s.title }) }); return { songId };
    });
    // Låtar som inte säkert är rätt inspelning: byt till studioversionen
    on('studio', (d) => {
      full(); const ids = (Array.isArray(d.ids) ? d.ids : []).slice(0, 2000).map(String).filter((id) => /^yt-/.test(id) && this.lib.has(id)); if (!this.jobs.online) throw new Error('Analysdatorn är inte igång'); let n = 0; for (const id of ids) { const s = this.lib.get(id); if (known(s) === NONE) continue; this.jobs.add('song', { songId: id, yt: id.slice(3), title: s.title, from: id, keep: true, studio: true, want: '', bulk: true, artist: s.artist, name: s.title.replace(/\s*\(Live\)$/i, '') }); n++; } return { n };
    });
    // Låtkön: alla får lägga till, även medan någon sjunger
    on('pick', (d) => { const r = calm(room()); if (!this.lib.has(String(d.id))) throw new Error('Låten finns inte'); if (r.queue.some((x) => x.id === d.id)) throw new Error('Låten ligger redan i kön'); if (!this.store.can(d.id)) throw new Error('Datorn där låten ligger är avstängd'); if (r.queue.length >= 30) throw new Error('Kön är full'); r.queue.push({ id: d.id, by: s.data.player.id, name: s.data.player.name, singers: [d.who === undefined ? s.data.player.id : who(r, d.who).id] }); r.sync(); });
    on('unpick', (d) => { const r = calm(room()), x = r.queue.find((q) => q.id === d.id); if (!x) return; if (x.by !== s.data.player.id && r.host !== s.data.player.id) throw new Error('Bara värden kan ta bort andras låtar'); if (r.busy(x)) throw new Error('Låten spelas just nu'); r.queue = r.queue.filter((q) => q !== x); r.sync(); });
    on('key', (d) => { // tonarten: sångaren själv, den som lade till låten eller värden
      const r = room(), me = s.data.player.id, q = r.queue.find((x) => x.id === d.id), k = d.key; if (!q) throw new Error('Låten ligger inte i kön'); if (r.busy(q)) throw new Error('Låten spelas just nu'); if (!Number.isInteger(k) || Math.abs(k) > STEPS) throw new Error('Ogiltig tonart');
      if (r.host !== me && q.by !== me && !q.singers.some((i) => mine(r, i))) throw new Error('Bara värden kan ändra andras låtar'); if (k && !this.keys.can(q.id)) throw new Error('Tonarten går inte att byta just nu: datorn där låten ligger är avstängd');
      if (q.key && q.key !== k) this.keys.drop(q.id, q.key); this.keys.bad.delete(`${q.id} t${k}`); if (r.fetching === q.id) r.fetching = null; if (k) q.key = k; else delete q.key; r.sync();
    });
    on('first', (d) => { const r = calm(host()), x = r.queue.find((q) => q.id === d.id); if (!x || r.phase === 'load' || r.phase === 'play') return; r.queue = [x, ...r.queue.filter((q) => q !== x)]; r.sync(); });
    on('start', () => turn().start());
    on('stop', () => host().end(true));
    on('again', () => { const r = turn(); if (r.phase === 'result') { r.phase = 'lobby'; r.contest?.check(); r.sync(); } });
    on('reset', () => { const r = host(); for (const p of r.players) { p.sum = 0; p.songs = 0; } r.sync(); });
    const tv = () => { const r = room(); if (!r.tvs.has(s)) throw new Error('Bara TV:n kan göra det'); return r; };
    on('tvReady', (d) => { const r = tv(); if (d.run !== r.run) return; if (r.lagTv !== s.id) { r.lagTv = s.id; r.lag = r.air = null; } r.tvOk = s; r.tryGo(); });
    on('tvError', (d) => { const r = tv(); if (d.run === r.run && r.phase === 'load') r.abort(`${r.screen()} kunde inte spela låten: ${text(d.error, 120)}`); });
    on('started', (d) => { const r = tv(); if (d.run === r.run && r.tvOk === s) { r.sound = { out: Number(d.out) || 0, tuned: Number.isFinite(d.tuned) ? d.tuned : null }; r.begin(Number(d.t0)); } });
    on('ended', (d) => { const r = tv(); if (d.run === r.run && r.phase === 'play') console.log(`Synk: ${[...(r.match?.p || [])].map(([id, p]) => `${p.cal ? `${Math.round(p.cal.delay * 1000)} ms${p.cal.ok ? (p.cal.voice ? ' (sången)' : p.cal.music ? ' (musiken)' : '') : ' (gissning)'}, skärpa ${Math.round(p.cal.sharp)}` : 'inget ljud'}${r.whole?.has(id) ? `, ${r.intact(id)} % av ljudet kom fram` : ''}`).join(' | ')}. Hörs efter ${Math.round((r.air ?? 0) * 1000)} ms, bilden flyttad ${Math.round((r.trim || 0) * 1000)} ms. Linjen på TV:n: ${Number(d.age) || 0} ms efter, ${Number(d.fps) || 0} bilder/s`); if (d.run === r.run && r.tvOk === s) r.end(false); });
    // Mikrofonljud: löpnummer för första samplet, servertid (ms), 16 kHz mono
    s.on('a', (first, t, buf) => { const p = s.data.player, r = s.data.room; if (!p || !r?.match || !Buffer.isBuffer(buf) || buf.length > 32000 || buf.length % 2 || !Number.isSafeInteger(first) || first < 0 || !Number.isFinite(t)) return; r.audio(p, first, t, buf); });
    s.on('disconnect', () => { const r = s.data.room, p = s.data.player; if (!r) return; r.touched = Date.now(); r.tvs.delete(s); if (p) { p.sock = null; p.mic = false; r.heard(p, false); if (r.phase === 'lobby') setTimeout(() => { if (!p.sock && !r.contest && r.phase === 'lobby' && !(p.via && r.phone(p)?.sock)) { r.drop(p); r.sync(); } }, 60000).unref(); if (r.host === p.id) { const n = r.players.find((x) => x.sock); if (n) r.host = n.id; } } if (r.tvOk === s && r.phase !== 'lobby' && r.phase !== 'result') r.abort(`${r.screen()} tappade kontakten`); r.sync(); });
  }
}

class Room {
  constructor(lobby, code) { Object.assign(this, { lobby, code, key: crypto.randomBytes(12).toString('base64url'), players: [], tvs: new Set(), solo: null, host: null, nextId: 1, phase: 'lobby', queue: [], contest: null, asked: new Set(), guide: 0, rec: true, run: 0, touched: Date.now(), error: null, result: null }); }
  view() { return { code: this.code, key: this.key, phase: this.phase, host: this.host, pick: this.queue[0]?.id || null, fetch: this.fetching && this.fetching === this.queue[0]?.id ? this.lobby.store.pct(this.fetching) ?? 0 : null, queue: this.queue.map((q) => (this.tone(q) ? { ...q, tuned: this.lobby.keys.ready(q.id, q.key) ? 100 : this.lobby.keys.failed(q.id, q.key) || !this.lobby.keys.can(q.id) ? -1 : this.lobby.keys.pct(q.id, q.key) } : { ...q, key: 0 })), keys: this.lobby.keys.on(), left: this.phase === 'play' && this.t0 ? Math.max(0, Math.round((this.t0 - Date.now()) / 1000 + this.song.duration)) : null, next: this.next(), guide: this.guide, rec: this.rec, taping: !!this.take, keeps: this.lobby.keeps(), tv: this.tvs.size, kind: this.kind || null, trim: this.trim ?? null, solo: this.solo, error: this.error, result: this.result, done: this.done || null, contest: this.contest?.view() || null, players: this.players.map((p) => { const { id, name, color, level, sum, songs } = p, m = this.phone(p); return { id, name, color, sing: this.turn().includes(id), mic: !!(m?.sock && m.mic), uses: m?.id ?? null, local: !!p.local, by: p.by ?? null, phone: !!p.sock, level, sum, songs, rec: p.rec !== false, on: !!(p.sock || m?.sock) }; }) }; }
  tone(q) { return (this.lobby.settings.d.keys && q?.key) || 0; } // avstängd i adminpanelen: allt spelas i originalets tonart
  next() { // låten som sjungs härnäst: TV:n laddar den i förväg, så att den startar direkt
    const q = this.queue[['load', 'play'].includes(this.phase) ? 1 : 0], id = q?.id, k = this.tone(q), { lib, store, keys } = this.lobby; if (!id || !lib.has(id) || !(k ? keys.ready(id, k) : store.ready(id))) return null; const s = k ? transpose(lib.get(id), k) : lib.get(id); return { id, v: s.v || 1, files: s.files };
  }
  // Mobilen som är mikrofon åt spelaren: den valda, annars den egna. Utan egen mobil: den som lade till spelaren, sedan värdens.
  phone(p) { const get = (id) => this.players.find((x) => x.id === id && !x.local && x.sock); return get(p.via) || (p.local ? get(p.by) || get(this.host) || null : p); }
  heard(p, on) { for (const [i, m] of this.match?.p || []) if (this.mics.get(i) === p.id) m.online = on; }
  turn() { return ['load', 'play'].includes(this.phase) ? this.singers || [] : this.queue[0]?.singers || []; } // de som sjunger nu eller härnäst
  alone(p) { const old = this.players.find((x) => x.id === this.solo); if (old?.sock) this.tvs.delete(old.sock); this.solo = p ? p.id : null; this.lag = this.air = null; if (p) this.tvs.add(p.sock); }
  screen() { return this.solo === null ? 'TV:n' : 'Telefonen'; }
  busy(q) { return ['load', 'play'].includes(this.phase) && q === this.queue[0]; }
  drop(p) { // spelaren lämnar: låtar utan sångare försvinner ur kön
    if (this.solo === p.id) this.alone(null); this.players = this.players.filter((x) => x !== p); for (const x of this.players) if (x.via === p.id) x.via = null; for (const q of this.queue) q.singers = q.singers.filter((i) => i !== p.id); this.queue = this.queue.filter((q) => q.singers.length); this.contest?.drop(p);
  }
  tidy() { for (const p of [...this.players]) if (!this.phone(p)?.sock && !p.local && p.id !== this.host) this.drop(p); } // under en tävling väntar rummet på den som tappat kontakten
  sync() { this.touched = Date.now(); this.lobby.ahead(this); this.lobby.io.to(this.code).emit('room', this.view()); }
  emit(...a) { this.lobby.io.to(this.code).emit(...a); }
  loadMsg() { return { run: this.run, song: slim(this.song), guide: this.guide, singers: this.singers, lag: this.seen() }; }
  seen() { return Math.max(-0.1, +(this.air ?? 0).toFixed(3)); } // så sent hörs ljudet i rummet, utan mikrofonens egen del
  async start() {
    if (this.phase !== 'lobby') return; const { lib, keys } = this.lobby, pick = this.queue[0]?.id, k = this.tone(this.queue[0]);
    if (!pick || !lib.has(pick)) throw new Error('Välj en låt först'); if (!this.tvs.size) throw new Error('Öppna TV-vyn först');
    const gone = this.queue[0].singers.map((i) => this.players.find((p) => p.id === i)).find((p) => !p || !this.phone(p)?.sock); if (gone !== undefined || !this.queue[0].singers.length) throw new Error(`Mikrofonen för ${gone?.name || 'sångaren'} är inte ansluten`);
    if (k && !keys.ready(pick, k)) throw new Error('Tonarten är inte klar än. Vänta, eller välj Som originalet');
    if (!k && !this.lobby.store.ready(pick)) { // ljudet ligger på en annan dator: hämta det och starta sedan av sig självt
      if (this.fetching === pick) return; this.fetching = pick; this.error = null; const t = setInterval(() => this.sync(), 1000); this.sync();
      this.lobby.store.need(pick, 20).then(() => { const go = this.fetching === pick && this.queue[0]?.id === pick && this.phase === 'lobby'; if (this.fetching === pick) this.fetching = null; if (go) return this.start(); }).catch((e) => { if (this.fetching === pick) this.fetching = null; this.error = e.message; }).finally(() => { clearInterval(t); this.sync(); }); return;
    }
    this.lobby.store.used.set(pick, Date.now()); this.fetching = null; this.singers = [...this.queue[0].singers];
    this.phase = 'load'; this.error = null; this.result = null; this.tvOk = null; this.ref = null; this.t0 = null; const run = ++this.run;
    try { await lib.rhythm(pick); if (run !== this.run || this.phase !== 'load') return; const lv = this.players.filter((p) => this.singers.includes(p.id)).map((p) => p.level); this.base = lib.get(pick); this.song = simplify(transpose(this.lobby.learn.apply(this.base), k), ['easy', 'normal', 'hard'].find((l) => lv.includes(l))); // duett: den lättaste nivån bestämmer melodin
      const [b, v] = await Promise.all(['ref_b.pcm', ...(this.guide ? ['ref_v.pcm'] : [])].map((f) => (k ? keys.pcm(pick, k, f) : lib.pcm(pick, f)))); if (run !== this.run || this.phase !== 'load') return; this.ref = makeRef(b, v, this.guide); } catch (e) { return this.abort('Låten gick inte att läsa'); }
    this.emit('load', this.loadMsg()); this.sync(); this.late = false;
    this.timer = setTimeout(() => { this.late = true; if (!this.tvOk) this.abort(`${this.screen()} blev inte klar. Behövs ett tryck på skärmen för att få spela ljud?`); else this.tryGo(); }, 40000);
  }
  tryGo() {
    if (this.phase !== 'load' || !this.tvOk || this.going === this.run || !this.ref) return;
    const s = this.players.filter((p) => this.singers.includes(p.id)).map((p) => this.phone(p)).filter((p) => p?.sock); if (!this.late && s.some((p) => !p.mic)) return;
    if (!s.some((p) => p.mic)) return this.abort('Ingen mikrofon är igång');
    clearTimeout(this.timer); this.going = this.run; this.tvOk.emit('go', { run: this.run });
    this.timer = setTimeout(() => { if (this.phase === 'load') this.abort(`${this.screen()} startade inte låten`); }, 8000);
  }
  begin(t0) {
    if (this.phase !== 'load' || !Number.isFinite(t0) || Math.abs(t0 - Date.now()) > 15000) return;
    clearTimeout(this.timer); this.t0 = t0; this.phase = 'play'; this.whole = new Map(); this.match = new Match(this.song, this.ref, t0, this.lag ?? null, this.solo !== null, this.lobby.learn.tune); this.mics = new Map(); // sångare -> mobil, låst under låten
    const duet = this.singers.length === 2; this.singers.forEach((i, k) => { const p = this.players.find((x) => x.id === i), m = p && this.phone(p); if (m?.sock && m.mic) { this.match.add(i, p.level, duet ? 'ab'[k] : null, !!m.ext, m.late ?? (m.ext ? EXT : INPUT)); this.mics.set(i, m.id); } });
    if (this.rec && !this.song.shift && this.lobby.keeps() && this.players.every((p) => p.rec !== false || !this.singers.includes(p.id))) this.take = this.newTake(); // säger en av sångarna nej sparas inget: rösterna hörs i varandras mikrofoner
    this.emit('play', { run: this.run, t0 }); this.sync();
    this.tick = setInterval(() => { const now = (Date.now() - t0) / 1000; this.match.step(now); const lag = this.match.lag(); if (lag !== null && lag !== this.lag) { this.lag = lag; this.air = this.match.air(); this.emit('sync', { run: this.run, lag: this.seen() }); } this.emit('live', this.match.live(Math.max(0, now - 1.5 - (this.lag || 0)))); if (now > this.song.duration + 6) this.end(false); }, 50);
  }
  intact(id) { const c = this.whole.get(id); return Math.round((1000 * c.got) / (c.to - c.from)) / 10; }
  audio(p, first, t, buf) {
    for (const [id, phone] of this.mics) if (phone === p.id) this.voice(id, p, first, t, buf);
  }
  voice(id, p, first, t, buf) { // ljudet från mobilen p, för sångaren id
    const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)); this.match.push(id, first, t, pcm);
    const now = this.match.fresh(id); // visas direkt, på TV:n, på mikrofonen och på sångarens egen mobil
    if (now.length) { const m = { [id]: now.slice(-200) }; for (const s of new Set([...this.tvs, p.sock, this.players.find((x) => x.id === id)?.sock])) s?.emit('now', m); }
    const c = (this.whole ||= new Map()).get(id); if (!c) this.whole.set(id, { got: pcm.length, from: first, to: first + pcm.length }); else { c.got += pcm.length; c.to = Math.max(c.to, first + pcm.length); } // hur mycket av rösten som kom fram
    const f = this.take?.mics.get(id); if (f && this.take.size < 80e6) { const h = Buffer.alloc(16); h.writeUInt32LE(first, 0); h.writeDoubleLE(t, 4); h.writeUInt32LE(pcm.length, 12); f.push(h, Buffer.from(buf)); this.take.size += 16 + buf.length; }
  }
  // Mikrofonljudet samlas i minnet under låten och skickas sedan till analysdatorn, som lyssnar igenom det, lär av det och raderar det
  newTake() {
    const P = this.players.filter((p) => this.match.p.has(p.id)), { heard, was, ear, lyrics, ...song } = this.base, who = (n) => crypto.createHash('sha256').update(n.trim().toLowerCase()).digest('hex').slice(0, 12);
    return { size: 0, mics: new Map(P.map((p) => [p.id, []])), info: { song: { ...song, lyrics }, sig: sigOf(this.base), guide: this.guide, t0: this.t0, lag: this.lag ?? null, air: this.air ?? null, trim: this.trim ?? null, own: this.solo !== null, sound: this.sound || null, players: P.map((p) => ({ id: p.id, who: who(p.name), name: p.name, level: p.level, part: this.match.p.get(p.id).part, ext: !!this.phone(p)?.ext, late: this.phone(p)?.late ?? null })) } };
  }
  keep() { // bara om det blev något att lära av
    const t = this.take; this.take = null; if (!t || !this.lobby.keeps() || (Date.now() - this.t0) / 1000 < 30) return; const bufs = { 'take.json': Buffer.from(JSON.stringify(t.info)) }; for (const [id, l] of t.mics) if (l.length) bufs[`${id}.mic`] = Buffer.concat(l); if (Object.keys(bufs).length < 2) return;
    this.lobby.store.take(`${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${this.code}`, bufs).catch((e) => console.log(`Inspelningen sparades inte: ${e.message}`));
  }
  halt() { clearTimeout(this.timer); clearInterval(this.tick); this.take = null; this.base = null; this.match = null; this.ref = null; this.t0 = null; }
  abort(msg) { if (!['load', 'play'].includes(this.phase)) return; this.halt(); this.run++; this.phase = 'lobby'; this.error = msg; this.emit('halt'); this.sync(); }
  end(early) {
    if (this.phase === 'play') this.short = (Date.now() - this.t0) / 1000 < this.song.duration * 0.9;
    if (this.phase === 'load') return this.abort(null); if (this.phase !== 'play' || this.ending) return;
    if (early) this.emit('halt'); this.ending = true;
    setTimeout(() => { // sista ljudet får hinna fram
      this.ending = false; if (this.phase !== 'play') return; this.match.step(0, true); const whole = !early && !this.short, upto = whole ? Infinity : undefined; this.emit('live', this.match.live(upto)); // avbrutna låtar räknas inte till ställningen eller topplistan
      this.result = this.players.filter((p) => this.match.p.has(p.id)).map((p) => { const m = this.match.p.get(p.id); return { id: p.id, name: p.name, color: p.color, level: p.level, ...m.scorer.score(upto), ...m.scorer.count, cal: !!m.cal?.ok, heard: m.due > 300 ? Math.round((100 * m.heard) / m.due) : null, delay: m.cal ? Math.round(m.cal.delay * 1000) : null, blocked: Math.round((100 * m.blocked) / Math.max(1, m.frames.length)) }; }).sort((a, b) => this.singers.indexOf(a.id) - this.singers.indexOf(b.id));
      const duo = this.result.length === 2 ? { id: 'duo', name: this.result.map((x) => x.name).join(' & '), total: Math.round((this.result[0].total + this.result[1].total) * 5) / 10, level: ['easy', 'normal', 'hard'].find((l) => this.result.some((x) => x.level === l)) } : null;
      for (const x of this.result) x.pts = points(x.total, x.level); if (duo) duo.pts = Math.round((this.result[0].pts + this.result[1].pts) / 2);
      if (whole) { const rank = this.lobby.scores.add(this.song.id, duo ? [duo] : this.result); for (const x of this.result) { x.rank = rank[duo ? 'duo' : x.id]; if (this.contest) { this.contest.score(x.id, x.total, x.level, this.song); continue; } const p = this.players.find((q) => q.id === x.id); p.sum += x.pts; p.songs++; } }
      this.done = { id: this.song.id, title: this.song.title, artist: this.song.artist, whole, lag: this.lag ?? null, duo: duo && { name: duo.name, total: duo.total, pts: duo.pts }, top: this.lobby.scores.top(this.song.id) }; if (!this.contest) this.queue = this.queue.filter((q) => q.id !== this.song.id); else if (whole) this.contest.next(); // en avbruten tävlingslåt sjungs om
      this.keep(); this.halt(); this.phase = 'result'; this.sync();
    }, 1200 + (this.lag || 0) * 1000);
  }
}
