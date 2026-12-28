// Låtar med färdiga toner: öppna samlingar av UltraStar-filer på GitHub (toner och text skrivna för hand, inget ljud).
// Hämtas en gång till datamappen och visas som en egen lista. Ljudet kommer från YouTube när någon väljer en låt.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { gunzipSync } from 'zlib';
import { decode, parse } from '../public/js/ultrastar.js';
import { fold, split, version } from './versions.js';

const PACKS = ['razzertronic/usdx-songs', 'derco0n/UltrastarSongs'], SINGLE = ['Vasil-Pahomov/UltraStarSongs']; // den sista har även ljud och är stor, så där hämtas bara textfilerna
const get = async (u, max) => { const r = await fetch(u, { headers: { 'user-agent': 'karaokay' }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`${r.status} från ${new URL(u).host}`); const b = Buffer.from(await r.arrayBuffer()); if (b.length > max) throw new Error('Filen är för stor'); return b; };
const main = (t) => fold(split(t).core), who = (a) => fold(String(a).split(/,|\b(?:feat|ft)\b\.?/i)[0]).replace(/^the /, '');

// Textfilerna i ett tar.gz-arkiv
export function* untar(gz) {
  const b = gunzipSync(gz, { maxOutputLength: 200e6 }), str = (a, n) => b.toString('utf8', a, a + n).replace(/\0.*$/s, ''); let long = null;
  for (let p = 0; p + 512 <= b.length && b[p]; ) {
    const size = parseInt(str(p + 124, 12).trim(), 8) || 0, type = String.fromCharCode(b[p + 156]), pre = str(p + 345, 155), data = b.subarray(p + 512, p + 512 + size), name = long || (pre ? `${pre}/` : '') + str(p, 100); p += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') { long = /\d+ path=(.*)\n/.exec(data.toString('utf8'))?.[1] || null; continue; } if (type === 'g') continue; long = null; if (/\.txt$/i.test(name) && size < 300e3 && (type === '0' || type === '\0')) yield data;
  }
}

export class Ready {
  constructor(dir, load = get) { this.dir = dir; this.get = load; this.set([]); try { this.set(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'))); } catch {} }
  set(l) { this.list = l; this.by = new Map(l.map((x) => [x.id, x])); this.keys = new Map(l.map((x) => [`${who(x.artist)}|${main(x.title)}`, x])); }
  async start(again = 3600000) { if (this.list.length) return; try { const n = await this.fetch(); console.log(`Hämtade ${n} låtar med färdiga toner`); } catch (e) { console.log(`Färdiga toner gick inte att hämta: ${e.message}`); setTimeout(() => this.start(again), again).unref(); } }
  async fetch() {
    const all = []; let err = null; for (const r of PACKS) try { all.push(...untar(await this.get(`https://codeload.github.com/${r}/tar.gz/HEAD`, 30e6))); } catch (e) { err = e; } if (err) throw err;
    for (const r of SINGLE) try { const t = JSON.parse(await this.get(`https://api.github.com/repos/${r}/git/trees/HEAD?recursive=1`, 5e6)).tree.filter((x) => /\.txt$/i.test(x.path) && x.size < 300e3).slice(0, 300); await Promise.all(Array.from({ length: 5 }, async () => { for (let x; (x = t.shift()); ) all.push(await this.get(`https://raw.githubusercontent.com/${r}/HEAD/${x.path.split('/').map(encodeURIComponent).join('/')}`, 300e3)); })); } catch (e) { console.log(`${r}: ${e.message}`); } // en bonus: resten räcker
    return this.keep(all);
  }
  keep(bufs) {
    const l = new Map(), clean = (x) => String(x).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 150); fs.mkdirSync(this.dir, { recursive: true });
    for (const b of bufs) { let u; const text = decode(b); try { u = parse(text); } catch { continue; } const title = clean(String(u.title).replace(/\s*[([][^)\]]*(?:karaoke|minus|минус|backing|video|-2|P1)[^)\]]*[)\]]/gi, '')), artist = clean(u.artist), k = `${who(artist)}|${main(title)}`, e = u.notes.at(-1), end = Math.round(e.t + e.d); if (!title || !artist || !u.lyrics.length || end < 45 || end > 590 || l.has(k)) continue;
      const id = `us-${crypto.createHash('sha256').update(k).digest('hex').slice(0, 16)}`; fs.writeFileSync(path.join(this.dir, `${id}.txt`), text); l.set(k, { id, title, artist, duration: end, ready: true }); }
    if (!l.size) throw new Error('Samlingarna var tomma'); const s = [...l.values()].sort((a, b) => a.artist.localeCompare(b.artist, 'sv', { sensitivity: 'base' }) || a.title.localeCompare(b.title, 'sv')), f = path.join(this.dir, 'index.json'); fs.writeFileSync(`${f}.part`, JSON.stringify(s)); fs.renameSync(`${f}.part`, f); this.set(s); return s.length;
  }
  track(id) { return this.by.get(id); }
  find(artist, title) { if (version(title)) return null; /* tonerna är originalets */ return this.keys.get(`${who(artist)}|${main(title)}`) || null; }
  text(id) { return this.by.has(id) ? fs.readFileSync(path.join(this.dir, `${id}.txt`), 'utf8') : null; }
}
