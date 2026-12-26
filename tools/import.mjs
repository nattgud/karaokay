// Lägger in en låt från terminalen:  node tools/import.mjs "artist titel"   (kräver igång server utan lösenord)
import { io } from 'socket.io-client';
const s = io(process.env.URL || 'http://localhost:3200'), call = (e, d) => new Promise((ok, no) => s.emit(e, d, (r) => (r.ok ? ok(r) : no(new Error(r.error)))));
let step = ''; await call('join', { name: 'Import' });
for (let i = 0; i < 20; i++) { try { var { hits } = await call('search', { q: process.argv[2] }); break; } catch (e) { if (i === 19) throw e; await new Promise((r) => setTimeout(r, 1000)); } }
const h = hits[Number(process.argv[3]) || 0]; console.log(h.title, h.duration, 's'); const t = Date.now();
s.on('jobs', ({ list }) => { const j = list.find((x) => x.songId === `yt-${h.yt}`); if (!j) return; if (j.step !== step) console.log(((Date.now() - t) / 1000).toFixed(1), 's', (step = j.step)); if (j.state === 'failed') process.exit(1); });
s.on('library', (l) => { if (l.some((x) => x.id === `yt-${h.yt}`)) { console.log('Klar', ((Date.now() - t) / 1000).toFixed(1), 's'); process.exit(0); } });
const r = await call('import', h); if (!r.queued) { console.log('Fanns redan'); process.exit(0); }
