// Prövar metadatan i uppladdade filer, med riktiga ljudfiler: node tools/test-tags.mjs
import { spawnSync } from 'child_process'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const A = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../analyzer'), py = [path.join(A, '.venv/Scripts/python.exe'), path.join(A, '.venv/bin/python')].find((x) => fs.existsSync(x)); if (!py) { console.log('Hoppas över: Python-miljön saknas'); process.exit(0); }
const code = `
import os, subprocess, sys, tempfile
sys.path.insert(0, sys.argv[1])
import imageio_ffmpeg, tags
FF = imageio_ffmpeg.get_ffmpeg_exe(); bad = 0
def check(got, want, what):
    global bad; ok = got == want; bad += not ok; print('  ok ' if ok else ' FEL ', what, '' if ok else (got, want))
with tempfile.TemporaryDirectory() as d:
    for ext in ('mp3', 'm4a', 'flac', 'ogg', 'opus', 'wav'):
        f = os.path.join(d, 'x.' + ext); subprocess.run([FF, '-v', 'error', '-f', 'lavfi', '-i', 'sine=d=0.3:r=48000', '-ac', '2', '-metadata', 'title=Å = b; #1', '-metadata', 'artist=AC/DC', '-metadata', 'genre=Hard Rock', f], check=True)
        check(tags.about(tags.read(FF, f), 'fel namn'), ('AC/DC', 'Å = b; #1', 'Hard Rock'), ext)
    f = os.path.join(d, 'tom.mp3'); subprocess.run([FF, '-v', 'error', '-f', 'lavfi', '-i', 'sine=d=0.3', f], check=True); check(tags.about(tags.read(FF, f), 'Kent - Titel'), ('Kent', 'Titel', ''), 'utan metadata gäller filnamnet')
    open(f, 'wb').write(b'xx'); check(tags.about(tags.read(FF, f), 'A - B'), ('A', 'B', ''), 'en trasig fil stoppar inget')
a = tags.about
check(a({}, '03 - Kent - Titel'), ('Kent', 'Titel', ''), 'spårnumret tas bort'); check(a({}, '01. Kent - Titel'), ('Kent', 'Titel', ''), 'även med punkt'); check(a({}, '99 - Något'), ('99', 'Något', ''), 'men inte en artist som är en siffra')
check(a({'title': 'Track 03', 'artist': 'Unknown Artist', 'genre': 'Other'}, 'A - B'), ('A', 'B', ''), 'intetsägande metadata hoppas över'); check(a({'title': '1999', 'artist': 'Prince'}, 'x'), ('Prince', '1999', ''), 'en titel får vara en siffra'); check(a({'title': 'No Surprises', 'artist': 'Radiohead'}, 'x'), ('Radiohead', 'No Surprises', ''), 'eller börja på No')
check(a({'title': 'A - B (Official Video)'}, 'x'), ('A', 'B', ''), 'artisten kan stå i titeln'); check(a({'title': 'A - B', 'artist': 'A'}, 'x'), ('A', 'B', ''), 'artisten upprepas inte'); check(a({'title': 'B'}, 'A - B'), ('A', 'B', ''), 'filnamnet fyller i artisten')
check(a({'title': 'B', 'artist': 'A'}, 'A - B (Live)'), ('A', 'B (Live)', ''), 'versionen följer med från filnamnet'); check(a({'title': 'B (Alive)', 'artist': 'A', 'genre': 'Rock;Pop'}, 'x'), ('A', 'B (Alive)', 'Rock'), 'titeln stympas inte')
check(a({}, 'Unknown Artist - Titel'), ('', 'Titel', ''), 'okänd artist i filnamnet är ingen artist'); check(a({'title': 'Hello'}, 'Hello'), ('', 'Hello', ''), 'saknas artisten gissas ingen')
import spotify, worker
S = [{'title': 'Dancing Queen', 'artist': 'ABBA', 'duration': 230}, {'title': 'Dancing Queen - Video', 'artist': 'A*Teens', 'duration': 226}, {'title': 'Beat It - 2012 Remaster', 'artist': 'Michael Jackson', 'duration': 258}, {'title': 'Help!', 'artist': 'The Beatles', 'duration': 139}]; asked = []
spotify.look = lambda q: asked.append(q) or S
w = lambda title, channel='Nisse', job={}, **i: worker.whose({'title': 'x', **job}, {'title': title, 'channel': channel, 'duration': 231, **i})
check(w('Dancing Queen'), ('', 'Dancing Queen'), 'uppladdaren blir aldrig artist'); check(w('Dancing Queen', 'AbbaVEVO'), ('ABBA', 'Dancing Queen'), 'artisten kommer från Spotify'); check(w('Beat It - Michael Jackson (Official Video)'), ('Michael Jackson', 'Beat It'), 'ombytt ordning rättas')
check(w('Beatles Help! lyrics'), ('The Beatles', 'Help!'), 'artist i titeln utan streck'); check(w('Okänt band - Egen låt'), ('Okänt band', 'Egen låt'), 'finns låten inte hos Spotify gäller videons titel'); check(w('Beat It - Michael Jackson (Live)'), ('Michael Jackson', 'Beat It (Live)'), 'versionen följer med')
check(w('y', artist='Michael Jackson, Q. Jones, S. Porcaro', track='Beat It'), ('Michael Jackson', 'Beat It'), 'låtskrivare räknas inte som artister'); n = len(asked); check((w('vad som helst', job={'artist': 'Kent', 'name': 'Utan dina andetag'}), len(asked) - n), (('Kent', 'Utan dina andetag'), 0), 'är artisten känd ställs ingen fråga')
print(f'{bad} fel' if bad else 'Allt stämmer'); sys.exit(bool(bad))
`;
const r = spawnSync(py, ['-X', 'utf8', '-c', code, A], { encoding: 'utf8' }); console.log(r.stdout + r.stderr); process.exit(r.status ?? 1);
