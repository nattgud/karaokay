// Prövar processorgruppen med ett nav, en medlemsserver och låtsasdatorer: node tools/test-group.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { demoSong } from '../server/demo.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kgrupp-')), KEY = 'k'.repeat(24), wait = (ms) => new Promise((r) => setTimeout(r, ms)), kids = [], socks = []; let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); };
const until = async (f, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = await f(); if (x) return x; await wait(200); } return null; };
async function server(port, env) {
  const U = `http://localhost:${port}`; kids.push(spawn(process.execPath, [path.join(ROOT, 'server/server.js')], { env: { ...process.env, PORT: port, HTTPS_PORT: '', DEMO: '1', SITE_PASSWORD: 'hemligt', WORKER_KEY: KEY, DATA_DIR: path.join(tmp, String(port)), ...env }, stdio: ['ignore', 'ignore', 'inherit'] }));
  await until(() => fetch(`${U}/health`).then(() => 1, () => 0)); const cookie = (await fetch(`${U}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"hemligt"}' })).headers.get('set-cookie').split(';')[0];
  const s = io(U, { extraHeaders: { cookie } }); socks.push(s); const call = (e, d = {}) => s.emitWithAck(e, d); await call('join', { name: 'A' }); return { U, call, song: (id) => fetch(`${U}/songs/${id}/song.json`, { headers: { cookie } }).then((r) => (r.ok ? r.json() : null)) };
}
// En dator som "analyserar" genom att skicka testlåten
const song = demoSong(), pcm = Buffer.alloc(Math.round(song.duration * 16000) * 2), ogg = Buffer.from('OggS-prov');
function computer(U, name, change = {}) {
  const H = { authorization: `Bearer ${KEY}`, 'x-dator': name, 'content-type': 'application/json' }, me = { on: true, did: [] }, post = (p, b) => fetch(`${U}/worker${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) }).then((r) => r.json());
  const loop = async (kind) => { while (me.on) { try { const j = await post(`/next/${kind}`, { name, speed: 0.3, load: 0 }); if (!j) continue; me.did.push(j); if (j.q) { await post(`/job/${j.id}/done`, { result: [{ yt: 'abcdefghijk', title: `<b>${j.q}`, duration: 100 }] }); continue; }
    const out = { ...song, id: j.songId, title: 'Prov<script>', image: 'javascript:1', contour: { hop: 0.02, midi: [60, 'x', null] }, files: { backing: '../../x', vocals: 'vocals.ogg' }, ...change };
    for (const [f, b] of [['backing.ogg', ogg], ['vocals.ogg', ogg], ['ref_b.pcm', pcm], ['ref_v.pcm', pcm], ['song.json', JSON.stringify(out)]]) await fetch(`${U}/worker/song/${j.songId}/${f}`, { method: 'PUT', headers: { ...H, 'x-job': j.id }, body: b }); await post(`/job/${j.id}/done`, { secs: 60 }); } catch { await wait(200); } } }; loop('song'); loop('search'); return me;
}
try {
  const [H, M] = await Promise.all([server(3291, { GROUP_HUB: '1' }), server(3292, { GROUP_URL: 'http://localhost:3291' })]);
  check((await fetch(`${H.U}/group/status`)).status === 403, 'navet kräver att servern är med'); const a = computer(H.U, 'navdator');
  await until(async () => (await H.call('computers')).list.length); check((await M.call('group', { on: true })).ok, 'en server går med i gruppen'); await wait(1500);
  check(!(await M.call('search', { q: 'x' })).ok || !a.did.length, 'navets dator hjälper inte förrän ägaren valt det'); a.did.length = 0; await H.call('group', { on: true });
  check(!!(await until(async () => (await M.call('computers')).group.n > 0)), 'medlemmen ser att någon kan hjälpa'); await wait(2500);
  const s = await M.call('search', { q: 'min låt' }); check(s.ok && s.hits[0].title === 'bmin låt', 'sökning går via gruppen och tvättas');
  await M.call('import', { yt: 'abcdefghijk', title: 'Prov' }); const got = await until(() => M.song('yt-abcdefghijk')); check(!!got && got.id === 'yt-abcdefghijk' && got.notes.length === song.notes.length, 'låten analyseras av gruppen och hamnar hos medlemmen');
  check(got && !/[<>]/.test(got.title) && got.image.startsWith('https://i.ytimg.com/') && got.files.backing === 'backing.ogg' && got.contour.midi[1] === null, 'innehållet kontrolleras innan det sparas');
  check(!fs.existsSync(path.join(tmp, '3291', 'songs', 'yt-abcdefghijk')) && !!(await until(() => !fs.readdirSync(path.join(tmp, '3291', 'group')).length, 5000)), 'navet sparar inte låten');
  // Medlemmens dator hjälper navet
  a.on = false; const b = computer(M.U, 'medlemsdator'); await H.call('group', { on: true }); const h2 = await until(async () => (await H.call('computers')).group.n > 0 && !(await H.call('computers')).list.some((x) => x.on) && 1, 30000); check(!!h2, 'navet ser medlemmens lediga dator');
  await H.call('import', { yt: 'bcdefghijkl', title: 'Navets' }); check(!!(await until(() => H.song('yt-bcdefghijkl'))) && b.did.some((j) => j.yt === 'bcdefghijkl'), 'en medlemsdator gör navets låt när navets egna är avstängda');
  await M.call('import', { yt: 'cdefghijklm', title: 'Egen' }); check(!!(await until(() => M.song('yt-cdefghijklm'), 15000)), 'egna låtar görs av den egna datorn');
  const L = await fetch(`${H.U}/group/song`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer fel' }, body: '{"yt":"abcdefghijk"}' }); check(L.status === 403, 'okända servrar nekas');
  await M.call('group', { on: false }); await wait(300); check(!(await M.call('computers')).group.on, 'servern kan gå ur');
} finally { socks.forEach((s) => s.close()); kids.forEach((k) => k.kill()); await wait(400); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
