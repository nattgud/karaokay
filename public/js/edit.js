// Redigeraren: rätta melodi, ackord och sångtext i en analyserad låt.
import { chordTones, keyOf, NAMES } from './chords.js';
import { $, $$, esc, fmt } from './ui.js';
import { toast } from './toast.js';
import { genres } from './genre.js';
import './help.js';
import { lineParts } from './parts.js';
import { Net } from './net.js';
import { place } from './align.js';
import { parse, fit, decode } from './ultrastar.js';
import { Slow } from './slow.js';
import * as T from './notes.js';
const { r3, name } = T;
const BASE = new URL('.', location.href.split(/[?#]/)[0]).pathname, id = new URLSearchParams(location.search).get('id') || '', cv = $('#roll'), g = cv.getContext('2d'), mp = $('#map'), mg = mp.getContext('2d');
const KEYS = 46, CH = 26, TOP = 48, FOOT = 26; // pianot till vänster, ackord och tid högst upp, texten längst ner
let loose = new Set(), s = null, grid = null, edgesOf = null, t = 0, sel = new Set(), undo = [], redo = [], dirty = false, ac = null, ready = null, buf = {}, src = [], gain = {}, playing = false, from = 0, at0 = 0, stopAt = null, loop = null, sung = 0, rate = 1, slow = null, fed = 0;
let view = -0.3, top = 72, px = 140, rh = 22, lo = 48, hi = 72, drag = null, follow = true, draw2 = false, clip = null, found = [], ignored = new Set(), cur = -1, over = null, hint = '', touches = new Map(), pinch = null, mapDirty = true, tap = { at: 0 };
const msg = (m, bad) => toast(m, { bad, key: 'msg' }), mode = () => $('#snap').value, div = () => +mode() || 0, end = (n) => n.t + n.d, clampM = (m) => Math.max(24, Math.min(100, m)), mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const state = () => JSON.stringify([s.notes, s.chords, s.lyrics]), change = () => { dirty = true; $('#save').disabled = false; buttons(); };
const snap = () => { undo.push(state()); if (undo.length > 200) undo.shift(); redo = []; change(); };
const restore = (a, b) => { const u = a.pop(); if (!u) return; b.push(state()); [s.notes, s.chords, s.lyrics] = JSON.parse(u); sel.clear(); change(); lines(); changed(); };
const picked = () => s.notes.filter((n) => sel.has(n)), pick = (l, add) => { if (!add) sel.clear(); for (const n of l) sel.add(n); buttons(); };
// Efter varje ändring: leta fel på nytt, men först när man släppt tonen
function changed() { mapDirty = true; clearTimeout(changed.t); changed.t = setTimeout(() => { const old = found[cur]?.id; found = T.review(s).filter((x) => !ignored.has(x.id)); cur = found.findIndex((x) => x.id === old); mapDirty = true; showFound(); showTrust(); }, 150); buttons(); }
function buttons() { const n = sel.size; $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length; for (const k of ['#del', '#copy', '#ploop']) $(k).disabled = !n; $('#split').disabled = !n; $('#join').disabled = n < 2; $('#pastes').disabled = !clip; const l = n ? `${n} ${n === 1 ? 'markerad ton' : 'markerade toner'}` : 'hela låten'; if ($('#scope').textContent !== l) $('#scope').textContent = l; $('#w-same').disabled = !n; $('#hint').textContent = hint || (n === 1 ? info(picked()[0]) : n ? l : ''); }
// Säkerheten räknas om först när tonen har ändrats
const known = new WeakMap(), SURE = ['', 'Osäker', 'Ganska säker', 'Säker', 'Rättad'], TINT = ['#b9aed0', '#ff9a4a', '#ffe0a3', '#7ee0a8', '#ffffff'];
const trust = (n) => { const k = `${n.t}|${n.d}|${n.m}|${n.e}|${n.u}`, o = known.get(n); if (o?.k === k) return o.r; const v = T.trust(s, n); known.set(n, { k, r: v }); return v; };
function showTrust() { const c = [0, 0, 0, 0, 0]; for (const n of s.notes) if (!n.g) c[trust(n).v]++; const all = c[1] + c[2] + c[3] + c[4]; $('#sure').hidden = !all; [4, 3, 2, 1].forEach((v) => { $(`#s${v}`).textContent = `${SURE[v]}: ${c[v]}`; $(`#b${v}`).style.width = all ? `${(100 * c[v]) / all}%` : '0'; }); $('#s-next').disabled = !c[1]; }
const nextUnsure = () => { const l = s.notes.filter((n) => trust(n).v === 1 && !n.g); if (!l.length) return; const f = picked()[0]?.t ?? t, n = l.find((x) => x.t > f + 1e-3) || l[0]; pick([n]); if (px < 70) px = 140; if (rh < 16) rh = 20; show(n.t, end(n), n.m); if (!playing) t = Math.max(0, n.t - 0.4); };
const info = (n) => `${n.g ? 'Rytm (growl eller rap)' : name(n.m)} · ${grid.place(n.t)} · ${n.d.toFixed(2).replace('.', ',')} s${trust(n).v ? ` · ${SURE[trust(n).v]}: ${trust(n).why}` : ''}`;

async function load() {
  const r = await fetch(`${BASE}songs/${encodeURIComponent(id)}/song.json`, { cache: 'no-store' }); if (!r.ok) return msg(r.status === 403 ? 'Logga in på startsidan först.' : 'Låten finns inte.', true);
  s = await r.json(); s.lyrics ||= []; $('#title').value = s.title; $('#artist').value = s.artist || ''; document.title = `${s.title} – Karaokay`; grid = new T.Grid(s); genres($('#genre'), s);
  $('#key').innerHTML = [0, 1].map((m) => NAMES.map((n, i) => `<option value="${i}:${m}">${n} ${m ? 'moll' : 'dur'}</option>`).join('')).join(''); const [n, m] = s.key.name.split(' '); $('#key').value = `${NAMES.indexOf(n)}:${m === 'moll' ? 1 : 0}`;
  $('#tools').hidden = $('#rev').hidden = false; for (const k of ['#w-pitch', '#w-time', '#w-make']) $(k).disabled = !s.contour; range(); px = Math.max(60, Math.min(160, cv.clientWidth / 7)); if (s.notes.length) { t = Math.max(0, s.notes[0].t - 1); center(s.notes[0].t); } lines(); changed(); requestAnimationFrame(draw);
}
// ---------- Ljud ----------
const ctx = () => { if (!ac) { ac = new AudioContext(); for (const k of ['backing', 'vocals', 'mel']) { gain[k] = ac.createGain(); gain[k].connect(ac.destination); } vol(); } ac.resume(); return ac; };
const audio = () => (ready ||= (async () => { ctx(); msg('Laddar ljudet …'); await Promise.all(['backing', 'vocals'].map(async (k) => { const r = await fetch(`${BASE}songs/${id}/${s.files[k]}?v=${s.v || 1}`); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'Ljudet gick inte att hämta'); buf[k] = await ac.decodeAudioData(await r.arrayBuffer()); })); msg(''); })().catch((e) => { ready = null; msg(e.message, true); throw e; }));
const vol = () => { if (!gain.mel) return; gain.vocals.gain.value = +$('#vv').value; gain.backing.gain.value = +$('#vb').value; gain.mel.gain.value = +$('#vm').value; };
async function play(a = null, z = null, again = false) { // a–z: spela bara en bit
  stop(); await audio(); await ac.resume(); if (playing) return; if (a !== null) t = Math.max(0, a); if (t >= s.duration - 0.1) t = 0; from = t; stopAt = z; loop = again ? [t, z] : null; at0 = ac.currentTime + 0.05; src = []; slow = null; if (rate < 1) { slow = new Slow(['backing', 'vocals'].map((k) => Array.from({ length: buf[k].numberOfChannels }, (_, c) => buf[k].getChannelData(c))), ac.sampleRate, rate, from); fed = at0 = ac.currentTime + 0.3; feed(); } else src = ['backing', 'vocals'].map((k) => { const n = ac.createBufferSource(); n.buffer = buf[k]; n.connect(gain[k]); n.start(at0, from); return n; }); sung = t - 1e-3; playing = true; follow = true; $('#play').textContent = 'Pausa';
}
// Långsamt ljud räknas fram i korta bitar, en liten stund i förväg
function feed() {
  while (slow && fed < ac.currentTime + 1.2) { const late = ac.currentTime + 0.02 - fed; if (late > 0) { fed += late; at0 += late; } // en långsam mobil hann inte med: bilden väntar in ljudet
    const b = slow.next(0.6); if (!b) { slow = null; break; } const n = b[0][0].length; b.forEach((c, i) => { const q = ac.createBuffer(c.length, n, ac.sampleRate); c.forEach((x, h) => q.copyToChannel(x, h)); const o = ac.createBufferSource(); o.buffer = q; o.connect(gain[['backing', 'vocals'][i]]); o.start(fed); o.onended = () => { src = src.filter((y) => y !== o); }; src.push(o); }); fed += n / ac.sampleRate; }
}
$('#rate').onchange = (e) => { const p = playing, z = stopAt, l = loop; stop(); rate = +e.target.value; if (p) play(l ? l[0] : t, z, !!l).catch(() => {}); };
const toggle = () => (playing ? stop() : play()).catch?.(() => {});
function stop() { if (playing) { playing = false; for (const n of src) try { n.stop(); } catch {} src = []; $('#play').textContent = 'Spela'; } return Promise.resolve(); }
function tone(m, when, d, out = gain.mel, v0 = 0.4) { const o = ac.createOscillator(), v = ac.createGain(); o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((m + (s.tuning || 0) - 69) / 12); v.gain.setValueAtTime(0, when); v.gain.linearRampToValueAtTime(v0, when + 0.01); v.gain.setValueAtTime(v0, when + Math.max(0.02, d - 0.03)); v.gain.linearRampToValueAtTime(0, when + d); o.connect(v); v.connect(out); o.start(when); o.stop(when + d + 0.02); return o; }
const blip = (m) => { if (playing || blip.m === m) return; blip.m = m; setTimeout(() => { if (blip.m === m) blip.m = null; }, 250); const c = ctx(); tone(m, c.currentTime + 0.01, 0.22, c.destination, 0.25); }; // tonen hörs när man flyttar den
const seek = (x) => { const p = playing; stop(); t = Math.max(0, Math.min(s.duration, x)); if (p) play().catch(() => {}); };
// ---------- Vyn ----------
const X = (u) => KEYS + (u - view) * px, U = (x) => view + (x - KEYS) / px, Y = (m) => TOP + (top - m) * rh, M = (y) => Math.ceil(top - (y - TOP) / rh), wide = () => (cv.clientWidth - KEYS) / px, tall = () => (cv.clientHeight - TOP - FOOT) / rh;
function range() { const a = s.notes.filter((n) => !n.g).map((n) => n.m), c = (s.contour?.midi || []).filter((v) => v !== null).sort((x, y) => x - y); if (c.length) a.push(Math.round(c[Math.floor(c.length * 0.01)]), Math.round(c[Math.floor(c.length * 0.99)])); if (!a.length) a.push(55, 67); lo = Math.max(24, Math.min(...a) - 5); hi = Math.min(100, Math.max(...a) + 5); }
const hold = () => { view = Math.max(-0.5, Math.min(Math.max(0, s.duration - wide() * 0.5), view)); top = tall() >= hi - lo + 1 ? hi + (tall() - (hi - lo + 1)) / 2 : Math.max(lo - 1 + tall(), Math.min(hi, top)); mapDirty = true; };
function center(u, m = null) { const l = s.notes.filter((n) => end(n) > u - 1 && n.t < u + wide() && !n.g).map((n) => n.m); view = u - wide() * 0.3; const c = m ?? (l.length ? (Math.min(...l) + Math.max(...l)) / 2 : top - tall() / 2); top = c + tall() / 2; hold(); }
function zoomX(k, x = KEYS + (cv.clientWidth - KEYS) / 2) { const u = U(x); px = Math.max(8, Math.min(900, px * k)); view = u - (x - KEYS) / px; follow = false; hold(); }
function zoomY(k, y = TOP + (cv.clientHeight - TOP - FOOT) / 2) { const m = top - (y - TOP) / rh; rh = Math.max(6, Math.min(56, rh * k)); top = m + (y - TOP) / rh; hold(); }
function fitAll() { range(); rh = Math.max(6, Math.min(40, (cv.clientHeight - TOP - FOOT) / (hi - lo + 1))); top = hi; hold(); }
function show(a, z, m = null) { follow = false; if (z - a > wide() * 0.8) px = Math.max(8, ((cv.clientWidth - KEYS) * 0.7) / (z - a)); center((a + z) / 2 - wide() * 0.2, m); }
// ---------- Rutnät: Alt stänger av det tillfälligt ----------
function near(u, off) { if (off || mode() === '0') return u; if (mode() !== 'v') return Math.max(0, grid.near(u, div())); edgesOf ||= T.edges(s); let b = u, d = 12 / px + 0.04; for (const x of edgesOf) if (Math.abs(x - u) < d) { d = Math.abs(x - u); b = x; } return b; }
const least = (u) => (div() ? grid.step(u, div()) : 0.08), length = () => (div() ? Math.max(least(t), grid.step(t, 2)) : 0.3);
// ---------- Ritning ----------
const fit2 = (c, k) => { const W = c.clientWidth, H = c.clientHeight, d = devicePixelRatio || 1; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); mapDirty = true; } k.setTransform(d, 0, 0, d, 0, 0); return [W, H]; };
const box = (c, x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
function tick() {
  if (slow) feed(); t = from + Math.max(0, ac.currentTime - at0) * rate; while (true) { const n = s.notes.find((x) => x.t > sung && x.t < t + 0.15 * rate); if (!n) break; sung = n.t; const w = at0 + (n.t - from) / rate; if (!n.g && w > ac.currentTime - 0.03 && (stopAt === null || n.t < stopAt)) src.push(tone(n.m, Math.max(ac.currentTime, w), n.d / rate)); }
  if (stopAt !== null && t >= stopAt) { if (loop) { const [a, z] = loop; play(a, z, true); } else { stop(); t = from; } } else if (t >= s.duration) stop();
  if (follow && !drag && X(t) > KEYS + (cv.clientWidth - KEYS) * 0.6) { view = t - wide() * 0.6; const n = s.notes.find((x) => !x.g && x.t > t && x.t < t + wide() * 0.4); if (n && (n.m > top - 1 || n.m < top - tall() + 2)) top += (n.m + tall() / 2 - top) * 0.08; hold(); } else if (follow && !drag && X(t) < KEYS) { view = t - wide() * 0.2; hold(); }
}
function draw() {
  requestAnimationFrame(draw); if (playing) tick(); const [W, H] = fit2(cv, g), B = H - FOOT, S = new Set(s.key.pcs), z = U(W); $('#time').textContent = `${fmt(t)}.${Math.floor((t % 1) * 10)}`; if (mapDirty) map(); else head();
  g.clearRect(0, 0, W, H); g.textBaseline = 'middle'; g.save(); g.beginPath(); g.rect(KEYS, TOP, W - KEYS, B - TOP); g.clip();
  for (let m = Math.floor(top); m > top - tall() - 1; m--) { const pc = ((m % 12) + 12) % 12; g.fillStyle = pc === s.key.pcs[0] ? 'rgba(255,255,255,.13)' : S.has(pc) ? 'rgba(255,255,255,.065)' : 'rgba(0,0,0,.25)'; g.fillRect(KEYS, Y(m), W, rh - 1); }
  if (over && over.m !== null) { g.fillStyle = 'rgba(46,196,255,.13)'; g.fillRect(KEYS, Y(over.m), W, rh - 1); }
  const v = div() || 1, k = grid.step(view + 1, v) * px > 7 ? v : 1; for (const l of grid.lines(view, z, k)) { if (l.k === 1 && px < 22) continue; g.fillStyle = l.k === 2 ? 'rgba(255,255,255,.5)' : l.k ? 'rgba(255,255,255,.24)' : 'rgba(255,255,255,.1)'; g.fillRect(Math.round(X(l.t)), TOP, l.k === 2 ? 2 : 1, H); }
  for (const n of s.notes) { // tonerna
    if (end(n) < view || n.t > z) continue; const on = sel.has(n), x = X(n.t), w = Math.max(4, n.d * px - 1), y = Y(n.m) + 1, h = Math.max(4, rh - 3); box(g, x, y, w, h, 5); g.fillStyle = on ? '#ffd23f' : n.g ? '#b18cff' : TINT[trust(n).v]; g.fill(); if (!on && !n.g && trust(n).v === 1) { g.strokeStyle = '#7a3500'; g.lineWidth = 2; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]); } if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    if (w > 26) { g.fillStyle = 'rgba(20,8,45,.35)'; g.fillRect(x + 4, y + h * 0.25, 2, h * 0.5); g.fillRect(x + w - 6, y + h * 0.25, 2, h * 0.5); } // handtag
    if (h >= 13 && w > 34) { g.save(); g.beginPath(); g.rect(x, y, w - 8, h); g.clip(); g.fillStyle = '#1b1035'; g.font = `700 ${Math.min(14, h - 3)}px system-ui`; g.fillText(n.g ? 'rytm' : name(n.m), x + 10, y + h / 2 + 0.5); g.restore(); }
  }
  if (s.contour) { g.strokeStyle = '#2ec4ff'; g.lineWidth = Math.min(3, 1.5 + rh / 24); g.lineJoin = 'round'; g.beginPath(); let on = false; for (let i = Math.max(0, Math.floor(view / s.contour.hop)); i < s.contour.midi.length && i * s.contour.hop < z; i++) { const q = s.contour.midi[i]; if (q === null) { on = false; continue; } const x = X(i * s.contour.hop), y = Y(q - (s.tuning || 0)) + rh / 2; on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; } g.stroke(); }
  found.forEach((f, i) => { if (f.t + f.d < view || f.t > z) return; const m = f.n?.m ?? T.sung(s, f.t, f.t + f.d)[0] ?? top - tall() / 2, x = X(f.t), w = Math.max(10, f.d * px), y = Y(Math.round(m)); g.strokeStyle = i === cur ? '#ff4d6d' : 'rgba(255,77,109,.6)'; g.lineWidth = i === cur ? 3 : 1.5; g.setLineDash(f.n ? [] : [5, 4]); box(g, x - 3, y - 2, w + 6, rh + 3, 7); g.stroke(); g.setLineDash([]); });
  if (drag?.box) { const [a, b, c, d] = drag.box; g.fillStyle = 'rgba(255,210,63,.15)'; g.strokeStyle = '#ffd23f'; g.lineWidth = 1; g.fillRect(a, b, c - a, d - b); g.strokeRect(a, b, c - a, d - b); } if (drag?.line != null) { g.fillStyle = '#ffd23f'; g.fillRect(X(drag.line) - 1, TOP, 2, H); }
  g.restore();
  // Ackord och tid
  g.fillStyle = '#1b1035'; g.fillRect(0, 0, W, TOP); g.fillRect(0, B, W, FOOT); g.font = '700 14px system-ui'; for (const c of s.chords) { if (c.t + c.d < view || c.t > z) continue; const x = Math.max(KEYS, X(c.t)), w = X(c.t + c.d) - x - 2; if (w < 3) continue; g.fillStyle = 'rgba(255,210,63,.16)'; g.fillRect(x, 2, w, CH - 4); if (w > g.measureText(c.name).width + 8) { g.fillStyle = '#ffd23f'; g.fillText(c.name, x + 5, CH / 2); } }
  g.font = '12px system-ui'; let last = -99; for (const l of grid.lines(view, z, 1)) { const x = X(l.t); if (x < KEYS) continue; g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x, l.k === 2 ? TOP - 12 : TOP - 6, 1, 12); if (l.k === 2 && x - last > 44) { g.fillStyle = 'rgba(255,255,255,.75)'; g.fillText(fmt(l.t), x + 4, CH + 9); last = x; } }
  // Texten
  g.font = '600 13px system-ui'; let to = 0; for (const l of s.lyrics) { if (l.t > z || l.t + l.d < view) continue; for (const w of l.words) { const x = X(w.t); if (x < KEYS - 60 || x > W || x < to) continue; g.fillStyle = w.t <= t && t < w.t + w.d ? '#ffd23f' : 'rgba(255,255,255,.85)'; g.fillText(w.w, x, B + FOOT / 2); to = x + g.measureText(w.w).width + 5; } }
  // Pianot
  g.fillStyle = '#1b1035'; g.fillRect(0, TOP, KEYS, B - TOP); g.save(); g.beginPath(); g.rect(0, TOP, KEYS, B - TOP); g.clip(); for (let m = Math.floor(top); m > top - tall() - 1; m--) { const pc = ((m % 12) + 12) % 12, black = NAMES[pc].includes('#'); g.fillStyle = over?.m === m ? '#2ec4ff' : black ? '#2b1d4d' : '#e9e2f8'; g.fillRect(0, Y(m), KEYS - 4, rh - 1); if (rh >= 11 || pc === 0) { g.fillStyle = black && over?.m !== m ? '#d9cff0' : '#1b1035'; g.font = `${pc === s.key.pcs[0] ? 700 : 500} ${Math.min(13, Math.max(9, rh - 3))}px system-ui`; g.fillText(name(m), 6, Y(m) + rh / 2); } } g.restore(); g.fillStyle = '#1b1035'; g.fillRect(0, B, KEYS, FOOT); g.fillRect(0, 0, KEYS, TOP);
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '11px system-ui'; g.fillText('Ackord', 4, CH / 2); g.fillText('Tid', 4, CH + 9); g.fillText('Text', 4, B + FOOT / 2); if (X(t) >= KEYS) { g.fillStyle = '#ff4d6d'; g.fillRect(X(t) - 1, CH, 2, H); g.beginPath(); g.moveTo(X(t) - 7, CH); g.lineTo(X(t) + 7, CH); g.lineTo(X(t), CH + 11); g.fill(); }
  const q = s.lyrics.findIndex((l) => l.t <= t && t < l.t + l.d); if (q !== draw.k) { draw.k = q; $$('.line').forEach((e, i) => e.classList.toggle('on', i === q)); }
}
// Hela låten i miniatyr
let shot = null; function map() { mapDirty = false; const [W, H] = fit2(mp, mg), k = W / s.duration; mg.clearRect(0, 0, W, H); for (const n of s.notes) { mg.fillStyle = sel.has(n) ? '#ffd23f' : n.g ? '#b18cff' : TINT[trust(n).v]; mg.fillRect(n.t * k, 4 + ((hi - n.m) / (hi - lo + 1)) * (H - 12), Math.max(1, n.d * k), 2.5); } for (const f of found) { mg.fillStyle = '#ff4d6d'; mg.fillRect(f.t * k - 1, H - 6, 3, 6); } shot = mg.getImageData(0, 0, mp.width, mp.height); head(); }
function head() { if (!shot) return; const W = mp.clientWidth, H = mp.clientHeight, k = W / s.duration; if (head.v === `${t}|${view}|${px}` && head.s === shot) return; head.v = `${t}|${view}|${px}`; head.s = shot; mg.putImageData(shot, 0, 0); mg.fillStyle = 'rgba(46,196,255,.2)'; mg.strokeStyle = '#2ec4ff'; mg.lineWidth = 2; const a = Math.max(1, view * k), w = Math.max(8, Math.min(W - a - 1, wide() * k)); mg.fillRect(a, 1, w, H - 2); mg.strokeRect(a, 1, w, H - 2); mg.fillStyle = '#ff4d6d'; mg.fillRect(t * k - 1, 0, 2, H); mp.setAttribute('aria-valuenow', Math.round(t)); mp.setAttribute('aria-valuemax', Math.round(s.duration)); mp.setAttribute('aria-valuetext', fmt(t)); }
const jump = (e) => { const r = mp.getBoundingClientRect(), u = ((e.clientX - r.left) / r.width) * s.duration; follow = false; view = u - wide() / 2; hold(); }; mp.onpointerdown = (e) => { if (!s) return; mp.setPointerCapture(e.pointerId); mp.on = true; jump(e); }; mp.onpointermove = (e) => mp.on && jump(e); mp.onpointerup = mp.onpointercancel = () => { mp.on = false; if (s && !playing && (t < view || t > U(cv.clientWidth))) t = Math.max(0, Math.min(s.duration, view + wide() * 0.2)); };
mp.onkeydown = (e) => { const d = { ArrowLeft: -5, ArrowRight: 5, PageUp: -20, PageDown: 20 }[e.key]; if (!d || !s) return; e.preventDefault(); e.stopPropagation(); seek(t + d); center(t); };
// ---------- Mus, finger och penna ----------
const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function hit(x, y, slack = 5) { let b = null, bd = 99; for (const n of s.notes) { if (x < X(n.t) - slack || x > X(end(n)) + slack) continue; const d = Math.abs(y - Y(n.m) - rh / 2); if (d > Math.max(slack + 3, rh / 2 + 1)) continue; const q = d + (x < X(n.t) || x > X(end(n)) ? 5 : 0); if (q < bd) { b = n; bd = q; } } return b; }
function side(n, x, big) { const w = n.d * px, e = big ? Math.min(18, w / 3) : Math.min(9, w / 3.5); return X(end(n)) - x < e ? 'r' : x - X(n.t) < e ? 'l' : 'move'; } // kanterna är alltid högst en tredjedel, så mitten går att ta tag i
const make = (u, m) => { const n = { t: r3(u), d: 0.1, m: clampM(m), e: 1 }; s.notes.push(n); return n; };
cv.onpointerdown = (e) => {
  if (!s || (e.button && e.button !== 1)) return; const [x, y] = pos(e), touch = e.pointerType === 'touch'; e.preventDefault(); cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); hint = '';
  if (touch) { touches.set(e.pointerId, [x, y]); if (touches.size === 2) { if (drag?.kind === 'notes' && drag.moved) restore(undo, []); if (drag?.kind === 'new' && drag.n) { restore(undo, []); } drag = null; const [p, q] = [...touches.values()]; pinch = { dx: Math.max(30, Math.abs(p[0] - q[0])), dy: Math.max(30, Math.abs(p[1] - q[1])), px, rh, u: U((p[0] + q[0]) / 2), m: top - ((p[1] + q[1]) / 2 - TOP) / rh, w: Math.abs(p[0] - q[0]) > 50, h: Math.abs(p[1] - q[1]) > 50 }; return; } if (touches.size > 2) return; }
  if (e.button === 1) { drag = { kind: 'pan', x, y, view, top }; follow = false; return; }
  if (x < KEYS && y > TOP) { drag = { kind: 'keys' }; over = { m: M(y) }; blip(M(y)); return; }
  if (y < CH) { const c = s.chords.find((k) => U(x) >= k.t && U(x) < k.t + k.d); if (c) chord(c); return; }
  if (y < TOP) { drag = { kind: 'seek' }; seek(U(x)); return; }
  const n = hit(x, y, touch ? 12 : 5), many = e.shiftKey || e.ctrlKey || e.metaKey, now = performance.now(), twice = !n && now - tap.at < 400 && Math.hypot(x - tap.x, y - tap.y) < 25; tap = { at: now, x, y };
  if (n) {
    if (many) { sel.has(n) ? sel.delete(n) : sel.add(n); buttons(); mapDirty = true; return; } const had = sel.has(n); if (!had) pick([n]); mapDirty = true; if (!n.g) blip(n.m); if (touch && !had) { drag = { kind: 'pan', x, y, view, top, note: true }; return; } // finger: första trycket markerar, sedan går tonen att dra
    const L = picked(); drag = { kind: 'notes', n, x, y, was: L.map((k) => ({ n: k, t: k.t, d: k.d, m: k.m })), side: L.length === 1 ? side(n, x, touch) : 'move', had, moved: false }; return;
  }
  if (draw2 || twice) { drag = { kind: 'new', x, y, u: U(x), m: M(y), n: null, twice }; if (twice) grow(U(x) + length() * 0.99, e.altKey); return; }
  if (touch) { drag = { kind: 'pan', x, y, view, top, tap: true }; return; } drag = { kind: 'box', x, y, keep: many ? new Set(sel) : new Set() };
};
function grow(u, off) { // en ny ton som blir så lång som man drar
  const d = drag; if (!d.n) { snap(); d.start = div() && !off ? grid.b[grid.at(d.u)] + (Math.floor(((d.u - grid.b[grid.at(d.u)]) / grid.step(d.u, div())) + 0.15) * grid.step(d.u, div())) : near(d.u, off); d.n = make(Math.max(0, d.start), d.m); pick([d.n]); blip(d.n.m); }
  const a = Math.min(d.start, near(u, off)), z = Math.max(near(u, off), d.start + (u >= d.start ? least(d.start) : 0)); d.n.t = r3(Math.max(0, a)); d.n.d = r3(Math.max(off ? 0.05 : least(a), z - a)); d.line = u < d.start ? a : z;
}
cv.onpointermove = (e) => {
  if (!s) return; const [x, y] = pos(e); if (touches.has(e.pointerId)) touches.set(e.pointerId, [x, y]);
  if (pinch) { if (touches.size < 2) return; const [p, q] = [...touches.values()]; if (pinch.w) px = Math.max(8, Math.min(900, (pinch.px * Math.abs(p[0] - q[0])) / pinch.dx)); if (pinch.h) rh = Math.max(6, Math.min(56, (pinch.rh * Math.abs(p[1] - q[1])) / pinch.dy)); view = pinch.u - ((p[0] + q[0]) / 2 - KEYS) / px; top = pinch.m + ((p[1] + q[1]) / 2 - TOP) / rh; follow = false; return hold(); }
  if (!drag) { over = y > TOP && y < cv.clientHeight - FOOT ? { m: M(y) } : null; const n = y > TOP && x > KEYS && hit(x, y); cv.style.cursor = y < CH ? 'pointer' : y < TOP ? 'col-resize' : x < KEYS ? 'pointer' : n ? (sel.size < 2 && side(n, x) !== 'move' ? 'ew-resize' : 'grab') : draw2 ? 'crosshair' : 'default'; const h = n ? info(n) : ''; if (h !== hint) { hint = h; buttons(); } return; }
  const d = drag; if (d.kind === 'keys') { if (over?.m !== M(y)) { over = { m: M(y) }; blip(M(y)); } return; } if (d.kind === 'seek') { if (!playing) t = Math.max(0, Math.min(s.duration, U(x))); return; }
  const far = Math.hypot(x - d.x, y - d.y); if (!d.moved && far < (e.pointerType === 'touch' ? 8 : 3)) return;
  if (d.kind === 'pan') { d.moved = true; follow = false; view = d.view - (x - d.x) / px; top = d.top + (y - d.y) / rh; return hold(); }
  if (d.kind === 'box') { d.moved = true; const b = (d.box = [Math.min(x, d.x), Math.min(y, d.y), Math.max(x, d.x), Math.max(y, d.y)]); sel = new Set(d.keep); for (const n of s.notes) if (X(end(n)) > b[0] && X(n.t) < b[2] && Y(n.m) + rh > b[1] && Y(n.m) < b[3]) sel.add(n); mapDirty = true; return buttons(); }
  if (d.kind === 'new') { d.moved = true; if (d.twice && far < 12) return; return grow(U(x), e.altKey); }
  if (!d.moved) { snap(); d.moved = true; if (Math.abs(y - d.y) > Math.abs(x - d.x)) d.side = 'move'; } const o = d.was.find((w) => w.n === d.n), dx = (x - d.x) / px;
  if (d.side === 'r') { d.n.d = r3(Math.max(e.altKey ? 0.05 : Math.min(o.d, least(o.t)), near(o.t + o.d + dx, e.altKey) - o.t)); d.line = end(d.n); } else if (d.side === 'l') { const z = o.t + o.d, u = Math.max(0, Math.min(z - (e.altKey ? 0.05 : Math.min(o.d, least(o.t))), near(o.t + dx, e.altKey))); d.n.t = r3(u); d.n.d = r3(z - u); d.line = u; } else { // sidled börjar gälla först efter en bit, så att tiden är kvar när man bara byter ton
    if (Math.abs(x - d.x) > 10) d.free = true; const up = -Math.round((y - d.y) / rh), lift = Math.max(24 - Math.min(...d.was.map((w) => w.m)), Math.min(100 - Math.max(...d.was.map((w) => w.m)), up)); let go = d.free ? near(o.t + dx, e.altKey) - o.t : 0; go = Math.max(-Math.min(...d.was.map((w) => w.t)), Math.min(s.duration - Math.max(...d.was.map((w) => w.t + w.d)), go));
    for (const w of d.was) { w.n.t = r3(w.t + go); w.n.m = w.n.g ? w.m : w.m + lift; } d.line = d.free ? d.n.t : null; if (!d.n.g) blip(d.n.m); }
  for (const w of d.was) { if (!w.n.g) w.n.e = 1; delete w.n.u; } over = { m: d.n.m }; hint = info(d.n); buttons();
};
const settle = (L) => { // de flyttade tonerna vinner över dem som låg i vägen
  const S = new Set(L), add = []; for (const n of L) s.notes = s.notes.filter((o) => { if (S.has(o) || end(o) <= n.t + 1e-4 || o.t >= end(n) - 1e-4) return true; const z = end(o); if (o.t < n.t - 0.03) { o.d = r3(n.t - o.t); if (z > end(n) + 0.08) add.push({ ...o, t: r3(end(n)), d: r3(z - end(n)) }); return true; } if (z > end(n) + 0.03) { o.t = r3(end(n)); o.d = r3(z - o.t); return true; } return false; }); s.notes.push(...add); T.tidy(s); for (const n of [...sel]) if (!s.notes.includes(n)) sel.delete(n); changed();
};
const lift = (e) => {
  touches.delete(e.pointerId); if (pinch) { if (!touches.size) pinch = null; return; } const d = drag; drag = null; if (!d) return; over = null; hint = '';
  if (d.kind === 'notes') { if (d.moved) settle(picked()); else if (d.had && sel.size > 1) pick([d.n]); } else if (d.kind === 'new') { if (!d.n && draw2) { drag = d; grow(d.u + length() * 0.99, e.altKey); drag = null; } if (d.n) settle([d.n]); } else if (d.kind === 'box' && !d.moved) { sel = d.keep; t = Math.max(0, Math.min(s.duration, U(d.x))); if (playing) seek(t); } else if (d.kind === 'pan' && d.tap && !d.moved) { sel.clear(); seek(U(d.x)); } else if (d.kind === 'seek' && !playing) follow = true; mapDirty = true; buttons();
};
cv.onpointerup = lift; cv.onpointercancel = (e) => { if (drag?.moved && drag.kind === 'notes') settle(picked()); drag = null; touches.delete(e.pointerId); if (!touches.size) pinch = null; }; cv.onpointerleave = () => { if (!drag) { over = null; hint = ''; if (s) buttons(); } };
cv.addEventListener('wheel', (e) => { if (!s) return; e.preventDefault(); const [x, y] = pos(e), dy = e.deltaMode ? e.deltaY * 30 : e.deltaY, dx = e.deltaMode ? e.deltaX * 30 : e.deltaX; if ((e.ctrlKey || e.metaKey) && e.shiftKey) zoomY(1.0018 ** -(dy || dx), y); else if (e.ctrlKey || e.metaKey) zoomX(1.0018 ** -dy, x); else { follow = false; if (e.shiftKey) view += (dy || dx) / px; else { view += dx / px; top -= dy / rh / 2; } hold(); } }, { passive: false });
function chord(c) { const n = prompt('Ackord, till exempel C, Am, G7 eller Fmaj7:', c.name)?.trim(); if (!n || n === c.name) return; if (!chordTones(n)) return msg(`Känner inte till ackordet ${n}.`, true); msg(''); snap(); c.name = n; c.pcs = chordTones(n); }
// ---------- Knappar ----------
const on = (k, f) => { $(k).onclick = (e) => { if (s) f(e); }; }, whole = () => (sel.size ? picked() : [...s.notes]), say = (n, one, many, none) => msg(n ? `${n} ${n === 1 ? one : many}. Du kan ångra.` : none);
const del = () => { if (!sel.size) return; snap(); s.notes = s.notes.filter((n) => !sel.has(n)); sel.clear(); changed(); };
const copy = () => { const l = picked(); if (!l.length) return; clip = l.map((n) => ({ ...n, t: n.t - l[0].t })); msg(`${l.length} ${l.length === 1 ? 'ton' : 'toner'} kopierade. Klicka där de ska börja och tryck på Klistra in.`); buttons(); };
const pasteNotes = () => { if (!clip) return; snap(); const a = near(t), l = clip.map((n) => ({ ...n, t: r3(a + n.t), e: 1 })).filter((n) => end(n) <= s.duration); s.notes.push(...l); pick(l); settle(l); };
const cut = () => { const l = picked(), out = []; if (!l.length) return; snap(); for (const n of l) { if (n.d < 0.12) continue; let c = t > n.t + 0.05 && t < end(n) - 0.05 ? t : near(n.t + n.d / 2); if (c < n.t + 0.05 || c > end(n) - 0.05) c = n.t + n.d / 2; const b = { ...n, t: r3(c), d: r3(end(n) - c), e: 1 }; n.d = r3(c - n.t); n.e = 1; s.notes.push(b); out.push(b); } T.tidy(s); pick(out); changed(); };
const merge = () => { if (sel.size < 2) return; snap(); const n = T.join(s, picked()); if (n) pick([n]); changed(); };
on('#play', toggle); on('#undo', () => restore(undo, redo)); on('#redo', () => restore(redo, undo)); on('#del', del); on('#copy', copy); on('#pastes', pasteNotes); on('#split', cut); on('#join', merge); on('#ploop', () => { const l = picked(); if (l.length) play(l[0].t - 0.15, end(l.at(-1)) + 0.15, true).catch(() => {}); });
on('#s-next', nextUnsure); on('#xin', () => zoomX(1.4)); on('#xout', () => zoomX(1 / 1.4)); on('#yin', () => zoomY(1.3)); on('#yout', () => zoomY(1 / 1.3)); on('#all', fitAll); for (const k of ['#vv', '#vb', '#vm']) $(k).oninput = vol;
const tool = (d) => { draw2 = d; for (const b of $$('#mode button')) b.setAttribute('aria-pressed', (b.dataset.m === 'draw') === d); }; $('#mode').onclick = (e) => e.target.dataset.m && tool(e.target.dataset.m === 'draw');
try { const v = localStorage.getItem('kk-snap'); if (v && [...$('#snap').options].some((o) => o.value === v)) $('#snap').value = v; } catch {} $('#snap').onchange = (e) => { try { localStorage.setItem('kk-snap', e.target.value); } catch {} e.target.blur(); };
// Verktygen gäller de markerade tonerna, eller hela låten
const run = (f, ...w) => { snap(); const n = f(whole()); if (!n) undo.pop(); for (const x of [...sel]) if (!s.notes.includes(x)) sel.delete(x); say(n, ...w); changed(); };
on('#w-pitch', () => run((L) => T.pitch(s, L), 'ton rättad efter sången', 'toner rättade efter sången', 'Alla toner stämmer redan med sången.')); on('#w-time', () => run((L) => T.timing(s, L), 'ton börjar och slutar nu med rösten', 'toner börjar och slutar nu med rösten', 'Alla toner följer redan rösten.'));
on('#w-grid', () => { const d = div() || 4; run((L) => T.quantize(s, L, grid, d), 'ton passades in i takten', 'toner passades in i takten', 'Alla toner ligger redan i takt.'); }); on('#w-key', () => run((L) => T.toKey(s, L), 'ton flyttades till tonarten', 'toner flyttades till tonarten', 'Alla toner finns redan i tonarten.')); on('#w-smooth', () => run((L) => T.smooth(s, L), 'onödig bit togs bort', 'onödiga bitar togs bort', 'Det finns inga spillror att städa.'));
on('#w-make', () => { const l = picked(), a = l.length ? l[0].t - 0.05 : Math.max(0, view), z = l.length ? Math.max(...l.map(end)) + 0.05 : Math.min(s.duration, view + wide()), N = T.transcribe(s, a, z); if (!N.length) return msg('Där hörs ingen sång att göra toner av.', true); snap(); s.notes = s.notes.filter((n) => n.g || n.t + n.d / 2 < a || n.t + n.d / 2 > z); s.notes.push(...N); T.tidy(s); pick(N.filter((n) => s.notes.includes(n))); changed(); msg(`${N.length} ${N.length === 1 ? 'ton gjord' : 'toner gjorda'} av sången ${l.length ? 'i markeringen' : 'i det som syns'}. Du kan ångra.`); });
on('#w-same', () => { const L = picked(), R = T.repeats(s, L); if (!R.length) return msg('Hittar inget annat ställe med samma text.', true); if (!confirm(`Samma text sjungs på ${R.length} ${R.length === 1 ? 'ställe' : 'ställen'} till (${R.map((r) => fmt(r.a)).join(', ')}). Lägga samma toner där?`)) return; snap(); T.spread(s, L, R); changed(); msg(`Tonerna är kopierade till ${R.length} ${R.length === 1 ? 'ställe' : 'ställen'}. Du kan ångra.`); });
// Troliga fel: ett i taget
function showFound() { const f = found[cur], n = found.length, sure = found.filter((x) => x.sure).length; $('#f-n').textContent = !s.contour ? 'Låten är gjord med en äldre version och går inte att granska.' : n ? (f ? `${cur + 1} av ${n}` : `${n} ${n === 1 ? 'ställe' : 'ställen'} att titta på`) : 'Inga troliga fel kvar.'; $('#f-text').textContent = f ? f.text : n ? 'Rödmarkerade i bilden. Gå igenom dem ett i taget.' : ''; $('#f-one').hidden = !f; $('#f-prev').disabled = $('#f-next').disabled = !n; $('#f-next').textContent = f ? 'Nästa' : 'Börja granska'; $('#f-prev').hidden = !f; $('#f-sure').hidden = !sure; $('#f-sure').textContent = `Rätta ${sure} säkra`; }
function step(d, u = null) { if (!found.length) return; if (cur < 0) { u ??= view + wide() * 0.2; cur = found.findIndex((f) => f.t >= u); if (cur < 0) cur = 0; } else cur = (cur + d + found.length) % found.length; const f = found[cur]; pick(f.n ? [f.n] : []); if (px < 70) px = 140; if (rh < 16) rh = 20; show(f.t, f.t + f.d, f.n?.m ?? mid(T.sung(s, f.t, f.t + f.d)) ?? null); if (!playing) t = Math.max(0, f.t - 0.4); showFound(); }
const again = (u) => { clearTimeout(changed.t); found = T.review(s).filter((x) => !ignored.has(x.id)); cur = -1; mapDirty = true; showFound(); showTrust(); if (found.length) { cur = found.findIndex((f) => f.t >= u - 0.01); if (cur < 0) cur = 0; cur--; step(1); } };
on('#f-next', () => step(1)); on('#f-prev', () => step(-1)); on('#f-play', () => { const f = found[cur]; if (f) play(f.t - 0.6, f.t + f.d + 0.6).catch(() => {}); }); on('#f-ok', () => { const f = found[cur]; if (f) { ignored.add(f.id); again(f.t); } }); on('#f-fix', () => { const f = found[cur]; if (f) { snap(); f.fix(s); sel.clear(); again(f.t); } });
on('#f-sure', () => { const l = found.filter((x) => x.sure); snap(); for (const f of l) f.fix(s); T.tidy(s); sel.clear(); cur = -1; changed(); say(l.length, 'ställe rättat', 'ställen rättade', ''); });
addEventListener('keydown', (e) => {
  if (!s) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); if (c && k === 's') { e.preventDefault(); return save(); } if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return; if (/^(BUTTON|A|SUMMARY)$/.test(e.target.tagName) && (k === ' ' || k === 'enter')) return;
  const eat = (f) => { e.preventDefault(); f(); }; if (c) { if (k === 'z') eat(() => (e.shiftKey ? restore(redo, undo) : restore(undo, redo))); else if (k === 'y') eat(() => restore(redo, undo)); else if (k === 'a') eat(() => { pick(s.notes); mapDirty = true; }); else if (k === 'c' && sel.size) eat(copy); else if (k === 'x' && sel.size) eat(() => { copy(); del(); }); else if (k === 'v' && clip) eat(pasteNotes); return; }
  if (k === ' ') eat(toggle); else if (k === 'delete' || k === 'backspace') eat(del); else if (k === 'escape') { sel.clear(); mapDirty = true; buttons(); } else if (k === 'r') tool(true); else if (k === 'm') tool(false); else if (k === 'd') cut(); else if (k === 'j') merge(); else if (k === 'n') step(1); else if (k === 'o') nextUnsure(); else if (k === '+') zoomX(1.3); else if (k === '-') zoomX(1 / 1.3);
  else if (k.startsWith('arrow') && e.target.type !== 'range') eat(() => {
    const up = k === 'arrowup' ? 1 : k === 'arrowdown' ? -1 : 0, go = k === 'arrowright' ? 1 : k === 'arrowleft' ? -1 : 0, L = picked(); if (!L.length) { if (go) { seek(grid.near(t + go * grid.step(t, 1) * (e.shiftKey ? 4 : 1), 1)); if (X(t) < KEYS || X(t) > cv.clientWidth) center(t); } else { top += up; hold(); } return; }
    const h = up * (e.shiftKey ? 12 : 1); if (up && L.some((n) => n.m + h < 24 || n.m + h > 100)) return; const f = L[0], d = !go ? 0 : e.altKey || !div() ? go * 0.02 : (() => { const q = grid.near(f.t, div()), w = grid.step(f.t + go * 0.01, div()); return (Math.abs(q - f.t) > 0.004 && Math.sign(q - f.t) === go ? q : grid.near(q + go * w, div())) - f.t; })(); if (f.t + d < 0 || end(L.at(-1)) + d > s.duration) return;
    snap(); for (const n of L) { if (!n.g) { n.m += h; n.e = 1; } n.t = r3(n.t + d); delete n.u; } if (up && !f.g) blip(f.m); settle(L); });
});
// ---------- Sångtext ----------
const text = (l) => l.words.map((w) => w.w).join(' ');
const PART = { '': 'Auto', a: 'Sångare 1', b: 'Sångare 2', ab: 'Båda' };
function lines() { draw.k = -2; edgesOf = null; const auto = lineParts(s.lyrics.map(({ p, ...l }) => l)); $('#lines').innerHTML = s.lyrics.map((l, i) => `<div class="line${loose.has(l) ? ' loose' : ''}" data-i="${i}"><button data-a="go" aria-label="Spela raden">▶</button><input class="tm" value="${l.t.toFixed(2)}" inputmode="decimal" aria-label="Start i sekunder"><input class="txt" value="${esc(text(l))}" aria-label="Text"><select aria-label="Vem sjunger raden i en duett">${Object.entries(PART).map(([k, v]) => `<option value="${k}" ${(l.p || '') === k ? 'selected' : ''}>${k ? v : `Auto: ${PART[auto[i]]}`}</option>`).join('')}</select><button data-a="now" title="Börja raden vid spelhuvudet" aria-label="Börja raden vid spelhuvudet">⇤</button><button data-a="rm" aria-label="Ta bort raden">✕</button></div>`).join('') || '<p class="note">Ingen text än.</p>'; }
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
  try { net ||= new Net(''); const r = await net.call('lyrics', { id, title: $('#title').value, artist: $('#artist').value }); if (!r.lines) throw new Error('Hittade ingen text som stämmer. Kontrollera artist och titel.'); snap(); s.lyrics = r.lines; lines(); msg('Texten är hämtad. Tryck på Spara för att behålla den.'); } catch (e) { msg(e.message, true); }
  b.disabled = false;
};
// Hela texten på en gång: varje ord får sin tid av det som hördes i sången. Rader som inte hördes märks ut.

$('#paste').onclick = () => { const b = $('#pbox'); b.hidden = !b.hidden; if (!b.hidden) { $('#ptext').value ||= s.lyrics.map((l, i) => (l.b && i ? '\n' : '') + text(l)).join('\n'); $('#ptext').focus(); } };
$('#psync').onclick = () => {
  try { const r = place(s, $('#ptext').value); if (!r.lines.length) throw new Error('Klistra in låttexten först'); const p = Math.round(r.heard * 100); if (r.heard < 0.2 && !confirm(`Bara ${p} % av orden hördes i låten. Är det rätt text? Tryck på OK för att lägga in den ändå.`)) return;
    snap(); s.lyrics = r.lines; loose = new Set(r.loose.map((i) => r.lines[i])); $('#pbox').hidden = true; lines(); msg(`${p} % av orden hördes i sången. ${r.loose.length ? `${r.loose.length === 1 ? 'En rad' : `${r.loose.length} rader`} med gul kant hördes inte: lyssna och flytta vid behov.` : ''} ${r.lost ? `${r.lost === 1 ? 'En rad' : `${r.lost} rader`} togs bort, för de hinner inte sjungas i den här inspelningen. ` : ''}Tryck på Spara för att behålla texten.`);
  } catch (e) { msg(e.message, true); }
};
// UltraStar-fil: någon har redan skrivit ner melodi och text för hand
$('#us').onclick = () => $('#usf').click();
$('#usf').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !s) return; if (f.size > 2e6) return msg('Filen är för stor.', true);
  try {
    const u = parse(decode(await f.arrayBuffer())), r = fit(s, u), p = Math.round(r.match * 100); if (r.match < 0.35 || !r.notes.length) return msg(`Filen stämmer bara med ${p} % av sången. Den är nog gjord för en annan låt eller version.`, true);
    if (!confirm(`${[u.artist, u.title].filter(Boolean).join(' – ') || 'Filen'} stämmer med ${p} % av sången. Ersätta melodin${r.lyrics.length ? ' och texten' : ''}? Du kan ångra.`)) return;
    snap(); s.notes = r.notes; if (r.lyrics.length) s.lyrics = r.lyrics; sel.clear(); fitAll(); lines(); changed(); msg('Melodin är inläst. Provlyssna och tryck på Spara för att behålla den.');
  } catch (x) { msg(x.message, true); }
};
// ---------- Spara ----------
for (const k of ['#title', '#artist', '#genre', '#key']) $(k).oninput = change; $('#key').onchange = () => { const [root, minor] = $('#key').value.split(':').map(Number); s.key = keyOf(root, !!minor); changed(); };
async function save() { const [root, minor] = $('#key').value.split(':').map(Number); $('#save').disabled = true; const r = await fetch(`${BASE}songs/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: $('#title').value, artist: $('#artist').value, genre: $('#genre').value, key: { root, minor: !!minor }, notes: s.notes, chords: s.chords, lyrics: s.lyrics }) }).catch(() => null); if (!r?.ok) { $('#save').disabled = false; return msg((await r?.json().catch(() => null))?.error || 'Det gick inte att spara.', true); } dirty = false; msg('Sparat.'); }
$('#save').onclick = save; addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
load();
