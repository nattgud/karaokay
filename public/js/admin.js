// Adminpanelen
import { Net, BASE } from './net.js';
import { $, $$, esc, fmt } from './ui.js';
const post = async (p, b) => { const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Det gick inte'); return j; };
const gb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`), err = (e) => { $('#msg').textContent = e?.message || e || ''; }, act = (f) => async (e) => { err(''); try { await f(e); } catch (x) { err(x); } };
fetch(`${BASE}config.json`).then((r) => r.json()).then((c) => { if (c.login) return start(); $('#login').hidden = false; $('#login').onsubmit = async (e) => { e.preventDefault(); try { await post('login', { password: $('#pw').value }); location.reload(); } catch (x) { $('#login .err').textContent = x.message; } }; });

function start() {
  const net = new Net(''), marked = new Set(); let songs = [], a = null, tab = ''; $('#admin').hidden = false;
  const go = (t) => { tab = t; for (const b of $$('#a-tabs button')) { const on = b.dataset.tab === t; b.setAttribute('aria-selected', on); $(`#a-${b.dataset.tab}`).hidden = !on; } history.replaceState(null, '', `#${t}`); if (net.sock.connected) load().catch(err); };
  $('#a-tabs').onclick = (e) => e.target.dataset.tab && go(e.target.dataset.tab);
  const getSongs = async () => { songs = (await net.call('admin-songs')).songs; for (const id of marked) if (!songs.some((s) => s.id === id)) marked.delete(id); drawSongs(); };
  async function load() {
    a = await net.call('admin'); const act = a.jobs.filter((j) => j.state === 'active').length, wait = a.jobs.filter((j) => j.state === 'queued').length, bad = a.jobs.filter((j) => j.state === 'failed').length;
    $('#a-sum').innerHTML = [['Låtar', a.songs], ['Ledigt utrymme', a.disk ? gb(a.disk.free) : 'okänt', a.disk && a.disk.free < 5e9], ['Analysdator', a.online ? 'Igång' : 'Ingen igång', !a.online], ['Görs i ordning', act + wait], ['Öppna rum', a.rooms.length]].map(([k, v, w]) => `<div class="${w ? 'warn' : ''}"><b>${esc(v)}</b><small>${k}</small></div>`).join('');
    if (tab === 'jobs') {
      $('#j-info').textContent = `${act} pågår, ${wait} väntar, ${bad} misslyckades.${a.online || !wait ? '' : ' Ingen analysdator är igång, så kön står still.'}`; $('#j-stop').disabled = !wait; $('#j-hide').disabled = !bad;
      $('#j-list').innerHTML = a.jobs.map((j) => `<li class="job ${j.state}"><span><b>${esc(j.title)}</b><small>${esc(j.step)}${j.state === 'active' ? ` · ${Math.round(j.pct)} %${j.pc ? ` · ${esc(j.pc)}` : ''}` : ''}</small></span><button data-job="${esc(j.id)}" aria-label="${j.state === 'failed' ? 'Dölj' : 'Avbryt'} ${esc(j.title)}">✕</button></li>`).join('') || '<li><small>Inget på gång.</small></li>';
      $('#p-list').innerHTML = a.lists.map((l) => `<li><span><b>${esc(l.name)}</b><small>${l.n} låtar</small></span><button data-pl="${esc(l.id)}" data-name="${esc(l.name)}" aria-label="Ta bort ${esc(l.name)}">✕</button></li>`).join('') || '<li><small>Inga spellistor.</small></li>';
    }
    if (tab === 'rooms') $('#r-list').innerHTML = a.rooms.map((r) => `<li><span><b>${esc(r.code)}</b><small>${esc([r.song ? `Sjunger ${r.song}` : 'Väntar', r.tv ? 'TV ansluten' : 'ingen TV', `${r.queue} i kö`, r.players.map((p) => p.name + (p.on ? '' : ' (borta)')).join(', ') || 'inga spelare'].join(' · '))}</small></span><button class="btn sm danger" data-room="${esc(r.code)}">Stäng</button></li>`).join('') || '<li><small>Inga rum är öppna.</small></li>';
    if (tab === 'set') { $('#s-place').textContent = a.place ? `Låtarna ligger i ${a.place}` : ''; $('#s-how').hidden = $('#s-cmd').hidden = !a.how; $('#s-cmd').textContent = a.how === 'windows' ? 'irm https://raw.githubusercontent.com/nattgud/karaokay/main/install.ps1 | iex' : 'curl -fsSL https://raw.githubusercontent.com/nattgud/karaokay/main/install.sh | sh'; $('#s-guests').checked = a.guests; $('#s-takes-n').textContent = a.takes ? `${a.takes} låtar med mikrofonljud` : 'Inga'; $('#s-takes').disabled = !a.takes; $('#s-out').parentElement.hidden = !a.pass; }
    if (tab === 'pcs') await pcs();
  }

  // Låtar
  const shown = () => { const f = $('#l-filter').value.toLowerCase().trim(), k = $('#l-sort').value; return songs.filter((s) => !f || `${s.title} ${s.artist}`.toLowerCase().includes(f)).sort((x, y) => (k === 'at' || k === 'size' ? y[k] - x[k] : String(x[k]).localeCompare(String(y[k]), 'sv')) || x.title.localeCompare(y.title, 'sv')); };
  function drawSongs() {
    const l = shown(), can = l.filter((s) => s.id !== 'demo'); $('#l-all').checked = !!can.length && can.every((s) => marked.has(s.id)); $('#l-all').disabled = !can.length; $('#l-del').disabled = !marked.size; $('#l-del').textContent = marked.size ? `Ta bort ${marked.size} markerade` : 'Ta bort markerade';
    $('#l-list').innerHTML = l.map((s) => `<li><input type="checkbox" data-id="${esc(s.id)}" aria-label="Markera ${esc(s.title)}" ${marked.has(s.id) ? 'checked' : ''} ${s.id === 'demo' ? 'disabled' : ''}><span><b>${esc(s.title)}</b><small>${esc([s.artist, fmt(s.duration), gb(s.size), s.text ? '' : 'utan sångtext', s.top ? `bäst: ${s.top.name} ${s.top.total}` : ''].filter(Boolean).join(' · '))}</small></span><a class="btn sm" href="edit.html?id=${encodeURIComponent(s.id)}">Redigera</a></li>`).join('') || '<li><small>Inga låtar.</small></li>';
  }
  $('#l-filter').oninput = drawSongs; $('#l-sort').onchange = drawSongs; $('#l-list').onchange = (e) => { const { id } = e.target.dataset; if (id) { e.target.checked ? marked.add(id) : marked.delete(id); drawSongs(); $(`#l-list [data-id="${CSS.escape(id)}"]`)?.focus(); } };
  $('#l-all').onchange = (e) => { for (const s of shown()) if (s.id !== 'demo') e.target.checked ? marked.add(s.id) : marked.delete(s.id); drawSongs(); };
  $('#l-del').onclick = act(async () => { const l = songs.filter((s) => marked.has(s.id)), n = l.slice(0, 5).map((s) => s.title).join(', '); if (!confirm(`Ta bort ${l.length} ${l.length === 1 ? 'låt' : 'låtar'} med topplistor?\n\n${n}${l.length > 5 ? ` och ${l.length - 5} till` : ''}\n\nDet går inte att ångra.`)) return; const r = await net.call('admin-delete', { ids: l.map((s) => s.id) }); marked.clear(); await getSongs(); await load(); if (r.bad.length) throw new Error(`Gick inte att ta bort: ${r.bad.join(', ')}`); });

  // Nya låtar, rum
  $('#j-list').onclick = act(async (e) => { const b = e.target.closest('[data-job]'); if (b) { await net.call('admin-cancel', { id: b.dataset.job }); await load(); } });
  $('#j-stop').onclick = act(async () => { if (confirm('Avbryta alla låtar som väntar? Uppladdade filer i kön tas bort.')) { await net.call('admin-cancel', { what: 'queued' }); await load(); } }); $('#j-hide').onclick = act(async () => { await net.call('admin-cancel', { what: 'failed' }); await load(); });
  $('#p-list').onclick = act(async (e) => { const b = e.target.closest('[data-pl]'); if (b && confirm(`Ta bort spellistan ${b.dataset.name}? Låtarna i spelet blir kvar.`)) { await net.call('list-drop', { id: b.dataset.pl }); await load(); } });
  $('#r-list').onclick = act(async (e) => { const b = e.target.closest('[data-room]'); if (b && confirm(`Stänga rum ${b.dataset.room}? Alla i rummet skickas ut.`)) { await net.call('admin-close', { code: b.dataset.room }); await load(); } });

  // Analysdatorer
  async function pcs() {
    const { list, group: g } = await net.call('computers'); $('#g-on').checked = g.on; $('#g-info').textContent = `Servrar i gruppen hjälper varandra att göra i ordning låtar från YouTube. Dina uppladdade filer skickas aldrig. ${g.on ? (g.n ? `Just nu kan ${g.n} datorer hjälpa till.` : 'Ingen annan dator är ledig just nu.') : ''}`;
    $('#c-list').innerHTML = list.map((c) => `<li><span><b>${esc(c.name)}</b><small>${esc(!c.on ? 'Avstängd' : [c.song ? `Gör ${c.song}, ${Math.round(c.pct)} %` : c.load > 0.5 ? 'Används till annat' : 'Ledig', c.gpu || 'utan grafikkort', `ca ${c.min} min per låt`].join(' · '))}</small></span>${g.on ? `<label class="mini"><input type="checkbox" data-share="${esc(c.id)}" ${c.share ? 'checked' : ''}> Hjälper gruppen</label>` : ''}${c.fixed ? '' : `<button data-pc="${esc(c.id)}" data-name="${esc(c.name)}" aria-label="Koppla bort ${esc(c.name)}">✕</button>`}</li>`).join('') || '<li><small>Ingen dator är kopplad än.</small></li>';
  }
  $('#c-list').onclick = act(async (e) => { const b = e.target.closest('[data-pc]'); if (b && confirm(`Koppla bort ${b.dataset.name}? Programmet på datorn stängs av.`)) { await net.call('unpair', { id: b.dataset.pc }); await load(); } }); $('#c-list').onchange = act((e) => e.target.dataset.share && net.call('share', { id: e.target.dataset.share, on: e.target.checked }));
  $('#g-on').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('group', { on }); } catch (x) { e.target.checked = !on; throw x; } await pcs(); });
  $('#c-add').onclick = act(async () => { const { code } = await net.call('pair'); $('#c-cmd').textContent = `irm ${location.origin}${BASE}dator/${code} | iex`; $('#c-how').hidden = false; $('#c-copy').textContent = 'Kopiera raden'; });
  $('#c-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#c-cmd').textContent); $('#c-copy').textContent = 'Kopierad'; } catch { getSelection().selectAllChildren($('#c-cmd')); } };

  // Inställningar
  $('#s-show').onchange = (e) => { $('#s-new').type = e.target.checked ? 'text' : 'password'; };
  $('#s-pw').onsubmit = act(async (e) => { e.preventDefault(); $('#s-ok').textContent = ''; await post('password', { password: $('#s-new').value }); $('#s-new').value = ''; $('#s-ok').textContent = 'Lösenordet är bytt. Du är fortfarande inloggad här.'; });
  $('#s-guests').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('admin-guests', { on }); } catch (x) { e.target.checked = !on; throw x; } });
  $('#s-scores').onclick = act(async () => { if (confirm('Nollställa topplistorna för alla låtar? Det går inte att ångra.')) { await net.call('admin-scores'); await getSongs(); } }); $('#s-takes').onclick = act(async () => { if (confirm('Ta bort alla sparade inspelningar? Det går inte att ångra.')) { await net.call('admin-takes'); await load(); } });
  $('#s-out').onclick = act(async () => { await post('logout'); location.reload(); });

  net.sock.on('connect', () => { err(''); getSongs().then(load).catch(err); }); net.sock.on('disconnect', () => err('Tappade kontakten. Försöker igen …')); net.sock.on('library', () => net.sock.connected && a && getSongs().catch(() => {}));
  setInterval(() => { if (!document.hidden && net.sock.connected) load().catch(() => {}); }, 4000); go(['songs', 'jobs', 'pcs', 'rooms', 'set'].find((t) => `#${t}` === location.hash) || 'songs');
}
