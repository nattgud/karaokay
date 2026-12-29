// Frågetecknen: förklaringen visas när man pekar på det, eller trycker. <button class="q" data-q="Texten">?</button>
let tip = null, at = null, held = false, t = 0;
const home = () => [...document.querySelectorAll('dialog[open]')].pop() || document.body;
function hide() { clearTimeout(t); if (!at) return; at.setAttribute('aria-expanded', 'false'); at.removeAttribute('aria-describedby'); tip.remove(); at = null; held = false; }
function show(b) {
  clearTimeout(t); if (at === b) return; hide(); if (!tip) { tip = document.createElement('div'); tip.id = 'tip'; tip.setAttribute('role', 'tooltip'); }
  at = b; tip.textContent = b.dataset.q; home().append(tip); b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-describedby', 'tip');
  const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, W = document.documentElement.clientWidth, H = window.innerHeight;
  tip.style.left = `${Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 - w / 2))}px`; tip.style.top = `${r.bottom + 10 + h > H && r.top - 10 - h > 0 ? r.top - 10 - h : r.bottom + 10}px`;
}
const later = () => { clearTimeout(t); if (!held) t = setTimeout(hide, 200); }, find = (e) => (e.target.closest ? e.target.closest('.q') : null);
document.addEventListener('click', (e) => {
  const b = find(e); if (!b) { if (!e.target.closest?.('#tip')) hide(); return; }
  e.preventDefault(); if (at === b && held) return hide(); show(b); held = true; // preventDefault: annars öppnas även rutan som frågetecknet sitter i
});
document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'mouse') return; const b = find(e); if (b) { if (at !== b) show(b); else clearTimeout(t); } else if (at && e.target.closest?.('#tip')) clearTimeout(t); else if (at) later(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && at) { e.preventDefault(); e.stopPropagation(); hide(); } }, true);
document.addEventListener('scroll', () => { if (at) hide(); }, { capture: true, passive: true }); window.addEventListener('resize', hide);
