// Mappimport: parar ihop ljudfiler och UltraStar-filer i en mapp.
const AUDIO = /\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i, SKIP = /\[(instr|voc|vocals|instrumental)\]|\((instrumental|karaoke)\)/i;
export const norm = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const dir = (p) => p.slice(0, p.lastIndexOf('/') + 1), base = (p) => p.slice(p.lastIndexOf('/') + 1), stem = (p) => base(p).replace(/\.[^.]+$/, '').toLowerCase();
export const kind = (p) => (AUDIO.test(p) && !SKIP.test(base(p)) && !base(p).startsWith('.') ? 'audio' : /\.txt$/i.test(p) ? 'txt' : null);
export const head = (t) => { const h = {}; for (const m of t.slice(0, 8000).matchAll(/^\uFEFF?#([^:\r\n]+):(.*)$/gm)) h[m[1].trim().toUpperCase()] = m[2].trim(); return h.BPM && h.TITLE ? h : null; };

// audio: [sökväg], txts: [{ path, text }], songs: låtarna som redan finns
export function match(audio, txts, songs) {
  const used = new Set(), make = [], attach = [], lost = [], byDir = new Map(), byName = new Map(); for (const a of audio) { (byDir.get(dir(a)) || byDir.set(dir(a), []).get(dir(a))).push(a); if (!byName.has(norm(base(a)))) byName.set(norm(base(a)), a); }
  const have = new Map(songs.map((s) => [norm(`${s.artist} ${s.title}`), s.id]));
  for (const { path, text } of txts) {
    const h = head(text); if (!h) continue; const near = byDir.get(dir(path)) || [], want = (h.AUDIO || h.MP3 || '').toLowerCase(), name = [h.ARTIST, h.TITLE].filter(Boolean).join(' - '), n = norm(`${h.ARTIST || ''} ${h.TITLE}`);
    const a = near.find((x) => base(x).toLowerCase() === want) || near.find((x) => stem(x) === stem(path)) || (near.length === 1 && dir(path).split('/').length > 2 ? near[0] : null) || byName.get(n) || null, id = have.get(n);
    if (id) { attach.push({ id, name, text }); if (a) used.add(a); } else if (a && !used.has(a)) { used.add(a); make.push({ audio: a, name, text }); } else if (!a) lost.push(name);
  }
  for (const a of audio) if (!used.has(a)) { const name = base(a).replace(/\.[^.]+$/, ''); if (!have.has(norm(name))) make.push({ audio: a, name, text: null }); }
  return { make, attach, lost };
}
