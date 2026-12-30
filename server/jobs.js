// Jobbkön till analysdatorerna. De frågar efter jobb (long poll), så inga portar behöver öppnas hemma.
// Varje låt går till den dator som väntas bli klar först: snabb och ledig vinner, men en upptagen snabb dator kan slå en ledig långsam.
import crypto from 'crypto';
import fs from 'fs';

const SLOW = { full: 1, half: 1.7, low: 3, off: 3 }; // så mycket längre tid tar en låt när datorn är begränsad
const rank = (j) => (j.data.group ? 2 : j.data.bulk ? 1 : 0);
export const ROOM = 50; // så många valda låtar får vänta samtidigt. Mappimporten räknas inte.
// YouTube säger ibland nej en stund. Då väntar låten och försöker igen, i stället för att tjata eller ge upp.
const NO = /not a bot|HTTP Error 429|Too Many Requests/i, PAUSE = [5, 20, 60, 180]; // minuter
const AGE = /confirm your age|age.restricted/i; // samma svar på alla datorer
const plain = (m) => (NO.test(m) ? 'YouTube lämnar inte ut låten just nu. Försök igen senare eller välj en annan video.' : AGE.test(m) ? 'Videon har åldersgräns på YouTube. Välj en annan video av låten.' : /video unavailable|private video|video is not available|been removed|not made this video available/i.test(m) ? 'Videon går inte att hämta från YouTube. Välj en annan video av låten.' : String(m));
export class Jobs {
  constructor(speeds, file) { this.file = file; this.jobs = new Map(); this.pcs = new Map(); this.speeds = speeds || { get: () => null, set: () => {} }; this.onChange = () => {}; this.onDone = () => {}; this.onPcs = () => {}; setInterval(() => this.sweep(), 1000).unref(); }
  // Kön sparas på disk, så att den överlever att servern startar om. En dator som är mitt i en låt fortsätter med samma jobb.
  restore(ok) {
    let l = []; try { l = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.log(`Kön gick inte att läsa: ${e.message}`); }
    for (const x of l) if (ok(x.data)) { const j = { ...x, at: x.state === 'failed' ? x.at : Date.now(), moved: Date.now(), tried: new Set(x.tried) }; j.done = new Promise((y, n) => { j.ok = y; j.no = n; }); j.done.catch(() => {}); if (j.state === 'failed' && NO.test(j.step)) this.pause(j); if (j.state === 'failed') j.no(new Error(j.step)); this.jobs.set(j.id, j); }
  }
  pause(j) { const n = j.noes || 0; if (n >= PAUSE.length) return false; Object.assign(j, { state: 'queued', by: null, pc: null, pct: 0, noes: n + 1, until: Date.now() + PAUSE[n] * 60000, step: 'YouTube sa nej just nu. Försöker igen av sig själv.', at: Date.now() }); return true; }
  changed(j) {
    if (this.file) { const l = [...this.jobs.values()].filter((x) => x.kind === 'song' && !x.data.group && x.state !== 'done'), v = l.map((x) => `${x.id}${x.state}${x.by}${x.data.songId}`).join(); if (v !== this.saved) try { fs.writeFileSync(`${this.file}.part`, JSON.stringify(l.map(({ id, kind, data, state, step, pct, at, start, by, pc, tried, lost, hung, noes, until }) => ({ id, kind, data, state, step, pct, at, start, by, pc, lost, hung, noes, until, tried: [...tried] })))); fs.renameSync(`${this.file}.part`, this.file); this.saved = v; } catch (e) { console.log(`Kön gick inte att spara: ${e.message}`); } }
    this.onChange(j);
  }
  get online() { return [...this.pcs.values()].some((p) => this.up(p)); }
  up(p) { return p.wait.search || p.wait.song || Date.now() - p.seen < (this.active(p) ? 90000 : 12000); }
  active(p) { return [...this.jobs.values()].find((j) => j.kind === 'song' && j.state === 'active' && j.by === p.id); }
  // Datorn berättar om sig själv vid varje fråga
  hello(id, i = {}) {
    let p = this.pcs.get(id); const fresh = !p || !this.up(p); if (!p) this.pcs.set(id, (p = { id, wait: {} })); const n = (x, a, z, d) => (Number.isFinite(x) ? Math.max(a, Math.min(z, x)) : d);
    if ('name' in i) Object.assign(p, { name: String(i.name).slice(0, 40), gpu: String(i.gpu || '').slice(0, 60), away: !!i.away, bench: n(i.speed, 0.02, 100, 2), load: n(i.load, 0, 1, 0), cramped: !!i.cramped, v: String(i.v || '').slice(0, 40) }); p.seen = Date.now(); p.asked ??= p.seen; if (fresh && p.name && !p.away) console.log(`${p.name} är igång: ${p.gpu || 'inget Nvidia-kort'}, prov ${p.bench}, räknas som ${this.speed(p)}`); if (fresh) this.onPcs(); return p;
  }
  // En dator kan höra av sig fast analysen har hängt sig. Då frågar den aldrig efter nästa låt och ska inte få någon.
  ready(p) { return !!p.wait.song || !!this.active(p) || Date.now() - p.asked < 60000; }
  hangs(p) { return !p.wait.song && !this.active(p) && Date.now() - p.asked > 600000; }
  // Så länge får ett steg ta: tre gånger hela låtens väntade tid, minst 20 minuter
  limit(j) { const p = this.pcs.get(j.by); return Math.max(1200, 3 * this.need({ id: j.by, ...p, load: 0, cramped: false }, j)) * 1000; }
  power(p) { return this.speeds.power?.(p.id) || 'full'; }
  speed(p) { return (this.speeds.get(p.id) || p.bench || 2) * SLOW[this.power(p)]; } // sekunder per sekund musik
  need(p, j) { return (20 + (j.data.duration || 240) * this.speed(p)) * (p.cramped ? 4 : 1) / (1 - 0.75 * (p.load || 0)); }
  left(p) { const j = this.active(p); if (!j) return 0; const all = this.need({ ...p, load: 0, cramped: false }, j), gone = (Date.now() - j.start) / 1000; return Math.max(all - gone, all * 0.1); }
  // Egna låtar görs av egna datorer. Gruppens datorer tar dem bara när ingen egen är igång, och aldrig uppladdade filer.
  can(p, j) { if (p.away && (j.data.upload || p.id === `grupp-${j.data.group}` || (p.id === 'gruppen' && j.data.group))) return false; if (j.data.group) return p.away || this.speeds.share?.(p.id); return !p.away || ![...this.pcs.values()].some((x) => !x.away && x.name !== undefined && this.up(x)); }
  helpers(but) { return [...this.pcs.values()].filter((p) => p.id !== but && p.id !== 'gruppen' && this.up(p) && (p.away || this.speeds.share?.(p.id))).length; }
  spare() { if ([...this.jobs.values()].some((j) => j.kind === 'song' && j.state === 'queued' && !(j.until > Date.now()))) return null; return [...this.pcs.values()].filter((p) => !p.away && p.wait.song && this.power(p) !== 'off' && this.speeds.share?.(p.id) && !(p.load > 0.5) && !p.cramped).sort((a, b) => this.speed(a) - this.speed(b))[0] || null; }
  cancel(id) { const j = this.jobs.get(id); if (!j) return; if (['queued', 'active'].includes(j.state)) { j.state = 'failed'; j.no(new Error('Avbruten')); } this.jobs.delete(id); this.changed(j); }
  // Planerar kön: varje låt till den som blir klar först. Ger ut dem vars dator väntar just nu.
  plan() {
    const on = [...this.pcs.values()].filter((p) => p.name !== undefined && this.up(p) && this.ready(p) && this.power(p) !== 'off'), at = new Map(on.map((p) => [p.id, this.left(p)])), out = new Map();
    for (const j of [...this.jobs.values()].sort((a, b) => rank(a) - rank(b))) { // önskade låtar först, sedan mappimporten och sist gruppens
      if (j.kind !== 'song' || j.state !== 'queued' || j.until > Date.now()) continue; const ok = on.filter((p) => this.can(p, j)); let l = ok.filter((p) => !j.tried.has(p.id)); if (!l.length) l = ok; if (!l.length) continue;
      const best = l.reduce((a, b) => (at.get(b.id) + this.need(b, j) < at.get(a.id) + this.need(a, j) ? b : a)); if (!at.get(best.id) && !out.has(best.id)) out.set(best.id, j); at.set(best.id, at.get(best.id) + this.need(best, j)); j.plan = best.id;
    }
    return out;
  }
  deal() {
    for (const [id, j] of this.plan()) { const p = this.pcs.get(id); if (p.wait.song) p.wait.song(this.take(j, p)); }
    // Spellistor läses bara av datorer som har hunnit få det senaste programmet
    for (const j of this.jobs.values()) if (j.kind === 'search' && j.state === 'queued') { const l = [...this.pcs.values()].filter((p) => p.wait.search && this.can(p, j) && (!j.data.list || p.id.startsWith('egen-') || !this.latest || p.v === this.latest())).sort((a, b) => !!this.active(a) - !!this.active(b) || (a.load || 0) - (b.load || 0)); if (l.length) l[0].wait.search(this.take(j, l[0])); }
  }
  add(kind, data) {
    const same = kind === 'song' && [...this.jobs.values()].find((j) => j.data.songId === data.songId && ['queued', 'active'].includes(j.state)); if (same) return same;
    if (kind === 'song') for (const j of this.jobs.values()) if (j.state === 'failed' && j.data.songId === data.songId) this.jobs.delete(j.id); // ett nytt försök ersätter felet
    const j = { id: crypto.randomUUID(), kind, data, state: 'queued', step: 'Väntar på en ledig dator', pct: 0, at: Date.now(), tried: new Set() };
    j.done = new Promise((ok, no) => { j.ok = ok; j.no = no; }); j.done.catch(() => {});
    this.jobs.set(j.id, j); this.deal(); this.changed(j); return j;
  }
  take(j, p) { j.state = 'active'; j.at = j.start = j.moved = Date.now(); j.by = p.id; j.power = this.power(p); j.pc = p.name; j.step = 'Startar'; j.free = j.slow = j.since = j.left = undefined; this.changed(j); this.onPcs(); return { id: j.id, kind: j.kind, ...j.data }; }
  // Ger nästa jobb till datorn, eller null efter ms millisekunder
  next(kind, p, ms, gone) {
    p.wait[kind]?.(null); if (kind === 'song') p.asked = Date.now();
    return new Promise((ok) => {
      const fn = (x) => { clearTimeout(t); if (p.wait[kind] === fn) p.wait[kind] = null; p.seen = Date.now(); if (kind === 'song') p.asked = p.seen; ok(x); }, t = setTimeout(() => fn(null), ms);
      p.wait[kind] = fn; gone(() => fn(null)); this.deal();
    });
  }
  owns(id, by) { const j = this.jobs.get(id); return !!j && j.state === 'active' && j.by === by; }
  dismiss(id) { const j = this.jobs.get(id); if (j?.state === 'failed') { this.jobs.delete(id); this.changed(j); } }
  progress(id, by, step, pct, free, left) {
    if (!this.owns(id, by)) return false; const j = this.jobs.get(id); j.at = Date.now(); j.left = Number.isFinite(left) ? Math.max(0, Math.min(86400, Math.round(left))) : undefined; // ungefär så många sekunder kvar if (Number.isFinite(free) && free >= 0) j.free = Math.min(j.free ?? Infinity, Math.round(free));
    if (step) { const s = Math.round((j.at - (j.since || j.start)) / 1000); if (j.step !== String(step).slice(0, 120)) { if (!(j.slow?.[1] >= s)) j.slow = [j.step, s]; j.since = j.at; } if (j.step !== String(step).slice(0, 120) || j.pct !== (Number(pct) || 0)) j.moved = j.at; j.step = String(step).slice(0, 120); j.pct = Number(pct) || 0; this.changed(j); } return true;
  }
  finish(id, by, result, secs) {
    if (!this.owns(id, by)) return; const j = this.jobs.get(id); if (this.pcs.has(by)) this.pcs.get(by).asked = Date.now(); j.state = 'done'; j.pct = 100; j.step = 'Klar'; j.at = Date.now();
    if (j.kind === 'song' && secs > 30) { const p = this.pcs.get(by), v = Math.max(0.05, ((Date.now() - j.start) / 1000 - 20) / secs / SLOW[j.power || 'full']), o = this.speeds.get(by), from = o || p?.bench; if (p && !(p.load > 0.5) && (j.power || 'full') === this.power(p)) this.speeds.set(by, !from ? v : v < from ? (from + v) / 2 : from * 0.9 + Math.min(v, from * 2) * 0.1); console.log(`${p?.name || by}: ${j.data.title} tog ${Math.round((Date.now() - j.start) / 1000)} s${j.slow ? `, längst ${j.slow[1]} s på "${j.slow[0]}"` : ''}${j.free >= 0 ? `, minst ${j.free} MB ledigt på grafikkortet` : ''}`); } // Lär sig hur snabb datorn är på riktigt. Går det långsamt används den oftast till annat just då, och det ska knappt märkas: en dator som räknas som långsam får inga låtar och kan aldrig visa att det var fel.
    if (j.kind === 'song' && !j.data.group) try { this.onDone(j); } catch (e) { console.log(`Efterarbete: ${j.data.title}: ${e.message}`); }
    j.ok(result); this.changed(j); this.onPcs(); this.deal();
  }
  // Misslyckas en dator får en annan försöka, om det finns någon
  fail(id, by, msg) {
    const j = this.jobs.get(id); if (!j || !['queued', 'active'].includes(j.state) || (by && !this.owns(id, by))) return;
    if (j.kind === 'song' && !j.data.group && NO.test(msg)) { console.log(`YouTube sa nej: ${j.data.title}`); if (this.pcs.has(by)) this.pcs.get(by).asked = Date.now(); if (this.pause(j)) { this.changed(j); this.onPcs(); return this.deal(); } }
    if (j.by) j.tried.add(j.by);
    if (j.kind === 'song' && j.by && !NO.test(msg) && !AGE.test(msg) && j.tried.size < 3 && [...this.pcs.values()].some((p) => p.name !== undefined && this.up(p) && this.can(p, j) && !j.tried.has(p.id))) { Object.assign(j, { state: 'queued', by: null, pc: null, pct: 0, step: 'Försöker på en annan dator', at: Date.now() }); this.changed(j); this.onPcs(); return this.deal(); }
    if (by && this.pcs.has(by)) this.pcs.get(by).asked = Date.now();
    if (j.kind === 'song' && !j.data.group && j.by && !(j.hung > 1) && (!by || /tappade kontakten/.test(msg)) && (j.lost = (j.lost || 0) + 1) < 5) { Object.assign(j, { state: 'queued', by: null, pc: null, pct: 0, step: 'Väntar på en ledig dator', at: Date.now() }); this.changed(j); this.onPcs(); return this.deal(); } // datorn stängdes av eller somnade: försök igen när någon dator är tillbaka
    j.state = 'failed'; j.step = plain(msg).slice(0, 300); j.at = Date.now(); j.no(new Error(j.step)); this.changed(j); this.onPcs();
  }
  sweep() {
    const now = Date.now(), was = this.was, on = [...this.pcs.values()].filter((p) => this.up(p)).map((p) => p.id).join(); this.was = on; if (was !== undefined && was !== on) this.onPcs();
    for (const j of this.jobs.values()) {
      if (j.kind === 'song' && j.state === 'active' && j.by !== 'gruppen' && (now - j.moved > this.limit(j) || now - j.start > 2 * this.limit(j))) { j.hung = (j.hung || 0) + 1; console.log(`Fastnade: ${j.data.title} på ${j.pc}, ${j.step}${j.free >= 0 ? `, minst ${j.free} MB ledigt på grafikkortet` : ''}`); this.fail(j.id, null, `Analysen fastnade på "${j.step}"`); continue; }
      if (j.state === 'active' && now - j.at > 90000) this.fail(j.id, null, 'Analysdatorn slutade svara');
      if (j.kind === 'search' && j.state === 'queued' && now - j.at > (j.data.list ? 900000 : 25000)) this.fail(j.id, null, 'Ingen analysdator är igång');
      if (['done', 'failed'].includes(j.state) && now - j.at > (j.state === 'failed' && j.kind === 'song' ? 7 * 86400000 : 600000)) this.jobs.delete(j.id); // fel ligger kvar så att man hinner se dem
    }
    this.deal();
  }
  drop(id) { const p = this.pcs.get(id); if (!p) return; const j = this.active(p); p.wait.song?.(null); p.wait.search?.(null); this.pcs.delete(id); if (j) this.fail(j.id, null, 'Datorn kopplades bort'); this.onPcs(); }
  count(bulk) { return [...this.jobs.values()].filter((j) => j.kind === 'song' && !j.data.group && !!j.data.bulk === bulk && ['queued', 'active'].includes(j.state)).length; }
  get free() { return Math.max(0, ROOM - this.count(false)); }
  // Till skärmarna: det som pågår, felen, alla låtar någon valt och början av mappimporten
  brief() { const l = this.songs(), all = l.filter((j) => j.state === 'queued'), own = all.filter((j) => !j.bulk), q = [...own, ...all.filter((j) => j.bulk)], f = l.filter((j) => j.state === 'failed'); return { list: [...l.filter((j) => j.state === 'active'), ...f.slice(-20), ...q.slice(0, Math.max(5, own.length))], more: Math.max(0, q.length - Math.max(5, own.length)), left: this.free, room: ROOM }; }
  songs() { return [...this.jobs.values()].filter((j) => j.kind === 'song' && !j.data.group && (j.state !== 'done')).map((j) => ({ id: j.id, songId: j.data.songId, title: j.data.title, state: j.state, step: j.step, pct: j.pct, yt: j.data.yt, pc: j.pc, bulk: !!j.data.bulk, ...(j.state === 'active' && j.left !== undefined ? { left: j.left } : {}), ...(j.data.was ? { was: j.data.was } : {}), ...(j.data.from ? { from: j.data.from } : {}) })); }
  state(id) { const p = this.pcs.get(id); if (!p || !this.up(p)) return { on: false }; const j = this.active(p); return { on: true, power: this.power(p), gpu: p.gpu, load: p.load, min: Math.max(1, Math.round((20 + 240 * this.speed(p)) / 60)), ...(j ? { song: j.data.group ? 'en låt åt gruppen' : j.data.title, pct: j.pct, left: j.left } : {}) }; }
}
