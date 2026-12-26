// Duettens stämmor: vem sjunger vad. 'a' = första sångaren, 'b' = andra, 'ab' = båda.
// Rader kan ha en egen stämma (p) från redigeraren. Annars turas sångarna om, och det som upprepas (refrängen) sjungs ihop.
const key = (l) => l.words.map((w) => w.w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).join(' ');
export function lineParts(lines) {
  const n = {}; for (const l of lines) n[key(l)] = (n[key(l)] || 0) + 1;
  const again = (l) => n[key(l)] > 1 && l.words.length > 2, share = lines.filter(again).length / Math.max(1, lines.length) <= 0.6; // upprepas nästan allt turas man om ändå
  let turn = 0, run = 0, both = false;
  return lines.map((l, i) => {
    const gap = i ? l.t - lines[i - 1].t - lines[i - 1].d : 0, rep = share && again(l);
    if (i && (run >= 2 || gap > 4 || both !== rep) && !rep) { turn = 1 - turn; run = 0; } // byte efter två rader
    both = rep; if (!rep) run++;
    return l.p || (rep ? 'ab' : 'ab'[turn]);
  });
}
// Stämman för varje ton
export function noteParts(song) {
  const { notes } = song, L = song.lyrics || []; let out;
  if (L.length > 3) { const p = lineParts(L); let i = 0; out = notes.map((x) => { while (i + 1 < L.length && L[i + 1].t - 0.25 <= x.t + x.d / 2) i++; return p[i]; }); }
  else { let turn = 0, n = 0; out = notes.map((x, i) => { if (i && x.t - notes[i - 1].t - notes[i - 1].d > 0.45 && n > 5) { turn = 1 - turn; n = 0; } n++; return 'ab'[turn]; }); }
  // Får någon nästan inget att göra sjunger båda allt
  const sum = (c) => notes.reduce((s, x, i) => s + (out[i].includes(c) ? x.d : 0), 0), all = notes.reduce((s, x) => s + x.d, 0);
  return Math.min(sum('a'), sum('b')) < all * 0.2 && !L.some((l) => l.p) ? notes.map(() => 'ab') : out;
}
