// Spotify-spellistor: läser den öppna spellistesidan (ingen nyckel) och hittar samma version av en låt på YouTube.
import fs from 'fs';

export const fold = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’´`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KINDS = { live: /\b(live|konsert|concert|unplugged|mtv unplugged)\b/, acoustic: /\b(acoustic|akustisk|unplugged|stripped)\b/, remix: /\b(remix|mashup|bootleg|club mix|extended|rework)\b/, demo: /\bdemo\b/, cover: /\b(cover|covered|tribute|in the style of)\b/, karaoke: /\b(karaoke|instrumental|backing track|minus one|playback|sing along|singback|sing king)\b/, odd: /\b(sped up|speed up|slowed|reverb|nightcore|8d|reaction|tutorial|lesson|how to play|guitar tab|drum cam|bass boosted|loop|1 hour|10 hours|teaser|trailer|snippet|parody|isolated|acapella|a cappella)\b/ };
const kinds = (t) => Object.keys(KINDS).filter((k) => KINDS[k].test(t));

// "Hello - Live at Wembley" -> själva titeln och vilken sorts version det är
export function split(title) {
  const m = /^(.+?)(\s+[-–—]\s+.*|\s*[([].*)?$/.exec(String(title).trim()), core = m?.[1] || title, tail = m?.[2] || ''; return { core, tail: tail.replace(/^[\s\-–—([]+|[)\]]+$/g, ''), kinds: kinds(fold(tail)) };
}
export function query(t) { const s = split(t.title), v = s.kinds.length ? ` ${s.tail}` : ''; return `${t.artist.split(',')[0]} ${s.core}${v}`.slice(0, 120); }

// Det som är bra att veta innan man väljer en video: står det i titeln att det är något annat än den vanliga inspelningen?
const WORDS = { live: 'Live', acoustic: 'Akustisk', remix: 'Remix', demo: 'Demo', cover: 'Någon annan sjunger', karaoke: 'Karaoke, ofta utan sång', odd: 'Ändrad version' };
export const tell = (h) => ({ ...h, tags: kinds(fold(h.title)).map((k) => WORDS[k]) });

// 0–1: hur säkert träffen är samma inspelning
export function score(t, h) {
  const s = split(t.title), core = fold(s.core), title = fold(h.title), chan = fold(h.channel), artists = t.artist.split(',').map(fold).filter(Boolean); if (!h.duration || h.duration > 600) return 0;
  const words = core.split(' '), has = new Set(title.split(' ')), cover = words.filter((w) => has.has(w)).length / words.length, tight = (x) => x.replace(/ /g, ''), who = artists.some((a) => ` ${title} `.includes(` ${a} `) || tight(chan).includes(tight(a))); if (cover < 0.6) return 0;
  let rest = ` ${title} `.replace(` ${core} `, ' '); for (const a of artists) rest = rest.replace(` ${a} `, ' '); const got = kinds(rest), odd = [...got.filter((k) => !s.kinds.includes(k)), ...s.kinds.filter((k) => !got.includes(k))];
  const d = Math.abs(h.duration - t.duration), over = h.duration - t.duration, near = t.ready ? (over < -5 ? 0 : over <= 60 ? 1 : over <= 120 ? 0.5 : 0.1) : d <= 4 ? 1 - d * 0.01 : d <= 12 ? 0.85 : d <= 30 ? 0.55 : d <= 60 ? 0.25 : 0; let p = 0.35 * cover + (who ? 0.3 : 0) + 0.35 * near;
  const place = s.kinds.length ? fold(s.tail).split(' ').filter((w) => !/^(live|at|in|on|from|the|and|version|session|acoustic|remix|remaster|remastered|mix|edit|på|från|i|\d{4})$/.test(w)) : [], where = place.length ? place.filter((w) => has.has(w)).length / place.length : 1; if (where < 0.5) p *= 0.75; else p += place.length ? 0.05 : 0; // rätt konsert, annars får spelaren välja
  if (/ topic$/.test(chan)) p += 0.08; else if (/vevo$/.test(chan)) p += 0.04; for (const k of odd) p *= ['cover', 'karaoke', 'odd'].includes(k) ? 0.3 : 0.5; return p;
}
export function rank(t, hits) { const l = hits.map((h) => ({ ...h, p: score(t, h) })).sort((a, b) => b.p - a.p); return { hits: l, best: l[0]?.p >= 0.8 ? l[0] : null }; }

export function read(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html), e = m && JSON.parse(m[1]).props?.pageProps?.state?.data?.entity, clean = (x, n) => String(x ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\u00a0/g, ' ').trim().slice(0, n);
  const tracks = (e?.trackList || []).filter((x) => /^spotify:track:\w{22}$/.test(x.uri) && x.title).slice(0, 500).map((x) => ({ id: x.uri.slice(14), title: clean(x.title, 150), artist: clean(x.subtitle, 150), duration: Math.round((Number(x.duration) || 0) / 1000) }));
  if (!tracks.length) throw new Error('Hittade inga låtar. Spellistan måste vara offentlig.'); return { name: clean(e.name || e.title, 80) || 'Spellista', tracks };
}

// En enda låts öppna sida
export function readTrack(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html), e = m && JSON.parse(m[1]).props?.pageProps?.state?.data?.entity, clean = (x) => String(x ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\u00a0/g, ' ').trim().slice(0, 150), title = clean(e?.title || e?.name);
  return title && Array.isArray(e.artists) ? { title, artist: clean(e.artists.map((a) => a.name).join(', ')), duration: Math.round((Number(e.duration) || 0) / 1000) } : null;
}
const page = (u) => fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) }).catch(() => null);

const MOST = 1000;
export class Playlists {
  constructor(file, get = page) { this.get = get; this.known = new Map(); this.file = file; this.d = { lists: [], map: {} }; try { this.d = { ...this.d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {} }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); }
  async add(url) {
    const m = /(playlist|album)[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(String(url)); if (!m) throw new Error('Klistra in en länk till en Spotify-spellista');
    const r = await this.get(`https://open.spotify.com/embed/${m[1]}/${m[2]}`); if (!r?.ok) throw new Error('Kunde inte läsa spellistan. Är den offentlig?');
    let l; try { l = read(await r.text()); } catch (e) { throw e instanceof SyntaxError ? new Error('Kunde inte läsa spellistan') : e; }
    const old = this.d.lists.find((x) => x.id === m[2]); if (old?.whole) { const has = new Set(old.tracks.map((t) => t.id)); l = { ...l, whole: true, tracks: [...old.tracks, ...l.tracks.filter((t) => !has.has(t.id))].slice(0, MOST) }; } // resten är redan inklistrad
    this.d.lists = [{ id: m[2], ...l }, ...this.d.lists.filter((x) => x.id !== m[2])].slice(0, 10); this.save(); return m[2];
  }
  // Spotify visar bara de första 100. Alla låtlänkar går att kopiera i Spotifys datorprogram, och det som saknas läses från varje låts öppna sida. 60 låtar per anrop: left talar om hur många som är kvar.
  async fill(text) {
    const ids = [...new Set([...String(text).matchAll(/track[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/g)].map((m) => m[1]))].slice(0, MOST); if (!ids.length) throw new Error('Hittade inga låtlänkar. Markera låtarna i Spotify på datorn och kopiera dem.');
    for (const l of this.d.lists) for (const t of l.tracks) this.known.set(t.id, t);
    const need = ids.filter((id) => !this.known.has(id)), now = need.slice(0, 60); let down = false;
    await Promise.all(Array.from({ length: 6 }, async () => { for (let id; !down && (id = now.shift()); ) { const r = await this.get(`https://open.spotify.com/embed/track/${id}`); if (!r || r.status === 429 || r.status >= 500) { down = true; return; } let t = null; try { t = r.ok ? readTrack(await r.text()) : null; } catch {} this.known.set(id, t && { id, ...t }); } }));
    if (down) throw new Error('Spotify svarar inte just nu. Klistra in igen om en stund, så fortsätter det där det slutade.');
    const left = need.filter((id) => !this.known.has(id)).length; if (left) return { left, total: ids.length };
    const tracks = ids.map((id) => this.known.get(id)).filter(Boolean), has = new Set(ids), share = (l) => l.tracks.filter((t) => has.has(t.id)).length / l.tracks.length; if (!tracks.length) throw new Error('Kunde inte läsa låtarna');
    let l = this.d.lists.filter((x) => share(x) >= 0.5).sort((a, b) => share(b) - share(a))[0]; if (!l) { l = { id: `egen${Date.now()}`, name: 'Inklistrad lista' }; this.d.lists = [l, ...this.d.lists].slice(0, 10); }
    Object.assign(l, { tracks, whole: true }); this.save(); this.known.clear(); return { left: 0, total: ids.length, added: tracks.length, lost: ids.length - tracks.length, open: l.id };
  }
  drop(id) { this.d.lists = this.d.lists.filter((x) => x.id !== id); this.save(); }
  track(id) { return this.ready?.track(id) || this.browse?.track(id) || this.d.lists.flatMap((l) => l.tracks).find((t) => t.id === id); }
  set(id, song) { this.d.map[id] = song; this.save(); }
  // Vad finns redan: antingen vald härifrån, eller samma artist och titel i biblioteket
  view(songs) {
    const see = this.see(songs); return this.d.lists.map((l) => ({ id: l.id, name: l.name, cut: !l.whole && l.tracks.length === 100, tracks: l.tracks.map(see) }));
  }
  see(songs) {
    const ids = new Set(songs.map((s) => s.id)), by = new Map(songs.map((s) => [fold(`${s.artist} ${s.title}`), s.id]));
    return (t) => { const m = this.d.map[t.id], live = split(t.title).kinds.length; return { ...t, tones: !!(t.ready || this.ready?.find(t.artist, t.title)), song: ids.has(m) ? m : by.get(fold(`${t.artist.split(',')[0]} ${t.title}`)) || (!live && by.get(fold(`${t.artist.split(',')[0]} ${split(t.title).core}`))) || null, wait: ids.has(m) ? null : m || null }; };
  }
}
