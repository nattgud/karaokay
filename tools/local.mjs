// npm start: kör servern och analysprogrammet tillsammans på den här datorn.
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = process.env.PORT || '3200', key = crypto.randomBytes(24).toString('hex');
const env = { ...process.env, PORT, HTTPS_PORT: process.env.HTTPS_PORT || '3243', WORKER_KEY: key, KARAOKAY_URL: `http://localhost:${PORT}`, PYTHONIOENCODING: 'utf-8' };
const kids = [spawn(process.execPath, [path.join(ROOT, 'server/server.js')], { env, stdio: 'inherit' })];
const py = [path.join(ROOT, 'analyzer/.venv/Scripts/python.exe'), path.join(ROOT, 'analyzer/.venv/bin/python')].find((p) => fs.existsSync(p));
if (py) kids.push(spawn(py, ['-u', path.join(ROOT, 'analyzer/worker.py')], { env, stdio: 'inherit' })); else console.log('Testlåten går att spela direkt. För nya låtar: starta ett rum och välj Analysdatorer, Koppla en dator.');
const stop = () => { for (const k of kids) k.kill(); process.exit(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop); kids[0].on('exit', stop);
