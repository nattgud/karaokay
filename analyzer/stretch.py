"""Flyttar tonhöjden utan att farten ändras.

Ljudet görs längre med samma tonhöjd och spelas sedan fortare. Varje ton i ljudet får behålla sin egen svängning
(fasen låses runt varje topp i spektrumet), så att styrkan inte fladdrar. Trummorna ska vara borttagna innan.
"""
import math
from fractions import Fraction
import numpy as np
from scipy import fft
from scipy.signal import fftconvolve, firwin, resample_poly

SR, OVER, BATCH = 44100, 8, 256
SPLIT = 1200  # Hz: under den långa fönster som skiljer bastonerna åt, över den korta som följer med snabbt
LIFT = 70  # så fina drag i spektrumet räknas som röstens klang, i sampel


def envelope(mag, n):
    """Röstens klang: spektrumets mjuka form, utan de enskilda övertonerna"""
    c = fft.irfft(np.log(mag + 1e-6), n, axis=-1, workers=2)
    w = np.zeros(n, np.float32)
    w[:LIFT] = 0.5 + 0.5 * np.cos(np.pi * np.arange(LIFT) / LIFT)
    w[-LIFT + 1:] = w[1:LIFT][::-1]
    return fft.rfft(c * w, axis=-1, workers=2).real


def longer(x, r, n, voice=False):
    """x (kanaler, sampel) blir r gånger så långt. n: fönstrets längd. voice: klangen ska ligga kvar när ljudet sedan spelas r gånger så fort"""
    hop, size, ks = n // OVER, math.ceil(x.shape[1] * r), n // 2 + 1
    w, bins, ch = np.hanning(n + 1)[:-1].astype(np.float32), np.arange(ks), x.shape[0]
    x = np.pad(x, ((0, 0), (n, 2 * n))).astype(np.float32)
    steps = size // hop + OVER + 1
    out, last = np.zeros((ch, steps * hop + 2 * n), np.float32), None
    for first in range(0, steps, BATCH):
        at = [min(round(m * hop / r) + n // 2, x.shape[1] - n) for m in range(first, min(steps, first + BATCH))]
        now, was = (fft.rfft(np.stack([x[:, a - d:a - d + n] for a in at]) * w, axis=2, workers=2) for d in (0, hop))
        size_of = np.abs(now)
        loud, best = size_of.sum(1), size_of.argmax(1)
        put = np.empty_like(now)
        for i in range(len(at)):
            m, f, p, b = loud[i], now[i], was[i], best[i]
            k = m[2:-2]
            top = np.flatnonzero((k > m[1:-3]) & (k >= m[3:-1]) & (k > m[:-4]) & (k >= m[4:])) + 2
            if last is None or not len(top):
                put[i] = f
            else:  # varje topp fortsätter där den var, och allt runt den vrids lika mycket. Lika i båda kanalerna.
                c = b[top]
                go = f[c, top] * np.conj(p[c, top]) * last[c, top] * np.conj(f[c, top])
                size1 = np.abs(go)
                turn = np.where(size1 > 1e-20, go / np.maximum(size1, 1e-20), 1)
                put[i] = f * turn[np.searchsorted((top[1:] + top[:-1]) / 2, bins)]
            last = put[i]
        if voice:
            e = envelope(size_of, n)
            to = np.minimum(bins * r, ks - 1)
            lo = to.astype(int)
            hi, u = np.minimum(lo + 1, ks - 1), (to - lo).astype(np.float32)
            y = fft.irfft(put * np.exp(np.clip(e[..., lo] * (1 - u) + e[..., hi] * u - e, -3, 3)), n, axis=2, workers=2)
        else:
            y = fft.irfft(put, n, axis=2, workers=2)
        y = y.astype(np.float32) * w
        for i in range(len(at)):
            a = (first + i) * hop + n // 2
            out[:, a:a + n] += y[i]
    return out[:, n:n + size] / (0.375 * OVER)  # fönstren i kvadrat blir tillsammans 3/8 per överlapp


def shift(x, semis, voice=False):
    """x: (kanaler, sampel) i 44,1 kHz. voice: en röst, som ska behålla sin klang"""
    r, n = 2 ** (semis / 12), x.shape[1]
    if voice:
        y = longer(x, r, 2048, True)
    else:
        low = fftconvolve(x, firwin(1025, SPLIT, fs=SR).astype(np.float32)[None], mode='same', axes=1).astype(np.float32)
        y = longer(low, r, 4096)
        y += longer(x - low, r, 2048)
    f = Fraction(1 / r).limit_denominator(1000)
    y = resample_poly(y, f.numerator, f.denominator, axis=1).astype(np.float32)
    return np.pad(y, ((0, 0), (0, max(0, n - y.shape[1]))))[:, :n]  # exakt lika lång som originalet
