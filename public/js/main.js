// Mobilen: gå med, välj låt, sjung.
import { Net, BASE } from './net.js';
import { Mic } from './mic.js';
import { Lane } from './lane.js';
import { startTv } from './tv.js';
import { noteParts } from './parts.js';
import { decode } from './ultrastar.js';
import { kind, match } from './folder.js';
import { $, $$, esc, fmt, LEVELS, rank, stars, awards, parts } from './ui.js';
const store = { get: (k) => { try { return localStorage.getItem(`karaokay.${k}`); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(`karaokay.${k}`, v); } catch {} } };
const q = new URLSearchParams(location.search), key = q.get('k') || '', isTv = q.has('tv'); let cfg = {};
fetch(`${BASE}config.json`).then((r) => r.json()).then((c) => { cfg = c; boot(); });
function boot() {
if (!cfg.login && !key) { $('#login').hidden = false; $('#login').onsubmit = async (e) => { e.preventDefault(); const r = await fetch(`${BASE}login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) }); if (r.ok) location.reload(); else $('#login .err').textContent = (await r.json()).error; }; }
else if (isTv) startTv(new Net(key), q.get('tv') || '', /^(localhost|127\.)/.test(location.hostname) ? cfg.lan : null); else phone();
}

function phone() {
  const net = new Net(key), mic = new Mic(net), lane = new Lane($('#p-lane')); let room = null, me = null, songs = [], jobs = { list: [], online: false }, t0 = null, song = null, code = q.get('room') || '', tab = 'lib', full = false, openId = null;
  const using = () => (room?.players || []).filter((p) => p.sing && p.uses === me), my = (p) => p.id === me || (p.local && p.by === me), put = (el, h) => { if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } };
  const mine = () => room?.players.find((p) => p.id === me);
  const err = (e) => { $('#p-err').textContent = e?.message || e || ''; }, act = (f) => async (e) => { err(''); try { await f(e); } catch (x) { err(x); } };
  $('#join').hidden = false; $('#name').value = store.get('name') || ''; $('#code').value = code; $('#join-go').textContent = code ? 'Gå med' : 'Starta ett rum'; $('#code').oninput = () => { $('#join-go').textContent = $('#code').value ? 'Gå med' : 'Starta ett rum'; };
  net.sock.on('connect_error', (e) => { if (e.message === 'login') $('#join .err').textContent = 'Länken har gått ut. Skanna QR-koden på TV:n igen.'; });
  async function join() {
    const name = $('#name').value.trim(); code = ($('#code').value || code).toUpperCase(); const r = await net.call('join', { name, code, token: code ? store.get(`token.${code}`) : null });
    me = r.me; full = r.full; code = r.room.code; store.set('name', name); store.set(`token.${code}`, r.token); net.joined = true; history.replaceState(null, '', `?room=${code}${key ? `&k=${key}` : ''}`);
    $('#join').hidden = true; $('#phone').hidden = false; if (r.song) { song = r.song; if (lane.song?.id !== song.id) lane.load(song); } t0 = r.t0; onRoom(r.room); if (mic.on) net.sock.emit('mic', { on: true });
  }
  $('#join').onsubmit = async (e) => { e.preventDefault(); $('#join .err').textContent = ''; try { await join(); } catch (x) { $('#join .err').textContent = x.message; } };
  const back = code && store.get(`token.${code.toUpperCase()}`) && $('#name').value; // omladdad sida: gå med direkt igen
  net.sock.on('connect', () => { if (me !== null) join().catch((e) => { if (!/finns inte/.test(e.message)) return err(e); if (net.stale) { history.replaceState(null, '', key ? `?k=${key}` : BASE); return location.reload(); } mic.stop(); me = null; code = ''; $('#code').value = ''; $('#phone').hidden = true; $('#join').hidden = false; $('#join-go').textContent = 'Starta ett rum'; $('#join .err').textContent = 'Rummet är stängt. Skanna TV:ns kod igen eller starta ett nytt.'; }); else if (back) join().catch(() => {}); });
  net.sock.on('disconnect', () => err('Tappade kontakten. Försöker igen …')); net.sock.on('room', onRoom);
  net.sock.on('library', (l) => { songs = l; list(); if ($('#s-box').open) getLists(net.call('lists')).catch(() => {}); }); net.sock.on('jobs', (j) => { jobs = j; list(); if ($('#s-box').open) drawList(); });
  net.sock.on('load', (d) => { song = d.song; t0 = null; lane.load(song); $('#p-fx').textContent = ''; }); net.sock.on('play', (d) => { t0 = d.t0; });
  net.sock.on('live', (d) => { const l = shown().filter((p) => d[p.id]); if (l.length) { $('#p-pts').textContent = `${Math.round(l.reduce((n, p) => n + d[p.id].s.total, 0) / l.length)} %`; $('#p-sub').textContent = l.length > 1 ? l.map((p) => `${p.name} ${d[p.id].s.total} %`).join(' · ') : parts(d[l[0].id].s); } $('#p-low').hidden = !l.some((p) => d[p.id].low); for (const { id } of l) { lane.drop(id, d[id].gone); const fx = d[id].fx.slice(-1)[0]; if (fx) { const el = $('#p-fx'); el.textContent = fx; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); } } });

  net.sock.on('now', (d) => { for (const id in d) lane.add(+id, d[id]); });
  const shown = () => (room?.players || []).filter((p) => p.sing && (p.id === me || p.uses === me)); // sångarna på den här mobilens skärm

  net.sock.on('kicked', () => { mic.stop(); store.set(`token.${code}`, ''); location.href = BASE; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) mic.wake(); });
  $('#p-level').onclick = act((e) => e.target.dataset.v && net.call('level', { v: e.target.dataset.v }));
  $('#p-queue').onchange = act((e) => { const [a, b] = e.target.value.split('+').map(Number); return net.call('singers', { id: e.target.dataset.id, ids: b ? [a, b] : [a] }).catch((x) => { show(); throw x; }); });
  $('#p-queue').onclick = act((e) => { const b = e.target.closest('button'); if (b?.dataset.a === 'join') return net.call('singers', { id: b.dataset.id, ids: [+b.dataset.with, me] }); if (b) return net.call(b.dataset.a, { id: b.dataset.id }); });
  $('#p-addform').onsubmit = act(async (e) => { e.preventDefault(); const { id } = await net.call('add-player', { name: $('#p-addname').value }); $('#p-addname').value = ''; $('#p-addname').blur(); $('#p-for').value = id; });
  $('#p-people').onchange = act((e) => e.target.dataset.lv && net.call('level', { id: +e.target.dataset.lv, v: e.target.value }));
  $('#p-miclist').onchange = act((e) => net.call('use-mic', { id: +e.target.dataset.mic, via: +e.target.value }).catch((x) => { $('#p-miclist').dataset.h = ''; show(); throw x; }));
  $('#p-miclist').onclick = act(async (e) => { const b = e.target.closest('[data-here]'); if (!b) return; if (!mic.on) await micOn(); await net.call('use-mic', { id: +b.dataset.here, via: me }); });
  $('#p-people').onclick = act((e) => { const b = e.target.closest('[data-kick]'); if (b && confirm(`Ta bort ${b.dataset.name} från rummet?`)) return net.call('kick', { id: +b.dataset.kick }); });
  $('#p-filter').oninput = list; $('#p-reset').onclick = act(() => confirm('Nollställa kvällens ställning?') && net.call('reset'));
  const dlg = $('#p-song'), dact = (f) => act(async (e) => { dlg.close(); await f(e); });
  async function openSong(id) { const s = songs.find((x) => x.id === id); if (!s) return; openId = id; $('#d-title').textContent = s.title; $('#d-info').textContent = [s.artist, s.key, s.bpm && `${Math.round(s.bpm)} bpm`, fmt(s.duration), s.text ? 'med sångtext' : 'utan sångtext'].filter(Boolean).join(' · '); $('#d-top').innerHTML = ''; $('#d-edit').hidden = !full; $('#d-edit').href = `${BASE}edit.html?id=${encodeURIComponent(id)}`; $('#d-redo').hidden = !full || !id.startsWith('yt-') || !jobs.online; $('#d-del').hidden = !full || id === 'demo'; dlg.showModal(); const { top } = await net.call('top', { id }); if (openId === id) $('#d-top').innerHTML = top.map((x) => `<li><span>${esc(x.name)} <small>${LEVELS[x.level] || ''} ${esc(x.at)}</small></span><b>${x.total}</b></li>`).join('') || '<li><small>Ingen har sjungit den än.</small></li>'; }
  $('#d-close').onclick = () => dlg.close(); dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  $('#d-redo').onclick = dact(() => confirm('Analysera om låten? Ändringar du gjort i redigeraren skrivs över.') && net.call('again-analyze', { id: openId }));
  $('#d-del').onclick = dact(() => confirm('Ta bort låten och dess topplista? Det går inte att ångra.') && net.call('delete', { id: openId }));

  const micOn = async () => { await mic.start(); mic.onLost = () => net.sock.emit('mic', { on: false }); net.sock.emit('mic', { on: true }); show(); };
  $('#p-mic').onclick = act(async () => { if (mic.on) { mic.stop(); net.sock.emit('mic', { on: false }); show(); } else await micOn(); });
  $('#p-start').onclick = act(() => net.call('start')); $('#p-stop').onclick = act(() => net.call('stop')); $('#p-again').onclick = act(() => net.call('again'));
  $('#p-guide').onclick = act((e) => e.target.dataset.g && net.call('set', { guide: +e.target.dataset.g })); $('#p-rec').onchange = act((e) => net.call('set', { rec: e.target.checked }));
  for (const b of $$('#p-tabs button')) b.onclick = () => { tab = b.dataset.tab; for (const x of $$('#p-tabs button')) x.setAttribute('aria-selected', x === b); $('#p-lib').hidden = tab !== 'lib'; $('#p-find').hidden = tab !== 'find'; };
  $('#p-lib').onclick = act(async (e) => { const t = (k) => e.target.closest(`[data-${k}]`)?.dataset; const m = t('more'), d = t('dismiss'), r = t('retry'), p = t('id'); if (m) return openSong(m.more); if (d) return net.call('dismiss', { id: d.dismiss }); if (r) { await net.call('dismiss', { id: r.job }); return net.call('import', { yt: r.retry, title: r.title }); } if (p) return net.call('pick', { id: p.id, who: forWho() }); });
  const forWho = () => +$('#p-for').value || me;
  $('#p-search').onsubmit = act(async (e) => { e.preventDefault(); $('#p-q').blur(); $('#p-hits').innerHTML = '<p class="note">Söker …</p>'; try { const { hits } = await net.call('search', { q: $('#p-q').value }); $('#p-hits').innerHTML = hits.map((h) => `<button class="song" data-yt="${h.yt}" data-title="${esc(h.title)}" ${h.duration > 600 ? 'disabled' : ''}><img src="${esc(h.image)}" alt=""><span><b>${esc(h.title)}</b><small>${esc(h.channel)} · ${h.duration > 600 ? 'för lång' : fmt(h.duration)}</small></span></button>`).join('') || '<p class="note">Inga träffar.</p>'; } catch (x) { $('#p-hits').innerHTML = ''; throw x; } });
  $('#p-hits').onclick = act(async (e) => { const b = e.target.closest('[data-yt]'); if (!b) return; const r = await net.call('import', { yt: b.dataset.yt, title: b.dataset.title }); if (!r.queued) await net.call('pick', { id: r.songId, who: forWho() }); $('#p-tabs [data-tab=lib]').click(); });
  $('#p-file').onchange = act(async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 150e6) throw new Error('Filen är för stor (högst 150 MB)'); $('#p-up').textContent = 'Laddar upp …'; try { const r = await fetch(`${BASE}upload?name=${encodeURIComponent(f.name)}&k=${encodeURIComponent(room.key)}`, { method: 'POST', body: f }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Uppladdningen misslyckades'); } finally { $('#p-up').textContent = 'Ladda upp en ljudfil'; } $('#p-tabs [data-tab=lib]').click(); });

  // Spotify-spellistor
  let lists = [], open = null, asking = null, maybe = null; const getLists = async (r) => { lists = (await r).lists; if (!lists.some((l) => l.id === open)) open = lists[0]?.id || null; drawList(); };
  function drawList() {
    const l = lists.find((x) => x.id === open); $('#s-row').hidden = !l; $('#s-drop').hidden = !full; $('#s-filter').hidden = !l || l.tracks.length < 10; if (!l) { $('#s-list').innerHTML = ''; $('#s-info').textContent = ''; return; }
    $('#s-pick').innerHTML = lists.map((x) => `<option value="${esc(x.id)}" ${x.id === open ? 'selected' : ''}>${esc(x.name)}</option>`).join(''); const f = $('#s-filter').value.toLowerCase().trim();
    $('#s-info').textContent = `${l.tracks.filter((t) => t.song).length} av ${l.tracks.length} finns i spelet.${l.cut ? ' Spotify visar bara de första 100 låtarna. Dela upp längre listor.' : ''}`;
    $('#s-list').innerHTML = l.tracks.filter((t) => !f || `${t.title} ${t.artist}`.toLowerCase().includes(f)).map((t) => { const j = t.wait && jobs.list.find((x) => x.songId === t.wait && x.state !== 'failed'), q = t.song && room?.queue.some((x) => x.id === t.song), st = q ? 'Ligger i kön' : t.song ? 'Klar att sjunga' : j ? j.step : asking === t.id ? 'Letar efter rätt version …' : '';
      return `<button class="song" data-t="${esc(t.id)}" ${q || j || asking === t.id ? 'disabled' : ''}><span><b>${esc(t.title)}</b><small>${esc(t.artist)} · ${st ? `<strong>${esc(st)}</strong>` : fmt(t.duration)}</small></span></button>${maybe?.id === t.id ? `<div class="maybe"><p class="note">${maybe.hits.length ? 'Osäker träff. Välj rätt version:' : 'Hittade ingen version som passar. Prova att söka själv.'}</p>${maybe.hits.map((h) => `<button class="song" data-v="${esc(h.yt)}"><img src="${esc(h.image)}" alt=""><span><b>${esc(h.title)}</b><small>${esc(h.channel)} · ${fmt(h.duration)}</small></span></button>`).join('')}</div>` : ''}`; }).join('');
  }
  $('#s-box').ontoggle = act(() => $('#s-box').open && getLists(net.call('lists'))); $('#s-pick').onchange = (e) => { open = e.target.value; maybe = null; drawList(); }; $('#s-filter').oninput = drawList;
  $('#s-add').onsubmit = act(async (e) => { e.preventDefault(); $('#s-info').textContent = 'Hämtar …'; try { const r = await net.call('list-add', { url: $('#s-url').value }); open = r.open; $('#s-url').value = ''; $('#s-filter').value = ''; await getLists(r); } catch (x) { drawList(); throw x; } });
  $('#s-drop').onclick = act(() => confirm('Ta bort spellistan? Låtarna i spelet blir kvar.') && getLists(net.call('list-drop', { id: open })));
  $('#s-list').onclick = act(async (e) => {
    const v = e.target.closest('[data-v]'), b = e.target.closest('[data-t]'); if (!v && !b) return; const id = v ? maybe.id : b.dataset.t, t = lists.flatMap((l) => l.tracks).find((x) => x.id === id); if (t.song) return net.call('pick', { id: t.song }); if (asking) throw new Error('Vänta på förra sökningen');
    asking = id; maybe = null; drawList(); try { const r = await net.call('track', { id, yt: v?.dataset.v }); if (r.hits) maybe = { id, hits: r.hits }; else if (!r.queued) await net.call('pick', { id: r.songId }); await getLists(net.call('lists')); } finally { asking = null; drawList(); }
  });

  // Mappimport: filerna skickas en i taget, och sedan sköter servern resten
  let plan = null, sending = false; const info = (t) => { $('#f-info').textContent = t; };
  addEventListener('beforeunload', (e) => { if (sending) e.preventDefault(); });
  $('#f-dir').onchange = act(async (e) => {
    const all = [...e.target.files], at = new Map(all.map((f) => [f.webkitRelativePath || f.name, f])); e.target.value = ''; info('Läser mappen …'); const txts = [];
    for (const [p, f] of at) if (kind(p) === 'txt' && f.size < 2e6) txts.push({ path: p, text: decode(await f.arrayBuffer()) });
    plan = { at, ...match([...at.keys()].filter((p) => kind(p) === 'audio'), txts, songs) }; const { make, attach, lost } = plan, n = make.length + attach.length, us = make.filter((m) => m.text).length;
    info(n ? `${make.length} nya låtar${us ? `, varav ${us} med UltraStar-fil` : ''}.${attach.length ? ` ${attach.length} UltraStar-filer till låtar som redan finns.` : ''}` : 'Hittade inget nytt i mappen.'); $('#f-go').hidden = !n; $('#f-go').textContent = `Lägg till ${n}`;
    $('#f-lost').hidden = !lost.length; $('#f-lost summary').textContent = `${lost.length} UltraStar-filer saknar ljudfil`; $('#f-lost p').textContent = lost.join(', ');
  });
  $('#f-go').onclick = act(async () => {
    const { at, make, attach } = plan, bad = [], n = make.length + attach.length; let i = 0; sending = true; $('#f-go').hidden = true; $('#f-dir').disabled = true;
    const send = async (url, body) => { for (let k = 0; ; k++) { const r = await fetch(`${BASE}${url}`, { method: 'POST', body }).catch(() => null); if (r?.ok) return r.json(); if (r || k > 5) throw new Error((await r?.json().catch(() => null))?.error || 'Servern svarar inte'); await new Promise((x) => setTimeout(x, 3000 * (k + 1))); } };
    for (const m of [...attach, ...make]) { info(`Skickar ${++i} av ${n}: ${m.name}. Låt sidan vara öppen.`); try { if (m.id) await send(`ultrastar?id=${encodeURIComponent(m.id)}`, m.text); else { const f = at.get(m.audio); if (f.size > 150e6) throw new Error('för stor'); const u = m.text ? (await send('ultrastar', m.text)).us : ''; await send(`upload?bulk=1&us=${u}&name=${encodeURIComponent(`${m.name}.x1`)}`, f); } } catch (x) { bad.push(`${m.name} (${x.message})`); } }
    sending = false; $('#f-dir').disabled = false; info(`Klart. ${n - bad.length} skickades. Du kan stänga sidan: låtarna görs i ordning en efter en.${bad.length ? ` Gick inte: ${bad.join(', ')}` : ''}`); plan = null;
  });

  // Analysdatorerna: bara för den som är inloggad
  const pcs = async () => {
    const { list: l, group: gr } = await net.call('computers'), on = l.filter((c) => c.on); $('#c-sum').textContent = on.length ? `${on.length} igång` : 'ingen igång';
    $('#c-list').innerHTML = l.map((c) => `<li><span><b>${esc(c.name)}</b><small>${!c.on ? 'Avstängd' : [c.song ? `Gör ${esc(c.song)}, ${Math.round(c.pct)} %` : c.load > 0.5 ? 'Används till annat' : 'Ledig', esc(c.gpu || 'utan grafikkort'), `ca ${c.min} min per låt`].join(' · ')}</small></span>${gr.on ? `<label class="mini"><input type="checkbox" data-share="${esc(c.id)}" ${c.share ? 'checked' : ''}> Hjälper gruppen</label>` : ''}${c.fixed ? '' : `<button data-pc="${esc(c.id)}" data-name="${esc(c.name)}" aria-label="Koppla bort ${esc(c.name)}">✕</button>`}</li>`).join('') || '<li><small>Ingen dator är kopplad än.</small></li>'; $('#g-on').checked = gr.on;
    $('#g-info').textContent = `Servrar som är med hjälper varandra. Dina datorer gör andras låtar när de är lediga: de hämtar då låtar från YouTube via ditt nät.${gr.hub ? '' : ' Du får hjälp när dina egna datorer är avstängda.'} Bara låtar från YouTube skickas, aldrig filer ni laddar upp.${gr.on ? ` Just nu hjälper ${gr.n} ${gr.n === 1 ? 'dator eller server' : 'datorer eller servrar'} till.` : ''}`;
  };
  setInterval(() => { if (full && $('#p-pcs').open && !document.hidden && net.joined) pcs().catch(() => {}); }, 3000); $('#p-pcs').ontoggle = () => { if ($('#p-pcs').open) pcs().catch(err); };
  $('#c-add').onclick = act(async () => { const { code: c } = await net.call('pair'); $('#c-cmd').textContent = `irm ${location.origin}${BASE}dator/${c} | iex`; $('#c-how').hidden = false; $('#c-copy').textContent = 'Kopiera raden'; });
  $('#c-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#c-cmd').textContent); $('#c-copy').textContent = 'Kopierad'; } catch { getSelection().selectAllChildren($('#c-cmd')); } };
  $('#g-on').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('group', { on }); } catch (x) { e.target.checked = !on; throw x; } await pcs(); }); $('#c-list').onchange = act((e) => e.target.dataset.share && net.call('share', { id: e.target.dataset.share, on: e.target.checked }));
  $('#c-list').onclick = act(async (e) => { const b = e.target.closest('[data-pc]'); if (b && confirm(`Koppla bort ${b.dataset.name}? Programmet på datorn stängs av.`)) { await net.call('unpair', { id: b.dataset.pc }); await pcs(); } });

  const songRow = (s) => { const q = room?.queue.some((x) => x.id === s.id); return `<div class="song"><button class="add" data-id="${esc(s.id)}" ${q || s.off ? 'disabled' : ''}>${s.image ? `<img src="${esc(s.image)}" alt="" loading="lazy">` : ''}<span><b>${esc(s.title)}</b><small>${q ? 'Ligger i kön' : s.off ? 'Datorn där låten ligger är avstängd' : esc([s.artist, fmt(s.duration)].filter(Boolean).join(' · '))}</small></span></button><button class="more" data-more="${esc(s.id)}" aria-label="Mer om ${esc(s.title)}">⋯</button></div>`; };
  // Teman överst, sedan genre och artist. Allt med det mest populära först.
  let theme = null; const openGenres = new Set(), byPop = (a, b) => (b.pop || 0) - (a.pop || 0) || a.title.localeCompare(b.title, 'sv');
  const groups = (l, of, weigh) => { const m = new Map(); for (const s of l) for (const k of of(s)) m.has(k) ? m.get(k).push(s) : m.set(k, [s]); return [...m].map(([name, x]) => ({ name, songs: x.sort(byPop), w: weigh(x) })).sort((a, b) => (a.name === 'Övrigt') - (b.name === 'Övrigt') || b.w - a.w || a.name.localeCompare(b.name, 'sv')); };
  const sum = (x) => x.reduce((n, s) => n + (s.pop || 0), 0), top = (x) => Math.max(...x.map((s) => s.pop || 0)), artists = (l) => groups(l, (s) => [s.artist || 'Okänd artist'], top);
  const count = (n) => `${n} ${n === 1 ? 'låt' : 'låtar'}`;
  function browse(l) {
    const th = groups(l, (s) => s.themes || [], sum).filter((g) => g.songs.length > 1), on = th.find((g) => g.name === theme); if (!on) theme = null;
    return (th.length ? `<h2 class="lib-h">Teman</h2><div class="chips">${th.map((g) => `<button class="chip" data-theme="${esc(g.name)}" aria-pressed="${g === on}">${esc(g.name)} <small>${g.songs.length}</small></button>`).join('')}</div>` : '')
      + (on ? `<div class="lib-on"><h2>${esc(on.name)}</h2><button class="btn sm" data-theme="">Visa alla</button></div>${on.songs.map(songRow).join('')}`
        : `<h2 class="lib-h">Genrer</h2>${groups(l, (s) => [s.genre || 'Övrigt'], sum).map((g) => { const as = artists(g.songs); return `<details class="genre" data-genre="${esc(g.name)}" ${openGenres.has(g.name) ? 'open' : ''}><summary><b>${esc(g.name)}</b><small>${count(g.songs.length)} · ${esc(as.slice(0, 3).map((a) => a.name).join(', '))}</small></summary>${as.map((a) => `<h3>${esc(a.name)}</h3>${a.songs.map(songRow).join('')}`).join('')}</details>`; }).join('')}`);
  }
  $('#p-lib').addEventListener('click', (e) => { const b = e.target.closest('[data-theme]'); if (!b) return; const x = $('.chips')?.scrollLeft; theme = b.dataset.theme && b.dataset.theme !== theme ? b.dataset.theme : null; list(); if ($('.chips')) $('.chips').scrollLeft = x; });
  $('#p-lib').addEventListener('toggle', (e) => { const g = e.target.dataset?.genre; if (g) e.target.open ? openGenres.add(g) : openGenres.delete(g); }, true);

  function list() {
    const f = $('#p-filter').value.toLowerCase().trim(), l = songs.filter((s) => !f || `${s.title} ${s.artist} ${s.genre || ''} ${(s.themes || []).join(' ')}`.toLowerCase().includes(f)).sort(byPop); $('#p-filter').hidden = songs.length < 6;
    $('#p-lib').innerHTML = jobs.list.map((j) => `<div class="song job ${j.state}"><span><b>${esc(j.title)}</b><small>${esc(j.step)}${j.pc && j.state === 'active' ? ` · ${esc(j.pc)}` : ''}</small>${j.state === 'failed' ? `<span class="row">${j.yt ? `<button class="btn sm" data-retry="${j.yt}" data-job="${j.id}" data-title="${esc(j.title)}">Försök igen</button>` : ''}<button class="btn sm" data-dismiss="${j.id}">Dölj</button></span>` : `<i style="transform:scaleX(${j.pct / 100})"></i>`}</span></div>`).join('') + (jobs.more ? `<p class="note">${jobs.more} låtar till väntar i kön.</p>` : '')
      + (l.length ? (f || songs.length < 6 ? l.map(songRow).join('') : browse(l)) : songs.length ? '<p class="note">Ingen låt matchar.</p>' : jobs.list.length ? '' : '<p class="note">Inga låtar än. Sök efter en låt för att lägga till den.</p>');
    $('#p-off').hidden = jobs.online; $('#p-pcs').hidden = $('#f-box').hidden = $('#p-admin').hidden = !full; if (full && !$('#p-pcs').open) $('#c-sum').textContent = jobs.online ? 'igång' : 'ingen igång';
  }
  // Uppdaterat spel: ladda om, men aldrig mitt i en låt
  const fresh = () => { if (net.stale && !['load', 'play'].includes(room?.phase)) location.reload(); }; net.onStale = () => { if (me === null) location.reload(); };
  function onRoom(r) { room = r; fresh(); if ($('#s-box').open) drawList(); err(r.error); mic.sending = (r.phase === 'load' || r.phase === 'play') && !!using().length; show(); list(); }
  function show() {
    const p = room.phase, m = mine(); if (!m) return; const host = room.host === me, s = songs.find((x) => x.id === room.pick);
    $('#p-lobby').hidden = p !== 'lobby'; $('#p-play').hidden = p !== 'load' && p !== 'play'; $('#p-result').hidden = p !== 'result'; $('#p-code').textContent = room.code; $('#p-me').textContent = m.name; $('#phone').style.setProperty('--c', m.color);
    $('#p-tv').hidden = room.tv > 0; $('#p-tvurl').textContent = `${location.host}${BASE}?tv=${room.code}`; cast(room);
    const us = using(), other = us.filter((x) => x.id !== me); $('#p-mic').textContent = mic.on ? 'Mikrofonen är på' : other.length ? `Slå på mikrofonen för ${us.map((x) => x.name).join(' & ')}` : us.length ? 'Din tur! Slå på mikrofonen' : 'Slå på mikrofonen'; $('#p-mic').classList.toggle('main', !!us.length && !mic.on);
    const phones = room.players.filter((x) => x.phone), next = room.players.filter((x) => x.sing); $('#p-mics').hidden = !next.length || (phones.length < 2 && !next.some((x) => x.local));
    put($('#p-miclist'), next.map((x) => `<li><span><b>${esc(x.name)}</b><small>${x.uses === me ? 'Sjunger i den här mobilen' : x.mic ? 'Mikrofonen är på' : 'Mikrofonen är av'}</small></span>${host || my(x) ? `<select data-mic="${x.id}" aria-label="Mobil för ${esc(x.name)}">${phones.map((y) => `<option value="${y.id}" ${y.id === x.uses ? 'selected' : ''}>${y.id === me ? 'Den här mobilen' : esc(`Mobil: ${y.name}`)}</option>`).join('')}</select>` : x.uses !== me ? `<button class="btn sm" data-here="${x.id}">Använd den här mobilen</button>` : ''}</li>`).join(''));
    const mates = room.players.filter((x) => x.id === me || (x.local && (host || x.by === me))); $('#p-forbox').hidden = mates.length < 2; const keep = $('#p-for').value; put($('#p-for'), mates.map((x) => `<option value="${x.id}">${esc(x.id === me ? `${x.name} (jag)` : x.name)}</option>`).join('')); $('#p-for').value = mates.some((x) => `${x.id}` === keep) ? keep : me; $('#p-mic').classList.toggle('on', mic.on);
    $('#p-host').hidden = !host; $('#p-stop').hidden = !host; $('#p-again').hidden = !host; for (const b of $$('#p-guide button')) b.setAttribute('aria-pressed', +b.dataset.g === room.guide); $('#p-rec').checked = room.rec;
    const singers = room.players.filter((x) => x.sing && x.on), wait = singers.filter((x) => !x.mic); for (const b of $$('#p-level button')) b.setAttribute('aria-pressed', b.dataset.v === m.level);
    const pl = room.phase === 'load' || room.phase === 'play', title = (id) => songs.find((x) => x.id === id)?.title || 'Okänd låt', nm = (i) => room.players.find((y) => y.id === i)?.name || '';
    const who = (x, busy) => { // solo eller duett
      if (busy) return ''; const [a, b] = x.singers, opt = (v, t) => `<option value="${v}" ${v === x.singers.join('+') ? 'selected' : ''}>${esc(t)}</option>`, base = host ? room.players : room.players.filter((y) => y.id === a || my(y));
      if (host || x.by === me || x.singers.some((i) => room.players.some((y) => y.id === i && my(y)))) return `<select data-id="${esc(x.id)}" aria-label="Vem sjunger ${esc(title(x.id))}">${base.map((y) => opt(`${y.id}`, `Solo: ${y.name}`)).join('')}${base.flatMap((y) => room.players.filter((z) => z !== y && (!host || y.id < z.id || `${y.id}+${z.id}` === x.singers.join('+'))).map((z) => opt(`${y.id}+${z.id}`, `Duett: ${y.name} & ${z.name}`))).join('')}</select>`;
      return b ? '' : `<button class="btn sm" data-a="join" data-id="${esc(x.id)}" data-with="${a}">Sjung med i duett</button>`;
    }; $('#p-qbox').hidden = !room.queue.length; $('#p-queue').innerHTML = room.queue.map((x, i) => `<li><span><b>${esc(title(x.id))}</b><small>${i ? '' : pl ? 'Spelas nu · ' : 'Näst på tur · '}${esc(x.singers.map(nm).join(' & '))}</small>${who(x, pl && !i)}</span>${host && i ? `<button data-a="first" data-id="${esc(x.id)}" aria-label="Spela ${esc(title(x.id))} härnäst">↑</button>` : ''}${(host || x.by === me) && !(pl && !i) ? `<button data-a="unpick" data-id="${esc(x.id)}" aria-label="Ta bort ${esc(title(x.id))} ur kön">✕</button>` : ''}</li>`).join('');
    put($('#p-people'), room.players.map((x) => `<li style="--c:${x.color}"><span><b>${esc(x.name)}</b><small>${x.id === room.host ? 'Värd · ' : ''}${x.local ? 'utan egen mobil · ' : ''}${!x.on ? 'frånkopplad' : x.sing ? LEVELS[x.level] : 'tittar på'}${x.songs ? ` · ${x.sum} p på ${x.songs} ${x.songs === 1 ? 'låt' : 'låtar'}` : ''}</small></span>${x.local && (host || my(x)) ? `<select data-lv="${x.id}" aria-label="Svårighet för ${esc(x.name)}">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${k === x.level ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}${(host || my(x)) && x.id !== me ? `<button data-kick="${x.id}" data-name="${esc(x.name)}" aria-label="Ta bort ${esc(x.name)}">✕</button>` : ''}</li>`).join('')); $('#p-reset').hidden = !host || !room.players.some((x) => x.songs);
    $('#p-start').disabled = !s || !room.tv || !singers.length || wait.length || room.fetch !== null; $('#p-start').textContent = room.fetch !== null ? `Hämtar låten, ${room.fetch} %` : 'Starta låten'; $('#p-pick').textContent = s ? s.title : 'ingen än';
    $('#p-why').textContent = !room.tv ? 'Öppna TV-vyn först.' : !s ? 'Lägg till en låt i kön.' : !singers.length ? 'Sångaren är inte ansluten.' : wait.length ? `Väntar på mikrofon: ${wait.map((x) => x.name).join(', ')}.` : room.fetch !== null ? 'Låten startar av sig själv när den är hämtad.' : s.off ? 'Datorn där låten ligger är avstängd.' : 'Allt är klart.';
    if (p === 'load') { $('#p-low').hidden = true; $('#p-pts').textContent = '0 %'; $('#p-sub').textContent = ''; } if (p === 'load' || p === 'play') { const duo = room.queue[0]?.singers || []; if (song && duo.length === 2 && lane.song === song) { const [c1, c2] = duo.map((i) => room.players.find((x) => x.id === i)?.color); lane.paint(noteParts(song), c1, c2); } $('#p-lane').hidden = $('#p-pts').hidden = $('#p-sub').hidden = !shown().length; $('#p-tip').textContent = !us.length ? (m.sing ? 'Du sjunger i en annan mobil. Den här kan du lägga undan.' : 'Du är i publiken. Lägg till fler låtar när den här är klar.') : us.length === 2 ? 'Ni delar på den här mobilen. Räck över den, eller håll den mellan er.' : duo.length === 2 ? 'Duett: sjung tonerna i din färg. De vita sjunger ni ihop.' : 'Håll mobilen nära munnen, ungefär som en mikrofon.'; if (!raf) draw(); }
    if (p === 'result') { const aw = awards(room.result); $('#p-done').textContent = room.done.whole ? room.done.title : `${room.done.title} (avbruten, räknas inte)`; $('#p-duo').hidden = !room.done.duo; if (room.done.duo) $('#p-duo').innerHTML = `<b>${esc(room.done.duo.name)}</b><span class="pts">${room.done.duo.total} %</span>${stars(room.done.duo.total)}`; $('#p-list').innerHTML = room.result.map((x) => `<li style="--c:${x.color}"><b>${esc(x.name)}</b><span class="pts">${x.total} %</span><span class="rk">${stars(x.total)} ${rank(x.total).name}</span><small>${parts(x)} · ${LEVELS[x.level]}</small><small>${x.pureNotes} kristallklara toner, ${x.chordNotes} stilfulla.</small>${(aw[x.id] || []).concat(x.rank ? [`Plats ${x.rank} på topplistan`] : []).map((w) => `<em>${w}</em>`).join('')}${x.heard !== null && x.heard < 50 ? `<small>Mobilen hörde bara ${x.heard} % av sången. Håll den närmare munnen nästa gång.</small>` : ''}${x.cal ? '' : '<small>Hörde inte TV:ns startsignal, så synken är osäker. Höj TV:n lite.</small>'}</li>`).join(''); $('#p-wait').hidden = host; }
  }
  let raf = 0; function draw() { if ($('#p-play').hidden) { raf = 0; return; } raf = requestAnimationFrame(draw); if (song && room) lane.draw(t0 ? (net.now() - t0) / 1000 : -5, shown(), { ahead: 3, behind: 1.5 }); }
  setInterval(() => { $('#phone').style.setProperty('--lv', mic.on ? Math.min(1, Math.sqrt(mic.level) * 2).toFixed(2) : 0); }, 80);

  // Google Cast via den publika mottagaren DashCast, samma sätt som i Kalabalik
  let cc = null; if (window.chrome && location.protocol === 'https:' && !/iPhone|iPad/.test(navigator.userAgent)) { window.__onGCastApiAvailable = (ok) => { if (!ok || !window.cast?.framework) return; cc = window.cast.framework.CastContext.getInstance(); cc.setOptions({ receiverApplicationId: '84912283', autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED }); cc.addEventListener('caststatechanged', () => room && cast(room)); if (room) cast(room); }; const s = document.createElement('script'); s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'; document.head.append(s); }
  function cast(r) { $('#p-cast').hidden = !cc || r.tv > 0 || cc.getCastState() === 'NO_DEVICES_AVAILABLE'; }
  $('#p-cast').onclick = act(async () => { try { if (!cc.getCurrentSession()) await cc.requestSession(); await cc.getCurrentSession()?.sendMessage('urn:x-cast:com.madmod.dashcast', { url: `${location.origin}${BASE}?tv=${room.code}&k=${room.key}`, force: true, reload: false, reload_time: 0 }); } catch (e) { if (e !== 'cancel') throw new Error(`Det gick inte att starta på TV:n (${e?.message || e})`); } });
}
