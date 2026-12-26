// Läser UltraStar-filer (.txt) och passar in dem mot den sång som analysen hörde.
const r3 = (x) => Math.round(x * 1000) / 1000, LATIN = 'windows-1252';
export function decode(buf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder(LATIN).decode(buf); } }

export function parse(txt) {
  const h = {}, parts = [[], []]; let p = 0, line = [], base = 0; const num = (x) => parseFloat(String(x ?? '').replace(',', '.'));
  const end = () => { if (line.length) parts[p].push(line); line = []; };
  for (const raw of txt.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    let m;
    if ((m = /^#([^:]+):(.*)$/.exec(raw))) h[m[1].trim().toUpperCase()] = m[2].trim();
    else if ((m = /^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+)(?: (.*))?$/.exec(raw))) line.push({ b: base + +m[2], n: +m[3], m: 60 + +m[4], w: m[5] ?? '', sung: m[1] === ':' || m[1] === '*' }); // F, R och G: fritt eller rap, utan ton
    else if ((m = /^-\s*(-?\d+)(?:\s+(-?\d+))?/.exec(raw))) { end(); if (/^yes$/i.test(h.RELATIVE || '')) base += +(m[2] ?? m[1]); }
    else if ((m = /^P\s*([12])/.exec(raw))) { end(); p = +m[1] - 1; base = 0; }
    else if (/^E\s*$/.test(raw)) { end(); base = 0; }
  }
  end(); const bpm = num(h.BPM), gap = (num(h.GAP) || 0) / 1000; if (!(bpm > 0) || !parts.flat().length) throw new Error('Det här är ingen UltraStar-fil.');
  const beat = 60 / (bpm * 4), duo = parts[1].length > 0, sig = (l) => l.map((x) => `${x.b}:${x.m}`).join(), both = new Set(duo ? parts[0].map(sig).filter((x) => parts[1].some((l) => sig(l) === x)) : []);
  const all = parts.flatMap((ls, i) => ls.filter((l) => !(i && both.has(sig(l)))).map((l) => ({ l, p: duo ? (both.has(sig(l)) ? 'ab' : 'ab'[i]) : null }))).sort((a, b) => a.l[0].b - b.l[0].b);
  const notes = [], lyrics = [];
  for (const { l, p } of all) {
    const words = []; let open = false;
    for (const x of l) {
      const t = gap + x.b * beat, d = Math.max(0.03, x.n * beat), w = x.w.replace(/~/g, '').trim(); if (x.sung && !notes.some((n) => n.p !== p && n.t < t + d - 0.01 && n.t + n.d > t + 0.01)) notes.push({ t, d, m: x.m, p }); // sjunger båda olika samtidigt gäller den som började
      if (words.length && (!w || (open && !/^\s/.test(x.w)))) { const q = words.at(-1); q.w += w; q.d = t + d - q.t; } else if (w) words.push({ t, d, w }); // stavelser blir ord
      open = !/\s$/.test(x.w);
    }
    if (words.length) lyrics.push({ t: words[0].t, d: words.at(-1).t + words.at(-1).d - words[0].t, ...(p ? { p } : {}), words });
  }
  if (!notes.length) throw new Error('Filen har inga toner.');
  return { title: h.TITLE || '', artist: h.ARTIST || '', notes: notes.sort((a, b) => a.t - b.t).map(({ p, ...n }) => n), lyrics };
}

// Hittar förskjutning, tonhöjd och hastighet som bäst stämmer med den uppmätta sången. match: andel av tonerna som då träffar.
export function fit(song, us) {
  const { hop, midi } = song.contour || {}; if (!midi) throw new Error('Låten saknar uppmätt sång. Analysera om den först.');
  const P = us.notes.filter((n) => n.d >= 0.08).flatMap((n) => [0.12, 0.5, 0.88].map((f) => ({ t: n.t + n.d * f, m: n.m }))), T0 = us.notes[0].t, tune = song.tuning || 0, bins = new Float64Array(12); let best = { hit: -1 };
  const test = (off, k, list) => { bins.fill(0); for (const x of P) { const v = midi[Math.round((T0 + (x.t - T0) * k + off) / hop)]; if (v == null) continue; const e = v - tune - x.m, q = Math.round(e); bins[((q % 12) + 12) % 12] += 1 - Math.abs(e - q) * 0.5; } for (let i = 0; i < 12; i++) { const hit = bins[i] - (i ? P.length * 0.03 : 0); if (list && i === best.up && hit > best.hit * 0.995) list.push(off); if (hit > best.hit) best = { hit, off, k, up: i }; } };
  for (let o = -90; o <= 90; o += 0.06) test(o, 1);
  for (let round = 0; round < 2; round++) { const { off, k } = best, a = round ? 0.0004 : 0.006, s = round ? 0.0001 : 0.0005; for (let q = -a; q <= a + 1e-9; q += s) for (let o = -0.6; o <= 0.6; o += round ? 0.02 : 0.06) test(off + o, k + q); }
  const { k, up } = best, same = []; for (let o = -0.3; o <= 0.3; o += 0.01) test(best.off + o, k, same); const off = same.length ? (same[0] + same.at(-1)) / 2 : best.off; // lika bra lägen: ta mitten
  const at = (t) => T0 + (t - T0) * k + off; let n = 0;
  const diff = []; for (const x of P) { const v = midi[Math.round(at(x.t) / hop)]; if (v == null) continue; const e = v - tune - x.m - up, o = Math.round(e / 12) * 12; if (Math.abs(e - o) < 1) { n++; diff.push(o); } }
  const oct = diff.sort((a, b) => a - b)[diff.length >> 1] || 0, D = song.duration, keep = (x) => at(x.t) >= 0 && at(x.t + x.d) <= D, mv = (x) => ({ ...x, t: r3(at(x.t)), d: r3(Math.max(0.03, x.d * k)) });
  return { match: n / P.length, shift: off, up: up > 6 ? up - 12 : up, notes: us.notes.filter(keep).map((x) => ({ ...mv(x), m: Math.max(24, Math.min(100, x.m + up + oct)), e: 1 })), lyrics: us.lyrics.filter(keep).map((l) => ({ ...mv(l), words: l.words.map(mv) })) };
}
