// Alla statusmeddelanden: rutor längst upp på det som syns, även över öppna dialoger. Slutar texten med … ligger den kvar tills den byts ut.
const live = new Map(); let box = null, n = 0;
const home = () => [...document.querySelectorAll('dialog[open]')].pop() || document.body;
function stack() {
  if (!box) {
    box = document.createElement('div'); box.id = 'toasts'; box.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) drop(b.dataset.k); };
    document.addEventListener('close', () => { if (box.parentNode !== home()) home().append(box); }, true); // dialogen stängdes: meddelandet är kvar
  }
  if (box.parentNode !== home()) home().append(box); return box;
}
export function drop(k) { const x = live.get(String(k)); if (!x) return; clearTimeout(x.t); x.el.remove(); live.delete(String(k)); }
// key: ett nytt meddelande med samma namn ersätter det gamla
export function toast(text, { bad = false, key } = {}) {
  const t = String(text?.message || text || ''); if (!t) { if (key) drop(key); return; }
  const k = String(key || [...live].find(([, x]) => x.text === t)?.[0] || `m${++n}`); drop(k); const el = document.createElement('p'), wait = t.endsWith('…');
  el.className = `toast ${bad ? 'bad' : wait ? 'wait' : 'ok'}`; el.dataset.k = k; el.setAttribute('role', bad ? 'alert' : 'status'); el.textContent = t; stack().append(el);
  live.set(k, { el, text: t, t: wait ? 0 : setTimeout(() => drop(k), (bad ? 5000 : 3000) + t.length * 50) });
  for (const [i, x] of [...live].slice(0, -3)) if (!x.text.endsWith('…')) drop(i); // högst tre åt gången
}
