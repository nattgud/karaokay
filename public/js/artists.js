// Artisterna i bokstavsordning, och en sida för varje bokstav.
export const NONE = 'Okänd';
const EMPTY = /^[^\p{L}\p{N}]*((unknown|okänd)( artist)?|(no|ingen) artist|artist|none|null|undefined|n\/?a|untitled|various( artists?)?|diverse( artister)?)?[^\p{L}\p{N}]*$/iu, LETTERS = [...'#ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ', NONE], order = new Intl.Collator('sv', { numeric: true });
export const artist = (s) => { const a = String(s.artist ?? '').trim(); return !/[\p{L}\p{N}]/u.test(a) || EMPTY.test(a) ? NONE : a; };
// The Beatles ligger på B, *NSYNC på N och Céline Dion på C
const key = (a) => a.replace(/^[^\p{L}\p{N}]+/u, '').replace(/^the\s+(?=\S)/i, '');
export function letter(a) {
  if (a === NONE) return NONE; const c = [...key(a).normalize('NFC')][0]?.toUpperCase() || '#', x = { Æ: 'Ä', Ø: 'Ö' }[c] || (/[ÅÄÖ]/.test(c) ? c : c.normalize('NFD')[0]); return LETTERS.includes(x) ? x : '#';
}
export const byArtist = (a, b) => LETTERS.indexOf(letter(a)) - LETTERS.indexOf(letter(b)) || order.compare(key(a), key(b)) || order.compare(a, b);
// ABBA och Abba är samma artist. Den vanligaste stavningen visas, och är de lika vanliga den som inte bara har stora bokstäver
const fold = (a) => a.normalize('NFC').toLowerCase(), caps = (a) => (a.match(/\p{Lu}/gu) || []).length, loud = (a) => a === a.toUpperCase();
export function spelling(songs) {
  const m = new Map(); for (const s of songs) { const a = artist(s), k = fold(a), o = m.get(k) || new Map(); m.set(k, o.set(a, (o.get(a) || 0) + 1)); }
  const best = new Map([...m].map(([k, o]) => [k, [...o].sort(([a, n], [b, c]) => c - n || loud(a) - loud(b) || caps(b) - caps(a) || order.compare(a, b))[0][0]])); return (s) => { const a = artist(s); return best.get(fold(a)) || a; };
}
export const letters = (names) => { const has = new Set(names.map(letter)); return LETTERS.filter((x) => has.has(x)); };
export const letterBar = (all, on) => `<nav class="pages abc" aria-label="Bokstäver">${all.map((x) => `<button type="button" data-abc="${x}" aria-label="${x === NONE ? 'Okänd artist' : x === '#' ? 'Siffror och annat' : `Artister på ${x}`}"${x === on ? ' aria-current="page"' : ''}>${x}</button>`).join('')}</nav>`;
