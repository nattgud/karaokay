// Adminpanelen
import { Net, BASE } from './net.js';
import { $, $$, esc, fmt, togo } from './ui.js';
import { toast } from './toast.js';
import { FILTERS, match, swappable } from './sure.js';
import { card, play, sound } from './clips.js';
import './help.js';
const post = async (p, b) => { const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Det gick inte'); return j; };
const gb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`), err = (e) => toast(e, { bad: true, key: 'err' }), ok = (t) => toast(t), act = (f) => async (e) => { err(''); try { await f(e); } catch (x) { err(x); } };
fetch(`${BASE}config.json`).then((r) => r.json()).then((c) => { if (c.login) return start(); $('#login').hidden = false; $('#login').onsubmit = async (e) => { e.preventDefault(); try { await post('login', { password: $('#pw').value }); location.reload(); } catch (x) { toast(x, { bad: true, key: 'err' }); } }; });

function start() {
  const net = new Net(''), marked = new Set(); let songs = [], a = null, tab = ''; $('#admin').hidden = false;
  const go = (t) => { tab = t; for (const b of $$('#a-tabs button')) { const on = b.dataset.tab === t; b.setAttribute('aria-selected', on); $(`#a-${b.dataset.tab}`).hidden = !on; } $('#a-store').hidden = t !== 'pcs'; history.replaceState(null, '', `#${t}`); if (net.sock.connected) load().catch(err); };
  $('#a-tabs').onclick = (e) => e.target.dataset.tab && go(e.target.dataset.tab);
  const getSongs = async () => { songs = (await net.call('admin-songs')).songs; for (const id of marked) if (!songs.some((s) => s.id === id)) marked.delete(id); drawSongs(); };
  async function load() {
    a = await net.call('admin'); const act = a.jobs.filter((j) => j.state === 'active').length, wait = a.jobs.filter((j) => j.state === 'queued').length, bad = a.jobs.filter((j) => j.state === 'failed').length;
    $('#a-sum').innerHTML = [['Låtar', a.songs], ['Ledigt utrymme', a.disk ? gb(a.disk.free) : 'okänt', a.disk && a.disk.free < 5e9], ['Analysdator', a.online ? 'Igång' : 'Ingen igång', !a.online], ['Görs i ordning', act + wait], ['Öppna rum', a.rooms.length]].map(([k, v, w]) => `<div class="${w ? 'warn' : ''}"><b>${esc(v)}</b><small>${k}</small></div>`).join('');
    if (tab === 'songs') drawSongs();
    if (tab === 'jobs') {
      $('#j-info').textContent = `${act} pågår, ${wait} väntar, ${bad} misslyckades.${a.online || !wait ? '' : ' Ingen analysdator är igång, så kön står still.'}`; $('#j-stop').disabled = !wait; $('#j-hide').disabled = !bad;
      $('#j-list').innerHTML = a.jobs.map((j) => `<li class="job ${j.state}"><span><b>${esc(j.title)}</b><small>${esc(j.step)}${j.state === 'active' ? ` · ${Math.round(j.pct)} %${j.left === undefined ? '' : ` · ${togo(j.left)}`}${j.pc ? ` · ${esc(j.pc)}` : ''}` : ''}</small>${j.state === 'active' ? `<i style="transform:scaleX(${j.pct / 100})"></i>` : ''}</span>${j.state === 'failed' && /^yt-/.test(j.songId) ? `<button class="btn sm" data-pick="${esc(j.id)}">Välj klipp</button>` : ''}<button data-job="${esc(j.id)}" aria-label="${j.state === 'failed' ? 'Dölj' : 'Avbryt'} ${esc(j.title)}">✕</button></li>`).join('') || '<li><small>Inget på gång.</small></li>';
      $('#p-list').innerHTML = a.lists.map((l) => `<li><span><b>${esc(l.name)}</b><small>${l.n} låtar</small></span><button data-pl="${esc(l.id)}" data-name="${esc(l.name)}" aria-label="Ta bort ${esc(l.name)}">✕</button></li>`).join('') || '<li><small>Inga spellistor.</small></li>';
    }
    if (tab === 'rooms') $('#r-list').innerHTML = a.rooms.map((r) => `<li><span><b>${esc(r.code)}</b><small>${esc([r.song ? `Sjunger ${r.song}` : 'Väntar', r.tv ? 'TV ansluten' : 'ingen TV', `${r.queue} i kö`, r.players.map((p) => p.name + (p.on ? '' : ' (borta)')).join(', ') || 'inga spelare'].join(' · '))}</small></span><button class="btn sm danger" data-room="${esc(r.code)}">Stäng</button></li>`).join('') || '<li><small>Inga rum är öppna.</small></li>';
    if (tab === 'set') { $('#s-place').textContent = a.place ? `Låtarna ligger i ${a.place}` : ''; $('#s-how').hidden = $('#s-cmd').hidden = !a.how; $('#s-cmd').textContent = a.how === 'windows' ? 'irm https://raw.githubusercontent.com/nattgud/karaokay/main/install.ps1 | iex' : 'curl -fsSL https://raw.githubusercontent.com/nattgud/karaokay/main/install.sh | sh'; $('#s-guests').checked = a.guests; $('#s-rec').checked = a.rec; $('#s-keys').checked = a.keys; $('#s-learn').textContent = [!a.rec ? '' : !a.store.pc ? 'Välj en analysdator under Datorer, Var låtarna ligger. Utan den sparas inget.' : !a.takes ? `${a.store.name} är avstängd eller saknar plats, så inget sparas just nu.` : '', a.learn.n ? `Har lärt sig av ${a.learn.n} ${a.learn.n === 1 ? 'låt' : 'låtar'} som sjungits.` : 'Har inte lärt sig något än.', a.learn.notes ? `${a.learn.notes} toner i ${a.learn.songs} ${a.learn.songs === 1 ? 'låt' : 'låtar'} är rättade.` : '', a.learn.tuned ? 'Mikrofonens känslighet är anpassad.' : ''].filter(Boolean).join(' '); $('#s-unlearn').disabled = !a.learn.n;
      $('#s-takes-n').textContent = a.wiping ? 'Tas bort när datorn är på' : a.takes?.n ? `${a.takes.n} ${a.takes.n === 1 ? 'låt' : 'låtar'} med mikrofonljud, ${gb(a.takes.size)}` : a.store.pc && !a.takes ? `${a.store.name} går inte att nå just nu` : 'Inga'; $('#s-takes').disabled = !a.store.pc || a.wiping || (!!a.takes && !a.takes.n); $('#s-out').parentElement.hidden = !a.pass; }
    if (tab === 'pcs') { drawStore(a.store); await pcs(); }
  }

  // Låtar
  let pickd = null; // valt filter. Från början de som inte är säkra, om det finns några
  const worst = (x, y) => (match(x)?.[0] ?? 4) - (match(y)?.[0] ?? 4) || (match(x)?.[0] < 2 ? !swappable(x) - !swappable(y) || (x.sure ?? 50) - (y.sure ?? 50) : 0);
  const pick = () => FILTERS.find(([k]) => k === pickd) || FILTERS[0];
  const shown = () => { const f = $('#l-filter').value.toLowerCase().trim(), k = $('#l-sort').value, [, , fits] = pick(); return songs.filter((s) => fits(s) && (!f || `${s.title} ${s.artist}`.toLowerCase().includes(f))).sort((x, y) => (pickd === 'dub' ? x.dup.n - y.dup.n || worst(y, x) : k === 'match' ? worst(x, y) : k === 'at' || k === 'size' ? y[k] - x[k] : String(x[k]).localeCompare(String(y[k]), 'sv')) || x.title.localeCompare(y.title, 'sv')); };
  // Osäkra matchningar
  const chip = (s) => { const m = match(s); return m ? (m[1] === 'Godkänd' ? `<button class="sure s3" type="button" data-undo="${esc(s.id)}"><i></i>Godkänd</button>` : `<span class="sure s${m[0]}"><i></i>${m[1]}</span>`) : ''; };
  const swap = async (ids) => { const r = await net.call('studio', { ids }); await load(); ok(r.n === 1 ? 'Letar efter studioversionen.' : `Letar efter studioversionen av ${r.n} låtar. Andra låtar går före i kön.`); };
  const approve = async (id, on) => { await net.call('admin-ok', { id, on }); await getSongs(); drawSongs(true); };
  $('#o-all').onclick = act(async () => { const l = shown().filter(swappable); if (confirm(`Byta ${l.length} ${l.length === 1 ? 'låt' : 'låtar'} till studioversionen? Toner och text du ändrat i dem försvinner. Hittas ingen studioversion är låten kvar som den var.`)) await swap(l.map((s) => s.id)); });
  // Välj klipp själv: till en låt i spelet, eller till en som inte gick att göra i ordning (job)
  const box = $('#p-own'); let goal = null, turn = 0; const hush = () => { turn++; $('#w-hits').innerHTML = $('#w-now').innerHTML = ''; if (box.open) box.close(); }; $('#w-close').onclick = hush; box.onclick = (e) => { if (e.target === box) hush(); }; box.onclose = () => { if (!box.open) hush(); }; /* tystnar direkt */
  function own(g) {
    goal = g; const x = g.song || g.job, name = [x.artist, x.title].filter(Boolean).join(' – '); $('#w-for').textContent = `Till ”${name}”.${g.song ? ' Låten analyseras på nytt, och går att sjunga som förut tills det är klart.' : ''}`; $('#w-same').hidden = !g.song || !x.artist; $('#w-keep').checked = true; for (const f of $$('#l-list .film')) f.outerHTML = '';
    const yt = g.song?.id.slice(3); $('#w-now').innerHTML = yt ? card({ yt, title: x.title, channel: x.artist, duration: x.duration, image: `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` }, null, '', 'Används nu') : ''; $('#w-q').value = `${(x.artist || '').split(',')[0]} ${x.title}`.trim(); if (!box.open) box.showModal(); $('#w-form').requestSubmit();
  }
  $('#w-form').onsubmit = async (e) => {
    e.preventDefault(); $('#w-q').blur(); const n = ++turn, put = (h) => { if (n === turn) $('#w-hits').innerHTML = h; }; put('<p class="note">Söker …</p>');
    try { const { hits } = await net.call('search', { q: $('#w-q').value }); put(hits.filter((h) => `yt-${h.yt}` !== goal.song?.id).map((h) => card(h, goal.song, 'Välj', songs.some((s) => s.id === `yt-${h.yt}`))).join('') || '<p class="note">Inga andra träffar.</p>'); } catch (x) { put(`<p class="err">${esc(x.message || x)}</p>`); }
  };
  $('#w-all').onclick = act(async (e) => {
    const l = e.target.closest('[data-hear]'), b = e.target.closest('[data-v]'); if (l) return play(l.closest('.video'), $('#w-all'), l.dataset.hear); if (!b) return;
    const { song, job } = goal; if (song && !confirm(`Byta klipp till ”${song.title}”? Toner och text du ändrat i redigeraren försvinner.`)) return; hush(); await net.call('match', { yt: b.dataset.v, song: song?.id, job: job?.id, keep: !!song && !$('#w-same').hidden && $('#w-keep').checked }); await load(); ok(`”${(song || job).title}” görs i ordning med klippet du valde.`);
  });
  let drawn = '';
  function drawSongs(now) {
    if (pickd === null && songs.length) pickd = songs.some(FILTERS[1][2]) ? 'inte' : '';
    const opts = FILTERS.map(([k, name, fits]) => [k, name, songs.filter(fits).length]).filter(([k, , n]) => n || !k || k === 'inte' || k === pickd).map(([k, name, n]) => `<option value="${k}">${name} (${n})</option>`).join(''); if ($('#l-match').dataset.h !== opts) { $('#l-match').innerHTML = opts; $('#l-match').dataset.h = opts; } $('#l-match').value = pickd || '';
    const l = shown(), can = l.filter((s) => s.id !== 'demo'), odd = l.filter(swappable).length; $('#l-all').checked = !!can.length && can.every((s) => marked.has(s.id)); $('#l-all').disabled = !can.length; $('#l-del').disabled = !marked.size; $('#l-del').textContent = marked.size ? `Ta bort ${marked.size} markerade` : 'Ta bort markerade';
    $('#o-all').hidden = !pickd || !odd; $('#o-all').disabled = !a?.online; $('#o-all').textContent = `Byt ${odd} till studioversionen`;
    if (now !== true && $('#l-list .film')) return; // ritas inte om medan man lyssnar
    const jobOf = new Map(); for (const j of a?.jobs || []) for (const id of [j.songId, j.from, ...(j.was || [])]) if (id) jobOf.set(id, j);
    const two = pickd === 'dub', day = (t) => new Date(t).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }); $('#l-all').parentElement.hidden = $('#l-sort').hidden = two; // annars markeras alla exemplar
    const h = l.map((s, i) => {
      const j = jobOf.get(s.id), now = j?.state === 'active', on = j && j.state !== 'failed', yt = /^yt-/.test(s.id), id = esc(s.id);
      return `${two && l[i - 1]?.dup.n !== s.dup.n ? `<li class="twin">${s.dup.sure ? 'Samma låt' : 'Liknande namn'}</li>` : ''}<li class="${now ? 'now' : on ? 'wait' : ''}"><input type="checkbox" data-id="${id}" aria-label="Markera ${esc(s.title)}" ${marked.has(s.id) ? 'checked' : ''} ${s.id === 'demo' ? 'disabled' : ''}><span><b>${esc(s.title)}</b>${on ? `<em class="doing">${now ? `Analyseras nu, ${Math.round(j.pct)} %${j.left === undefined ? '' : `, ${togo(j.left)}`}` : 'I kö för analys'}</em>` : ''}${chip(s)}<small>${esc([s.artist, fmt(s.duration), gb(s.size), s.text ? '' : 'utan sångtext', s.away ? `på ${s.away}${s.off ? ' (går inte att nå)' : ''}` : '', s.top ? `bäst: ${s.top.name} ${s.top.pts} p` : '', two ? `${yt ? '' : 'uppladdad fil, '}${s.at ? `tillagd ${day(s.at)}` : ''}` : ''].filter(Boolean).join(' · '))}</small>${j && (!on || now) ? `<small>${esc(j.step)}</small>` : ''}</span><div class="row">${yt ? `<button class="btn sm" data-play="${id}">Lyssna</button><button class="btn sm" data-own="${id}" ${now ? 'disabled title="Låten analyseras just nu"' : ''}>Välj klipp</button>` : s.id === 'demo' ? '' : `<button class="btn sm" data-sound="${id}" ${s.off ? 'disabled' : ''}>Lyssna</button>`}${swappable(s) ? `<button class="btn sm" data-swap="${id}" ${on || !a?.online ? 'disabled' : ''}>Byt</button>` : ''}${(match(s)?.[0] ?? 3) < 3 ? `<button class="btn sm" data-ok="${id}" ${on ? 'disabled' : ''}>Godkänn</button>` : ''}<a class="btn sm" href="edit.html?id=${encodeURIComponent(s.id)}">Redigera</a></div></li>`;
    }).join('') || '<li><small>Inga låtar.</small></li>'; if (h !== drawn) { drawn = h; $('#l-list').innerHTML = h; }
  }
  const redraw = () => drawSongs(true); $('#l-filter').oninput = redraw; $('#l-sort').onchange = redraw; $('#l-match').onchange = () => { pickd = $('#l-match').value; redraw(); };
  $('#l-list').onclick = act(async (e) => {
    const d = e.target.closest('button')?.dataset || {}; if (d.play) { play(e.target.closest('li'), $('#l-list'), d.play.slice(3)); drawn = ''; } else if (d.sound) { drawn = ''; await sound(e.target.closest('li'), $('#l-list'), d.sound, BASE); } else if (d.own) own({ song: songs.find((x) => x.id === d.own) }); else if (d.swap) await swap([d.swap]);
    else if (d.ok) { await approve(d.ok, true); ok('Godkänd. Du kan ångra genom att trycka på Godkänd vid låten.'); } else if (d.undo && confirm('Ta bort godkännandet? Då visas låten som osäker igen om den är det.')) await approve(d.undo, false);
  });
  $('#l-list').onchange = (e) => { const { id } = e.target.dataset; if (id) { e.target.checked ? marked.add(id) : marked.delete(id); drawSongs(); $(`#l-list [data-id="${CSS.escape(id)}"]`)?.focus(); } };
  $('#l-all').onchange = (e) => { for (const s of shown()) if (s.id !== 'demo') e.target.checked ? marked.add(s.id) : marked.delete(s.id); drawSongs(true); };
  $('#l-del').onclick = act(async () => { const l = songs.filter((s) => marked.has(s.id)), gone = l.filter((s) => s.dup && !songs.some((x) => x.dup?.n === s.dup.n && !marked.has(x.id))).map((s) => s.title), n = l.slice(0, 5).map((s) => s.title).join(', '); if (!confirm(`Ta bort ${l.length} ${l.length === 1 ? 'låt' : 'låtar'} med topplistor?\n\n${n}${l.length > 5 ? ` och ${l.length - 5} till` : ''}\n\n${gone.length ? `OBS: alla exemplar av ${gone[0]} är markerade, så låten försvinner helt.\n\n` : ''}Det går inte att ångra.`)) return; const r = await net.call('admin-delete', { ids: l.map((s) => s.id) }); marked.clear(); await getSongs(); await load(); if (r.bad.length) throw new Error(`Gick inte att ta bort: ${r.bad.join(', ')}`); });

  // Nya låtar, rum
  $('#j-list').onclick = act(async (e) => { const w = e.target.closest('[data-pick]'); if (w) return own({ job: a.jobs.find((x) => x.id === w.dataset.pick) }); const b = e.target.closest('[data-job]'); if (b) { await net.call('admin-cancel', { id: b.dataset.job }); await load(); ok('Låten är borttagen ur kön.'); } });
  $('#j-stop').onclick = act(async () => { if (confirm('Avbryta alla låtar som väntar? Uppladdade filer i kön tas bort.')) { await net.call('admin-cancel', { what: 'queued' }); await load(); ok('Kön är tömd.'); } }); $('#j-hide').onclick = act(async () => { await net.call('admin-cancel', { what: 'failed' }); await load(); });
  $('#p-list').onclick = act(async (e) => { const b = e.target.closest('[data-pl]'); if (b && confirm(`Ta bort spellistan ${b.dataset.name}? Låtarna i spelet blir kvar.`)) { await net.call('list-drop', { id: b.dataset.pl }); await load(); ok('Spellistan är borttagen.'); } });
  $('#r-list').onclick = act(async (e) => { const b = e.target.closest('[data-room]'); if (b && confirm(`Stänga rum ${b.dataset.room}? Alla i rummet skickas ut.`)) { await net.call('admin-close', { code: b.dataset.room }); await load(); ok('Rummet är stängt.'); } });

  // Analysdatorer
  async function pcs() {
    const { list, group: g } = await net.call('computers'); $('#g-on').checked = g.on; $('#g-info').textContent = g.on ? (g.n ? `Just nu kan ${g.n} datorer hjälpa till.` : 'Ingen annan dator är ledig just nu.') : '';
    if ($('#c-list').contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return; // stäng inte listan medan någon väljer
    $('#c-list').innerHTML = list.map((c) => `<li><span><b>${esc(c.name)}</b><small>${esc(!c.on ? 'Avstängd' : [c.song ? `Gör ${c.song}, ${Math.round(c.pct)} %${c.left === undefined ? '' : `, ${togo(c.left)}`}` : c.power === 'off' ? 'Pausad' : c.load > 0.5 ? 'Används till annat' : 'Ledig', c.gpu || 'utan grafikkort', `ca ${c.min} min per låt`, ...(c.fresh === undefined ? [] : [c.fresh ? 'senaste versionen' : c.song ? 'uppdateras efter låten' : 'uppdateras nu'])].join(' · '))}</small></span><select data-power="${esc(c.id)}" aria-label="Så mycket får ${esc(c.name)} användas">${[['full', 'Full fart'], ['half', 'Halv fart'], ['low', 'Låg fart'], ['off', 'Pausad']].map(([k, t]) => `<option value="${k}" ${(c.power || 'full') === k ? 'selected' : ''}>${t}</option>`).join('')}</select>${g.on ? `<label class="mini"><input type="checkbox" data-share="${esc(c.id)}" ${c.share ? 'checked' : ''}> Hjälper gruppen</label>` : ''}${c.fixed ? '' : `<button data-pc="${esc(c.id)}" data-name="${esc(c.name)}" aria-label="Koppla bort ${esc(c.name)}">✕</button>`}</li>`).join('') || '<li><small>Ingen dator är kopplad än.</small></li>';
  }
  $('#c-list').onclick = act(async (e) => { const b = e.target.closest('[data-pc]'); if (b && confirm(`Koppla bort ${b.dataset.name}? Programmet på datorn stängs av.`)) { await net.call('unpair', { id: b.dataset.pc }); await load(); ok('Datorn är bortkopplad.'); } }); $('#c-list').onchange = act(async (e) => { const { power } = e.target.dataset; if (power) { const { value } = e.target; e.target.blur(); await net.call('power', { id: power, level: value }); await load(); return ok(value === 'off' ? 'Pausad. Datorn gör klart låten den håller på med och tar inga nya.' : 'Sparat. Det börjar gälla inom en kvart minut.'); } return e.target.dataset.share && net.call('share', { id: e.target.dataset.share, on: e.target.checked }); });
  $('#g-on').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('group', { on }); } catch (x) { e.target.checked = !on; throw x; } await pcs(); });
  $('#c-add').onclick = act(async () => { const { code } = await net.call('pair'); $('#c-cmd').textContent = `irm ${location.origin}${BASE}dator/${code} | iex`; $('#c-how').hidden = false; $('#c-copy').textContent = 'Kopiera raden'; });
  $('#c-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#c-cmd').textContent); $('#c-copy').textContent = 'Kopierad'; } catch { getSelection().selectAllChildren($('#c-cmd')); } };

  // Var låtarna ligger
  let edited = false; const picked = () => $('#b-pc').value;
  function drawStore(st) {
    if (!edited) {
      const l = st.choices.map((c) => [c.id, `${c.name} (${gb(c.free)} ledigt)`]); if (st.pc && !st.choices.some((c) => c.id === st.pc)) l.push([st.pc, `${st.name} (avstängd)`]);
      const h = [['', 'På servern'], ...l].map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(''); if (document.activeElement !== $('#b-pc')) { if ($('#b-pc').dataset.h !== h) { $('#b-pc').innerHTML = h; $('#b-pc').dataset.h = h; } $('#b-pc').value = st.pc || ''; }
      if (document.activeElement !== $('#b-place')) $('#b-place').value = st.want || st.place; if (document.activeElement !== $('#b-limit')) $('#b-limit').value = st.limit; $('#b-more').hidden = !st.pc;
    }
    const left = st.total - st.done, where = st.pc ? st.name : 'servern'; $('#b-bar').hidden = !left; $('#b-bar').value = st.total ? st.done / st.total : 0;
    $('#b-info').textContent = [!st.pc && !st.size ? '' : left ? `Flyttar till ${where}: ${st.done} av ${st.total} låtar klara. Ni kan spela under tiden.` : st.total ? `${st.total === 1 ? 'Låten ligger' : `Alla ${st.total} låtar ligger`} på ${where}.` : `Nya låtar hamnar på ${where}.`, st.size ? `${gb(st.size)} på datorn, ${st.cached ? gb(st.cached) : 'inget'} av det finns också som kopia på servern.` : ''].filter(Boolean).join(' ');
    const e = st.pc && !st.on ? `${st.name} är avstängd. ${st.off ? `${st.off} låtar går inte att spela förrän den är på.` : ''}` : st.error || (st.off ? `${st.off} låtar går inte att nå just nu.` : ''); $('#b-err').textContent = e; $('#b-err').hidden = !e;
  }
  $('#b-form').oninput = () => { edited = true; }; $('#b-pc').onchange = () => { const c = a.store.choices.find((x) => x.id === picked()); $('#b-more').hidden = !picked(); if (c) $('#b-place').value = c.id === a.store.pc && a.store.want ? a.store.want : c.place; };
  $('#b-form').onsubmit = act(async (e) => { e.preventDefault(); const c = a.store.choices.find((x) => x.id === picked()), place = $('#b-place').value.trim(); await net.call('admin-store', { pc: picked() || null, place: c && place === c.place && !(c.id === a.store.pc && a.store.want) ? '' : place, limit: $('#b-limit').value }); edited = false; document.activeElement?.blur(); await load(); ok('Sparat.'); });

  // Inställningar
  $('#s-show').onchange = (e) => { $('#s-new').type = e.target.checked ? 'text' : 'password'; };
  $('#s-pw').onsubmit = act(async (e) => { e.preventDefault(); await post('password', { password: $('#s-new').value }); $('#s-new').value = ''; ok('Lösenordet är bytt. Du är fortfarande inloggad här.'); });
  $('#s-guests').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('admin-guests', { on }); ok('Sparat.'); } catch (x) { e.target.checked = !on; throw x; } });
  $('#s-keys').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('admin-keys', { on }); ok('Sparat.'); } catch (x) { e.target.checked = !on; throw x; } });
  $('#s-rec').onchange = act(async (e) => { const on = e.target.checked; try { await net.call('admin-rec', { on }); ok('Sparat.'); } catch (x) { e.target.checked = !on; throw x; } await load(); }); $('#s-unlearn').onclick = act(async () => { if (confirm('Glömma allt spelet har lärt sig? Tonerna blir som från början.')) { await net.call('admin-unlearn'); await load(); ok('Det inlärda är glömt.'); } });
  $('#s-scores').onclick = act(async () => { if (confirm('Nollställa topplistorna för alla låtar? Det går inte att ångra.')) { await net.call('admin-scores'); await getSongs(); ok('Topplistorna är nollställda.'); } }); $('#s-takes').onclick = act(async () => { if (confirm('Ta bort alla sparade inspelningar? Det går inte att ångra.')) { await net.call('admin-takes'); await load(); ok('Inspelningarna är borttagna.'); } });
  $('#s-out').onclick = act(async () => { await post('logout'); location.reload(); });

  net.sock.on('connect', () => { err(''); toast('', { key: 'net' }); getSongs().then(load).catch(err); }); net.sock.on('disconnect', () => toast('Tappade kontakten. Försöker igen …', { key: 'net' })); net.sock.on('library', () => net.sock.connected && a && getSongs().catch(() => {}));
  setInterval(() => { if (!document.hidden && net.sock.connected) load().catch(() => {}); }, 2500); go(['songs', 'jobs', 'pcs', 'rooms', 'set'].find((t) => `#${t}` === location.hash) || 'songs');
}
