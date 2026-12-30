"""Är ljudet samma inspelning som på skivan? Jämförs med smakproven hos Deezer (gratis, ingen nyckel; bara artist och titel skickas).

Samma inspelning har starka toner på exakt samma ställen. En livespelning av samma låt har det aldrig, hur lik den än låter.
"""
import re, subprocess
import imageio_ffmpeg
import numpy as np
import requests
from scipy.ndimage import maximum_filter

from spotify import core, fold

FF = imageio_ffmpeg.get_ffmpeg_exe()
RATE, SIZE, HOP = 11025, 1024, 256
LIVE = re.compile(r'\b(live|unplugged|konsert|concert|in concert|en vivo|ao vivo|mtv|bbc|sessions?)\b')
OTHER = re.compile(r'\b(karaoke|tribute|cover|remix|instrumental|acoustic|akustisk|demo|sped up|slowed|orchestral?|piano|nightcore|mashup|rework)\b')


def sound(src):
    """src är en fil eller innehållet i en"""
    p = subprocess.run([FF, '-v', 'error', '-i', 'pipe:0' if isinstance(src, bytes) else src, '-vn', '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, timeout=120, **({'input': src} if isinstance(src, bytes) else {'stdin': subprocess.DEVNULL}))
    return np.frombuffer(p.stdout[:len(p.stdout) // 4 * 4], np.float32)


def prints(x):
    """Par av starka toner: (vilka två och avståndet mellan dem, när)"""
    n, win = (len(x) - SIZE) // HOP, np.hanning(SIZE).astype(np.float32)
    if n < 100:
        return np.zeros(0, np.int64), np.zeros(0, np.int64)
    s = np.empty((n, SIZE // 2), np.float32)
    for i in range(0, n, 4096):
        k = np.arange(i, min(n, i + 4096))
        s[k] = np.abs(np.fft.rfft(x[k[:, None] * HOP + np.arange(SIZE)] * win, axis=1))[:, :SIZE // 2]
    s = np.log1p(s * 50)
    top = (s == maximum_filter(s, size=(15, 21))) & (s > s.mean(1, keepdims=True) + 0.7)
    top[:, :8] = False
    t, f = np.argwhere(top).astype(np.int64).T
    keys, at = [], []
    for j in range(1, 7):
        d = t[j:] - t[:-j]
        ok = (d > 0) & (d < 64)
        keys.append((f[:-j][ok] << 16) | (f[j:][ok] << 6) | d[ok])
        at.append(t[:-j][ok])
    keys, at = np.concatenate(keys), np.concatenate(at)
    o = np.argsort(keys, kind='stable')
    return keys[o], at[o]


def hits(song, clip):
    """Så många par som stämmer på det bästa stället, och på det näst bästa"""
    a, b = np.searchsorted(song[0], clip[0], 'left'), np.searchsorted(song[0], clip[0], 'right')
    d = [song[1][i:j] - t for i, j, t in zip(a, b, clip[1]) if j > i]
    if not d:
        return 0, 0
    d = np.concatenate(d)
    h = np.bincount(d - d.min())
    h = h + np.append(h[1:], 0)
    k = int(h.argmax())
    best = int(h[k])
    h[max(0, k - 8):k + 9] = 0
    return best, int(h.max())


def same(best, second):
    return best >= 100 or best >= 20 and best >= 3 * second  # slingor som upprepas stämmer på flera ställen


def found(song, clip):
    return same(*hits(song, clip))


def records(artist, title, duration=0, lengths=None):
    """Låten på skiva: (studio, live), de med mest lik längd först"""
    who, name = re.sub(r'^the ', '', fold(artist.split(',')[0])), fold(re.sub(r'[(\[][^)\]]*[)\]]', ' ', core(title))) or fold(title)
    r = requests.get('https://api.deezer.com/search', params={'q': f'{artist.split(",")[0]} {name}', 'limit': 40}, timeout=12)
    r.raise_for_status()
    studio, live = [], []
    for x in r.json().get('data', []):
        a, t = re.sub(r'^the ', '', fold(x['artist']['name'])), x['title']
        bare = fold(re.sub(r'[(\[][^)\]]*[)\]]', ' ', core(t))) or fold(t)
        if not x.get('preview') or bare != name or not (f' {who} ' in f' {a} ' or f' {a} ' in f' {who} '):
            continue
        more = f" {fold(t)} ".replace(f' {bare} ', ' ', 1)
        album = fold((x.get('album') or {}).get('title', ''))
        if OTHER.search(more) or OTHER.search(album) and not OTHER.search(name):
            continue
        old = LIVE.search(more) or LIVE.search(album) and not LIVE.search(name)
        (live if old else studio).append(x)

    def few(l, n):  # en av varje längd, så att olika inspelningar får vara med
        out, have = [], []
        for x in sorted(l, key=lambda x: abs(x['duration'] - duration) if duration else 0):
            if have.count(x['duration']) < 2:
                have.append(x['duration'])
                out.append(x['preview'])
        return out[:n]
    if lengths is not None:
        lengths += [x['duration'] for x in studio]
    return few(studio, 6), few(live, 4)


def surety(kind, best, second):
    """Hur säkert det är att det är låten på skiva, 0-100"""
    if kind == 'studio':
        n = 60 + 39 * min(1, np.log(max(best, 20) / 20) / np.log(15))
        return round(max(60, n - (15 if best < 1.5 * second else 0)))
    return 0 if kind == 'live' else min(45, best) if kind == 'annan' else None


class Disc:
    """Låten som den är på skiva. Smakproven hämtas när de behövs, och bara en gång."""

    def __init__(self, artist, title, duration=0):
        self.got, self.lengths, self.sure = {}, [], None
        self.studio, self.live = records(artist, title, duration, self.lengths) if artist and title else ([], [])

    def clip(self, u):
        if u not in self.got:
            r = requests.get(u, timeout=15)
            r.raise_for_status()
            self.got[u] = prints(sound(r.content))
        return self.got[u]

    def judge(self, src):
        """'studio', 'live', 'annan' eller None när det inte går att veta. src är en ljudfil eller det som prints() gav."""
        if not self.studio and not self.live:
            return None
        song = prints(sound(src)) if isinstance(src, str) else src
        top = 0, 0
        for kind, l in (('studio', self.studio), ('live', self.live)):
            got = (0, 0)
            for u in l:
                got = max(got, hits(song, self.clip(u)))
                if got[0] >= 300:
                    break
            if same(*got):
                self.sure = surety(kind, *got)
                return kind
            top = max(top, got)
        kind = 'annan' if self.studio else None
        self.sure = surety(kind, *top)
        return kind
