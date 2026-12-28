// Prövar låtarna med färdiga toner: node tools/test-ready.mjs [--net hämtar på riktigt]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { gzipSync } from 'zlib';
import { Jobs } from '../server/jobs.js';
import { Playlists, rank } from '../server/playlist.js';
import { Ready, untar } from '../server/ready.js';
let bad = 0; const check = (ok, m) => { if (!ok) bad++; console.log(ok ? '  ok ' : ' FEL ', m); }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kready-'));
const us = (a, t, n = 100) => `#ARTIST:${a}\n#TITLE:${t}\n#BPM:60\n#GAP:1000\n${Array.from({ length: n }, (_, i) => `: ${i * 8} 6 ${i % 7} la `).join('\n')}\nE\n`;
const file = (name, body, type = '0') => { const d = Buffer.from(body), h = Buffer.alloc(512); h.write(name.slice(0, 100)); h.write(d.length.toString(8).padStart(11, '0'), 124); h.write(type, 156); return Buffer.concat([h, d, Buffer.alloc((512 - (d.length % 512)) % 512)]); }, long = `${'mapp/'.repeat(30)}lång.txt`, pax = `${long.length + 11} path=${long}\n`;
const tar = gzipSync(Buffer.concat([file('g', 'x', 'g'), file('a/Ett.txt', us('Bandet', 'Ett')), file('a/ljud.mp3', 'xx'), file('PaxHeader', pax, 'x'), file('kort', us('The Kim', 'Två (Live)')), file('info.txt', 'bara text'), file('b/Ett.txt', us('Bandet', 'Ett')), Buffer.alloc(1024)])); check([...untar(tar)].length === 4, 'textfilerna läses ur arkivet, även med långa namn');
const R = new Ready(path.join(dir, 'r'), async (u) => { if (/api\.github/.test(u)) throw new Error('nere'); return tar; }); check((await R.fetch()) === 2 && R.list.every((x) => x.duration === 201), 'dubbletter och skräp sorteras bort'); const x = R.find('bandet', 'Ett - Remastered 2011'); check(x?.title === 'Ett' && R.find('Kim', 'Två') && !R.find('Bandet', 'Två'), 'hittar rätt låt på artist och titel'); check(/#TITLE:Ett/.test(R.text(x.id)) && R.text('../index') === null, 'texten finns kvar'); check(new Ready(path.join(dir, 'r')).list.length === 2, 'listan överlever en omstart');
const down = new Ready(path.join(dir, 'x'), async () => { throw new Error('nere'); }); await down.start(1e6); check(!down.list.length, 'ligger GitHub nere fungerar spelet ändå');
const P = new Playlists(path.join(dir, 'p.json')); P.ready = R; const v = P.see([{ id: 'yt-1', artist: 'Bandet', title: 'Ett' }]); check(v(x).song === 'yt-1' && v(x).tones && !v({ id: 'z', artist: 'Annan', title: 'Ett', duration: 9 }).tones && P.track(x.id) === x, 'låtar som redan finns känns igen, och färdiga toner märks ut');
const h = (title, channel, duration) => ({ yt: title, title, channel, duration }); check(rank(x, [h('Bandet - Ett', 'Bandet', 235)]).best && !rank(x, [h('Bandet - Ett', 'Bandet', 150)]).best && !rank(x, [h('Bandet - Ett (Live)', 'Bandet', 235)]).best && !rank(x, [h('Bandet - Ett karaoke', 'Sing', 235)]).best, 'videon får vara lite längre än tonerna, men inte kortare, live eller karaoke');
{ const j = new Jobs(), got = []; j.onDone = (y) => { got.push(y.data.us); throw new Error('trasig'); }; j.hello('a', { name: 'A', speed: 1 }); const p = j.next('song', j.pcs.get('a'), 1000, () => {}), y = j.add('song', { songId: 's', title: 's', us: x.id }); await p; j.finish(y.id, 'a', null, 200); check(got[0] === x.id && y.state === 'done', 'tonerna läggs på när analysen är klar, och ett fel där stoppar inget'); }
if (process.argv.includes('--net')) { const N = new Ready(path.join(process.argv.at(-1))); console.log('hämtade', await N.fetch()); }
fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
