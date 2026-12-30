"""Ackord med ChordMini (tränad modell, MIT-licens) och tonart som jämförs med AcousticBrainz (gratis, ingen nyckel)."""
import json, os, time
from collections import Counter
import numpy as np
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL, CONF = (os.path.join(HERE, 'models', f'chordmini-{f}') for f in ('chordnet.onnx', 'config.json'))
BASE = 'https://huggingface.co/musetric/chordmini-onnx/resolve/main/'
SHA = {'chordnet.onnx': '1faee8e1cf168300afe0f47517e76836ac200c3841b0fb430fad7dfea5ad6394', 'config.json': '1f26c11ebea51ec08f12e813eb213a729fa0ecc407ac7632dfdc7bad67e65aa4'}
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H']
# Modellens 14 ackordtyper blir de sju som spelet visar. Sällsynta typer räknas till den närmaste.
KIND = {'min': 'm', '': '', 'dim': 'dim', 'aug': '', 'min6': 'm', 'maj6': '', 'min7': 'm7', 'minmaj7': 'm', 'maj7': 'maj7', '7': '7', 'dim7': 'dim', 'hdim7': 'dim', 'sus2': 'sus2', 'sus4': 'sus4'}
TONES = {'': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10], 'm7': [0, 3, 7, 10], 'maj7': [0, 4, 7, 11], 'dim': [0, 3, 6], 'sus2': [0, 2, 7], 'sus4': [0, 5, 7]}
MAJOR, MINOR = [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]


def ensure_model():
    import hashlib
    os.makedirs(os.path.dirname(MODEL), exist_ok=True)
    for f, sha in SHA.items():
        p = os.path.join(HERE, 'models', f'chordmini-{f}')
        if os.path.exists(p):
            continue
        r = requests.get(BASE + f, timeout=120)
        r.raise_for_status()
        if hashlib.sha256(r.content).hexdigest() != sha:
            raise RuntimeError('Ackordmodellen är inte den väntade')
        with open(p, 'wb') as o:
            o.write(r.content)


def probs(y, tuning=0.0):
    """Sannolikhet för varje ackord (170 st), ungefär 11 gånger i sekunden. y: hela låten, mono 22 050 Hz."""
    import librosa, onnxruntime as ort
    ensure_model()
    c = json.load(open(CONF))
    F = np.log(np.abs(librosa.cqt(y, sr=22050, hop_length=c['hopLength'], fmin=c['fmin'], n_bins=c['nBins'], bins_per_octave=c['binsPerOctave'], tuning=tuning * c['binsPerOctave'] / 12)) + 1e-6).T.astype(np.float32)
    T, S, W = len(F), c['seqLen'], 16
    n = -(-T // S)
    x = np.zeros((-(-n // W) * W * S, c['nBins']), np.float32) + float(F.min())
    x[:T] = F
    x = x.reshape(-1, W, S, c['nBins'])
    opt = ort.SessionOptions()
    opt.log_severity_level = 3
    opt.intra_op_num_threads = max(1, (os.cpu_count() or 4) // 2)
    s = ort.InferenceSession(MODEL, opt, providers=['CPUExecutionProvider'])
    L = np.concatenate([s.run(None, {'features': b})[0].reshape(-1, 170) for b in x])[:T]
    P = np.exp(L - L.max(1, keepdims=True))
    return P / P.sum(1, keepdims=True), c['chordVocab'], c['hopLength'] / 22050


def family(name):
    """(grundton, moll?) - det som avgör om två ackord i praktiken är samma."""
    root = name[:2] if name[1:2] == '#' else name[:1]
    return root, name[len(root):] in ('m', 'm7', 'dim')


def chords(y, beats, dur, tuning=0.0, second=()):
    """[{t, d, name, pcs}]. second: ackorden enligt en annan metod. Är modellen osäker måste den hålla med, annars blir det en lucka: då räknas bara skalan."""
    P, vocab, hop = probs(y, tuning)
    lab = {}
    for i, v in enumerate(vocab):
        if v in 'XN':
            lab.setdefault('N', []).append(i)
        else:
            r, _, k = v.partition(':')
            lab.setdefault(('H' if r == 'B' else r) + KIND[k], []).append(i)
    keys = list(lab)
    Q = np.stack([P[:, lab[k]].sum(1) for k in keys], 1)
    edges = np.unique(np.concatenate([[0.0], beats, [dur]]))
    edges = edges[np.concatenate([[True], np.diff(edges) > 0.05])]
    B = np.stack([Q[min(len(Q) - 1, int(a / hop)):max(int(a / hop) + 1, int(np.ceil(b / hop)))].mean(0) for a, b in zip(edges[:-1], edges[1:])])
    # Vilket slag är ettan? Där byts ackorden oftast.
    ch = np.concatenate([[0], np.abs(np.diff(B, axis=0)).sum(1)])
    phase = max(range(4), key=lambda p: ch[p::4].mean())
    G = np.log(B + 1e-3)
    D, back = G[0].copy(), []
    for k in range(1, len(G)):
        cost = {0: 1.0, 2: 1.6}.get((k - phase) % 4, 2.6)  # byten mitt i takten kräver mer
        j = int(D.argmax())
        back.append(np.where(D >= D[j] - cost, np.arange(len(D)), j))
        D = np.maximum(D, D[j] - cost) + G[k]
    path = [int(D.argmax())]
    for b in reversed(back):
        path.append(int(b[path[-1]]))
    path.reverse()
    out, i = [], 0
    while i < len(path):
        j = i
        while j < len(path) and path[j] == path[i]:
            j += 1
        name = keys[path[i]]
        root = family(name)[0]
        fam = [k for k, n in enumerate(keys) if n != 'N' and family(n) == family(name)]
        sure, a, b = float(B[i:j, fam].sum(1).mean()), float(edges[i]), float(edges[j])
        agree = sum(max(0, min(b, c['t'] + c['d']) - max(a, c['t'])) for c in second if family(c['name']) == family(name)) / (b - a)
        if name != 'N' and (sure >= 0.5 or sure >= 0.2 and agree >= 0.6):
            r = NAMES.index(root)
            out.append({'t': round(float(edges[i]), 3), 'd': round(float(edges[j] - edges[i]), 3), 'name': name, 'pcs': sorted((r + q) % 12 for q in TONES[name[len(root):]]), 'sure': round(sure, 2)})
        i = j
    return out


def ask(url, params):
    """MusicBrainz tillåter en fråga i sekunden och svarar 503 när det är mycket att göra."""
    for wait in (0, 1.5, 3, 6):
        time.sleep(wait)
        r = requests.get(url, params=params, headers={'User-Agent': 'karaoke-key-lookup/1.0'}, timeout=20)
        if r.status_code not in (429, 502, 503):
            break
    r.raise_for_status()
    return r.json()


def key_db(artist, title, dur):
    """Tonarten enligt AcousticBrainz: {(grundton, 'dur'/'moll'): vikt}."""
    if not artist:  # titeln ensam kan vara vems låt som helst
        return Counter()
    q = lambda s: s.replace('\\', ' ').replace('"', ' ')
    r = ask('https://musicbrainz.org/ws/2/recording', params={'query': f'recording:"{q(title)}" AND artist:"{q(artist)}"', 'fmt': 'json', 'limit': 25})
    ids = [x['id'] for x in r.get('recordings', []) if x.get('score', 0) >= 90]
    votes = Counter()
    if not ids:
        return votes
    r = ask('https://acousticbrainz.org/api/v1/low-level', params={'recording_ids': ';'.join(ids)})
    flat = {'Db': 'C#', 'Eb': 'D#', 'Gb': 'F#', 'Ab': 'G#', 'Bb': 'A#', 'B': 'H'}
    for k, v in r.items():
        if k == 'mbid_mapping':
            continue
        for x in v.values():
            t = x['tonal']
            near = abs(x['metadata']['audio_properties']['length'] - dur) < 25  # en annan version kan gå i en annan tonart
            if t['key_strength'] > 0.5:
                votes[(NAMES.index(flat.get(t['key_key'], t['key_key'])), 'dur' if t['key_scale'] == 'major' else 'moll')] += t['key_strength'] * (1 if near else 0.4)
    return votes


def find_key(chroma, notes, chords, votes):
    """Tonarten som bäst förklarar ljudet, melodin och ackorden. AcousticBrainz får en röst, men bestämmer inte ensam."""
    mel, ch = np.zeros(12), np.zeros(12)
    for n in notes:
        mel[n['m'] % 12] += n['d']
    for c in chords:
        for q in c['pcs']:
            ch[q] += c['d'] / len(c['pcs'])
    unit = lambda v: v / v.sum() if v.sum() else v
    mel, ch, chroma = unit(mel), unit(ch), unit(np.asarray(chroma, float))
    hist = chroma + 0.7 * mel + 0.7 * ch
    prof = {'dur': np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]), 'moll': np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])}
    all_d, home = sum(c['d'] for c in chords) or 1, Counter()  # låten vilar oftast på grundtonens ackord: skiljer dur från parallellmoll
    for c in chords:
        home[family(c['name'])] += c['d'] / all_d
    total, best = max(1.0, sum(votes.values())), []
    for k in range(12):
        for mode, steps in (('dur', MAJOR), ('moll', MINOR)):
            pcs = sorted((k + q) % 12 for q in steps)
            fit = mel[pcs].sum() + ch[pcs].sum()  # andel av melodin och ackorden som ligger i skalan
            best.append((np.corrcoef(np.roll(prof[mode], k), hist)[0, 1] + 1.5 * fit + 0.3 * votes.get((k, mode), 0) / total + 0.2 * home.get((NAMES[k], mode == 'moll'), 0), k, mode, pcs))
    _, k, mode, pcs = max(best)
    return {'name': f'{NAMES[k]} {mode}', 'pcs': [int(q) for q in pcs]}
