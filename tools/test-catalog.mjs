// Prövar genre, teman, popularitet och rättade namn, utan nätet: node tools/test-catalog.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Catalog, THEMES, bare, choose, genre } from '../server/catalog.js';
let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kat-')), file = path.join(dir, 'catalog.json');
check(bare('Take on Me (Video Version) [2015 Remaster]') === 'Take on Me' && bare('Jump - 2015 Remaster') === 'Jump' && bare('(I)') === '(I)', 'tillägg i titeln tas bort');
check(genre('Hard Rock') === 'Hårdrock och metal' && genre('Rock') === 'Rock' && genre('Hip-Hop/Rap') === 'Hiphop' && genre('Okänt') === null, 'genrer samlas i några få grupper');
const H = [{ title: 'Beat It', artist: 'Michael Jackson', pop: 9 }, { title: 'Beat It', artist: 'Tribute Band', pop: 99 }]; check(choose(H, 'Michael Jackson', 'Beat It')?.pop === 9, 'ombytt artist och titel känns igen'); check(choose(H, 'Beat It', 'Michael Jackson')?.pop === 9, 'en coverlåt väljs inte'); check(choose(H, 'Hello', 'Adele') === null, 'fel låt väljs inte');
const S = { a: { title: 'Michael Jackson', artist: 'Beat It' }, b: { title: 'Jump (2015 Remaster)', artist: 'Van Halen' }, c: { title: 'Egen', artist: 'Någon', lang: 'sv' }, d: { title: 'jump', artist: 'van halen' } }, edited = new Set(['d']), lib = { ids: () => Object.keys(S), raw: (id) => S[id], edited: (id) => edited.has(id) };
let calls = 0, down = false; const T = (artist, title, id, rank = 5) => ({ id, title, artist: { name: artist }, rank, album: { id: 1 } });
const get = async (u) => { calls++; if (down) throw new Error('nere'); const q = new URL(u), s = (q.searchParams.get('q') || q.searchParams.get('term') || '').toLowerCase();
  if (u.includes('/search/playlist')) return { data: [1, 2, 3, 4].map((id) => ({ id: s.includes('rock') ? id : id + 10, nb_tracks: 50 })) };
  if (u.includes('/playlist/')) { const id = +/playlist\/(\d+)/.exec(u)[1]; return { data: id > 10 ? [T('X', `L${id}`, id)] : id === 4 ? [T('Van Halen', 'Jump', 1), T('X', 'Kopia', 2)] : id === 3 ? [T('Van Halen', 'Jump', 1), T('X', 'Kopia', 2)] : [T('Van Halen', 'Jump (Remastered)', id * 100), ...(id === 1 ? [T('Michael Jackson', 'Beat It', 7)] : [])] }; }
  if (u.includes('itunes')) return { results: s.includes('jump') ? [{ trackName: 'Jump', artistName: 'Van Halen', primaryGenreName: 'Rock', releaseDate: '2015-01-01' }, { trackName: 'Jump', artistName: 'Van Halen', primaryGenreName: 'Rock', releaseDate: '1983-12-30' }] : s.includes('beat it') ? [{ trackName: 'Beat It', artistName: 'Michael Jackson', primaryGenreName: 'Soundtrack', releaseDate: '1982-11-30' }, { trackName: 'Beat It', artistName: 'Michael Jackson', primaryGenreName: 'Pop', releaseDate: '1982-11-30' }] : [] };
  return { data: s.includes('beat it') ? [T('Michael Jackson', 'Beat It', 1, 900)] : s.includes('jump') ? [T('Van Halen', 'Jump (2015 Remaster)', 2, 700)] : [] }; };
const c = new Catalog(file, lib, { get, gap: 0 }), row = (id) => c.row({ id, ...S[id], ...c.names(id, S[id]) }); await c.scan();
check(row('a').artist === 'Michael Jackson' && row('a').title === 'Beat It' && row('a').genre === 'Pop', 'ombytta namn rättas, och filmmusik styr inte genren'); check(row('b').title === 'Jump' && row('b').year === 1983 && row('b').themes.includes('80-tal'), 'första utgivningen ger årtiondet');
check(row('b').themes.includes(THEMES.rock[0]) && !row('a').themes.includes(THEMES.rock[0]), 'ett tema kräver minst två olika spellistor'); check(row('c').genre === 'Övrigt' && row('c').title === 'Egen' && row('c').themes.includes('Svenska låtar'), 'en okänd låt hamnar i Övrigt och behåller sitt namn');
check(row('d').title === 'jump' && row('d').genre === 'Rock', 'det som ändrats i redigeraren rörs inte'); S.b = { title: 'Nytt namn', artist: 'Van Halen' }; check(row('b').title === 'Nytt namn', 'byter låten namn gäller det nya');
const before = calls; S.b = { title: 'Jump (2015 Remaster)', artist: 'Van Halen' }; const again = new Catalog(file, lib, { get, gap: 0 }); await again.scan(); check(again.d.songs.b.pop === 700 && calls - before <= 60, 'svaren sparas mellan starter'); delete S.a; await again.scan(); check(!again.d.songs.a, 'borttagna låtar glöms');
S.e = { title: 'Ny', artist: 'Ny' }; down = true; await again.scan(); check(again.pause > Date.now() || !again.d.songs.e, 'är tjänsten nere väntar den och spelet fungerar ändå'); fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
