// Finns låten redan, kanske med ett lite annat namn eller i en annan version? Säger bara till, det är spelaren som bestämmer.
import { fold, split, version } from './versions.js';

const tight = (x) => x.replace(/ /g, ''), SMALL = /\b(the|a|an|and|n|och|en|ett)\b/g, slim = (x) => fold(x).replace(SMALL, ' ').replace(/\s+/g, ' ').trim() || fold(x), uniq = (l) => [...new Set(l.filter(Boolean))];
const GUEST = /\s*[([]?\b(?:feat|ft|featuring)\b\.?.*$/i;
// "(I Can't Get No) Satisfaction - Remastered" -> med och utan parentesen
export function titles(title) {
  const t = String(title || '').replace(GUEST, '').trim() || String(title || ''), head = t.split(/\s+[-–—]\s+/)[0], out = [split(t).core, /^[([]/.test(t) ? head : '', head.replace(/^\s*[([][^)\]]*[)\]]\s*/, '').replace(/\s*[([].*$/, '')]; return uniq(out.map(slim));
}
// "Queen & David Bowie" -> hela namnet och var och en
export const people = (artist) => { const a = String(artist || ''), l = a.split(/\s*[,;/+]\s*|\s+(?:&|and|och|feat\.?|ft\.?|featuring|with|med|x|vs\.?)\s+/i); return uniq([a, ...l].map((x) => tight(slim(x)))).filter((x) => x.length > 1 && !/^(unknown|unknownartist|okand|okandartist|variousartists|friends|band)$/.test(x)); };
const digits = (x) => (x.match(/\d+|(iii?|iv)$/g) || []).join(); // del 1 och del 2 är olika låtar
// Så många bokstäver får skilja, ett stavfel eller två
export function near(a, b) {
  const most = Math.min(a.length, b.length) < 6 ? 0 : Math.max(a.length, b.length) < 12 ? 1 : 2; if (a === b) return true; if (Math.abs(a.length - b.length) > most || !most || digits(a) !== digits(b)) return false;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); if (Math.min(...q) > most) return false; p = q; } return p[b.length] <= most;
}
// Den ena titeln är en del av den andra: Jag vill vara din, Jag vill vara din Margareta
const inside = (a, b) => { const [s, l] = a.length < b.length ? [a, b] : [b, a]; return tight(s).length >= 8 && digits(s) === digits(l) && ` ${l} `.includes(` ${s} `); };
const add = (m, k, v) => (m.has(k) ? m.get(k).push(v) : m.set(k, [v]));

// songs: [{ id, title, artist }]. Ger find(artist, title) -> { same, like }: same är samma låt i samma version, like är de som liknar
export function shelf(songs) {
  const T = new Map(), P = new Map(), W = new Map(), all = songs.map((s) => ({ s, t: titles(s.title), p: people(s.artist), v: version(s.title), live: split(s.title).kinds.includes('live') }));
  for (const x of all) { for (const t of x.t) add(T, tight(t), x); for (const p of x.p) add(P, p, x); }
  const related = (a, b) => a.some((x) => b.some((y) => near(x, y)));
  const find = (artist, title) => {
    const t = titles(title), p = people(artist), v = version(title), live = split(title).kinds.includes('live'), hit = new Map(), put = (x, w) => hit.set(x, Math.max(hit.get(x) || 0, w));
    for (const k of t) for (const x of T.get(tight(k)) || []) { const known = p.length && x.p.length; if (known && related(p, x.p)) put(x, x.v === v && !live && !x.s.soon ? 4 : 3); else if (!known || (tight(k).length >= 12 && k.includes(' '))) put(x, 1); } // samma långa titel med någon annan är oftast en cover
    for (const k of p) for (const x of P.get(k) || []) if (!hit.has(x) && t.some((a) => x.t.some((b) => near(tight(a), tight(b)) || inside(a, b)))) put(x, 2);
    const l = [...hit].sort((a, b) => b[1] - a[1]); return { same: l[0]?.[1] === 4 ? l[0][0].s : null, like: l.map(([x, w]) => ({ ...x.s, w })) };
  };
  // Ett klipp på YouTube: både titeln och artisten ska stå i klippets namn, eller artisten i kanalens
  for (const x of all) for (const t of x.t) if (tight(t).length > 2) add(W, t.split(' ')[0], [t, x]);
  const clip = (name, channel) => {
    const n = ` ${slim(name)} `, chan = tight(slim(channel || '')), out = new Map();
    for (const w of new Set(n.trim().split(' '))) for (const [t, x] of W.get(w) || []) if (n.includes(` ${t} `) && x.p.some((p) => tight(n.replace(` ${t} `, ' | ')).includes(p) || (p.length > 3 && chan.includes(p)))) out.set(x, Math.max(out.get(x) || 0, t.length));
    return [...out].sort((a, b) => b[1] - a[1]).map(([x]) => x.s);
  };
  return { find, clip };
}
// Det som visas: högst två, med artisten bara när den är en annan
export const names = (l, artist) => l.slice(0, 2).map((s) => { const p = people(artist), q = people(s.artist); return p.length && q.length && !p.some((x) => q.some((y) => near(x, y))) ? `${s.title} med ${s.artist}` : s.title; }).map((x, i) => (l[i].soon ? `${x} (på väg in)` : x));
// Låtar som väntar i kön räknas också. Finns artisten inte för sig står den först i klippets namn
export const coming = (jobs) => jobs.filter((j) => j.kind === 'song' && !j.data.group && !j.data.from && ['queued', 'active'].includes(j.state)).map((j) => { const { songId, artist, name, title } = j.data, m = !name && /^(.+?)\s+[-–—]\s+(.+)$/.exec(title || ''); return { id: songId, artist: artist || m?.[1] || '', title: name || m?.[2] || title || '', soon: true }; });
// Dubletter i biblioteket: { id: { n, sure } }, där n är paret och sure att det är samma låt och inte bara ett liknande namn. Andra versioner, som live, är inga dubletter
export function twins(songs) {
  const { find } = shelf(songs), up = new Map(songs.map((s) => [s.id, s.id])), root = (x) => { while (up.get(x) !== x) x = up.get(x); return x; }, sure = new Set(), out = {};
  for (const s of songs) for (const x of find(s.artist, s.title).like) if (x.id !== s.id && x.w > 1 && version(x.title) === version(s.title)) { up.set(root(x.id), root(s.id)); if (x.w > 2) sure.add(s.id).add(x.id); }
  const m = new Map(); for (const s of songs) add(m, root(s.id), s.id); const l = [...m.values()].filter((g) => g.length > 1), certain = (g) => g.every((id) => sure.has(id)); l.sort((a, b) => certain(b) - certain(a)).forEach((g, i) => { for (const id of g) out[id] = { n: i + 1, sure: certain(g) }; }); return out;
}
