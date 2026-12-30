// Prövar att analysens procent räknas upp jämnt och att tiden som är kvar stämmer: node tools/test-steps.mjs
import { spawnSync } from 'child_process'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const A = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../analyzer'), py = [path.join(A, '.venv/Scripts/python.exe'), path.join(A, '.venv/bin/python')].find((x) => fs.existsSync(x)); if (!py) { console.log('Hoppas över: Python-miljön saknas'); process.exit(0); }
const code = `
import os, sys, tempfile
sys.path.insert(0, sys.argv[1])
from steps import Clock, NAMES, STEPS
bad = 0
def check(ok, what, got=''):
    global bad; bad += not ok; print('  ok ' if ok else ' FEL ', what, '' if ok else got)
tmp = tempfile.TemporaryDirectory(); F = os.path.join(tmp.name, 'm', 'steg.json'); T = [0.0]
def run(slow=1, real=True, level='full', dur=240, stall=None):
    """Kör en låtsaslåt sekund för sekund. Ger [(tid, procent, kvar)]"""
    c, out, start = Clock(F, dur, level, now=lambda: T[0]), [], T[0]
    for i, (n, a, b) in enumerate(STEPS):
        c.step(n); t = max(1, round((a + b * dur / 60) * slow * (stall or {}).get(n, 1)))
        for k in range(t):
            T[0] += 1
            if real and n in ('Separerar sång och komp', 'Lyssnar på sångtexten', 'Skiljer sångaren från kören') and k % 5 == 4: c.within((k + 1) / t)
            out.append((T[0] - start, *c.view()))
    c.done(); return out
o = run(); p = [x[1] for x in o]; total = o[-1][0]
check(p == sorted(p) and p[0] <= 2 and p[-1] >= 97, 'procenten går bara uppåt, från början till slut', (p[0], p[-1]))
check(len(set(p)) > 90 and max(b - a for a, b in zip(p, p[1:])) <= 3, 'nästan varje procent syns', len(set(p)))
check(max(p.count(x) for x in set(p)) <= 8, 'den stannar aldrig länge på samma siffra', max(p.count(x) for x in set(p)))
check(all(abs(k - (total - t)) < 0.15 * total for t, _, k in o), 'tiden som är kvar stämmer', max(abs(k - (total - t)) for t, _, k in o))
s = run(3); check(abs(s[0][2] - s[-1][0]) > 0.5 * s[-1][0], 'en okänd långsam dator gissas fel första gången')
for _ in range(8): s = run(3)
check(all(abs(k - (s[-1][0] - t)) < 0.2 * s[-1][0] for t, _, k in s), 'men efter några låtar vet den hur lång tid det tar', max(abs(k - (s[-1][0] - t)) for t, _, k in s))
os.remove(F); h = run(stall={'Lyssnar på sångtexten': 4}); q = [x[1] for x in h]; check(q == sorted(q) and q[-1] >= 97 and max(q.count(x) for x in set(q)) <= 14, 'tar ett steg fyra gånger så lång tid rör den sig ändå', max(q.count(x) for x in set(q)))
os.remove(F); h = run(real=False, stall={'Lyssnar på ackorden': 6}); q = [x[1] for x in h]; check(q == sorted(q) and q[-1] >= 97, 'steg som inte vet hur långt de kommit går mot sitt slut men inte förbi')
with open(F, 'w') as f: f.write('[trasig')
check(len(run()) > 50, 'en trasig fil gör inget')
sys.exit(bool(bad))
`;
const r = spawnSync(py, ['-X', 'utf8', '-c', code, A], { encoding: 'utf8' }); process.stdout.write(r.stdout + (r.status && !r.stdout.includes('FEL') ? r.stderr : '')); console.log(r.status ? 'FEL' : 'Allt stämmer'); process.exit(r.status ? 1 : 0);
