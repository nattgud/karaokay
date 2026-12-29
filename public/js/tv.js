// TV:n: visar rummet, spelar musiken och ritar tonbanan.
import { BASE } from './net.js';
import { sections } from './sections.js';
import { chirp, CHIRPS } from './chirp.js';
import { Lane } from './lane.js';
import { lineParts, noteParts } from './parts.js';
import { points, standings, num } from './points.js';
import { Clock, latency, picture, tuned, onTv } from './sync.js';
import { waits, soon } from './eta.js';
import { $, esc, LEVELS, rank, stars, awards, parts, sofar } from './ui.js';

// solo: samma vy i sångarens egen telefon. Då sköter mobilsidan rummet, och bara själva låten visas här.
export function startTv(net, code, lan, solo = null) {
  const lane = new Lane($('#t-lane')); let room = null, ac = null, src = [], load = null, t0ctx = 0, live = {}, songs = [], frame = 0, line = -2, words = [], phase = '', rows = null;
  let clock = null, outs = [], out = 0, lag = 0, want = 0, ages = [], frames = 0, seen = -5; // lag: så mycket senare än bilden som ljudet hörs i rummet
  if (!solo) document.body.classList.add('tv'); const on = (ev, f) => net.sock.on(ev, (d) => { if (!solo || solo.on()) f(d); });
  const ctx = () => { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; try { ac = /CrKey/.test(navigator.userAgent) ? new A({ sampleRate: 32000 }) : new A(); } catch { ac = new A(); } } /* Chromecast har ont om minne */ if (ac.state !== 'running') ac.resume().catch(() => {}); clock ||= new Clock(ac); return ac; };
  const need = () => { $('#t-unlock').hidden = !ac || ac.state === 'running'; }; ctx().onstatechange = need; setTimeout(need, 600); for (const e of ['pointerdown', 'click']) addEventListener(e, () => { ctx(); setTimeout(need, 200); }); addEventListener('keydown', () => { ctx(); setTimeout(need, 200); });
  setInterval(() => { if (ac?.state !== 'running') return; clock.tick(); outs.push(latency(ac)); if (outs.length > 60) outs.shift(); }, 100); // klockan och ljudets väg ut mäts hela tiden, så att de är säkra när låten startar
  const heard = () => (outs.length ? [...outs].sort((a, b) => a - b)[outs.length >> 1] : latency(ac)), hold = (l) => (solo ? picture(l, tuned(out)) : onTv(l, room?.trim));
  const halt = () => { for (const s of src) { s.onended = null; try { s.stop(); } catch {} } src = []; load = null; };

  // Nästa låt laddas så fort den är vald. Medan en annan låt spelas hämtas bara filen: att packa upp den tar för mycket minne på en Chromecast.
  let kept = new Map(); const nameOf = (s, f) => `${s.id}/${f}?v=${s.v || 1}`;
  const file = async (s, f) => { const r = await fetch(`${BASE}songs/${s.id}/${f}?k=${encodeURIComponent(room.key)}&v=${s.v || 1}`); if (!r.ok) throw new Error('ljudfilen saknas'); return r.arrayBuffer(); };
  const unpack = (b) => new Promise((ok, no) => ctx().decodeAudioData(b, ok, no));
  function ahead() {
    const s = room.next, calm = !['load', 'play'].includes(room.phase), want = s ? [s.files.backing, ...(room.guide ? [s.files.vocals] : [])] : []; const names = want.map((f) => nameOf(s, f)); if (room.phase === 'load') return; // låten som ska starta går först
    for (const k of kept.keys()) if (!names.includes(k)) kept.delete(k);
    want.forEach((f, i) => { const k = names[i]; let e = kept.get(k); if (!e) { e = { raw: file(s, f) }; kept.set(k, e); e.raw.catch(() => { if (kept.get(k) === e) kept.delete(k); }); } if (calm && !e.buf) { e.buf = e.raw.then(unpack); e.buf.catch(() => { if (kept.get(k) === e) kept.delete(k); }); } });
  }
  async function prepare(m) {
    halt(); const me = (load = { ...m }); lane.load(m.song); live = {}; passed = null; line = -2; markers.id = null; markers(m.song); out = heard(); lag = hold(m.lag || 0); want = lag; ages = []; frames = 0; duet(m.singers); lyric(-10);
    try {
      const get = async (f) => { const k = nameOf(m.song, f), e = kept.get(k); kept.delete(k); if (e) try { return await (e.buf || e.raw.then(unpack)); } catch {} return unpack(await file(m.song, f)); };
      me.back = await get(m.song.files.backing); if (m.guide) me.voc = await get(m.song.files.vocals);
      if (load !== me) return; for (let i = 0; ac.state !== 'running'; i++) { ctx(); need(); if (i > 150) throw new Error('ljudet är blockerat'); await new Promise((r) => setTimeout(r, 200)); if (load !== me) return; }
      need(); net.sock.emit('tvReady', { run: m.run });
    } catch (e) { if (load === me) net.sock.emit('tvError', { run: m.run, error: e?.message || 'okänt fel' }); }
  }
  on('load', prepare); on('halt', halt); if (!solo) net.sock.on('kicked', () => { location.href = `${BASE}?tv`; });
  on('go', ({ run }) => {
    if (!load || load.run !== run) return; const me = load, at = ac.currentTime + 4.4; t0ctx = at; out = heard(); lag = want = hold(load.lag || 0); // samma värde hela låten: servern mäter resten, och bilden får inte hoppa
    const play = (buf, t, g) => { const s = ac.createBufferSource(), v = ac.createGain(); s.buffer = buf; v.gain.value = g; s.connect(v); v.connect(ac.destination); s.start(t); src.push(s); return s; };
    const c = chirp(ac.sampleRate), cb = ac.createBuffer(1, c.length, ac.sampleRate); cb.getChannelData(0).set(c); for (const t of CHIRPS) play(cb, at + t, 1);
    play(me.back, at, 1).onended = () => { if (load === me) net.sock.emit('ended', { run, age: Math.round((ages.sort((x, y) => x - y)[ages.length >> 1] || 0) * 1000), fps: Math.round(frames / me.back.duration) }); }; if (me.voc) play(me.voc, at, me.guide);
    const start = net.toServer(clock.tick() + (at + out) * 1000); net.sock.emit('started', { run, t0: start, out: +out.toFixed(3), tuned: solo ? tuned(out) : null });
  });
  on('live', (d) => { if (solo) $('#t-low').hidden = !Object.values(d).some((x) => x.low); for (const id in d) { lane.drop(+id, d[id].gone); live[id] = { ...d[id].s, sum: d[id].sum }; tact(+id, d[id].beat); for (const fx of d[id].fx) pop(+id, fx); if (d[id].parts) finished(id, d[id].parts); } scores(); });
  on('lyrics', (d) => { if (lane.song?.id !== d.id) return; lane.song.lyrics = d.lyrics; line = -2; markers(lane.song); duet(load?.singers); });
  on('sync', (d) => { if (load?.run === d.run) { load.lag = d.lag; want = hold(d.lag); } });
  on('now', (d) => { for (const id in d) { lane.add(+id, d[id]); const l = d[id][d[id].length - 1]; if (l && seen > 0 && ages.length < 4000) ages.push(seen - l[0]); } });
  if (!solo) net.sock.on('library', (l) => { songs = l; if (room) show(); });
  if (!solo) net.onStale = () => {}; const fresh = () => { if (net.stale && !['load', 'play'].includes(room.phase)) location.href = `${BASE}?tv=${room.code}&k=${room.key}`; };
  if (!solo) { net.sock.on('room', (r) => { room = r; if (load) want = hold(load.lag || 0); show(); fresh(); ahead(); }); net.sock.on('connect', join); if (net.sock.connected) join(); }
  async function join() { try { const r = await net.call('tv', { code, kind: `${/CrKey/.test(navigator.userAgent) ? 'cast' : 'webb'} ${screen.width}x${screen.height}` }); code = r.room.code; history.replaceState(null, '', `${BASE}?tv=${code}&k=${r.room.key}`); room = r.room; net.joined = true; show(); fresh(); ahead(); if (r.resume) prepare(r.resume); } catch (e) { if (code && /Rummet finns inte/.test(e.message)) { code = ''; return join(); } $('#tv').hidden = false; $('#t-lobby').hidden = false; $('#t-play').hidden = $('#t-result').hidden = true; $('#t-msg').textContent = `${e.message}. Starta TV:n från mobilen igen.`; } }

  // Tidslinjen: hela låten uppdelad i vers och refräng. En del fylls medan den sjungs, och visar sedan hur det gick.
  let marks = [], told = null; const SHORT = { Refräng: 'Ref', Vers: 'V', Mellanspel: '' }, THE = { Refräng: 'Refrängen', Vers: 'Versen' };
  function markers(song) {
    const box = $('#t-parts'), D = song.duration, old = marks; box.textContent = ''; told = null; $('#t-cue').textContent = ''; marks = sections(song).filter((x) => x.k).map((x) => { const e = document.createElement('span'), f = document.createElement('i'), b = document.createElement('b'); e.className = { Refräng: 'r', Vers: 'v' }[x.k] || 'm'; e.style.left = `${(100 * x.t) / D}%`; e.style.width = `calc(${(100 * (x.e - x.t)) / D}% - 3px)`; e.append(f, b); box.append(e); return { ...x, el: e, f, b, got: song.id === markers.id ? old.find((o) => o.t === x.t)?.got || {} : {}, fit: false }; }); markers.id = song.id;
    if (marks.length) { const h = document.createElement('em'); box.append(h); marks.head = h; } lane.marks = marks; $('#t-parts').hidden = $('#t-cue').hidden = !marks.length; $('#t-play .track').hidden = marks.length > 0;
  }
  const mean = (m) => { const l = Object.values(m.got); return l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null; };
  // Den längsta texten som får plats i rutan
  function label(m) { const p = mean(m), l = p === null ? [m.k, SHORT[m.k], ''] : [`${m.k} ${p} %`, `${p} %`, `${p}`, '']; for (const x of l) { m.b.textContent = x; if (!x || m.b.offsetWidth <= m.el.clientWidth - 4) break; } m.fit = true; }
  const setText = (e, x) => { if (e.textContent !== x) e.textContent = x; };
  function timeline(t) {
    if (!marks.length) return; const D = lane.song.duration; marks.head.style.left = `${100 * Math.max(0, Math.min(1, t / D))}%`; let now = null, next = null;
    for (const m of marks) { if (!m.fit) label(m); const on = t >= m.t && t < m.e; if (on !== m.on) { m.on = on; m.el.classList.toggle('on', on); } const f = Math.max(0, Math.min(1, (t - m.t) / (m.e - m.t))); if (f !== m.w) { m.w = f; m.f.style.transform = `scaleX(${f})`; } if (on) now = m; if (!next && m.t > t) next = m; }
    const left = next ? Math.ceil(next.t - t) : 99, soon = left <= 5; if (told && t - told.at > 4) told = null;
    const txt = told && !soon ? told.txt : [now && now.k, next && left < 60 && `${next.k} ${soon ? `om ${left}` : `om ${left} s`}`].filter(Boolean).join('  ·  '); setText($('#t-cue'), t < 0 ? '' : txt); $('#t-cue').className = told && !soon ? 'told' : soon ? 'soon' : '';
  }
  addEventListener('resize', () => { for (const m of marks) m.fit = false; });
  function finished(id, parts) { for (const [at, p] of parts) { const m = marks.find((x) => Math.abs(x.t - at) < 0.5); if (!m) continue; m.got[id] = p; m.fit = false; const v = mean(m); told = { at: seen, txt: `${THE[m.k] || m.k}: ${v} %${v >= 90 ? '. Strålande!' : v >= 75 ? '. Snyggt!' : ''}` }; } }
  // Duett: varje rad får sin sångares namn och färg
  function duet(ids) {
    rows = null; if (ids?.length !== 2) return; const [a, b] = ids.map((i) => room.players.find((p) => p.id === i)); if (!a || !b) return; const np = noteParts(lane.song); lane.paint(np, a.color, b.color);
    const lp = np.every((x) => x === 'ab') ? lane.song.lyrics.map(() => 'ab') : lineParts(lane.song.lyrics || []); rows = lp.map((p) => (p === 'a' ? a : p === 'b' ? b : { name: 'Tillsammans', color: '#ffd23f' }));
  }
  // Sångtexten: raden som sjungs och nästa rad. Orden fylls i takt med sången.
  function lyric(t) {
    const L = lane.song?.lyrics || []; let i = -1; while (i + 1 < L.length && L[i + 1].t - 0.15 <= t) i++;
    // Efter en paus visas nästa parti redan tio sekunder innan det börjar, på samma plats som det sedan sjungs
    const end = i >= 0 ? L[i].t + L[i].d : -99, up = L[i + 1], over = i >= 0 && t > end + Math.max(0.3, Math.min(1.2, up ? up.t - end - 3.5 : 1.2)), cur = i < 0 || over ? null : L[i], pre = !cur && up && up.t - t < 10 ? up : null, row = cur || pre, k = cur ? i : i + 1, next = row && L[k + 1] && L[k + 1].t - t < 15 ? L[k + 1] : null, id = `${k} ${!!cur} ${!!pre} ${!!next}`;
    if (id !== line) { line = id; $('#t-now').className = pre ? 'pre' : ''; $('#t-now').innerHTML = row ? row.words.map((w) => `<span><b>${esc(w.w)}</b><i aria-hidden="true">${esc(w.w)}</i></span>`).join(' ') : ''; $('#t-next').textContent = next ? next.words.map((w) => w.w).join(' ') : ''; $('#t-now').style.setProperty('--w', rows && row ? rows[k].color : ''); $('#t-next').style.color = rows && next ? rows[k + 1].color : ''; $('#t-who').textContent = rows && row ? rows[k].name : ''; $('#t-who').style.color = rows && row ? rows[k].color : ''; words = row ? [...$('#t-now').querySelectorAll('i')].map((el, n) => [el, row.words[n]]) : []; }
    for (const [el, w] of words) el.style.width = `${Math.max(0, Math.min(1, (t - w.t) / w.d)) * 100}%`;
    // Prickar som räknar ner efter en paus
    const wait = up && !cur ? up.t - t : 9; $('#t-dots').textContent = wait < 3 && up.t - Math.max(end, -9) > 4 ? '●'.repeat(Math.ceil(Math.max(0.01, wait))) : '';
  }
  // Liten fanfar när resultatet visas
  function fanfare() {
    if (!ac || ac.state !== 'running') return; [[0, 523], [0.13, 659], [0.26, 784], [0.42, 1047]].forEach(([at, f], i) => { for (const h of [1, 2]) { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at, d = i === 3 ? 0.9 : 0.16; o.type = 'triangle'; o.frequency.value = f * h; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 / h, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + d + 0.05); } });
  }
  // Taktmätaren: visar om sångaren ligger före, i eller efter takten
  function tact(id, v) {
    const el = $(`#t-scores [data-id="${id}"] .beat`); if (!el) return; el.hidden = v == null; if (v == null) return; const k = { easy: 0.24, normal: 0.18, hard: 0.12 }[lv(id)] || 0.18, on = Math.abs(v) <= k;
    el.querySelector('i').style.left = `${28 + Math.max(-26, Math.min(26, (v / k) * 10.1))}%`; el.classList.toggle('ok', on); const t = on ? 'I takt' : v < 0 ? 'Lite för tidigt' : 'Lite för sent', s = el.querySelector('span'); if (s.textContent !== t) s.textContent = t;
  }
  function pop(id, txt) { const el = $(`#t-scores [data-id="${id}"] .fx`); if (!el) return; el.textContent = txt; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
  const rows3 = (l, on) => l.map((x) => `<li style="--c:${x.color}" class="${x.on ? '' : 'off'}${x.id === on ? ' now' : ''}"><i>${x.place}</i><b>${esc(x.name)}</b><span>${num(x.pts)} p</span></li>`).join('');
  // Tävling: poängen tickar upp medan man sjunger, och ställningen flyttar sig med
  function race() {
    const c = room.contest, p = room.players.find((x) => x.sing); if (!c || !p) return; const s = live[p.id], got = s ? points(s.sum, p.level) : 0, l = standings(c, room.players, { [p.id]: got }), my = l.find((x) => x.id === p.id), el = $(`#t-scores [data-id="${p.id}"]`); if (!el || !my) return;
    const next = l.filter((x) => x.pts > my.pts).pop(); el.querySelector('.pts').textContent = `${num(got)} p`; el.querySelector('.sub').textContent = `${s ? `${s.pct} % rätt · ` : ''}${next ? `${num(next.pts - my.pts)} p kvar till ${next.name}` : l.some((x) => x !== my && x.pts === my.pts) ? 'Delad ledning' : 'I ledningen'}`;
    const h = rows3(l, p.id), ol = $('#t-race'); if (ol && ol.dataset.h !== h) { ol.dataset.h = h; ol.innerHTML = h; }
    if (passed !== null && my.place < passed && s) pop(p.id, my.place === 1 ? 'Tar ledningen!' : `Upp på plats ${my.place}!`); passed = my.place;
  }
  let passed = null;
  function podium(c) {
    const l = standings(c, room.players), first = l.filter((x) => x.place === 1), h = JSON.stringify(l) + c.stage; if ($('#t-podium').dataset.h === h) return; $('#t-podium').dataset.h = h;
    $('#t-win').textContent = first.length > 1 ? `Delad seger: ${first.map((x) => x.name).join(' & ')}` : `${first[0]?.name || 'Ingen'} vann!`; const top = l.slice(0, 3);
    $('#t-steps').innerHTML = [1, 0, 2].filter((i) => top[i]).map((i) => `<div class="step s${top[i].place}" style="--c:${top[i].color};--i:${top.length - i}"><b>${esc(top[i].name)}</b><span class="pts">${num(top[i].pts)} p</span><i>${top[i].place}</i></div>`).join('');
    $('#t-rest').innerHTML = l.slice(3).map((x) => `<li><i>${x.place}</i> ${esc(x.name)} <b>${num(x.pts)} p</b></li>`).join(''); $('#t-best').textContent = c.best ? `Tävlingens bästa låt: ${c.best.name} med ${c.best.title}, ${num(c.best.pts)} p` : ''; setTimeout(fanfare, 2200); // vinnaren avslöjas sist
  }
  const lv = (id) => room.players.find((p) => p.id === +id)?.level;
  function scores() { if (room.contest) return race(); for (const id in live) { const el = $(`#t-scores [data-id="${id}"]`); if (el) { el.querySelector('.pts').textContent = `${num(points(live[id].sum, lv(id)))} p`; el.querySelector('.sub').textContent = parts(sofar(live[id], live[id].sum), lv(id)); } } }
  function alone() { // i telefonen: bara låten. Resten visar mobilsidan.
    const p = room.phase, playing = solo.on() && (p === 'load' || p === 'play'); $('#t-lobby').hidden = $('#t-result').hidden = $('#t-podium').hidden = true; $('#tv').hidden = $('#t-play').hidden = !playing; document.body.classList.toggle('solo', playing); if (playing) stage(); else halt(); if (p !== 'play') $('#t-low').hidden = true; if (solo.on() && p === 'result' && phase === 'play') fanfare(); phase = p;
  }
  function stage() {
    const c = room.contest, l = room.players.filter((x) => x.sing), ids = l.map((x) => x.id).join() + room.phase; if ($('#t-scores').dataset.ids !== ids) { $('#t-scores').dataset.ids = ids; $('#t-scores').innerHTML = l.map((x) => `<div data-id="${x.id}" style="--c:${x.color}"><b>${esc(x.name)}</b><span class="pts">0 p</span><small class="sub"></small><div class="beat" hidden><i></i><span></span></div><em class="fx"></em></div>`).join('') + (c ? '<ol id="t-race" class="stand"></ol>' : ''); passed = null; } scores(); if (!frame) draw();
  }
  // Kön med ungefärliga tider. Så många låtar som får plats visas, och resten räknas.
  function fill(ol, from, box, most = 12) {
    const w = waits(room, songs), all = room.queue.length - from; for (let n = Math.min(most, all); ; n--) {
      ol.innerHTML = n > 0 ? room.queue.slice(from, from + n).map((x, i) => `<li><span>${esc(songs.find((s) => s.id === x.id)?.title || '')}<small>${esc(crew(x))}</small></span><em data-i="${from + i}">${soon(w[from + i])}</em></li>`).join('') + (all > n ? `<li class="rest">och ${all - n} till</li>` : '') : '';
      if (n < 2 || box.offsetHeight <= innerHeight * 0.92) return;
    }
  }
  const crew = (q) => q.singers.map((i) => room.players.find((p) => p.id === i)?.name).filter(Boolean).join(' & ');
  function coming() {
    if (solo || !room) return; const el = $('#t-then'), w = waits(room, songs), on = !$('#t-play').hidden;
    $('#t-lobby').classList.toggle('full', room.queue.length > 4); if (!$('#t-lobby').hidden) fill($('#t-queue'), 1, $('#t-lobby .left')); if (!$('#t-result').hidden) { fill($('#t-soon'), 0, $('#t-result aside'), 6); $('#t-soonhead').hidden = !room.queue.length; }
    el.hidden = !on || room.queue.length < 2; if (on) el.innerHTML = room.queue.slice(1, 5).map((x, i) => `<span><b>${esc(crew(x))}</b> ${esc(songs.find((s) => s.id === x.id)?.title || '')} <em>${soon(w[i + 1])}</em></span>`).join('');
  }
  if (!solo) { setInterval(coming, 10000); addEventListener('resize', coming); }
  function show() {
    if (solo) return alone(); const p = room.phase, playing = p === 'load' || p === 'play'; $('#tv').hidden = false; const c = room.contest, won = c?.stage === 'done' && p === 'lobby', run = c?.stage === 'run'; $('#t-lobby').hidden = playing || p === 'result' || won; $('#t-podium').hidden = !won; if (won) podium(c); else $('#t-podium').dataset.h = ''; $('#t-play').hidden = !playing; $('#t-result').hidden = p !== 'result'; if (p !== 'play' && p !== 'load') halt();
    const url = `${lan || location.origin + BASE}?room=${room.code}&k=${room.key}`;
    if ($('#t-qr').dataset.u !== url) { $('#t-qr').dataset.u = url; const q = window.qrcode(0, 'M'); q.addData(url); q.make(); $('#t-qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    $('#t-code').textContent = room.code; const s = songs.find((x) => x.id === room.pick), title = (id) => songs.find((x) => x.id === id)?.title || '', names = (q) => q.singers.map((i) => room.players.find((p) => p.id === i)?.name).filter(Boolean).join(' & ');
    $('#t-qhead').hidden = room.queue.length < 2;
    $('#t-song').innerHTML = s ? `<b>${esc(s.title)}</b><span>${esc([s.artist, names(room.queue[0])].filter(Boolean).join(' · '))}</span>` : '<b>Ingen låt vald</b><span>Lägg till låtar från mobilen</span>'; $('#t-msg').textContent = room.error || '';
    $('#t-h1').textContent = run ? `Runda ${c.round} av ${c.rounds}` : c ? 'Tävling' : 'Karaokay'; $('#t-lead').textContent = !c ? 'Skanna koden med mobilen och sjung.' : run ? `Låt ${c.total - c.left + 1} av ${c.total}` : `${c.rounds} ${c.rounds === 1 ? 'låt' : 'låtar'} var. ${{ all: 'Låtarna slumpas bland alla.', genres: `Låtarna slumpas från ${c.genres.join(', ') || 'valda genrer'}.`, own: 'Välj dina låtar på mobilen.' }[c.source]} Skanna koden för att vara med.`;
    if (run && s) $('#t-song').innerHTML = `<b style="color:${room.players.find((x) => x.sing)?.color}">${esc(names(room.queue[0]))} sjunger</b><span>${esc(s.title)}, ${esc(s.artist)}</span>`; else if (c) $('#t-song').innerHTML = ''; $('#t-stand').hidden = !run; $('#t-stand').classList.toggle('many', !!run && c.who.length > 4); $('#t-players').hidden = run; if (run) $('#t-stand').innerHTML = rows3(standings(c, room.players), room.queue[0]?.singers[0]);
    $('#t-keeps').hidden = !room.keeps || !room.rec;
    if (c && !run) $('#t-players').innerHTML = room.players.map((x) => `<li style="--c:${x.color}" class="${x.on && !c.out.includes(x.id) ? '' : 'off'}">${esc(x.name)}<small>${c.out.includes(x.id) ? 'I publiken' : c.source === 'own' ? `Har valt ${c.picks[x.id]?.length || 0} av ${c.rounds}` : 'Är med'}</small></li>`).join(''); else $('#t-players').innerHTML = room.players.map((x) => `<li style="--c:${x.color}" class="${x.on ? '' : 'off'}">${esc(x.name)}<small>${x.sing ? `Sjunger härnäst · ${x.mic ? 'mikrofonen är på' : 'väntar på mikrofon'}${x.uses !== null && x.uses !== x.id ? ` · mobil: ${esc(room.players.find((y) => y.id === x.uses)?.name || '')}` : ''}` : '<span>I publiken</span>'}</small></li>`).join('');
    if (playing) stage(); if (p !== 'result') coming();
    if (p === 'result') {
      const aw = awards(room.result), rest = room.players.filter((x) => x.songs > 1 || (x.songs && room.players.filter((y) => y.songs).length > 1)).sort((x, y) => y.sum - x.sum);
      $('#t-done').textContent = room.done.whole ? room.done.title : `${room.done.title} (avbruten, ${c ? 'sjungs om' : 'räknas inte'})`;
      $('#t-duo').hidden = !room.done.duo; $('#t-duo').innerHTML = room.done.duo ? `<b>${esc(room.done.duo.name)}</b><span class="pts">${num(room.done.duo.pts)} p</span>${stars(room.done.duo.total)}` : '';
      $('#t-list').innerHTML = room.result.map((x, i) => `<li style="--c:${x.color};--i:${i}"><b>${esc(x.name)}</b><span class="pts">${num(x.pts)} p</span><span class="rk">${stars(x.total)} ${rank(x.total).name}</span><small>${parts(x, x.level)} · ${LEVELS[x.level]}</small>${(aw[x.id] || []).concat(x.rank === 1 ? ['Nytt rekord!'] : []).map((w) => `<em>${w}</em>`).join('')}</li>`).join('');
      $('#t-top').innerHTML = room.done.top.map((x) => `<li>${esc(x.name)}<b>${num(x.pts)} p</b></li>`).join(''); $('#t-tophead').hidden = !room.done.top.length;
      $('#t-sum').className = c ? 'stand' : ''; $('#t-sumhead').textContent = c ? (c.left ? 'Ställningen' : 'Slutställningen') : 'Kvällens ställning'; $('#t-sum').innerHTML = c ? rows3(standings(c, room.players), room.result[0]?.id) : rest.map((x) => `<li>${esc(x.name)}<b>${num(x.sum)} p</b></li>`).join(''); $('#t-sumhead').hidden = !c && !rest.length; coming(); if (phase !== 'result') fanfare();
    }
    phase = p;
  }
  function draw() {
    if ($('#t-play').hidden) { frame = 0; return; } frame = requestAnimationFrame(draw); if (!lane.song) return;
    const playing = room.phase === 'play' && src.length, t = playing ? clock.now() - t0ctx - out - lag : -5; seen = t; frames++; if (Math.abs(want - lag) > 0.002) lag = t < 0 ? want : lag + (want - lag) * 0.06; lane.draw(t, room.players, solo ? { ahead: innerWidth > innerHeight ? 4 : 3, behind: 1.2 } : { big: true }); lyric(t);
    $('#t-count').textContent = !playing ? 'Laddar låten …' : t < -1.4 ? (solo ? 'Gör dig redo …' : 'Lyssnar in rummet, var tysta …') : t < 0 ? 'Nu kör vi!' : '';
    timeline(t);
    $('#t-title').textContent = t < 0 ? lane.song.title : ''; $('#t-bar').style.transform = `scaleX(${Math.max(0, Math.min(1, t / lane.song.duration))})`;
  }
  return { wake: ctx, ctx, tuned: () => !!ac && tuned(heard()) !== null, update(r) { room = r; show(); if (solo.on()) ahead(); } };
}
