// Menyn där man väljer genre. Tomt värde betyder att spelet väljer själv.
import { esc } from './ui.js';
import { BASE } from './net.js';

const NEW = '\n';
// s: { genre, auto }. auto finns bara när någon har valt genren själv.
export async function genres(sel, s) {
  const fill = (list, v) => { const all = [...new Set([...list, ...(v ? [v] : [])])].sort((a, b) => a.localeCompare(b, 'sv')); sel.innerHTML = `<option value="">Automatisk (${esc(s.auto || s.genre || 'Övrigt')})</option>${all.map((g) => `<option>${esc(g)}</option>`).join('')}<option value="${NEW}">Annan …</option>`; sel.value = last = v; };
  let last = '', list = []; fill(list, s.auto ? s.genre : '');
  sel.onchange = () => { if (sel.value !== NEW) { last = sel.value; return; } const v = (prompt('Vad heter genren?') || '').trim().slice(0, 40); if (v) fill(list, list.find((g) => g.toLowerCase() === v.toLowerCase()) || v); else sel.value = last; };
  const r = await fetch(`${BASE}genres`).catch(() => null); if (r?.ok) { list = await r.json(); if (sel.value !== NEW) fill(list, last); }
}
