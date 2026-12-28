"""Taktslag som följer med när tempot ändras under låten.

Den vanliga metoden utgår från ett jämnt tempo och tappar takten vid tvära byten. En modell (Beat This, Foscarin m.fl. 2024, MIT:
https://github.com/CPJKU/beat_this) tar över i de låtar där tempot verkligen ändras. I låtar med jämn takt är den vanliga lika bra, så där gäller den.
"""
import os
import numpy as np

SR = 22050
MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models', 'beat-this.ckpt')
URL, SHA = 'https://cloud.cp.jku.at/public.php/dav/files/7ik4RrBKTS273gp/final0.ckpt', '8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331'
CHANGE, SAME = 0.08, 0.75  # så mycket ska tempot ändras, och så olika ska de två metoderna höra


def octaves(b):
    """Tempot slag för slag i oktaver från låtens vanligaste, och om slaget räknats i halv eller dubbel takt"""
    t = -np.log2(np.diff(b))
    t = t - np.median(t)
    k = np.round(t)
    return t - k, k


def change(b):
    """Hur mycket tempot ändras, som andel"""
    t, _ = octaves(b)
    s = [np.median(t[max(0, i - 8):i + 9]) for i in range(len(t))]
    return float(2 ** (np.percentile(s, 95) - np.percentile(s, 5)) - 1)


def alike(a, b):
    """0-1: hur väl två följder av slag stämmer överens. Halva och dubbla takten räknas som samma."""
    def share(x, y):
        i = np.clip(np.searchsorted(y, x), 1, len(y) - 1)
        return float(np.mean(np.minimum(np.abs(x - y[i - 1]), np.abs(x - y[i])) <= 0.07))

    def f(x, y):
        p, q = share(x, y), share(y, x)
        return 2 * p * q / max(1e-9, p + q)
    twice = np.sort(np.concatenate([a, (a[1:] + a[:-1]) / 2]))
    return max(f(a, b), f(twice, b), f(a[::2], b), f(a[1::2], b))


def whole(b, dur):
    """Fyller i överhoppade slag och fortsätter takten till låtens början och slut"""
    _, k = octaves(b)
    out = [b[0]]
    for i, z in enumerate(b[1:]):
        n = 2 ** int(min(3, max(0, -k[i])))
        out += [b[i] + (z - b[i]) * j / n for j in range(1, n + 1)]
    a, z = np.median(np.diff(out[:9])), np.median(np.diff(out[-9:]))
    head = np.arange(out[0] - a, 0, -a)[::-1]
    return np.concatenate([head, out, np.arange(out[-1] + z, dur, z)])


def choose(plain, found, dur):
    """De vanliga slagen, eller modellens när tempot verkligen ändras"""
    plain, found = np.asarray(plain, float), np.unique(np.asarray(found, float))
    if len(found) < 16 or len(plain) < 16 or change(found) <= CHANGE or alike(plain, found) >= SAME:
        return None
    return whole(found, dur)


def beats(y, plain):
    """y: låten i mono på 22 kHz. Ger nya slag, eller None när de vanliga gäller."""
    import torch
    from beat_this.inference import Audio2Beats
    from lead import fetch
    fetch(URL, SHA, MODEL, 'modellen som hör takten (78 MB)')
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    net = Audio2Beats(checkpoint_path=MODEL, device=dev, dbn=False)
    try:
        found, _ = net(np.asarray(y, np.float32), SR)
    finally:
        del net
        if dev == 'cuda':
            torch.cuda.empty_cache()
    return choose(plain, found, len(y) / SR)


def again(vocals, backing, plain):
    """För låtar som redan finns: { beats, bpm } eller tomt"""
    import librosa
    from analyze import SR as HI, decode
    a, b = decode(vocals), decode(backing)
    n = min(a.shape[1], b.shape[1])
    got = beats(librosa.resample((a[:, :n] + b[:, :n]).mean(0), orig_sr=HI, target_sr=SR), plain)
    return {} if got is None else {'beats': [round(float(x), 3) for x in got], 'bpm': round(speed(got), 1)}


def speed(b):
    return float(60 / np.median(np.diff(b)))
