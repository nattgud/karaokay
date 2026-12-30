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
m_ = spotify.main
check(m_('Helloween, Andreas Deris', 'If I Could Fly'), 'Helloween', 'bandmedlemmar räknas inte upp'); check(m_('HUNTR/X, EJAE, AUDREY NUNA', 'Golden'), 'HUNTR/X', 'inte heller låtskrivare')
check(m_('Eminem, Rihanna, A. Grant', 'Eminem - Love The Way You Lie ft. Rihanna'), 'Eminem, Rihanna', 'en gäst som titeln nämner får vara med'); check(m_('Earth, Wind & Fire, Maurice White', 'September'), 'Earth, Wind & Fire', 'komma i bandnamnet är inte flera artister')
check(m_('Simon & Garfunkel', 'x'), 'Simon & Garfunkel', 'en duo med & lämnas hel'); check(m_('', 'x'), '', 'ingen artist är fortfarande ingen')
check(w('y', job={'artist': 'Eurythmics, Annie Lennox, Dave Stewart', 'name': 'Sweet Dreams'}), ('Eurythmics', 'Sweet Dreams'), 'gäller även låtar från en spellista'); check(w('y', job={'artist': 'Elton John, Kiki Dee', 'name': 'B', 'keep': True}), ('Elton John, Kiki Dee', 'B'), 'ett namn som redan står på låten ändras inte')
import numpy as np, same
r = np.random.default_rng(1); R = same.RATE
def music(seed, secs=60, late=0):
    q = np.random.default_rng(seed); x = np.zeros(int(secs * R), np.float32)
    for k in range(int(secs * 4)):
        i = int((k / 4 + late * r.uniform(-1, 1)) * R); i = max(0, i); t = np.arange(int(.4 * R)) / R; y = sum(np.sin(2 * np.pi * f * (1 + (r.normal(0, .012) if late else 0)) * t) for f in q.uniform(200, 4000, 4)) * np.exp(-6 * t); n = min(len(y), len(x) - i); x[i:i + n] += y[:n].astype(np.float32)
    return x
a_, live_ = music(1), music(1, late=.1); song_ = same.prints(a_ + r.normal(0, .05, len(a_)).astype(np.float32)); part = same.prints(a_[int(20.37 * R):int(45 * R)] * .5)
check(same.found(song_, part), True, 'samma inspelning känns igen mitt i låten, med brus'); check(same.found(same.prints(live_), part), False, 'samma låt spelad på nytt är en annan inspelning'); check(same.found(same.prints(music(2)), part), False, 'en annan låt likaså')
loop = np.tile(a_[:4 * R], 12); check(same.found(same.prints(loop + r.normal(0, .02, len(loop)).astype(np.float32)), same.prints(loop[int(8.3 * R):int(30 * R)])), True, 'en slinga som upprepas är ändå samma inspelning')
check([same.surety('studio', 1500, 3), same.surety('studio', 22, 3), same.surety('annan', 5, 4), same.surety(None, 0, 0)], [99, 61, 5, None], 'säkerheten följer hur mycket som stämmer')
class D:
    lengths = [200]
    def __init__(self, *a): pass
    def judge(self, src): return kinds[src]
worker.fetch = lambda yt, tmp: ({'title': yt}, yt); same.Disc = D; J = {'yt': 'a', 'artist': 'K', 'name': 'L', 'title': 'L', 'alts': ['b', 'c']}; p = lambda **x: worker.pick({**J, **x}, '', lambda *a: None)
kinds = {'a': 'live', 'b': 'annan', 'c': 'studio'}; check(p()[0], 'c', 'är klippet live prövas nästa'); kinds['c'] = 'live'; check((p()[0], p()[4]), ('a', 'live'), 'finns ingen studioversion gäller det första'); kinds['a'] = None; check(p()[0], 'a', 'går det inte att jämföra duger det')
hit = lambda yt, title, d, ch='x': {'yt': yt, 'title': title, 'duration': d, 'channel': ch}; worker.search = lambda q: [hit('a', 'K - L', 200), hit('d', 'K - L (Live)', 200), hit('e', 'K - L', 290), hit('f', 'K - L', 203), hit('g', 'L', 200, 'K - Topic'), hit('h', 'Annat', 200)]
check(worker.rivals(J, D()), ['g', 'f'], 'bara klipp som kan vara studioversionen prövas')
print(f'{bad} fel' if bad else 'Allt stämmer'); sys.exit(bool(bad))
`;
const r = spawnSync(py, ['-X', 'utf8', '-c', code, A], { encoding: 'utf8' }); console.log(r.stdout + r.stderr); process.exit(r.status ?? 1);
