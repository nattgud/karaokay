// npm start: kör servern och analysprogrammet tillsammans på den här datorn.
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = process.env.PORT || '3200', key = crypto.randomBytes(24).toString('hex');
// Installerat med install.ps1: låtbiblioteket ligger där användaren valde (local.json bredvid app-mappen)
const HOME = path.dirname(ROOT), conf = path.join(HOME, 'local.json'), url = `http://localhost:${PORT}`, show = process.argv.includes('--open'), open = () => { if (show && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `${url}/`], { stdio: 'ignore' }); }, up = () => fetch(`${url}/health`).then((r) => r.ok, () => false), place = {};
if (show && await up()) { open(); await new Promise((r) => setTimeout(r, 800)); process.exit(); } // redan igång
if (path.basename(ROOT) === 'app' && fs.existsSync(conf)) {
  const { songs } = JSON.parse(fs.readFileSync(conf, 'utf8').replace(/^\uFEFF/, '')); if (!fs.existsSync(path.join(songs, '.karaokay'))) { console.error(`Hittar inte låtbiblioteket i ${songs}. Är disken inkopplad?`); await new Promise((r) => setTimeout(r, 30000)); process.exit(1); }
  Object.assign(place, { DATA_DIR: path.join(HOME, 'data'), SONGS_DIR: songs });
}
const env = { ...process.env, ...place, PORT, HTTPS_PORT: process.env.HTTPS_PORT || '3243', WORKER_KEY: key, KARAOKAY_URL: url, PYTHONIOENCODING: 'utf-8' };
const kids = [spawn(process.execPath, [path.join(ROOT, 'server/server.js')], { env: { ...env, ...(place.SONGS_DIR ? { KARAOKAY_HOME: HOME } : {}) }, stdio: 'inherit' })];
const py = [path.join(ROOT, 'analyzer/.venv/Scripts/python.exe'), path.join(ROOT, 'analyzer/.venv/bin/python')].find((p) => fs.existsSync(p));
if (py) kids.push(spawn(py, ['-u', path.join(ROOT, 'analyzer/worker.py')], { env, stdio: 'inherit' })); else console.log('Testlåten går att spela direkt. För nya låtar: starta ett rum och välj Analysdatorer, Koppla en dator.');
const stop = () => { for (const k of kids) k.kill(); process.exit(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop); kids[0].on('exit', stop);
if (show) { for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250)); open(); }
