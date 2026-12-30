// Låtbiblioteket på disk: data/songs/<id>/song.json med ljudfiler bredvid.
import fs from 'fs';
import path from 'path';
import { VERSION, rhythm } from './rhythm.js';
import { version } from './versions.js';
import { chordTones, keyOf } from '../public/js/chords.js';
import { middle } from '../public/js/viloton.js';

export const ID = /^[a-z0-9_-]{1,40}$/i;
export const FILES = new Set(['song.json', 'backing.wav', 'vocals.wav', 'backing.ogg', 'vocals.ogg', 'ref_b.pcm', 'ref_v.pcm']);

const str = (x, n) => String(x ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n), OWN = ['title', 'artist', 'genre', 'named', 'ok'], own = (s) => Object.fromEntries(OWN.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));

export class Library {
  constructor(dir) { this.dir = dir; this.rows = new Map(); fs.mkdirSync(dir, { recursive: true }); }
  path(id, file) { if (!ID.test(id) || !FILES.has(file)) throw new Error('Ogiltigt filnamn'); return path.join(this.dir, id, file); }
  has(id) { return ID.test(id) && fs.existsSync(this.path(id, 'song.json')); }
  raw(id) { return this.has(id) ? JSON.parse(fs.readFileSync(this.path(id, 'song.json'), 'utf8')) : null; }
  get(id) { const s = this.raw(id); return s && { ...s, ...this.names?.(id, s) }; } // names: rätt stavning från katalogen
  edited(id) { return fs.existsSync(path.join(this.dir, id, 'original.json')); }
  ids() { return fs.readdirSync(this.dir).filter((d) => this.has(d)); }
  list() {
    return this.ids().map((d) => { // läser bara om filer som har ändrats
      const { mtimeMs, size } = fs.statSync(this.path(d, 'song.json')), old = this.rows.get(d), v = `${mtimeMs}:${size}`; if (old?.v === v) return { ...old.row };
      const { id, title, artist, duration, key, bpm, image, lyrics, lang, notes, genre, tag, named, rec, sure, ok, want } = this.raw(d), row = { id, lang, title, artist, duration, key: key.name, bpm, image, text: !!lyrics?.length, mid: middle(notes), genre, tag, named, ...(rec && { rec }), ...(sure !== undefined && { sure }), ...(ok && { ok }), want: want ?? version(title) }; this.rows.set(d, { v, row }); return { ...row }; }).map((r) => ({ ...r, ...this.names?.(r.id, r) })).map((r) => (this.mark ? this.mark(r) : r))
      .sort((a, b) => (a.id === 'demo') - (b.id === 'demo') || a.title.localeCompare(b.title, 'sv'));
  }
  remove(id) { if (!this.has(id) || id === 'demo') throw new Error('Låten går inte att ta bort'); fs.rmSync(path.join(this.dir, id), { recursive: true, force: true }); }
  // Sparar ändringar från redigeraren. Allt kontrolleras, och originalet sparas första gången.
  edit(id, b) {
    const s = this.get(id); if (!s) throw new Error('Låten finns inte'); const out = this.check(s, b); if (out.title !== s.title || out.artist !== (s.artist || '')) out.named = true; const file = this.path(id, 'song.json'), orig = path.join(this.dir, id, 'original.json'); if (!fs.existsSync(orig)) fs.copyFileSync(file, orig);
    fs.writeFileSync(`${file}.part`, JSON.stringify(out)); fs.renameSync(`${file}.part`, file); return out;
  }
  // Titel, artist och genre går att ändra för sig. Tonerna och v rörs inte, så ljudet behöver inte hämtas om. Tom genre betyder automatisk.
  about(id, b) {
    const s = this.get(id); if (!s) throw new Error('Låten finns inte'); const title = str(b.title ?? s.title, 100), artist = str(b.artist ?? s.artist, 100), genre = str(b.genre ?? s.genre, 40); if (!title) throw new Error('Låten måste ha en titel');
    this.put(id, { ...this.raw(id), title, artist, genre: genre || undefined, named: s.named || title !== s.title || artist !== (s.artist || '') || undefined });
  }
  put(id, s) { const f = this.path(id, 'song.json'); fs.writeFileSync(`${f}.part`, JSON.stringify(s)); fs.renameSync(`${f}.part`, f); }
  // En låt som analyseras om behåller namn och genre som någon har valt. file: den nya, innan den tar den gamlas plats
  carry(id, file) { const s = this.raw(id); if (!s?.named && !s?.genre && !s?.ok) return; const { title, artist, ...rest } = own(s); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...rest, ...(s.named && { title, artist }) })); }
  check(s, b) {
    const bad = (m) => { throw new Error(m); }, num = (x, a, z) => (Number.isFinite(x) && x >= a && x <= z ? Math.round(x * 1000) / 1000 : bad('Ogiltigt värde')), D = s.duration + 1;
    const arr = (x, n) => (Array.isArray(x) && x.length <= n ? x : bad('Ogiltig lista')), byT = (a, c) => a.t - c.t;
    const notes = arr(b.notes, 5000).map((n) => ({ t: num(n.t, 0, D), d: num(n.d, 0.03, 60), m: Math.round(num(n.m, 24, 100)), ...(n.g ? { g: 1 } : n.e ? { e: 1 } : n.u ? { u: 1 } : {}) })).sort(byT);
    for (let i = 1; i < notes.length; i++) if (notes[i - 1].t + notes[i - 1].d > notes[i].t) notes[i - 1].d = Math.max(0.03, Math.round((notes[i].t - notes[i - 1].t) * 1000) / 1000); // inga överlapp
    if (!notes.length) bad('Låten måste ha minst en ton');
    const chords = arr(b.chords, 3000).map((c) => ({ t: num(c.t, 0, D), d: num(c.d, 0, D), name: str(c.name, 8), pcs: chordTones(str(c.name, 8)) || bad(`Känner inte till ackordet ${str(c.name, 8)}`) })).sort(byT);
    const lyrics = arr(b.lyrics, 1000).map((l) => { const words = arr(l.words, 60).map((w) => ({ t: num(w.t, 0, D), d: num(w.d, 0, 60), w: str(w.w, 40) })).filter((w) => w.w); return { t: num(l.t, 0, D), d: num(l.d, 0, 120), ...(['a', 'b', 'ab'].includes(l.p) ? { p: l.p } : {}), ...(l.b ? { b: 1 } : {}), words }; }).filter((l) => l.words.length).sort(byT);
    const root = Math.round(num(b.key?.root, 0, 11));
    const { was, ...keep } = s; return { ...keep, title: str(b.title, 100) || s.title, artist: str(b.artist, 100), ...(b.genre !== undefined && { genre: str(b.genre, 40) || undefined }), key: keyOf(root, !!b.key.minor), notes, chords, lyrics, v: Date.now() };
  }
  // Tar emot en låt från gruppen. Den kommer från någon annans dator, så allt kontrolleras och skrivs om innan det sparas.
  adopt(id, dir, yt) {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'song.json'), 'utf8')), n = (x, a, z) => (Number.isFinite(x) && x >= a && x <= z), list = (x, max) => (Array.isArray(x) && x.length <= max ? x : []), bad = () => { throw new Error('Låten från gruppen var trasig'); };
    if (!n(s.duration, 5, 700) || !n(s.tuning, -1, 1) || !n(s.bpm, 20, 400)) bad(); const D = Math.round(s.duration * 16000);
    for (const f of ['backing.ogg', 'vocals.ogg']) { const h = fs.openSync(path.join(dir, f)), b = Buffer.alloc(4); fs.readSync(h, b, 0, 4, 0); fs.closeSync(h); if (b.toString('latin1') !== 'OggS') bad(); } for (const f of ['ref_b.pcm', 'ref_v.pcm']) if (Math.abs(fs.statSync(path.join(dir, f)).size / 2 - D) > 32000) bad();
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], [root, mode] = String(s.key?.name).split(' '), midi = list(s.contour?.midi, 40000).map((v) => (n(v, 10, 120) ? v : null)); if (!names.includes(root)) bad();
    const base = { id, title: str(s.title, 100) || 'Låt', artist: str(s.artist, 100), image: `https://i.ytimg.com/vi/${yt}/mqdefault.jpg`, v: Date.now(), textSource: s.textSource === 'lrclib' ? 'lrclib' : 'whisper', heard: list(s.heard, 5000).filter((w) => Array.isArray(w) && n(w[0], 0, 700) && n(w[1], 0, 60)).map((w) => [w[0], w[1], str(w[2], 40)]), lang: /^[a-z]{2}$/.test(s.lang) ? s.lang : null, duration: s.duration, bpm: s.bpm, tuning: s.tuning, key: keyOf(names.indexOf(root), mode === 'moll'), beats: list(s.beats, 5000).filter((b) => n(b, 0, 700)), notes: [], chords: [], lyrics: [], contour: { hop: 0.02, midi }, ...(s.lead && Array.isArray(s.ear?.midi) && { lead: 1, ear: { hop: 0.02, midi: list(s.ear.midi, 40000).map((v) => (n(v, 10, 120) ? v : null)) } }), files: { backing: 'backing.ogg', vocals: 'vocals.ogg' } };
    const out = this.check(base, { title: base.title, artist: base.artist, key: { root: names.indexOf(root), minor: mode === 'moll' }, notes: s.notes, chords: s.chords, lyrics: s.lyrics }), to = path.join(this.dir, id); fs.mkdirSync(to, { recursive: true });
    for (const f of ['backing.ogg', 'vocals.ogg', 'ref_b.pcm', 'ref_v.pcm']) fs.copyFileSync(path.join(dir, f), path.join(to, f)); fs.writeFileSync(path.join(to, 'song.json'), JSON.stringify(out));
  }
  // Growl och rap får taktrader i stället för toner. Görs en gång per låt, när ljudet finns här. Det som ändrats i redigeraren rörs inte.
  async rhythm(id) {
    const s = this.raw(id); if (!s || s.rhythm === VERSION || (this.edited(id) && (s.rhythm || this.touched(id, s))) || !fs.existsSync(this.path(id, 'ref_v.pcm'))) return false;
    const { was, ...o } = s, x = await rhythm({ ...o, notes: was || s.notes.filter((n) => !n.g) }, await this.pcm(id, 'ref_v.pcm')), now = this.raw(id); if (!now || now.v !== s.v || this.touched(id, now)) return false; this.auto(id, { ...x, ...own(now) }); return true;
  }
  // Låtar från innan huvudsångaren kunde skiljas från kören får nya toner av datorn där ljudet ligger. Toner som ändrats i redigeraren rörs inte.
  // Sparar toner som räknats fram. Är bara texten ändrad i redigeraren följer originalet med, så att det går att se vad någon rättat själv.
  auto(id, s) {
    const put = (f, x) => { fs.writeFileSync(`${f}.part`, JSON.stringify(x)); fs.renameSync(`${f}.part`, f); }, o = path.join(this.dir, id, 'original.json');
    if (this.edited(id)) { const { was, rhythm: _, ...old } = JSON.parse(fs.readFileSync(o, 'utf8')); put(o, { ...old, notes: s.notes, contour: s.contour, ...(s.rhythm && { rhythm: s.rhythm }), ...(s.was && { was: s.was }), ...(s.lead && { lead: 1 }) }); } put(this.path(id, 'song.json'), s);
  }
  touched(id, s) { if (!this.edited(id)) return false; if (s.notes.some((n) => n.e)) return true; const o = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'original.json'), 'utf8')).notes; return o.length !== s.notes.length || o.some((n, i) => n.m !== s.notes[i].m || Math.abs(n.t - s.notes[i].t) > 0.002); }
  old() {
    this.skip ||= new Set(); for (const id of this.ids()) { if (this.skip.has(id) || id === 'demo') continue; const s = this.raw(id); if (!s || s.lead || !s.contour || !s.key?.pcs || this.touched(id, s)) { this.skip.add(id); continue; } return { id, v: s.v, title: s.title, tuning: s.tuning || 0, pcs: s.key.pcs, heard: s.heard || [], lyrics: s.lyrics || [] }; }
    // Därefter takten i låtar från innan den kunde följa med när tempot ändras. Tonerna rörs inte, så det gäller även låtar som ändrats i redigeraren.
    for (const id of this.ids()) { if (this.skip.has(`takt ${id}`) || id === 'demo') continue; const s = this.raw(id); if (!s || s.pace || !(s.beats?.length > 15)) { this.skip.add(`takt ${id}`); continue; } return { kind: 'pace', id, v: s.v, title: s.title, beats: s.beats }; } return null;
  }
  pace(id, b) {
    this.skip ||= new Set(); const s = this.raw(id); if (!s || b.v !== s.v) return false; this.skip.add(`takt ${id}`); if (b.error) return false; const l = b.beats, fresh = l !== undefined; if (fresh && !(Array.isArray(l) && l.length > 15 && l.length < 4000 && Number.isFinite(b.bpm) && b.bpm >= 20 && b.bpm <= 400 && l.every((x, i) => Number.isFinite(x) && x >= 0 && x <= s.duration + 1 && (!i || x > l[i - 1])))) return false;
    for (const f of ['song.json', 'original.json']) { const p = path.join(this.dir, id, f); if (!fs.existsSync(p)) continue; const x = JSON.parse(fs.readFileSync(p, 'utf8')); fs.writeFileSync(`${p}.part`, JSON.stringify({ ...x, ...(fresh && { beats: l, bpm: b.bpm }), pace: 1 })); fs.renameSync(`${p}.part`, p); } return fresh;
  }
  retune(id, b) {
    this.skip ||= new Set(); const s = this.raw(id); if (!s || b.v !== s.v) return false; this.skip.add(id); if (b.error || this.touched(id, s)) return false; const n = (x, a, z) => Number.isFinite(x) && x >= a && x <= z, r = (x) => Math.round(x * 1000) / 1000, D = s.duration + 1, sum = (l) => l.reduce((a, x) => a + x.d, 0);
    if (!Array.isArray(b.notes) || b.notes.length > 5000 || !Array.isArray(b.contour?.midi) || b.contour.midi.length > 40000 || !b.notes.every((x) => n(x.t, 0, D) && n(x.d, 0.01, 60) && n(x.m, 20, 110))) return false;
    const notes = b.notes.map((x) => ({ t: r(x.t), d: r(x.d), m: Math.round(x.m), ...(x.u ? { u: 1 } : {}) })).sort((x, y) => x.t - y.t); if (sum(notes) < 0.5 * sum((s.was || s.notes).filter((x) => !x.g))) return false; // hittades nästan ingen sång gäller det gamla
    const { was, rhythm: _, ...keep } = s; this.auto(id, { ...keep, ear: s.ear || s.contour, notes, contour: { hop: 0.02, midi: b.contour.midi.map((v) => (n(v, 10, 120) ? v : null)) }, lead: 1, v: Date.now() }); return true;
  }
  async pcm(id, file) { const b = await fs.promises.readFile(this.path(id, file)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); }
}
