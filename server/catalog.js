// Genre, årtal, teman och popularitet för låtarna. Deezer och iTunes: gratis, utan nyckel. Bara artist och titel skickas.
import fs from 'fs';
import { named, version } from './versions.js';
import { NONE, artist as known } from '../public/js/artists.js';

const DAY = 864e5, wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Ett tema är låtar som flera olika spellistor med det namnet är överens om
export const THEMES = { karaoke: ['Karaokeklassiker', 'karaoke classics', 'karaoke party'], rock: ['Rockhymner', 'classic rock anthems', 'rock classics'], ballad: ['Powerballader', 'power ballads'], love: ['Kärlekslåtar', 'best love songs of all time'], heart: ['Olycklig kärlek', 'heartbreak songs'], party: ['Festlåtar', 'party anthems'], happy: ['Må bra', 'feel good hits'], road: ['Bilresan', 'road trip songs'], summer: ['Sommar', 'summer hits'], girl: ['Girl power', 'girl power'], metal: ['Metalklassiker', 'metal classics'], film: ['Film', 'movie soundtracks'], disney: ['Disney', 'disney hits'], musical: ['Musikal', 'musicals broadway'], euro: ['Eurovision och Mello', 'eurovision winners', 'melodifestivalen'], duet: ['Duetter', 'best duets'], xmas: ['Jul', 'christmas hits', 'julmusik'] };
const GENRES = [[/metal|hard rock|hårdrock/i, 'Hårdrock och metal'], [/alternativ|indie|punk|grunge/i, 'Alternativ'], [/hip.?hop|rap/i, 'Hiphop'], [/r&b|soul|funk/i, 'R&B och soul'], [/dance|electro|house|techno|disco/i, 'Dance'], [/country/i, 'Country'], [/folk|celtic|singer/i, 'Visor och folk'], [/jazz|blues/i, 'Jazz och blues'], [/reggae|ska\b/i, 'Reggae'], [/latin|salsa/i, 'Latin'], [/classic(al)?\b|klassisk|opera|vocal/i, 'Klassiskt'], [/soundtrack|film|musical|children|barn|disney/i, 'Film och musikal'], [/holiday|christmas|jul/i, 'Jul'], [/rock/i, 'Rock'], [/pop/i, 'Pop']];
export const genre = (x) => GENRES.find(([r]) => r.test(x || ''))?.[1] || null;
export const NAMES = [...new Set(GENRES.map(([, n]) => n))];
// Genren i filens metadata samlas i samma grupper när det går, annars gäller den som den är
const tagged = (x) => genre(x) || (x ? x[0].toUpperCase() + x.slice(1) : null);
export const norm = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Titeln utan tillägg som (2015 Remaster), [Official Video] och feat.
export const bare = (x) => { const t = String(x || '').replace(/[[(][^\])]*[\])]/g, ' ').replace(/\s[-–]\s.*(remaster|version|live|video|edit|mix|lyric|audio).*$/i, '').replace(/\s(feat|ft)\.?\s.*$/i, '').replace(/[^\p{L}\p{N}\p{P}\p{Zs}$+]/gu, '').replace(/\s+/g, ' ').trim(); return t || String(x || ''); };
const has = (a, b) => ` ${a} `.includes(` ${b} `), alike = (a, b) => !!a && !!b && (a === b || has(a, b) || has(b, a)), key = (artist, title) => `${norm(artist)}|${norm(bare(title))}`;

// Vilken träff är låten? Artist och titel kan vara ombytta i det som kom från YouTube.
export function choose(hits, title, artist) {
  const t = norm(bare(title)), a = norm(bare(artist)); let best = null;
  for (const h of hits) {
    const ht = norm(bare(h.title)), ha = norm(h.artist), straight = ht === t && alike(ha, a), swapped = ht === a && alike(ha, t), loose = alike(ht, t) && alike(ha, a), s = straight ? 3 : swapped ? 2 : loose ? 1 : 0;
    if (s && (!best || s > best.s || (s === best.s && (h.pop || 0) > (best.h.pop || 0)))) best = { s, h };
  }
  return best?.h || null;
}

export class Catalog {
  constructor(file, lib, { get = null, onChange = () => {}, gap = 3200 } = {}) {
    this.file = file; this.lib = lib; this.onChange = onChange; this.gap = gap; this.busy = false; this.d = { songs: {}, themes: {} };
    this.get = get || (async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); });
    try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d.songs && d.themes) this.d = d; } catch {}
  }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); }
  // Rätt namn på låten. Det som någon själv har ändrat i redigeraren rörs inte.
  names(id, s) { const c = this.d.songs[id]; return c?.name && known(s) !== NONE && c.src === `${s.artist}|${s.title}` && !s.named && !this.lib.edited(id) ? { ...c.name, title: named(c.name.title, version(s.title)) } : null; } // en körversion ska inte se ut som originalet
  row(r) {
    const c = this.d.songs[r.id] || {}, th = []; if (c.key) for (const k in THEMES) if (this.d.themes[k]?.keys?.includes(c.key)) th.push(THEMES[k][0]);
    if (c.year) th.push(c.year < 1960 ? 'Före 60-talet' : c.year < 2000 ? `${Math.floor(c.year / 10) * 10 - 1900}-tal` : `${Math.floor(c.year / 10) * 10}-tal`); if (r.lang === 'sv') th.push('Svenska låtar');
    const { tag, named: _, ...o } = r, auto = c.genre || tagged(tag) || 'Övrigt'; return { ...o, genre: r.genre || auto, ...(r.genre && { auto }), year: c.year || null, pop: c.pop || 0, themes: th };
  }
  async deezer(path, q) { const o = await this.get(`https://api.deezer.com/${path}?${new URLSearchParams(q)}`); await wait(this.gap / 16); if (o.error) throw new Error(o.error.message || 'Deezer'); return o; }
  async song(id, s) {
    const src = `${s.artist}|${s.title}`, t = bare(s.title), a = bare(s.artist), out = { src, at: Date.now(), key: null, genre: null, year: null, pop: 0 };
    const hits = ((await this.deezer('search', { q: `${a} ${t}`, limit: 25 })).data || []).map((h) => ({ title: h.title, artist: h.artist?.name, pop: h.rank, album: h.album?.id })), h = choose(hits, s.title, s.artist);
    if (h) { out.name = { title: bare(h.title), artist: h.artist }; out.key = key(h.artist, h.title); out.pop = h.pop || 0; }
    const N = out.name || { title: t, artist: a }, it = ((await this.get(`https://itunes.apple.com/search?${new URLSearchParams({ term: `${N.artist} ${N.title}`, entity: 'song', limit: 25, country: 'SE', lang: 'en_us' })}`)).results || []).filter((x) => norm(bare(x.trackName)) === norm(N.title) && alike(norm(x.artistName), norm(N.artist))); await wait(this.gap);
    const years = it.map((x) => +String(x.releaseDate).slice(0, 4)).filter((y) => y > 1900); if (years.length) out.year = Math.min(...years);
    const n = {}; for (const x of it) { const g = genre(x.primaryGenreName); if (g) n[g] = (n[g] || 0) + (/^(Film|Jul)/.test(g) ? 0.1 : 1); } out.genre = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || null; // samlingar och filmmusik säger lite om låten
    if (!out.genre && h?.album) out.genre = genre((await this.deezer(`album/${h.album}`, {})).genres?.data?.[0]?.name);
    this.d.songs[id] = out;
  }
  async theme(k) {
    const n = new Map(), seen = new Set(); let lists = 0;
    for (const q of THEMES[k].slice(1)) { let m = 0; for (const p of (await this.deezer('search/playlist', { q, limit: 40 })).data || []) { if (p.nb_tracks < 25 || p.nb_tracks > 400 || m >= 20) continue; const l = (await this.deezer(`playlist/${p.id}/tracks`, { limit: 400 })).data || [], mark = l.slice(0, 5).map((x) => x.id).join(); if (seen.has(mark)) continue; seen.add(mark); m++; lists++; for (const x of new Set(l.map((x) => key(x.artist?.name, x.title)))) n.set(x, (n.get(x) || 0) + 1); } } // kopior av samma lista räknas en gång
    if (lists < 3) throw new Error('För få spellistor'); this.d.themes[k] = { at: Date.now(), keys: [...n].filter(([, c]) => c >= 2).map(([x]) => x) };
  }
  // Fyller på det som saknas och förnyar det som är gammalt. En sak i taget, i lugn takt.
  async scan() {
    if (this.busy) return; this.busy = true; let fails = 0, dirty = false; const push = () => { this.save(); this.onChange(); dirty = false; };
    try {
      const ids = this.lib.ids().filter((id) => id !== 'demo'); for (const id of Object.keys(this.d.songs)) if (!ids.includes(id)) delete this.d.songs[id];
      let n = 0; for (const id of ids) { const s = this.lib.raw(id); if (!s) continue; const c = this.d.songs[id]; if (known(s) === NONE) { if (c) { delete this.d.songs[id]; dirty = true; } continue; } /* utan artist kan titeln vara vems låt som helst, så inget gissas */ if (c && c.src === `${s.artist}|${s.title}` && Date.now() - c.at < (c.key ? 30 : 3) * DAY) continue; try { await this.song(id, s); dirty = true; if (++n % 5 === 0) push(); } catch (e) { if (++fails > 3) throw e; await wait(this.gap); } }
      if (dirty) push(); if (!ids.length) return;
      for (const k in THEMES) if (Date.now() - (this.d.themes[k]?.at || 0) > 30 * DAY) try { await this.theme(k); push(); } catch (e) { if (++fails > 3) throw e; }
    } catch (e) { this.pause = Date.now() + 36e5; console.log(`Genrer och teman: tjänsten svarar inte (${e.message}). Nytt försök om en timme.`); } finally { this.busy = false; }
  }
  start() { const go = () => { if (!(this.pause > Date.now())) this.scan().catch(() => {}); }; setTimeout(go, 3000).unref(); setInterval(go, 60000).unref(); }
}
