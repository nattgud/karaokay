// Redigeraren: rätta melodi, ackord och sångtext i en analyserad låt.
import { chordTones, NAMES } from './chords.js';
import { $, esc, fmt } from './ui.js';
import { lineParts } from './parts.js';
import { Net } from './net.js';
import { place } from './align.js';
import { parse, fit, decode } from './ultrastar.js';
const BASE = new URL('.', location.href.split(/[?#]/)[0]).pathname, id = new URLSearchParams(location.search).get('id') || '', cv = $('#roll'), g = cv.getContext('2d');
let loose = new Set(), s = null, t = 0, sel = null, undo = [], dirty = false, ac = null, buf = {}, src = [], gain = {}, playing = false, from = 0, at0 = 0, drag = null, lo = 48, hi = 72, view = 0, beep = 0, tap = { at: 0 };
const msg = (m) => { $('#msg').textContent = m; }, r3 = (x) => Math.round(x * 1000) / 1000, zoom = () => +$('#zoom').value, TOP = 26;
const snap = () => { undo.push(JSON.stringify([s.notes, s.chords, s.lyrics])); if (undo.length > 100) undo.shift(); change(); }, change = () => { dirty = true; $('#save').disabled = false; $('#undo').disabled = !undo.length; };

async function load() {
  const r = await fetch(`${BASE}songs/${encodeURIComponent(id)}/song.json`, { cache: 'no-store' }); if (!r.ok) return msg(r.status === 403 ? 'Logga in på startsidan först.' : 'Låten finns inte.');
  s = await r.json(); s.lyrics ||= []; $('#title').value = s.title; $('#artist').value = s.artist || ''; $('#scrub').max = s.duration; document.title = `${s.title} – Karaokay`;
  $('#key').innerHTML = [0, 1].map((m) => NAMES.map((n, i) => `<option value="${i}:${m}">${n} ${m ? 'moll' : 'dur'}</option>`).join('')).join(''); const [n, m] = s.key.name.split(' '); $('#key').value = `${NAMES.indexOf(n)}:${m === 'moll' ? 1 : 0}`;
  const a = s.notes.map((x) => x.m); lo = Math.min(...a) - 4; hi = Math.max(...a) + 4; lines(); requestAnimationFrame(draw);
}
// ---------- Ljud ----------
async function audio() { if (ac) return; ac = new AudioContext(); msg('Laddar ljudet …'); for (const k of ['backing', 'vocals']) { const b = await fetch(`${BASE}songs/${id}/${s.files[k]}?v=${s.v || 1}`).then((r) => r.arrayBuffer()); buf[k] = await ac.decodeAudioData(b); gain[k] = ac.createGain(); gain[k].connect(ac.destination); } gain.mel = ac.createGain(); gain.mel.connect(ac.destination); vol(); msg(''); }
const vol = () => { if (!gain.mel) return; gain.vocals.gain.value = +$('#vv').value; gain.backing.gain.value = +$('#vb').value; gain.mel.gain.value = +$('#vm').value; };
async function play() { if (playing) return stop(); await audio(); await ac.resume(); if (t >= s.duration - 0.1) t = 0; from = t; at0 = ac.currentTime + 0.05; src = ['backing', 'vocals'].map((k) => { const n = ac.createBufferSource(); n.buffer = buf[k]; n.connect(gain[k]); n.start(at0, from); return n; }); beep = s.notes.findIndex((n) => n.t >= t); if (beep < 0) beep = s.notes.length; playing = true; $('#play').textContent = 'Pausa'; }
function stop() { if (!playing) return; playing = false; for (const n of src) try { n.stop(); } catch {} src = []; $('#play').textContent = 'Spela'; }
function tone(m, when, d) { const o = ac.createOscillator(), v = ac.createGain(); o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((m + (s.tuning || 0) - 69) / 12); v.gain.setValueAtTime(0, when); v.gain.linearRampToValueAtTime(0.4, when + 0.01); v.gain.setValueAtTime(0.4, when + Math.max(0.02, d - 0.03)); v.gain.linearRampToValueAtTime(0, when + d); o.connect(v); v.connect(gain.mel); o.start(when); o.stop(when + d + 0.02); src.push(o); }
const seek = (x) => { const p = playing; stop(); t = Math.max(0, Math.min(s.duration, x)); if (p) play(); };
// ---------- Ritning ----------
const X = (u) => (u - view) * zoom(), U = (x) => view + x / zoom(), row = () => (cv.clientHeight - TOP) / (hi - lo + 1), Y = (m) => TOP + (hi - m) * row(), M = (y) => hi - Math.floor((y - TOP) / row());
function draw() {
  requestAnimationFrame(draw); const W = cv.clientWidth, H = cv.clientHeight, d = devicePixelRatio || 1; if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
  if (playing) { t = from + Math.max(0, ac.currentTime - at0); if (t >= s.duration) stop(); while (beep < s.notes.length && s.notes[beep].t < t + 0.15) { const n = s.notes[beep++], w = at0 + n.t - from; if (w > ac.currentTime - 0.02) tone(n.m, Math.max(ac.currentTime, w), n.d); } }
  if (!drag) view = Math.max(-0.3, t - W / zoom() * 0.35); $('#time').textContent = `${fmt(t)}.${Math.floor((t % 1) * 10)}`; if (document.activeElement !== $('#scrub')) $('#scrub').value = t;
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); const h = row(), scale = new Set(s.key.pcs), end = U(W);
  for (let m = lo; m <= hi; m++) { const pc = ((m % 12) + 12) % 12; if (scale.has(pc)) { g.fillStyle = pc === s.key.pcs[0] ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.035)'; g.fillRect(0, Y(m), W, h - 1); } if (h > 9) { g.fillStyle = 'rgba(255,255,255,.35)'; g.font = `${Math.min(11, h)}px system-ui`; g.textBaseline = 'middle'; g.fillText(NAMES[pc], 4, Y(m) + h / 2); } }
  g.fillStyle = 'rgba(255,255,255,.08)'; for (const b of s.beats) if (b > view && b < end) g.fillRect(X(b), TOP, 1, H);
  g.font = '700 13px system-ui'; g.textBaseline = 'middle'; for (const c of s.chords) { if (c.t + c.d < view || c.t > end) continue; g.fillStyle = 'rgba(255,210,63,.6)'; g.fillRect(X(c.t), 0, 1, TOP); if (c.d * zoom() > g.measureText(c.name).width + 6) { g.fillStyle = '#ffd23f'; g.fillText(c.name, Math.max(2, X(c.t) + 4), TOP / 2); } }
  if (s.contour) { g.strokeStyle = 'rgba(46,196,255,.7)'; g.lineWidth = 1.5; g.beginPath(); let on = false; const a = Math.max(0, Math.floor(view / s.contour.hop)); for (let i = a; i < s.contour.midi.length && i * s.contour.hop < end; i++) { const v = s.contour.midi[i]; if (v === null) { on = false; continue; } const x = X(i * s.contour.hop), y = Y(v - (s.tuning || 0)) + h / 2; on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; } g.stroke(); }
  for (const n of s.notes) { if (n.t + n.d < view || n.t > end) continue; g.fillStyle = n === sel ? '#ffd23f' : 'rgba(255,255,255,.75)'; g.fillRect(X(n.t), Y(n.m) + 1, Math.max(3, n.d * zoom() - 1), h - 2); }
  g.fillStyle = '#ff4d6d'; g.fillRect(X(t), 0, 2, H); $('#del').disabled = $('#split').disabled = !sel; const k = s.lyrics.findIndex((l) => l.t <= t && t < l.t + l.d); if (k !== draw.k) { draw.k = k; document.querySelectorAll('.line').forEach((e, i) => e.classList.toggle('on', i === k)); }
}
// ---------- Mus och tangenter ----------
const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, hit = (x, y) => s.notes.find((n) => x >= X(n.t) - 4 && x <= X(n.t + n.d) + 4 && Math.abs(y - Y(n.m) - row() / 2) < Math.max(8, row() / 2 + 1));
cv.onpointerdown = (e) => {
  if (!s) return; const [x, y] = pos(e); cv.focus();
  if (y < TOP) { const c = s.chords.find((k) => U(x) >= k.t && U(x) < k.t + k.d); if (!c) return; const n = prompt('Ackord, till exempel C, Am, G7 eller Fmaj7:', c.name)?.trim(); if (!n || n === c.name) return; if (!chordTones(n)) return msg(`Känner inte till ackordet ${n}.`); msg(''); snap(); c.name = n; c.pcs = chordTones(n); return; }
  const n = hit(x, y); if (!n) { const now = performance.now(); tap = now - tap.at < 450 ? { ...tap, twice: true } : { at: now, u: U(x), m: M(y) }; } // dubbelklick: platsen vid första klicket gäller, för sedan rullar vyn
  sel = n || null; cv.setPointerCapture(e.pointerId); if (!n) { drag = { pan: true, x, t, moved: false }; stop(); return; }
  const right = X(n.t + n.d) - x, left = x - X(n.t), edge = n.d * zoom() > 18; drag = { n, x, y, t: n.t, d: n.d, m: n.m, mode: edge && right < 7 ? 'r' : edge && left < 7 ? 'l' : 'move', moved: false };
};
cv.onpointermove = (e) => {
  if (!drag) return; const [x, y] = pos(e), dx = (x - drag.x) / zoom(); if (!drag.moved && Math.hypot(x - drag.x, y - (drag.y ?? y)) < 4) return;
  if (drag.pan) { drag.moved = true; t = Math.max(0, Math.min(s.duration, drag.t - dx)); view = Math.max(-0.3, t - cv.clientWidth / zoom() * 0.35); return; }
  if (!drag.moved) { snap(); drag.moved = true; } const n = drag.n; n.e = 1;
  if (drag.mode === 'r') n.d = r3(Math.max(0.05, drag.d + dx)); else if (drag.mode === 'l') { const u = Math.max(0, Math.min(drag.t + drag.d - 0.05, drag.t + dx)); n.t = r3(u); n.d = r3(drag.t + drag.d - u); } else { n.t = r3(Math.max(0, Math.min(s.duration - n.d, drag.t + dx))); n.m = Math.max(24, Math.min(100, drag.m - Math.round((y - drag.y) / row()))); }
};
cv.onpointerup = (e) => { if (drag?.pan && !drag.moved && !tap.twice) seek(U(pos(e)[0])); if (drag?.moved && drag.n) s.notes.sort((a, b) => a.t - b.t); drag = null; }; cv.onpointercancel = () => { drag = null; };
cv.ondblclick = (e) => { const [, y] = pos(e); if (y < TOP || !tap.twice) return; snap(); sel = { t: r3(Math.max(0, tap.u)), d: 0.4, m: Math.max(24, Math.min(100, tap.m)), e: 1 }; s.notes.push(sel); s.notes.sort((a, b) => a.t - b.t); };
const del = () => { if (!sel) return; snap(); s.notes = s.notes.filter((n) => n !== sel); sel = null; }, back = () => { const u = undo.pop(); if (!u) return; [s.notes, s.chords, s.lyrics] = JSON.parse(u); sel = null; $('#undo').disabled = !undo.length; lines(); };
$('#split').onclick = () => { if (!sel) return; snap(); const m = t > sel.t + 0.05 && t < sel.t + sel.d - 0.05 ? t - sel.t : sel.d / 2, b = { ...sel, t: r3(sel.t + m), d: r3(sel.d - m), e: 1 }; sel.d = r3(m); s.notes.push(b); s.notes.sort((x, y) => x.t - y.t); };
$('#del').onclick = del; $('#undo').onclick = back; $('#play').onclick = play; for (const k of ['#vv', '#vb', '#vm']) $(k).oninput = vol; $('#scrub').oninput = (e) => seek(+e.target.value); $('#scrub').onchange = (e) => e.target.blur();
addEventListener('keydown', (e) => {
  if (!s) return; if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); return save(); } if (/^(INPUT|SELECT|BUTTON|A)$/.test(e.target.tagName) && e.target.type !== 'range') return;
  if (e.key === ' ') { e.preventDefault(); play(); } else if (e.key === 'Delete' || e.key === 'Backspace') del(); else if ((e.ctrlKey || e.metaKey) && e.key === 'z') back();
  else if (sel && e.key.startsWith('Arrow') && e.target.type !== 'range') { e.preventDefault(); snap(); sel.e = 1; if (e.key === 'ArrowUp') sel.m += e.shiftKey ? 12 : 1; if (e.key === 'ArrowDown') sel.m -= e.shiftKey ? 12 : 1; if (e.key === 'ArrowLeft') sel.t = r3(Math.max(0, sel.t - 0.02)); if (e.key === 'ArrowRight') sel.t = r3(sel.t + 0.02); sel.m = Math.max(24, Math.min(100, sel.m)); }
});
// ---------- Sångtext ----------
const text = (l) => l.words.map((w) => w.w).join(' ');
const PART = { '': 'Auto', a: 'Sångare 1', b: 'Sångare 2', ab: 'Båda' };
function lines() { draw.k = -2; const auto = lineParts(s.lyrics.map(({ p, ...l }) => l)); $('#lines').innerHTML = s.lyrics.map((l, i) => `<div class="line${loose.has(l) ? ' loose' : ''}" data-i="${i}"><button data-a="go" aria-label="Spela raden">▶</button><input class="tm" value="${l.t.toFixed(2)}" inputmode="decimal" aria-label="Start i sekunder"><input class="txt" value="${esc(text(l))}" aria-label="Text"><select aria-label="Vem sjunger raden i en duett">${Object.entries(PART).map(([k, v]) => `<option value="${k}" ${(l.p || '') === k ? 'selected' : ''}>${k ? v : `Auto: ${PART[auto[i]]}`}</option>`).join('')}</select><button data-a="now" title="Börja raden vid spelhuvudet" aria-label="Börja raden vid spelhuvudet">⇤</button><button data-a="rm" aria-label="Ta bort raden">✕</button></div>`).join('') || '<p class="note">Ingen text än.</p>'; }
const move = (l, to) => { const k = to - l.t; l.t = r3(to); for (const w of l.words) w.t = r3(Math.max(0, w.t + k)); s.lyrics.sort((a, b) => a.t - b.t); lines(); };
$('#lines').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const l = s.lyrics[b.closest('.line').dataset.i]; if (b.dataset.a === 'go') { stop(); t = Math.max(0, l.t - 0.3); play(); } else if (b.dataset.a === 'rm') { snap(); s.lyrics = s.lyrics.filter((x) => x !== l); lines(); } else { snap(); loose.delete(l); move(l, t); } };
$('#lines').onchange = (e) => {
  const l = s.lyrics[e.target.closest('.line').dataset.i];
  if (e.target.tagName === 'SELECT') { snap(); if (e.target.value) l.p = e.target.value; else delete l.p; return lines(); }
  if (e.target.className === 'tm') { const v = parseFloat(e.target.value.replace(',', '.')); if (!(v >= 0 && v <= s.duration)) return lines(); snap(); loose.delete(l); return move(l, v); }
  const w = e.target.value.trim().split(/\s+/).filter(Boolean); if (!w.length) return lines(); snap();
  if (w.length === l.words.length) w.forEach((x, i) => { l.words[i].w = x; }); else { const n = w.reduce((a, x) => a + x.length + 1, 0); let u = l.t; l.words = w.map((x) => { const d = (l.d * (x.length + 1)) / n, o = { t: r3(u), d: r3(d), w: x }; u += d; return o; }); } // nya ord fördelas efter längd
};
$('#add').onclick = () => { const w = prompt('Text på raden:')?.trim(); if (!w) return; snap(); const nx = s.lyrics.find((l) => l.t > t), d = Math.max(0.5, Math.min(3, nx ? nx.t - t - 0.05 : 3, s.duration - t)), p = w.split(/\s+/); s.lyrics.push({ t: r3(t), d: r3(d), words: p.map((x, i) => ({ t: r3(t + (d * i) / p.length), d: r3(d / p.length), w: x })) }); s.lyrics.sort((a, b) => a.t - b.t); lines(); };
// Hämtar text från LRCLIB och tidsätter den. Inget sparas förrän man trycker på Spara.
let net = null;
$('#fetch').onclick = async () => {
  if (s.lyrics.length && !confirm('Ersätta texten med den från LRCLIB? Du kan ångra.')) return; const b = $('#fetch'); b.disabled = true; msg('Söker efter texten …');
  try { net ||= new Net(''); const r = await net.call('lyrics', { id, title: $('#title').value, artist: $('#artist').value }); if (!r.lines) throw new Error('Hittade ingen text som stämmer. Kontrollera artist och titel.'); snap(); s.lyrics = r.lines; lines(); msg('Texten är hämtad. Tryck på Spara för att behålla den.'); } catch (e) { msg(e.message); }
  b.disabled = false;
};
// Hela texten på en gång: varje ord får sin tid av det som hördes i sången. Rader som inte hördes märks ut.

$('#paste').onclick = () => { const b = $('#pbox'); b.hidden = !b.hidden; if (!b.hidden) { $('#ptext').value ||= s.lyrics.map((l, i) => (l.b && i ? '\n' : '') + text(l)).join('\n'); $('#ptext').focus(); } };
$('#psync').onclick = () => {
  try { const r = place(s, $('#ptext').value); if (!r.lines.length) throw new Error('Klistra in låttexten först'); const p = Math.round(r.heard * 100); if (r.heard < 0.2 && !confirm(`Bara ${p} % av orden hördes i låten. Är det rätt text? Tryck på OK för att lägga in den ändå.`)) return;
    snap(); s.lyrics = r.lines; loose = new Set(r.loose.map((i) => r.lines[i])); $('#pbox').hidden = true; lines(); msg(`${p} % av orden hördes i sången. ${r.loose.length ? `${r.loose.length === 1 ? 'En rad' : `${r.loose.length} rader`} med gul kant hördes inte: lyssna och flytta vid behov.` : ''} ${r.lost ? `${r.lost === 1 ? 'En rad' : `${r.lost} rader`} togs bort, för de hinner inte sjungas i den här inspelningen. ` : ''}Tryck på Spara för att behålla texten.`); $('#msg').scrollIntoView({ block: 'center' });
  } catch (e) { msg(e.message); }
};
// UltraStar-fil: någon har redan skrivit ner melodi och text för hand
$('#us').onclick = () => $('#usf').click();
$('#usf').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !s) return; if (f.size > 2e6) return msg('Filen är för stor.');
  try {
    const u = parse(decode(await f.arrayBuffer())), r = fit(s, u), p = Math.round(r.match * 100); if (r.match < 0.35 || !r.notes.length) return msg(`Filen stämmer bara med ${p} % av sången. Den är nog gjord för en annan låt eller version.`);
    if (!confirm(`${[u.artist, u.title].filter(Boolean).join(' – ') || 'Filen'} stämmer med ${p} % av sången. Ersätta melodin${r.lyrics.length ? ' och texten' : ''}? Du kan ångra.`)) return;
    snap(); s.notes = r.notes; if (r.lyrics.length) s.lyrics = r.lyrics; sel = null; const a = s.notes.map((x) => x.m); lo = Math.min(...a) - 4; hi = Math.max(...a) + 4; lines(); msg('Melodin är inläst. Provlyssna och tryck på Spara för att behålla den.');
  } catch (x) { msg(x.message); }
};
// ---------- Spara ----------
for (const k of ['#title', '#artist', '#key']) $(k).oninput = change;
async function save() { const [root, minor] = $('#key').value.split(':').map(Number); $('#save').disabled = true; const r = await fetch(`${BASE}songs/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: $('#title').value, artist: $('#artist').value, key: { root, minor: !!minor }, notes: s.notes, chords: s.chords, lyrics: s.lyrics }) }).catch(() => null); if (!r?.ok) { $('#save').disabled = false; return msg((await r?.json().catch(() => null))?.error || 'Det gick inte att spara.'); } dirty = false; msg('Sparat.'); setTimeout(() => msg(''), 2500); }
$('#save').onclick = save; addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
load();
