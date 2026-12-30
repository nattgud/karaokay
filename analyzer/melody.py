"""Mäter sångens tonhöjd och gör den till toner som går att sjunga: två metoder jämförs, småbitar slås ihop och osäkra toner märks (u)."""
import hashlib, os, tempfile, zipfile
import numpy as np

HOP = 0.01
RATE = 16000
LOW, HIGH = 65, 1000  # Hz
# RMVPE (Apache 2.0) är tränad på sång och missar minst. SwiftF0 (MIT) är liten och luras sällan av musik som läckt in. Bara det båda hör räknas som säkert.
MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models', 'rmvpe.onnx')
BASE, SHA = 'https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe-onnx.zip', 'bb00595b185fe7cf557a349356f6583e84aed18eb85edb69be1dfa513250f30f'
_nets = {}


def ensure_model():
    """Hämtar RMVPE första gången (334 MB)"""
    if os.path.exists(MODEL):
        return
    import requests
    os.makedirs(os.path.dirname(MODEL), exist_ok=True)
    print('Hämtar tonmodellen (334 MB) ...')
    with tempfile.TemporaryFile() as z:
        with requests.get(BASE, stream=True, timeout=60) as r:
            r.raise_for_status()
            for c in r.iter_content(1 << 20):
                z.write(c)
        h = hashlib.sha256()
        try:
            with zipfile.ZipFile(z) as f, f.open('rmvpe.onnx') as src, open(MODEL + '.part', 'wb') as out:
                while c := src.read(1 << 20):
                    h.update(c)
                    out.write(c)
            if h.hexdigest() != SHA:
                raise RuntimeError('Tonmodellen är inte den väntade')
            os.replace(MODEL + '.part', MODEL)
        finally:
            if os.path.exists(MODEL + '.part'):
                os.remove(MODEL + '.part')


def to_midi(f):
    return 69 + 12 * np.log2(np.maximum(f, 1) / 440)


def lean(ort):
    """Lämnar tillbaka minnet efter varje bit i stället för att spara det till nästa"""
    o = ort.SessionOptions()
    o.enable_cpu_mem_arena = o.enable_mem_pattern = False
    return o


def rmvpe(y, n):
    """Tonhöjd (MIDI, nan = ingen ton) var 10:e ms. Räknas i bitar på 30 s med 1 s överlapp, så att minnet räcker."""
    import onnxruntime as ort
    if 'rmvpe' not in _nets:
        ensure_model()
        _nets['rmvpe'] = ort.InferenceSession(MODEL, lean(ort), providers=['CPUExecutionProvider'])
    out, size, pad = np.full(n, np.nan), 3000, 100
    for a in range(0, n, size):
        lo, hi = max(0, a - pad), min(n, a + size + pad)
        x = y[lo * 160:hi * 160]
        if len(x) < 1600:
            x = np.pad(x, (0, 1600 - len(x)))
        f, quiet = _nets['rmvpe'].run(None, {'waveform': x[None].astype(np.float32), 'threshold': np.array(0.03, np.float32)})
        f = np.where(np.asarray(quiet[0]) | (f[0] < LOW) | (f[0] > HIGH), np.nan, to_midi(np.asarray(f[0], float)))
        part = f[a - lo:a - lo + min(size, n - a)]
        out[a:a + len(part)] = part
    return out


def swift(y, n):
    """Tonhöjd och hur säker den är (0-1) var 10:e ms"""
    from swift_f0 import SwiftF0
    if 'swift' not in _nets:
        _nets['swift'] = SwiftF0()
    q = _nets['swift'].detect(y, RATE, fmin=LOW, fmax=HIGH)
    t, m = np.arange(n) * HOP, to_midi(q.pitch_hz)
    k = np.round(t / 0.016).astype(int).clip(0, len(m) - 1)
    x = np.interp(t, q.timestamps, m)
    return np.where(np.abs(x - m[k]) < 1, x, m[k]), q.confidence[k]


def measure(voc, sr):
    """Tonhöjd var 10:e ms (MIDI, nan = tyst), och hur säker den är: 0-1. voc: den separerade sången."""
    import librosa
    y = voc.mean(0) if sr == RATE else librosa.resample(voc.mean(0), orig_sr=sr, target_sr=RATE)
    n = 1 + len(y) // 160
    rms = librosa.feature.rms(y=y, frame_length=640, hop_length=160)[0][:n]
    b, conf = swift(y, n)
    try:
        a = rmvpe(y, n)
    except Exception as e:  # SwiftF0 klarar sig själv, men missar lite fler toner
        print('RMVPE gick inte att köra:', e)
        a = np.where(conf >= 0.5, b, np.nan)
    d = np.abs((a - b + 6) % 12 - 6)  # oktaven får skilja: poängen bryr sig inte om den
    same = (d < 0.7) & (conf > 0.3)
    # En ton som bara RMVPE hör behålls om båda är överens alldeles intill. Annars är det oftast ett instrument.
    near = np.convolve(same.astype(float), np.ones(25), 'same') > 5
    midi = np.where(near & (rms > max(0.004, np.percentile(rms, 95) * 0.08)), a, np.nan)
    ref = np.median(rms[~np.isnan(midi)]) if (~np.isnan(midi)).any() else 1
    sure = np.where(np.isnan(midi), 0, same * np.clip(conf / 0.5, 0, 1) * np.clip(rms / (ref * 0.3), 0, 1))
    fine = librosa.feature.rms(y=y, frame_length=320, hop_length=160)[0][:n]  # kortare fönster: visar när en ny stavelse börjar
    return midi, sure, fine


def split(notes, rms, starts):
    """Samma ton flera gånger i rad ser ut som en enda. Dela den där styrkan dyker och kommer igen, särskilt där ett nytt ord börjar."""
    out = []
    for n in notes:
        a, b = int(round(n['t'] / HOP)), int(round((n['t'] + n['d']) / HOP))
        cuts, last = [a], a
        for i in range(a + 12, b - 11):
            w = rms[max(a, i - 6):i + 7]
            if i - last < 12 or rms[i] > w.min():
                continue
            side = min(rms[max(last, i - 20):i].max(), rms[i + 1:min(b, i + 21)].max())
            word = len(starts) > 0 and np.abs(starts - i * HOP).min() < 0.1
            if rms[i] < side * (0.6 if word else 0.35):
                cuts.append(i)
                last = i
        for x, y in zip(cuts, cuts[1:] + [b]):
            out.append({**n, 't': x * HOP, 'd': (y - x) * HOP, **({'cut': 1} if x > a else {})})
    return out


def clean(notes, midi, sure, rms, tuning, scale, words, lines):
    """notes: [{t, d, m}] från to_notes. words: [(t, d)] som hörs i sången. lines: [(t, d)] textrader."""
    starts = np.array(sorted(w[0] for w in words)) if words else np.array([])
    N = split(notes, rms, starts)
    end = lambda n: n['t'] + n['d']
    syllable = lambda t: len(starts) > 0 and np.abs(starts - t).min() < 0.08

    def pitch(n):
        x = midi[int(round(n['t'] / HOP)):int(round(end(n) / HOP))]
        x = x[~np.isnan(x)]
        return float(np.median(x)) - tuning if len(x) else float(n['m'])

    # 1. Oktavhopp: en ton långt från grannarna som passar en oktav bort hör hemma där
    for i, n in enumerate(N):
        near = [x for x in N[max(0, i - 6):i + 7] if x is not n and abs(x['t'] - n['t']) < 6]
        if len(near) < 3:
            continue
        mid = np.median(np.repeat([x['m'] for x in near], [max(1, int(x['d'] * 20)) for x in near]))
        for o in (12, -12):
            if abs(n['m'] - mid) >= 9 and abs(n['m'] + o - mid) <= 4:
                n['m'] += o
                break
    # 2. Småbitar är oftast glidningar in i eller ut ur en ton: låt dem höra till närmaste ton intill, om inte ett nytt ord börjar
    changed = True
    while changed:
        changed = False
        for i, n in enumerate(N):
            if n['d'] >= 0.15:
                continue
            opts = []
            if i and n['t'] - end(N[i - 1]) <= 0.05 and not syllable(n['t']):
                opts.append((abs(N[i - 1]['m'] - n['m']), -N[i - 1]['d'], i - 1))
            if i + 1 < len(N) and N[i + 1]['t'] - end(n) <= 0.05 and not syllable(N[i + 1]['t']):
                opts.append((abs(N[i + 1]['m'] - n['m']), -N[i + 1]['d'], i + 1))
            opts = [o for o in opts if o[0] <= 3]
            if not opts:
                continue
            j = min(opts)[2]
            a, b = min(n['t'], N[j]['t']), max(end(n), end(N[j]))
            N[j].update(t=a, d=b - a, m=N[j]['m'] if N[j]['d'] >= n['d'] else n['m'])
            N.pop(i)
            changed = True
            break
    # 3. Samma ton två gånger i rad utan paus eller nytt ord är en ton
    out = []
    for n in N:
        if out and out[-1]['m'] == n['m'] and n['t'] - end(out[-1]) <= 0.05 and 'cut' not in n and not syllable(n['t']):
            out[-1]['d'] = end(n) - out[-1]['t']
        else:
            out.append(n)
    for n in out:
        n.pop('cut', None)
        # 4. Mitt emellan två halvtoner: välj den som finns i låtens skala
        p = pitch(n)
        p += 12 * round((n['m'] - p) / 12)
        lo, hi = int(np.floor(p)), int(np.floor(p)) + 1
        if abs(p - n['m']) < 1 and 0.32 < p - lo < 0.68 and n['m'] in (lo, hi) and (lo % 12 in scale) != (hi % 12 in scale):
            n['m'] = lo if lo % 12 in scale else hi
        # 5. Osäkra toner syns svagt i spelet och räknas inte
        a, b = int(round(n['t'] / HOP)), int(round(end(n) / HOP))
        s = float(sure[a:max(b, a + 1)].mean())
        outside = len(lines) > 3 and not any(t - 0.6 <= n['t'] + n['d'] / 2 <= t + d + 1.0 for t, d in lines)
        if s < (0.75 if outside else 0.45) or n['d'] < 0.1:
            n['u'] = 1
        n.update(t=round(n['t'], 3), d=round(n['d'], 3), m=int(n['m']))
    return out
