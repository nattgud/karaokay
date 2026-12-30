"""Låtanalys: separerar sång och komp och tar fram melodi, takt, tonart och ackord.

Direkt på en fil:  python analyze.py låt.mp3 utmapp "Titel" "Artist"
"""
import json, os, subprocess, sys, time
from types import SimpleNamespace
import numpy as np
import imageio_ffmpeg
import harmony, melody
from melody import clean, measure

FF = imageio_ffmpeg.get_ffmpeg_exe()
SR = 44100
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H']
MAJOR = [0, 2, 4, 5, 7, 9, 11]
MINOR = [0, 2, 3, 5, 7, 8, 10]
_model = None


def ff(args, data=None):
    r = subprocess.run([FF, '-v', 'error', '-nostdin' if data is None else '-y', *args], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode:
        raise RuntimeError('Ljudfilen gick inte att läsa: ' + r.stderr.decode('utf8', 'replace')[-200:])
    return r.stdout


def decode(path):
    x = np.frombuffer(ff(['-i', path, '-vn', '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-']), np.float32)
    return x.reshape(-1, 2).T.copy()


def encode(x, path):  # Opus i Ogg: exakt längd och ingen extra tystnad i början, till skillnad från mp3
    ff(['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libopus', '-b:a', '160k', '-y', path], x.T.astype(np.float32).tobytes())


def pcm16k(x, path):
    raw = ff(['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], x.T.astype(np.float32).tobytes())
    with open(path, 'wb') as f:
        f.write(raw)


def separate(x, progress):
    global _model
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    if _model is None:
        _model = get_model('htdemucs')
        _model.eval()
    ref = x.mean(0)
    m, s = ref.mean(), ref.std() + 1e-8
    core, n = (_model.models[0] if hasattr(_model, 'models') else _model), [0, np.ceil((x.shape[1] / SR + 0.5) / (7.8 * 0.75))]

    def tick(*_):
        n[0] += 1
        progress('', min(1, n[0] / n[1]))
    hook = core.register_forward_hook(tick)
    with torch.no_grad():
        out = apply_model(_model, torch.from_numpy((x - m) / s)[None], device=dev, shifts=1, split=True, overlap=0.25)[0]
    hook.remove()
    stems = {n: (out[i].cpu().numpy() * s + m) for i, n in enumerate(_model.sources)}
    if dev == 'cuda':
        torch.cuda.empty_cache()
    return stems


def ear():
    """Laddar textmodellen direkt till grafikkortet. whisper.load_model packar annars upp den i datorns minne först, dubbelt så stor, och det tar över 3 GB."""
    import torch, whisper
    from unittest import mock
    from whisper.model import ModelDimensions, Whisper
    if not torch.cuda.is_available():
        return whisper.load_model('small')
    root = os.path.join(os.getenv('XDG_CACHE_HOME') or os.path.join(os.path.expanduser('~'), '.cache'), 'whisper')
    c = torch.load(whisper._download(whisper._MODELS['turbo'], root, False), map_location='cuda', weights_only=True)
    with torch.device('meta'), mock.patch.object(torch.Tensor, 'to_sparse', lambda s: s):  # bara formen, utan innehåll
        m = Whisper(ModelDimensions(**c['dims']))
    full = ('_ln.', 'ln_post.', 'decoder.ln.', 'embedding')  # räknas i full noggrannhet, precis som förut
    m.load_state_dict({k: v.to(torch.float32 if any(x in k for x in full) else v.dtype) for k, v in c['model_state_dict'].items()}, assign=True)
    n = m.dims.n_text_ctx
    m.decoder.register_buffer('mask', torch.full((n, n), -np.inf, device='cuda').triu_(1), persistent=False)
    m.set_alignment_heads(whisper._ALIGNMENT_HEADS['turbo'])
    return m.to('cuda')


def language(m, y):
    """Whisper gissar annars språk på de första 30 sekunderna, som ofta är intro. Här röstar de sex mest sjungna partierna."""
    import torch, whisper
    n = 30 * 16000
    parts = [y[i:i + n] for i in range(0, max(1, len(y) - n // 2), n // 2)]
    parts = sorted(parts, key=lambda p: -float(np.mean(np.abs(p) > 0.02)))[:6]
    mel = torch.stack([whisper.log_mel_spectrogram(whisper.pad_or_trim(p), m.dims.n_mels) for p in parts]).to(m.device)
    if m.device.type == 'cuda':
        mel = mel.half()
    _, probs = m.detect_language(mel)
    votes = {k: sum(p[k] for p in probs) / len(probs) for k in probs[0]}
    best = sorted(votes, key=votes.get, reverse=True)[:3]
    print('Språk:', ', '.join(f'{k} {votes[k]:.0%}' for k in best))
    return best[0]


class Bar:
    """Whisper visar hur långt den har kommit med en tqdm-mätare. Vi läser av den i stället för att visa den."""
    to = None

    def __init__(self, total=0, **_):
        self.total, self.n = total or 1, 0

    def update(self, n):
        self.n += n
        if Bar.to:
            Bar.to('', min(1, self.n / self.total))

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass


def listen(voc, progress=None):
    """Sångtexten med tid för varje ord, rad för rad. Körs lokalt med Whisper på den separerade sången."""
    import librosa, torch, whisper
    y = librosa.resample(voc.mean(0), orig_sr=SR, target_sr=16000).astype(np.float32)
    cuda = torch.cuda.is_available()
    Bar.to = progress
    sys.modules['whisper.transcribe'].tqdm = SimpleNamespace(tqdm=Bar)
    try:
        m = ear()
        res = m.transcribe(y, language=language(m, y), word_timestamps=True, condition_on_previous_text=False, fp16=cuda, verbose=None)
    finally:
        m = Bar.to = None
        if cuda:
            torch.cuda.empty_cache()
    rms = librosa.feature.rms(y=y, frame_length=1600, hop_length=800)[0]
    limit = max(0.003, np.percentile(rms, 95) * 0.06)
    lines, cur = [], []

    def flush():
        if cur:
            lines.append({'t': cur[0]['t'], 'd': round(cur[-1]['t'] + cur[-1]['d'] - cur[0]['t'], 2), 'words': list(cur)})
            cur.clear()
    for seg in res['segments']:
        if seg['no_speech_prob'] > 0.8 and seg['avg_logprob'] < -0.8 or seg['compression_ratio'] > 3:
            continue
        for w in seg.get('words', []):
            t, e, s = float(w['start']), float(w['end']), w['word'].strip()
            part = rms[int(t * 20):max(int(e * 20), int(t * 20) + 1)]
            if not s or not len(part) or part.max() < limit:  # påhittade ord i tystnad
                continue
            gap = t - (cur[-1]['t'] + cur[-1]['d']) if cur else 0
            if cur and (gap > 0.9 or sum(len(x['w']) + 1 for x in cur) + len(s) > 40):
                flush()
            cur.append({'t': round(t, 2), 'd': round(max(0.08, e - t), 2), 'w': s})
        flush()
    return lines, res.get('language')


def relisten(voc, holes, lang, model=None):
    """Lyssnar en gång till på partier där det sjungs men inget hördes första gången. Bara ord som hörs tydligt tas med: [[t, d, ord]]"""
    import librosa, torch, whisper
    if not holes:
        return []
    y = librosa.resample(voc.mean(0), orig_sr=SR, target_sr=16000).astype(np.float32)
    cuda, out = torch.cuda.is_available(), []
    m = model or ear()
    try:
        for a, b in holes:
            a, b = max(0, a - 0.6), min(len(y) / 16000, b + 0.6)
            x = y[int(a * 16000):int(b * 16000)]
            top = np.abs(x).max() if len(x) else 0
            if top < 0.01:
                continue
            res = m.transcribe(x * min(0.8 / top, 6), language=lang, word_timestamps=True, condition_on_previous_text=False, fp16=cuda, verbose=None, temperature=0.0)
            for seg in res['segments']:
                ws = [w for w in seg.get('words', []) if w['word'].strip()]
                if len(ws) < 2 or seg['no_speech_prob'] > 0.5 or seg['avg_logprob'] < -0.9 or seg['compression_ratio'] > 2.4 or np.mean([w['probability'] for w in ws]) < 0.6:
                    continue
                out += [[round(a + float(w['start']), 2), round(max(0.08, float(w['end'] - w['start'])), 2), w['word'].strip()] for w in ws]
    finally:
        if model is None:
            m = None
            if cuda:
                torch.cuda.empty_cache()
    return out


def to_notes(midi, tuning, hop=0.01):
    """Delar upp melodin i toner: jämnar ut vibrato, avrundar till halvtoner och tar bort skräp."""
    n, m = len(midi), midi - tuning
    sm = np.full(n, np.nan)
    for i in range(n):
        if not np.isnan(m[i]):
            w = m[max(0, i - 8):i + 9]
            sm[i] = np.nanmedian(w)
    notes, i = [], 0
    while i < n:
        if np.isnan(sm[i]):
            i += 1
            continue
        cur, j, last = round(sm[i]), i, i
        while j < n:
            if np.isnan(sm[j]):
                if j - last > 6:
                    break
            elif abs(sm[j] - cur) > 0.65:  # tonen byts först när den verkligen lämnats
                break
            else:
                last = j
            j += 1
        notes.append([i, last + 1, cur])
        i = max(j, i + 1)
    out = []
    for a, b, p in notes:
        if out and out[-1][2] == p and a - out[-1][1] <= 5:
            out[-1][1] = b
        elif b - a >= 8:
            out.append([a, b, p])
        elif out and a - out[-1][1] <= 2:  # korta glidningar hör till tonen före
            out[-1][1] = b
    return [{'t': round(a * hop, 3), 'd': round((b - a) * hop, 3), 'm': int(p)} for a, b, p in out if b - a >= 9]


def beats_and_chords(harm, mix, notes):
    """Takten, en första gissning på ackorden (mallar), och hur starka de tolv tonerna är."""
    import librosa
    y = librosa.resample(harm.mean(0), orig_sr=SR, target_sr=22050)
    full = librosa.resample(mix.mean(0), orig_sr=SR, target_sr=22050)
    dur = len(y) / 22050
    tuning = float(librosa.estimate_tuning(y=y, sr=22050, bins_per_octave=12))
    tempo, beats = librosa.beat.beat_track(y=full, sr=22050, units='time', trim=False)
    bpm = float(np.atleast_1d(tempo)[0])
    if len(beats) < 4:
        bpm = bpm or 100.0
        beats = np.arange(0, dur, 60 / bpm)
    paced = False
    try:  # följ med när tempot ändras
        import pace
        new = pace.beats(full, beats)
        paced = True
        if new is not None:
            beats, bpm = new, pace.speed(new)
            print(f'Tempot ändras under låten: {pace.change(new):.0%}')
    except Exception as e:  # utan modellen gäller den vanliga takten
        print('Taktmodellen gick inte att köra:', e)
    chroma = librosa.feature.chroma_cqt(y=y, sr=22050, tuning=tuning, hop_length=512)
    edges = np.unique(np.concatenate([[0.0], beats, [dur]]))
    edges = edges[np.concatenate([[True], np.diff(edges) > 0.05])]
    fr = librosa.time_to_frames(edges, sr=22050, hop_length=512)
    C = np.stack([np.median(chroma[:, a:max(b, a + 1)], axis=1) if a < chroma.shape[1] else np.zeros(12) for a, b in zip(fr[:-1], fr[1:])], 1)
    C = C / (np.linalg.norm(C, axis=0) + 1e-6)

    # Tonart: ackordens och melodins toner jämförs med Krumhansls profiler
    hist = chroma.mean(1) / (chroma.mean(1).sum() + 1e-9)
    mh = np.zeros(12)
    for x in notes:
        mh[x['m'] % 12] += x['d']
    if mh.sum() > 0:
        hist = hist + 0.7 * mh / mh.sum()
    maj = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    mnr = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    best = max(((np.corrcoef(np.roll(p, k), hist)[0, 1], k, mode) for k in range(12) for p, mode in ((maj, 'dur'), (mnr, 'moll'))))
    _, root, mode = best
    scale = sorted((root + s) % 12 for s in (MAJOR if mode == 'dur' else MINOR))

    # Ackord per taktslag: mallar + Viterbi, så att ackorden inte fladdrar
    kinds = [('', [0, 4, 7], 0.0), ('m', [0, 3, 7], 0.0), ('7', [0, 4, 7, 10], -0.03), ('m7', [0, 3, 7, 10], -0.03), ('maj7', [0, 4, 7, 11], -0.04)]
    lab, T, bias = [], [], []
    for r in range(12):
        for name, iv, b in kinds:
            v = np.zeros(12)
            for q in iv:
                v[(r + q) % 12] = 1
            pcs = sorted((r + q) % 12 for q in iv)
            lab.append((NAMES[r] + name, pcs))
            T.append(v / np.linalg.norm(v))
            bias.append(b + (0.04 if set(pcs) <= set(scale) else 0))
    S = (np.array(T) @ C + np.array(bias)[:, None]) * 8
    stay = 1.0
    D, back = S[:, 0].copy(), []
    for k in range(1, S.shape[1]):
        j = int(D.argmax())
        sw = D[j] - stay
        back.append(np.where(D >= sw, np.arange(len(D)), j))
        D = np.maximum(D, sw) + S[:, k]
    path = [int(D.argmax())]
    for b in reversed(back):
        path.append(int(b[path[-1]]))
    path.reverse()
    chords = []
    for k, p in enumerate(path):
        a, b = float(edges[k]), float(edges[k + 1])
        if chords and chords[-1]['name'] == lab[p][0]:
            chords[-1]['d'] = round(b - chords[-1]['t'], 3)
        else:
            chords.append({'t': round(a, 3), 'd': round(b - a, 3), 'name': lab[p][0], 'pcs': lab[p][1]})
    return bpm, [round(float(b), 3) for b in beats], {'name': f'{NAMES[root]} {mode}', 'pcs': [int(s) for s in scale]}, chords, chroma.mean(1), tuning, full, paced


def contour(midi):
    return {'hop': 0.02, 'midi': [None if np.isnan(v) else round(float(v), 2) for v in midi[::2]]}


def analyze(src, out, meta, progress=lambda step, pct: None):
    global _model
    import librosa
    os.makedirs(out, exist_ok=True)
    progress('Läser låten', 10)
    x = decode(src)
    dur = x.shape[1] / SR
    if dur < 15:
        raise RuntimeError('Låten är för kort')
    if dur > 600:
        raise RuntimeError('Låten är längre än 10 minuter')
    progress('Separerar sång och komp', 20)
    st = separate(x, progress)
    _model = None  # det som är klart släpps direkt, så att minnet räcker till annat
    voc = st['vocals']
    back = sum(v for k, v in st.items() if k != 'vocals')
    peak = max(np.abs(back).max(), np.abs(back + voc).max(), 1e-6)
    gain = min(0.95 / peak, 4)
    voc, back, harm = voc * gain, back * gain, (st['other'] + st['bass']) * gain
    del st
    progress('Följer melodin', 55)
    midi, sure, fine = measure(voc, SR)
    melody._nets.clear()
    progress('Hittar takt, tonart och ackord', 75)
    y = librosa.resample(harm.mean(0), orig_sr=SR, target_sr=22050)
    tuning = float(librosa.estimate_tuning(y=y, sr=22050, bins_per_octave=12))
    notes = to_notes(midi, tuning)
    if sum(n['d'] for n in notes) < 5:
        raise RuntimeError('Hittade ingen sång i låten. Välj en version med sång, inte en karaokeversion.')
    bpm, beats, key, chords, chroma, tune, full, paced = beats_and_chords(harm, x, notes)
    del harm, x, y
    progress('Lyssnar på ackorden', 80)
    try:
        chords = harmony.chords(full, np.array(beats), dur, tune, chords)
        votes = {}
        try:
            votes = harmony.key_db(meta.get('artist', ''), meta['title'], dur)
        except Exception as e:  # tjänsten är nere: då avgör ljudet
            print('AcousticBrainz svarade inte:', e)
        key = harmony.find_key(chroma, notes, chords, votes)
        print('Tonart:', key['name'], '- ackord i', f"{sum(c['d'] for c in chords) / dur:.0%} av låten")
    except Exception as e:  # utan modellen gäller den första gissningen
        print('Ackordmodellen gick inte att köra:', e)
    progress('Lyssnar på sångtexten', 84)
    try:
        text, lang = listen(voc, progress)
    except Exception as e:  # spelet fungerar utan text
        print('Kunde inte höra sångtexten:', e)
        text, lang = [], None
    heard, source = [[w['t'], w['d'], w['w']] for x in text for w in x['words']], 'whisper'
    progress('Hämtar sångtexten', 88)
    try:
        import lyrics
        sung = [(n['t'], n['d']) for n in notes if not n.get('u')]
        found, score = lyrics.find(meta.get('artist', ''), meta['title'], dur, heard, sung)
        print(f'LRCLIB: träffsäkerhet {score:.0%}', 'används' if found else 'används inte')
        if found:
            text, source = found, 'lrclib'
            try:  # där det sjungs men texten är tom lyssnar vi en gång till
                more = relisten(voc, lyrics.holes(text, sung), lang)
                text = lyrics.fill(text, sorted(more))
            except Exception as e:
                print('Kunde inte lyssna en gång till:', e)
    except Exception as e:  # nätet eller tjänsten nere: då gäller det vi hörde
        print('LRCLIB svarade inte:', e)
    alone, ear = False, contour(midi)
    try:  # följ huvudsångaren, inte kören. Utan grafikkort tar det för lång tid
        import torch
        if torch.cuda.is_available():
            progress('Skiljer sångaren från kören', 89)
            import lead
            found, line = lead.melody(voc + back, voc, SR, (midi, sure, fine), tuning, set(key['pcs']), heard, text, lambda p: progress('', p * 0.9))
            if sum(n['d'] for n in found) > 0.5 * sum(n['d'] for n in notes):
                notes, midi, alone = found, line, True
    except Exception as e:
        print('Sångaren gick inte att skilja från kören:', e)
    if not alone:
        notes = clean(notes, midi, sure, fine, tuning, set(key['pcs']), heard, [(x['t'], x['d']) for x in text])
    print(f"Melodi: {len(notes)} toner, varav {sum('u' in n for n in notes)} osäkra")
    progress('Sparar', 90)
    encode(back, os.path.join(out, 'backing.ogg'))
    encode(voc, os.path.join(out, 'vocals.ogg'))
    pcm16k(back, os.path.join(out, 'ref_b.pcm'))
    pcm16k(voc, os.path.join(out, 'ref_v.pcm'))
    song = {**meta, 'v': int(time.time()), 'lyrics': text, 'textSource': source, 'heard': heard, 'lang': lang, 'duration': round(dur, 3), 'bpm': round(bpm, 1), 'tuning': round(tuning, 3), 'key': key, 'beats': beats, 'chords': chords, 'notes': notes,
            'contour': contour(midi), **({'lead': 1, 'ear': ear} if alone else {}), **({'pace': 1} if paced else {}),  # ear: för att hitta growl
            'files': {'backing': 'backing.ogg', 'vocals': 'vocals.ogg'}}
    with open(os.path.join(out, 'song.json'), 'w', encoding='utf8') as f:
        json.dump(song, f, ensure_ascii=False)
    return song


if __name__ == '__main__':
    s = analyze(sys.argv[1], sys.argv[2], {'id': os.path.basename(sys.argv[2]), 'title': (sys.argv[3:4] or ['Låt'])[0], 'artist': (sys.argv[4:5] or [''])[0]}, lambda a, b: print(b, a))
    print(s['key'], s['bpm'], len(s['notes']), 'toner', [c['name'] for c in s['chords']][:24])
