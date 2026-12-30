// Ett YouTube-klipp att välja, i spelet och i adminpanelen
import { esc, fmt } from './ui.js';
const many = (n) => { const [d, w] = n >= 1e9 ? [1e9, 'miljarder'] : n >= 1e6 ? [1e6, 'miljoner'] : n >= 1e4 ? [1e3, 'tusen'] : [1, '']; const x = n / d; return `${(d > 1 && x < 10 ? Math.round(x * 10) / 10 : Math.round(x)).toLocaleString('sv-SE')} ${w}`.trim(); };
// Kanalen, längden, visningarna och sådant som skiljer klippet från originalet. t: låten det ska passa, om den är känd
// Liknande låtar som redan finns. Bara en upplysning: det kan vara en annan version man vill ha
export const likes = (x) => (x.like?.length ? `<em class="like">Finns kanske redan: ${esc(x.like.join(' och '))}</em>` : '');
export function facts(h, t) {
  const d = t?.duration && h.duration ? Math.round(h.duration - t.duration) : null, long = h.duration > 600;
  return `<small>${esc(h.channel)}${h.real ? ' <em class="real">Verifierad kanal</em>' : ''}</small><small>${[h.duration && fmt(h.duration), h.views ? `${many(h.views)} visningar` : ''].filter(Boolean).join(' · ')}</small>${long || d !== null || h.tags?.length ? `<span class="tags">${long ? '<i class="odd">För lång, högst 10 minuter</i>' : d === null ? '' : Math.abs(d) <= 4 ? '<i class="same">Samma längd som originalet</i>' : `<i>${Math.abs(d) < 60 ? `${Math.abs(d)} s` : `${fmt(Math.abs(d))} min`} ${d > 0 ? 'längre' : 'kortare'} än originalet</i>`}${(h.tags || []).map((x) => `<i class="odd">${esc(x)}</i>`).join('')}</span>` : ''}${t ? '' : likes(h)}`;
}
export const ytPage = (yt) => `https://www.youtube.com/watch?v=${encodeURIComponent(yt)}`;
// had: klippet går inte att välja, true eller orsaken
export function card(h, t, word, had) { return `<article class="video${had ? ' had' : ''}"><button class="shot" type="button" data-hear="${esc(h.yt)}" aria-label="Lyssna på ${esc(h.title)}"><img src="${esc(h.image)}" alt="" loading="lazy"><span aria-hidden="true">▶</span></button><div class="about"><b>${esc(h.title)}</b>${facts(h, t)}</div><div class="do"><button class="btn" type="button" data-hear="${esc(h.yt)}">Lyssna</button><a class="btn" href="${ytPage(h.yt)}" target="_blank" rel="noopener">YouTube</a><button class="btn main" type="button" data-v="${esc(h.yt)}" ${had || h.duration > 600 ? 'disabled' : ''}>${had ? (had === true ? 'Finns redan' : had) : word}</button></div></article>`; }
// Spelar klippet där man står. Trycker man på ett annat byts det direkt, och samma igen stänger det. at: raden, all: listan den ligger i
const shut = (at, all) => { const same = at.querySelector('.film'); for (const f of all.querySelectorAll('.film')) { for (const x of f.querySelectorAll('audio')) x.pause(); f.remove(); } return !!same; };
export function play(at, all, yt) {
  if (shut(at, all)) return;
  at.insertAdjacentHTML('beforeend', `<div class="film"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}?autoplay=1&playsinline=1&rel=0" title="Videon på YouTube" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`);
}
// En uppladdad låt: sången och musiken är två filer, så rösten följer med när musiken spelas, pausas och flyttas
export async function sound(at, all, id, base) {
  if (shut(at, all)) return; at.insertAdjacentHTML('beforeend', '<div class="film own"><audio controls></audio><audio></audio></div>'); const box = at.lastElementChild, [a, v] = box.children, u = `${base}songs/${encodeURIComponent(id)}/`;
  const r = await fetch(`${u}song.json`); if (!r.ok) throw new Error('Låten gick inte att hämta'); const j = await r.json(); if (!box.isConnected) return;
  a.onplay = a.onseeked = a.onpause = () => { v.currentTime = a.currentTime; if (a.paused) v.pause(); else v.play().catch(() => {}); }; a.ontimeupdate = () => { if (!a.isConnected) { a.pause(); v.pause(); } }; // raden ritades om
  v.src = `${u}${j.files.vocals}?v=${j.v || 1}`; a.src = `${u}${j.files.backing}?v=${j.v || 1}`; a.currentTime = Math.max(0, (j.lyrics?.[0]?.t || 0) - 2); await a.play().catch((e) => { if (e.name === 'NotSupportedError') throw new Error('Datorn där låten ligger går inte att nå'); });
}
