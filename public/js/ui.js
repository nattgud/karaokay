export const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const LEVELS = { easy: 'Lätt', normal: 'Medel', hard: 'Svår' };
const RANKS = [[100, 5, 'Legend'], [85, 4, 'Stjärna'], [65, 3, 'Solist'], [45, 2, 'Körsångare'], [20, 1, 'Duschsångare'], [0, 0, 'Uppvärmning']];
export const rank = (n) => { const [, stars, name] = RANKS.find((r) => n >= r[0]); return { stars, name }; };
export const stars = (n) => { const s = rank(n).stars; return `<span class="stars" role="img" aria-label="${s} av 5 stjärnor">${'★'.repeat(s)}<i>${'★'.repeat(5 - s)}</i></span>`; };
// Poängen i ord: grunden i procent och stilen ovanpå
export const parts = (x) => `Ton ${x.hit} % · Takt ${x.time} %${x.style ? ` · Stil +${x.style}` : ''}`;
// Utmärkelser när flera sjungit
export function awards(res) {
  const out = {}; if (res.length < 2) return out;
  for (const [k, name] of [['hit', 'Säkrast träff'], ['time', 'Bäst i takt'], ['pureNotes', 'Renast röst'], ['style', 'Mest stil']]) { const b = res.reduce((a, x) => (x[k] > a[k] ? x : a)); if (b[k] > 0) (out[b.id] ||= []).push(name); }
  return out;
}
