// Prövar mappimporten: parning, kö, omstart och UltraStar: node tools/test-folder.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { kind, match } from '../public/js/folder.js';
import { Jobs } from '../server/jobs.js';
import { Library } from '../server/library.js';
import { demoSong } from '../server/demo.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); };
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = await f(); if (x) return x; await wait(100); } return null; };
{ // parning
  const us = (a, t, f) => `#ARTIST:${a}\n#TITLE:${t}\n#BPM:300\n${f ? `#MP3:${f}\n` : ''}: 0 4 0 la\nE`, files = ['M/A - Ett/ljud.mp3', 'M/A - Ett/A - Ett [INSTR].mp3', 'M/B - Två.ogg', 'M/C - Tre.m4a', 'M/bild.jpg', 'M/D - Fyra.mp3', 'M/Café - Été.mp3'];
  const x = match(files.filter((f) => kind(f) === 'audio'), [{ path: 'M/A - Ett/x.txt', text: us('A', 'Ett', 'LJUD.mp3') }, { path: 'M/b.txt', text: us('B', 'Två') }, { path: 'M/d.txt', text: us('D', 'Fyra') }, { path: 'M/e.txt', text: us('E', 'Fem') }, { path: 'M/las.txt', text: 'hej' }, { path: 'M/f.txt', text: us('Cafe', 'Ete') }], [{ id: 'd', artist: 'D', title: 'Fyra' }]);
  const g = (a) => x.make.find((m) => m.audio === a); check(g('M/A - Ett/ljud.mp3')?.text && g('M/B - Två.ogg')?.text && g('M/Café - Été.mp3')?.text, 'ljud och UltraStar-fil paras ihop'); check(g('M/C - Tre.m4a')?.text === null, 'ljud utan UltraStar-fil följer med'); check(x.make.length === 4, 'instrumentala spår och andra filer hoppas över');
  check(x.attach.length === 1 && x.attach[0].id === 'd', 'låtar som finns får bara UltraStar-filen'); check(x.lost.join() === 'E - Fem', 'filer utan ljud listas');
}
{ // kön
  const j = new Jobs(), got = [], poll = () => j.next('song', j.pcs.get('a'), 1e6, () => {}).then((x) => x && got.push(x)); for (const n of '123') j.add('song', { songId: n, title: n, bulk: true }); j.add('song', { songId: 'vill', title: 'vill' }); check(j.count(true) === 3 && j.count(false) === 1, 'importen tar inte plats från önskade låtar');
  j.hello('a', { name: 'a', speed: 0.3, load: 0 }); poll(); await wait(5); check(got[0]?.songId === 'vill', 'önskade låtar går före importen'); j.finish(got[0].id, 'a', null, 60); poll(); await wait(5); const x = j.jobs.get(got[1].id); x.at -= 95000; j.pcs.get('a').seen -= 95000; j.sweep(); check(x.state === 'queued', 'somnar datorn ligger låten kvar i kön'); poll(); await wait(5); check(got[2]?.id === x.id, 'och görs när datorn är tillbaka');
  j.fail(x.id, 'a', 'trasig fil'); check(x.state === 'failed', 'en trasig fil stoppar inte resten');
}
// Servern: ladda upp, starta om, analysera
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kmapp-')), U = 'http://localhost:3293', KEY = 'k'.repeat(24); let kid; const start = async () => { kid = spawn(process.execPath, [path.join(ROOT, 'server/server.js')], { env: { ...process.env, PORT: 3293, HTTPS_PORT: '', DEMO: '1', SITE_PASSWORD: 'hemligt', WORKER_KEY: KEY, DATA_DIR: tmp, GROUP: '' }, stdio: ['ignore', 'ignore', 'inherit'] }); await until(() => fetch(`${U}/health`).then(() => 1, () => 0)); }, stop = () => new Promise((r) => { kid.once('exit', r); kid.kill(); });
try {
  await start(); const cookie = (await fetch(`${U}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"hemligt"}' })).headers.get('set-cookie').split(';')[0], C = { cookie }, send = (p, body, h = C) => fetch(`${U}/${p}`, { method: 'POST', headers: h, body });
  const S = demoSong(), hop = 0.02, midi = Array(Math.ceil(S.duration / hop)).fill(null); for (const n of S.notes) for (let i = Math.ceil(n.t / hop); i < (n.t + n.d - 0.04) / hop; i++) midi[i] = n.m;
  const beat = 60 / 1200, txt = `#TITLE:Provlåt\n#ARTIST:Någon\n#BPM:300\n#GAP:0\n${S.notes.map((n) => `: ${Math.round(n.t / beat)} ${Math.max(1, Math.round((n.d - 0.04) / beat))} ${n.m - 60} la `).join('\n')}\nE`;
  check((await send('ultrastar', txt, {})).status === 403, 'import kräver inloggning'); check((await send('ultrastar', 'hej')).status === 400, 'andra textfiler nekas');
  const { us } = await (await send('ultrastar', txt)).json(), one = await (await send(`upload?bulk=1&us=${us}&name=${encodeURIComponent('Någon - Provlåt.x1')}`, Buffer.from('ljud ett'))).json(), again = await (await send('upload?bulk=1&us=&name=x.mp3', Buffer.from('ljud ett'))).json(); check(one.ok && again.had && again.songId === one.songId, 'samma fil läggs inte till två gånger');
  for (let i = 0; i < 14; i++) await send(`upload?bulk=1&us=&name=L${i}.mp3`, Buffer.from(`ljud ${i}`)); check(fs.readdirSync(path.join(tmp, 'uploads')).length === 30, 'fler än tio låtar får plats i kön');
  await stop(); await start(); const H = { authorization: `Bearer ${KEY}`, 'x-dator': 'prov', 'content-type': 'application/json' }, post = (p, b) => fetch(`${U}/worker${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) }).then((r) => r.json()); let n = 0, title = '';
  for (; n < 15; n++) { const j = await post('/next/song', { name: 'prov', speed: 0.3, load: 0 }); if (!j) break; const f = await fetch(`${U}/worker/upload/${j.upload}`, { headers: H }); if (!f.ok) break; if (j.songId === one.songId) title = j.title; await fetch(`${U}/worker/song/${j.songId}/song.json`, { method: 'PUT', headers: { ...H, 'x-job': j.id }, body: JSON.stringify({ ...S, id: j.songId, title: j.title, contour: { hop, midi } }) }); await post(`/job/${j.id}/done`, { secs: 60 }); }
  check(n === 15 && title === 'Någon - Provlåt', 'hela kön finns kvar efter en omstart'); const s = await until(async () => { const x = await (await fetch(`${U}/songs/${one.songId}/song.json`, { headers: C })).json(); return x.artist === 'Någon' && x; }, 5000); check(s && s.notes.length === S.notes.length, 'UltraStar-filen läggs på när låten är klar'); check(!!(await until(() => !fs.readdirSync(path.join(tmp, 'uploads')).length, 3000)), 'uppladdningarna städas bort');
  const o = await (await send('upload?bulk=1&name=y.mp3', Buffer.from('ljud ett'))).json(); check(o.had, 'en färdig låt görs inte om'); const a = await (await send(`ultrastar?id=${one.songId}`, txt)).json(); check(a.match > 0.8, 'UltraStar-fil till en låt som redan finns');
  // Titel, artist och genre utan redigeraren
  const at = `${U}/songs/${one.songId}`, J = { ...C, 'content-type': 'application/json' }, get = async () => (await fetch(`${at}/song.json`, { headers: C })).json(), patch = (b, h = J) => fetch(at, { method: 'PATCH', headers: h, body: JSON.stringify(b) }), b0 = await get();
  check((await patch({ title: 'X' }, { 'content-type': 'application/json' })).status === 403, 'bara inloggade ändrar uppgifter'); check((await patch({ title: ' ' })).status === 400, 'en låt måste ha en titel');
  await patch({ title: 'Ny titel', artist: 'Ny artist', genre: 'Schlager' }); const b1 = await get(); check(b1.title === 'Ny titel' && b1.artist === 'Ny artist' && b1.genre === 'Schlager' && b1.auto === 'Övrigt', 'titel, artist och genre går att ändra'); check(b1.v === b0.v && JSON.stringify(b1.notes) === JSON.stringify(b0.notes), 'och tonerna rörs inte');
  check((await (await fetch(`${U}/genres`, { headers: C })).json()).includes('Schlager'), 'egna genrer går att välja igen'); const root = b1.key.pcs[0], put = (x) => fetch(at, { method: 'PUT', headers: J, body: JSON.stringify({ title: b1.title, artist: b1.artist, key: { root, minor: false }, notes: b1.notes, chords: b1.chords, lyrics: b1.lyrics, ...x }) }); await put({}); check((await get()).genre === 'Schlager', 'genren finns kvar när tonerna sparas'); await put({ genre: 'Pop' }); check((await get()).genre === 'Pop', 'redigeraren sparar genren'); await patch({ genre: '' }); const b2 = await get(); check(b2.genre === 'Övrigt' && !b2.auto, 'tom genre blir automatisk igen');
  { const lib = new Library(path.join(tmp, 'songs')), f = path.join(tmp, 'ny.json'); lib.about(one.songId, { genre: 'Pop' }); fs.writeFileSync(f, JSON.stringify({ title: 'Från YouTube', artist: 'Y', notes: [] })); lib.carry(one.songId, f); const x = JSON.parse(fs.readFileSync(f, 'utf8')); check(x.title === 'Ny titel' && x.genre === 'Pop' && !x.notes.length, 'valda uppgifter finns kvar när låten analyseras om'); }
} finally { await stop(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
