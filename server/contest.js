// Tävlingen: alla sjunger lika många låtar, en i taget, och samlar poäng. setup → run → done
import crypto from 'crypto';
import { points } from '../public/js/points.js';

export const ROUNDS = [1, 2, 3, 5], SOURCES = ['all', 'genres', 'own'];
const shuffle = (l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class Contest {
  constructor(room, old) {
    Object.assign(this, { room, stage: 'setup', rounds: old?.rounds || 2, source: old?.source || 'all', genres: old?.genres || [], out: old?.out || new Set(), picks: {}, who: [], points: {}, sung: {}, log: [], total: 0, used: new Set(), heard: old?.heard || new Set() }); // heard: låtar från tidigare tävlingar i rummet, slumpas sist
    if (old) this.saved = old.saved; else { this.saved = room.queue; room.queue = []; } // kön från Öva kommer tillbaka när tävlingen är slut
  }
  get lib() { return this.room.lobby.lib; }
  view() { const { stage, rounds, source, genres, picks, who, points: p, sung, total } = this, q = this.room.queue; return { stage, rounds, source, genres, picks, out: [...this.out], who, points: p, sung, total, left: q.length, round: q[0]?.round || rounds, swap: this.canSwap(), best: this.log.reduce((a, x) => (x.pts > (a?.pts || 0) ? x : a), null) }; }
  members() { return this.room.players.filter((p) => !this.out.has(p.id)); }
  pool(all) { const l = this.lib.list().filter((s) => !s.off), real = l.filter((s) => s.id !== 'demo'); return (real.length ? real : l).filter((s) => all || this.source !== 'genres' || this.genres.includes(s.genre || 'Övrigt')).map((s) => s.id); }
  // Slumpade låtar som inte redan är tagna. De som sjungits i en tidigare tävling kommer sist.
  draw(n, taken) { const l = shuffle(this.pool(this.source === 'own')).filter((id) => !taken.has(id)); return [...l.filter((id) => !this.heard.has(id)), ...l.filter((id) => this.heard.has(id))].slice(0, n); }
  setup() { if (this.stage !== 'setup') throw new Error('Tävlingen har redan börjat'); }
  set(d) {
    this.setup();
    if ('rounds' in d) { if (!ROUNDS.includes(d.rounds)) throw new Error('Ogiltigt antal låtar'); this.rounds = d.rounds; for (const k in this.picks) this.picks[k] = this.picks[k].slice(0, d.rounds); }
    if ('source' in d) { if (!SOURCES.includes(d.source)) throw new Error('Ogiltigt val'); this.source = d.source; }
    if ('genre' in d) { const g = String(d.genre).slice(0, 60); this.genres = this.genres.includes(g) ? this.genres.filter((x) => x !== g) : [...this.genres, g].slice(-30); }
    if ('player' in d) { if (!this.room.players.some((p) => p.id === d.player)) throw new Error('Spelaren finns inte'); this.out.has(d.player) ? this.out.delete(d.player) : this.out.add(d.player); }
  }
  // En spelare väljer eller ångrar en av sina egna låtar
  choose(p, id) {
    this.setup(); if (this.source !== 'own') throw new Error('Låtarna slumpas i den här tävlingen'); if (this.out.has(p.id)) throw new Error(`${p.name} är inte med i tävlingen`);
    const l = (this.picks[p.id] ||= []); if (l.includes(id)) { this.picks[p.id] = l.filter((x) => x !== id); return; }
    if (!this.lib.has(id)) throw new Error('Låten finns inte'); if (!this.room.lobby.store.can(id)) throw new Error('Datorn där låten ligger är avstängd'); if (Object.values(this.picks).some((x) => x.includes(id))) throw new Error('Någon annan har redan valt den låten');
    if (l.length >= this.rounds) throw new Error(`${p.name} har redan valt ${this.rounds === 1 ? 'sin låt' : `sina ${this.rounds} låtar`}. Tryck på en vald låt för att byta.`); l.push(id);
  }
  go() {
    this.setup(); const m = this.members(); if (m.length < 2) throw new Error('Det behövs minst två spelare. Lägg till fler under I rummet.');
    if (this.source === 'genres' && !this.genres.length) throw new Error('Välj minst en genre');
    const own = Object.fromEntries(m.map((p) => [p.id, this.source === 'own' ? (this.picks[p.id] || []).filter((id) => this.lib.has(id)).slice(0, this.rounds) : []])), taken = new Set(Object.values(own).flat()), need = m.length * this.rounds - taken.size, extra = this.draw(need, taken);
    if (extra.length < need) throw new Error(`Det finns ${extra.length + taken.size} låtar att välja på, men ni behöver ${need + taken.size}. Välj ${this.source === 'genres' ? 'fler genrer eller ' : ''}färre låtar var.`);
    for (const p of m) while (own[p.id].length < this.rounds) own[p.id].push(extra.pop());
    this.who = m.map((p) => p.id); for (const i of this.who) { this.points[i] = 0; this.sung[i] = 0; }
    const q = []; for (let r = 1; r <= this.rounds; r++) for (const p of shuffle(m)) q.push({ id: own[p.id][r - 1], by: null, name: p.name, singers: [p.id], round: r });
    this.room.queue = q; this.total = q.length; this.stage = 'run'; for (const x of q) this.used.add(x.id);
  }
  canSwap() { const x = this.room.queue[0]; return this.stage === 'run' && this.source !== 'own' && !!x && !x.swapped; }
  swap() { // en gång per låt, för den som får en låt den inte kan
    const x = this.room.queue[0]; if (this.stage !== 'run' || !x) throw new Error('Ingen låt att byta'); if (!this.canSwap() && this.room.lobby.store.can(x.id)) throw new Error(this.source === 'own' ? 'Låten är vald av spelaren' : 'Låten är redan bytt en gång');
    if (!this.change(x)) throw new Error('Det finns inga fler låtar att byta till'); x.swapped = true;
  }
  change(x) { const [id] = this.draw(1, this.used); if (!id) return false; x.id = id; delete x.key; this.used.add(id); return true; }
  // En låt är sjungen till slut (eller överhoppad med 0 poäng)
  score(id, total, level, song) { const pts = points(total, level); this.points[id] += pts; this.sung[id]++; this.log.push({ id, name: this.room.players.find((p) => p.id === id)?.name, title: song.title, pts }); this.heard.add(song.id); return pts; }
  next() { // låten är klar. I en ny runda sjunger den som leder sist.
    const r = this.room, was = r.queue.shift()?.round, now = r.queue[0]?.round; if (now && now !== was) r.queue = [...r.queue.filter((x) => x.round === now).sort((a, b) => this.points[a.singers[0]] - this.points[b.singers[0]]), ...r.queue.filter((x) => x.round !== now)];
  }
  skip() { const x = this.room.queue[0]; if (this.stage !== 'run' || !x) throw new Error('Ingen låt att hoppa över'); this.sung[x.singers[0]]++; this.next(); this.check(); }
  check() { if (this.stage === 'run' && !this.room.queue.length && this.room.phase === 'lobby') this.stage = 'done'; }
  drop(p) { this.who = this.who.filter((i) => i !== p.id); this.out.delete(p.id); for (const o of [this.picks, this.points, this.sung]) delete o[p.id]; this.log = this.log.filter((x) => x.id !== p.id); if (this.stage === 'run' && this.who.length < 1) this.room.queue = []; this.check(); }
  lost(id) { for (const k in this.picks) this.picks[k] = this.picks[k].filter((x) => x !== id); for (const x of this.room.queue) if (x.id === id) this.change(x); } // låten raderas ur biblioteket
  close() { const r = this.room; r.queue = this.saved.filter((q) => this.lib.has(q.id)).map((q) => ({ ...q, singers: q.singers.filter((i) => r.players.some((p) => p.id === i)) })).filter((q) => q.singers.length); }
}
