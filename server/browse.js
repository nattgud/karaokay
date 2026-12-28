// Bläddra bland låtar: genre, tema, årtionde, språk eller fria ord. Låtarna är de som flest öppna spellistor hos Deezer är överens om (gratis, utan nyckel).
import fs from 'fs';
import { THEMES, bare, choose, norm } from './catalog.js';
import { named, version } from './versions.js';

const DAY = 864e5, MOST = 300, wait = (ms) => new Promise((r) => setTimeout(r, ms)), JUNK = /karaoke|tribute|made famous|in the style of|instrumental|sped up|slowed|nightcore|cover version/i;
const T = (name, ...q) => ({ name, q });
export const SHELVES = [
  { name: 'Genrer', items: { pop: T('Pop', 'pop hits', 'best pop songs'), rock: T('Rock', 'rock classics', 'best rock songs'), metal: T('Metal och hårdrock', 'metal classics', 'heavy metal classics', 'hard rock classics'), punk: T('Punk och poppunk', 'pop punk', 'punk rock classics'), alt: T('Alternativ och indie', 'alternative rock classics', 'indie hits'), grunge: T('Grunge', 'grunge classics', 'grunge'), rap: T('Hiphop', 'hip hop classics', 'best rap songs'), soul: T('Soul och R&B', 'soul classics', 'r&b classics'), disco: T('Disco', 'disco classics', 'disco hits'), dance: T('Dance och eurodance', 'eurodance', 'dance hits'), country: T('Country', 'country classics', 'country hits'), reggae: T('Reggae', 'reggae classics', 'reggae hits'), blues: T('Jazz och blues', 'jazz vocal classics', 'blues classics'), folk: T('Folk och visor', 'folk classics', 'svenska visor'), dansband: T('Dansband', 'dansband', 'svensktoppen') } },
  { name: 'Teman', items: Object.fromEntries(Object.entries(THEMES).filter(([k]) => !['rock', 'metal'].includes(k)).map(([k, [name, ...q]]) => [`t-${k}`, T(name, ...q)])) },
  { name: 'Årtionden', items: { y50: T('50-tal', '50s hits', 'best of the 50s'), y60: T('60-tal', '60s hits', 'best of the 60s'), y70: T('70-tal', '70s hits', 'best of the 70s'), y80: T('80-tal', '80s hits', 'best of the 80s'), y90: T('90-tal', '90s hits', 'best of the 90s'), y00: T('00-tal', '2000s hits', 'best of the 2000s'), y10: T('10-tal', '2010s hits', 'best of the 2010s'), y20: T('20-tal', '2020s hits', 'best of the 2020s') } },
  { name: 'Språk', items: { sv: T('Svenska', 'svenska klassiker', 'svenska hits', 'svensk pop'), no: T('Norska och danska', 'norske klassikere', 'danske hits'), de: T('Tyska', 'deutsche klassiker', 'deutsche hits'), es: T('Spanska', 'clasicos en español', 'exitos en español'), fr: T('Franska', 'chansons françaises classiques', 'variété française'), it: T('Italienska', 'classici italiani', 'successi italiani') } },
];
const ALL = Object.assign({}, ...SHELVES.map((s) => s.items)), KEEP = 2 /* höjs när listorna måste hämtas om */, key = (a, t) => `${norm(a)}|${norm(bare(t))}|${norm(version(t))}`, /* varje version för sig */ clean = (x) => String(x || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 150);

export class Browse {
  constructor(file, { get = null, gap = 110 } = {}) {
    this.file = file; this.gap = gap; this.d = {}; this.run = new Map(); this.line = Promise.resolve(); try { this.d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {} this.index();
    this.get = get || (async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); });
  }
  index() { this.by = new Map(Object.values(this.d).flatMap((s) => s.tracks.map((t) => [t.id, t]))); }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); this.index(); }
  track(id) { return this.by.get(id); }
  menu() { return SHELVES.map((s) => ({ name: s.name, items: Object.entries(s.items).map(([id, x]) => ({ id, name: x.name })) })); }
  // Deezer tål 50 frågor på fem sekunder: en ny startar högst var 110:e millisekund
  async ask(path, q) {
    for (let n = 0; ; n++) { const turn = this.line; this.line = turn.then(() => wait(this.gap)); await turn; const o = await this.get(`https://api.deezer.com/${path}?${new URLSearchParams(q)}`); if (!o.error) return o.data || []; if (o.error.code !== 4 || n > 3) throw new Error(o.error.message || 'Deezer'); await wait(this.gap * 20); }
  }
  // what: ett id från menyn, eller { word }. Samma sak hämtas bara en gång åt gången, och sparas.
  async open(id, word) {
    const w = norm(word).slice(0, 60), k = ALL[id] ? id : w && `ord ${w}`; if (!k) throw new Error('Skriv något att bläddra efter'); const old = this.d[k]; if (old?.v === KEEP && Date.now() - old.at < (ALL[id] ? 30 : 7) * DAY) return { k, name: old.name, tracks: old.tracks };
    if (!this.run.has(k)) this.run.set(k, this.fetch(k, ALL[id] || { name: clean(word).slice(0, 60), q: [w] }, !ALL[id]).finally(() => this.run.delete(k)));
    try { return { k, ...(await this.run.get(k)) }; } catch (e) { if (old) return { k, name: old.name, tracks: old.tracks }; throw e instanceof Error && /Hittade/.test(e.message) ? e : new Error('Musikkatalogen svarar inte just nu. Försök igen om en stund.'); }
  }
  async fetch(k, { name, q }, free) {
    const lists = (await Promise.all(q.map((x) => this.ask('search/playlist', { q: x, limit: 50 })))).map((l) => l.filter((p) => p.nb_tracks >= 15 && p.nb_tracks <= 400 && (!free || ` ${norm(p.title)} `.includes(` ${q[0]} `))).slice(0, Math.ceil(24 / q.length))).flat(), m = new Map(), seen = new Set(); let n = 0;
    const put = (x, w) => { const a = clean(x.artist?.name), t = clean(named(bare(x.title), version(x.title))); if (!a || !t || !(x.duration >= 60 && x.duration <= 590) || JUNK.test(`${x.title} ${a}`)) return null; const id = key(a, t), o = m.get(id) || { n: 0, r: -1 }; m.set(id, o); o.n += w; if ((x.rank || 0) > o.r) Object.assign(o, { r: x.rank || 0, t: { id: `dz-${x.id}`, title: t, artist: a, duration: x.duration, ...(/^https:\/\/[\w.-]+\.dzcdn\.net\//.test(x.album?.cover_small) ? { image: x.album.cover_small } : {}) } }); return id; };
    await Promise.all([...new Map(lists.map((p) => [p.id, p])).values()].map(async (p) => { const l = await this.ask(`playlist/${p.id}/tracks`, { limit: 400 }).catch(() => []), mark = l.slice(0, 5).map((x) => x.id).join(); if (!l.length || seen.has(mark)) return; seen.add(mark); n++; const once = new Set(); for (const x of l) { const id = key(x.artist?.name, x.title); if (!once.has(id)) { once.add(id); put(x, 1); } } })); // kopior av samma lista räknas en gång
    if (free) { const w = q[0]; for (const x of await this.ask('search', { q: w, limit: 100 })) if ([x.artist?.name, x.title].some((y) => ` ${norm(y)} `.includes(` ${w} `))) put(x, 2); } // ordet kan också vara en artist eller en titel
    const hit = (o) => (free && ` ${norm(o.t.title)} `.includes(` ${q[0]} `) ? 1 : 0), l = [...m.values()].sort((a, b) => hit(b) - hit(a) /* söker man på en titel ligger alla versioner överst */ || b.n - a.n || b.r - a.r), sure = l.filter((x) => x.n >= 2), tracks = (sure.length >= 20 ? sure : l).slice(0, MOST).map((x) => x.t); if (!tracks.length) throw new Error('Hittade inga låtar. Prova ett annat ord.');
    const more = sure.length >= 20 && n ? l.filter((x) => x.n < 2 || sure.indexOf(x) >= MOST).map((x) => x.t).filter((t) => this.ready?.find(t.artist, t.title)).slice(0, 150) : []; // låtar med färdiga toner får vara med även när bara en lista nämner dem
    this.d[k] = { at: Date.now(), v: KEEP, name, tracks: [...tracks, ...more] }; const words = Object.keys(this.d).filter((x) => x.startsWith('ord ')).sort((a, b) => this.d[a].at - this.d[b].at); for (const x of words.slice(0, -100)) delete this.d[x]; this.save(); return this.d[k];
  }
  // Adressen till ett smakprov på en halv minut. Den gäller en kvart, så den hämtas först när någon trycker på Lyssna.
  async clip(t) {
    this.clips ||= new Map(); const old = this.clips.get(t.id); if (old && Date.now() - old.at < 5 * 6e4) return old.url; let url = ''; const good = (x) => (/^https:\/\/[\w.-]+\.dzcdn\.net\//.test(x?.preview) ? x.preview : ''), n = /^dz-(\d+)$/.exec(t.id)?.[1];
    if (n) url = good(await this.get(`https://api.deezer.com/track/${n}`)); if (!url) url = choose((await this.ask('search', { q: `${t.artist.split(',')[0]} ${bare(t.title)}`, limit: 25 })).filter((x) => good(x) && version(x.title) === version(t.title)).map((x) => ({ title: x.title, artist: x.artist?.name, pop: x.rank, preview: x.preview })), t.title, t.artist.split(',')[0])?.preview || '';
    if (this.clips.size > 500) this.clips.clear(); this.clips.set(t.id, { at: Date.now(), url }); return url;
  }
  // Hämtar menyn i förväg, så att det går direkt att bläddra
  async warm(rest = 3000) { for (const id in ALL) { if (this.d[id]?.v === KEEP && Date.now() - this.d[id].at < 30 * DAY) continue; try { await this.open(id); } catch (e) { console.log(`Bläddra: ${ALL[id].name}: ${e.message}`); } await wait(rest); } }
}
