// Kör testerna för det som har ändrats sedan de senast gick igenom. node tools/test.mjs [--all] [namn ...]
// Ett test hör till filerna det importerar, och filerna de i sin tur importerar. Test som startar servern räknar upp sina delar i PARTS.
import { spawn, spawnSync } from 'child_process'; import crypto from 'crypto'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SEEN = path.join(ROOT, 'node_modules/.cache/karaokay-tests.json'), LIMIT = 180000, args = process.argv.slice(2), all = args.includes('--all'), only = args.filter((x) => !x.startsWith('-')).map((x) => x.replace(/^test-|\.mjs$/g, ''));
const live = ['server/rooms.js', 'server/match.js'], PARTS = {
  clip: ['server/server.js', 'server/rooms.js', 'server/jobs.js'], net: ['server/server.js', ...live, 'analyzer/worker.py', 'analyzer/power.py', 'analyzer/apart.py', 'analyzer/steps.py', 'analyzer/runner.py'], solo: live, mics: live, contest: ['server/rooms.js'], align: [], folder: ['server/server.js'], steps: ['analyzer/steps.py'], tags: ['analyzer/tags.py', 'analyzer/lyrics.py', 'analyzer/spotify.py', 'analyzer/same.py', 'analyzer/worker.py'],
  admin: ['server/server.js', 'server/rooms.js', 'server/admin.js', 'server/auth.js', 'server/computers.js'], store: ['server/store.js', 'analyzer/files.py'], learn: ['server/study.js', 'analyzer/files.py'], group: ['server/group.js', 'server/jobs.js'], keys: ['server/server.js', ...live, 'analyzer/files.py', 'analyzer/pitch.py', 'analyzer/stretch.py'] };
const ALONE = ['dsp', 'keys', 'mics']; // dsp och keys tar all processorkraft, och mics spelar i verklig tid och störs av de andra

const names = fs.readdirSync(path.join(ROOT, 'tools')).map((f) => /^test-(.+)\.mjs$/.exec(f)?.[1]).filter(Boolean), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
function files(name) {
  const out = new Set(), todo = [`tools/test-${name}.mjs`, 'package.json', ...(PARTS[name] || [])];
  for (let f; (f = todo.pop()); ) { if (out.has(f)) continue; out.add(f); if (/\.m?js$/.test(f)) for (const m of read(f).matchAll(/(?:from|import)\s*\(?\s*'(\.\.?\/[^']+)'/g)) { const g = path.posix.join(path.posix.dirname(f), m[1]); if (fs.existsSync(path.join(ROOT, g))) todo.push(g); } }
  return [...out].sort();
}
const print = (name) => { const h = crypto.createHash('sha256'); for (const f of files(name)) h.update(`${f}\0${read(f)}\0`); return h.digest('hex'); };
let seen = {}; try { seen = JSON.parse(fs.readFileSync(SEEN, 'utf8')); } catch {}
for (const n of names) if (/server\/server\.js/.test(read(`tools/test-${n}.mjs`)) && !PARTS[n]) { console.log(`test-${n} startar servern men saknas i PARTS`); process.exit(1); }
const lost = only.filter((n) => !names.includes(n)); if (lost.length) { console.log(`Finns inte: ${lost.join(', ')}`); process.exit(1); }
const marks = Object.fromEntries(names.map((n) => [n, print(n)])), run = only.length ? only : names.filter((n) => all || seen[n] !== marks[n]);
const stop = (k) => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(k.pid), '/t', '/f'], { stdio: 'ignore' }) : k.kill('SIGKILL')); // även servern som testet startade
const one = (n) => new Promise((done) => {
  const t = Date.now(), k = spawn(process.execPath, [`tools/test-${n}.mjs`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }); let text = '', late = false; for (const s of [k.stdout, k.stderr]) s.setEncoding('utf8').on('data', (d) => { text += d; });
  const timer = setTimeout(() => { late = true; stop(k); }, LIMIT); k.on('close', (code) => { clearTimeout(timer); const ok = code === 0 && !late; console.log(`${ok ? '  ok ' : ' FEL '} ${n}, ${((Date.now() - t) / 1000).toFixed(0)} s${late ? ', hängde sig och avbröts' : ''}`); if (!ok) console.log(text.trimEnd()); done([n, ok]); });
});
const start = Date.now(), res = [], line = run.filter((n) => !ALONE.includes(n)); console.log(run.length ? `Kör ${run.length} av ${names.length} tester.${all || only.length ? '' : ' Resten är orört sedan det senast gick igenom.'}` : 'Inget test hör till det som ändrats.');
await Promise.all(Array.from({ length: 6 }, async () => { for (let n; (n = line.shift()); ) res.push(await one(n)); })); for (const n of run.filter((x) => ALONE.includes(x))) res.push(await one(n));
for (const [n, ok] of res) if (ok) seen[n] = marks[n]; else delete seen[n]; fs.mkdirSync(path.dirname(SEEN), { recursive: true }); fs.writeFileSync(SEEN, JSON.stringify(seen));
const bad = res.filter(([, ok]) => !ok).map(([n]) => n); console.log(bad.length ? `Fel i: ${bad.join(', ')}` : `Allt stämmer, ${Math.round((Date.now() - start) / 1000)} s`); process.exit(bad.length ? 1 : 0);
