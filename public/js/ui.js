import { points, num } from './points.js';
export const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const togo = (s) => (s === undefined ? '' : s < 15 ? 'strax klar' : s < 90 ? `ca ${Math.max(20, Math.round(s / 10) * 10)} s kvar` : `ca ${Math.round(s / 60)} min kvar`); // ungefär, så att siffran inte hoppar
export const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const LEVELS = { easy: 'Lätt', normal: 'Medel', hard: 'Svår' };
const RANKS = [[92, 5, 'Legend'], [75, 4, 'Stjärna'], [55, 3, 'Solist'], [35, 2, 'Körsångare'], [15, 1, 'Duschsångare'], [0, 0, 'Uppvärmning']];
export const rank = (n) => { const [, stars, name] = RANKS.find((r) => n >= r[0]); return { stars, name }; };
export const stars = (n) => { const s = rank(n).stars; return `<span class="stars" role="img" aria-label="${s} av 5 stjärnor">${'★'.repeat(s)}<i>${'★'.repeat(5 - s)}</i></span>`; };
// Poängen i ord: så mycket som var rätt, och bonusen för stil och vibrato
export const sofar = (s, sum) => ({ ...s, style: s.total ? (s.style * sum) / s.total : 0 }); // mitt i låten: bonusen man samlat hittills
export const parts = (x, level) => `${x.pct} % rätt · Ton ${x.hit} · Takt ${x.time}${x.style ? ` · Bonus +${num(points(x.style, level))} p` : ''}`;
// Utmärkelser när flera sjungit
export function awards(res) {
  const out = {}; if (res.length < 2) return out;
  for (const [k, name] of [['hit', 'Säkrast träff'], ['time', 'Bäst i takt'], ['pureNotes', 'Renast röst'], ['style', 'Mest stil']]) { const b = res.reduce((a, x) => (x[k] > a[k] ? x : a)); if (b[k] > 0) (out[b.id] ||= []).push(name); }
  return out;
}
