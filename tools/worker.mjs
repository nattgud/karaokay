// npm run worker: analysdatorn hemma mot det publicerade spelet. Adress och nyckel läses ur deploy.json.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), f = path.join(ROOT, 'deploy.json');
if (!fs.existsSync(f)) { console.error('deploy.json saknas. Kopiera deploy.example.json och fyll i den.'); process.exit(1); }
const c = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); if (!c.workerKey) { console.error('workerKey saknas i deploy.json. Kör deploy.ps1 en gång, så skapas den.'); process.exit(1); }
const py = [path.join(ROOT, 'analyzer/.venv/Scripts/python.exe'), path.join(ROOT, 'analyzer/.venv/bin/python')].find((p) => fs.existsSync(p)); if (!py) { console.error('Analysprogrammet är inte installerat. Se README.'); process.exit(1); }
const run = () => spawn(py, ['-u', path.join(ROOT, 'analyzer/worker.py')], { stdio: 'inherit', env: { ...process.env, KARAOKAY_URL: `https://${c.domain}/${c.path}`, WORKER_KEY: c.workerKey, PYTHONIOENCODING: 'utf-8' } }).on('exit', (x) => (x === 75 ? setTimeout(run, 1000) : process.exit(x ?? 0))); run(); // 75: startar om sig själv
