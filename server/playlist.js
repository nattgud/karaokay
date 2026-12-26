// Spotify-spellistor: läser den öppna spellistesidan (ingen nyckel) och hittar samma version av en låt på YouTube.
import fs from 'fs';

const fold = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’´`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KINDS = { live: /\b(live|konsert|concert|unplugged|mtv unplugged)\b/, acoustic: /\b(acoustic|akustisk|unplugged|stripped)\b/, remix: /\b(remix|mashup|bootleg|club mix|extended|rework)\b/, demo: /\bdemo\b/, cover: /\b(cover|covered|tribute|in the style of)\b/, karaoke: /\b(karaoke|instrumental|backing track|minus one|playback|sing along|singback|sing king)\b/, odd: /\b(sped up|speed up|slowed|reverb|nightcore|8d|reaction|tutorial|lesson|how to play|guitar tab|drum cam|bass boosted|loop|1 hour|10 hours|teaser|trailer|snippet|parody|isolated|acapella|a cappella)\b/ };
const kinds = (t) => Object.keys(KINDS).filter((k) => KINDS[k].test(t));

// "Hello - Live at Wembley" -> själva titeln och vilken sorts version det är
export function split(title) {
  const m = /^(.+?)(\s+[-–—]\s+.*|\s*[([].*)?$/.exec(String(title).trim()), core = m?.[1] || title, tail = m?.[2] || ''; return { core, tail: tail.replace(/^[\s\-–—([]+|[)\]]+$/g, ''), kinds: kinds(fold(tail)) };
}
export function query(t) { const s = split(t.title), v = s.kinds.length ? ` ${s.tail}` : ''; return `${t.artist.split(',')[0]} ${s.core}${v}`.slice(0, 120); }

// 0–1: hur säkert träffen är samma inspelning
export function score(t, h) {
  const s = split(t.title), core = fold(s.core), title = fold(h.title), chan = fold(h.channel), artists = t.artist.split(',').map(fold).filter(Boolean); if (!h.duration || h.duration > 600) return 0;
  const words = core.split(' '), has = new Set(title.split(' ')), cover = words.filter((w) => has.has(w)).length / words.length, tight = (x) => x.replace(/ /g, ''), who = artists.some((a) => ` ${title} `.includes(` ${a} `) || tight(chan).includes(tight(a))); if (cover < 0.6) return 0;
  let rest = ` ${title} `.replace(` ${core} `, ' '); for (const a of artists) rest = rest.replace(` ${a} `, ' '); const got = kinds(rest), odd = [...got.filter((k) => !s.kinds.includes(k)), ...s.kinds.filter((k) => !got.includes(k))];
  const d = Math.abs(h.duration - t.duration), near = d <= 4 ? 1 - d * 0.01 : d <= 12 ? 0.85 : d <= 30 ? 0.55 : d <= 60 ? 0.25 : 0; let p = 0.35 * cover + (who ? 0.3 : 0) + 0.35 * near;
  const place = s.kinds.length ? fold(s.tail).split(' ').filter((w) => !/^(live|at|in|on|from|the|and|version|session|acoustic|remix|remaster|remastered|mix|edit|på|från|i|\d{4})$/.test(w)) : [], where = place.length ? place.filter((w) => has.has(w)).length / place.length : 1; if (where < 0.5) p *= 0.75; else p += place.length ? 0.05 : 0; // rätt konsert, annars får spelaren välja
  if (/ topic$/.test(chan)) p += 0.08; else if (/vevo$/.test(chan)) p += 0.04; for (const k of odd) p *= ['cover', 'karaoke', 'odd'].includes(k) ? 0.3 : 0.5; return p;
}
export function rank(t, hits) { const l = hits.map((h) => ({ ...h, p: score(t, h) })).sort((a, b) => b.p - a.p); return { hits: l, best: l[0]?.p >= 0.8 ? l[0] : null }; }

export function read(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html), e = m && JSON.parse(m[1]).props?.pageProps?.state?.data?.entity, clean = (x, n) => String(x ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\u00a0/g, ' ').trim().slice(0, n);
  const tracks = (e?.trackList || []).filter((x) => /^spotify:track:\w{22}$/.test(x.uri) && x.title).slice(0, 500).map((x) => ({ id: x.uri.slice(14), title: clean(x.title, 150), artist: clean(x.subtitle, 150), duration: Math.round((Number(x.duration) || 0) / 1000) }));
  if (!tracks.length) throw new Error('Hittade inga låtar. Spellistan måste vara offentlig.'); return { name: clean(e.name || e.title, 80) || 'Spellista', tracks };
}

export class Playlists {
  constructor(file) { this.file = file; this.d = { lists: [], map: {} }; try { this.d = { ...this.d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {} }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); }
  async add(url) {
    const m = /(playlist|album)[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(String(url)); if (!m) throw new Error('Klistra in en länk till en Spotify-spellista');
    const r = await fetch(`https://open.spotify.com/embed/${m[1]}/${m[2]}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) }).catch(() => null); if (!r?.ok) throw new Error('Kunde inte läsa spellistan. Är den offentlig?');
    let l; try { l = read(await r.text()); } catch (e) { throw e instanceof SyntaxError ? new Error('Kunde inte läsa spellistan') : e; }
    this.d.lists = [{ id: m[2], ...l }, ...this.d.lists.filter((x) => x.id !== m[2])].slice(0, 10); this.save(); return m[2];
  }
  drop(id) { this.d.lists = this.d.lists.filter((x) => x.id !== id); this.save(); }
  track(id) { return this.d.lists.flatMap((l) => l.tracks).find((t) => t.id === id); }
  set(id, song) { this.d.map[id] = song; this.save(); }
  // Vad finns redan: antingen vald härifrån, eller samma artist och titel i biblioteket
  view(songs) {
    const ids = new Set(songs.map((s) => s.id)), by = new Map(songs.map((s) => [fold(`${s.artist} ${s.title}`), s.id]));
    return this.d.lists.map((l) => ({ id: l.id, name: l.name, cut: l.tracks.length === 100, tracks: l.tracks.map((t) => { const m = this.d.map[t.id], live = split(t.title).kinds.length; return { ...t, song: ids.has(m) ? m : by.get(fold(`${t.artist.split(',')[0]} ${t.title}`)) || (!live && by.get(fold(`${t.artist.split(',')[0]} ${split(t.title).core}`))) || null, wait: ids.has(m) ? null : m || null }; }) }));
  }
}
