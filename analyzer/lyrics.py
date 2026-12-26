"""Hämtar sångtext från LRCLIB (gratis, ingen nyckel) och tidsätter varje ord med det som hörs i låten.

Bara artist, titel och längd skickas. Texten används bara om den stämmer med det Whisper hörde i sången.
"""
import re, time, unicodedata
from difflib import SequenceMatcher
from statistics import median
import requests

API = 'https://lrclib.net/api'
HEAD = {'User-Agent': 'lyrics-client/1.0'}
JUNK = re.compile(r'[(\[][^)\]]*(official|video|audio|lyric|visuali[sz]er|remaster|musikvideo|h\.?q|hd|4k|live|karaoke|text)[^)\]]*[)\]]', re.I)


def split_title(title, channel=''):
    """'Artist - Låt (Official Video) | Winner 1991' -> ('Artist', 'Låt')"""
    t = re.sub(r'\s+', ' ', JUNK.sub('', title)).strip(' -|')
    parts = [p.strip(' "\'') for p in re.split(r'\s+[-–—]\s+|\s*[|•]\s*', t) if p.strip(' "\'')]
    chan = re.sub(r'(\s*-\s*Topic|VEVO)$', '', channel or '').strip()
    if len(parts) >= 2 and re.search(r'\s[-–—]\s', t.split('|')[0]):
        artist, name = parts[0], parts[1]
    else:
        artist, name = chan, parts[0] if parts else t
    return artist, re.sub(r'\s+(official|lyric|music)[\w ]*video\s*$|\s+[(\[]?(ft|feat)\.? .*$', '', name, flags=re.I).strip() or name


def norm(w):
    return re.sub(r'[^\w]', '', unicodedata.normalize('NFKC', w).lower())


def parse(rec):
    """[(tid eller None, text)]"""
    out = []
    if rec.get('syncedLyrics'):
        for row in rec['syncedLyrics'].splitlines():
            m = re.match(r'\s*\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)', row)
            if m:
                out.append((int(m[1]) * 60 + float(m[2]), m[3]))
    else:
        out = [(None, x) for x in (rec.get('plainLyrics') or '').splitlines()]
    return [(t, re.sub(r'\s+', ' ', s).strip()) for t, s in out if s.strip() and not re.fullmatch(r'\s*[\[(].*[\])]\s*|[♪\s]+', s)]


def align(a, b):
    """Vilket hört ord (b) som hör till vilket textord (a), i ordning."""
    n, m, gap = len(a), len(b), -0.3
    memo = {}

    def sim(x, y):
        if x == y:
            return 2.0
        k = (x, y)
        if k not in memo:
            memo[k] = 1.0 if min(len(x), len(y)) > 2 and SequenceMatcher(None, x, y).ratio() >= 0.7 else -9.0
        return memo[k]
    prev, back = [gap * j for j in range(m + 1)], []
    for i in range(1, n + 1):
        cur, row = [gap * i], bytearray(m + 1)
        for j in range(1, m + 1):
            d, u, l = prev[j - 1] + sim(a[i - 1], b[j - 1]), prev[j] + gap, cur[j - 1] + gap
            best = max(d, u, l)
            cur.append(best)
            row[j] = 0 if best == d else 1 if best == u else 2
        back.append(row)
        prev = cur
    i, j, out = n, m, {}
    while i and j:
        k = back[i - 1][j]
        if k == 0:
            out[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif k == 1:
            i -= 1
        else:
            j -= 1
    return out


def build(rows, heard, duration):
    """Rader med tid per ord. heard: [[t, d, ord], ...]"""
    words, first = [], []
    for k, (_, s) in enumerate(rows):
        first.append(len(words))
        words += [(k, w) for w in s.split()]
    hit = align([norm(w) for _, w in words], [norm(h[2]) for h in heard]) if heard else {}
    off = 0.0
    if rows[0][0] is not None:  # LRC-tiderna gäller kanske en annan utgåva: mät förskjutningen
        d = [heard[hit[first[k]]][0] - t for k, (t, _) in enumerate(rows) if first[k] in hit]
        off = median(d) if d else 0.0
        loose = {i: j for i, j in hit.items() if -2 < heard[j][0] - rows[words[i][0]][0] - off < 12}
        near, last = {}, -1  # rad för rad: bara ord som hörs när raden ska sjungas, så att upprepningar inte blandas ihop
        for k, (t, _) in enumerate(rows):
            a, b = first[k], first[k + 1] if k + 1 < len(rows) else len(words)
            end = rows[k + 1][0] if k + 1 < len(rows) else t + 12
            js = [j for j in range(last + 1, len(heard)) if t + off - 1.2 < heard[j][0] < min(end, t + 12) + off + 0.8]
            m = align([norm(w) for _, w in words[a:b]], [norm(heard[j][2]) for j in js]) if js else {}
            for i, q in m.items():
                near[a + i] = js[q]
                last = max(last, js[q])
        hit = near if len(near) >= 0.7 * len(loose) else loose  # annars är låten klippt på ett annat sätt
    T = [None] * len(words)
    for i, j in hit.items():
        T[i] = (heard[j][0], heard[j][1])
    ends = first[1:] + [len(words)]
    for k, (t, _) in enumerate(rows):  # rader som inte hördes alls
        a, b = first[k], ends[k]
        if any(T[a:b]):
            continue
        after = next((T[i][0] for i in range(b, len(words)) if T[i]), duration)
        before = next((T[i][0] + T[i][1] for i in range(a - 1, -1, -1) if T[i]), 0.0)
        start = t + off if t is not None else before + 0.1
        start = max(before, min(start, after - 0.1))
        step = min(0.4, max(0.05, (after - start) / (b - a)))
        for i in range(a, b):
            T[i] = (start + (i - a) * step, step * 0.95)
    lines = []
    for k in range(len(rows)):
        a, b = first[k], ends[k]
        i = a
        while i < b:  # ord som inte hördes: sprid dem jämnt i luckan mellan orden runt om
            if T[i]:
                i += 1
                continue
            j = next((q for q in range(i, b) if T[q]), b)
            hi = next((T[q][0] for q in range(j, len(words)) if T[q]), duration)
            lo = T[i - 1][0] + T[i - 1][1] if i and T[i - 1] else 0.0
            if i == a:
                lo = min(max(lo, hi - 0.28 * (j - i)), hi)
            first_i = i
            if i > a and hi - lo < 0.15 * (j - i):  # trångt: dela plats med ordet före
                first_i, lo = i - 1, T[i - 1][0]
            step = max(0.05, min(0.35, (hi - lo) / (j - first_i)))
            for q in range(first_i, j):
                T[q] = (lo + (q - first_i) * step, step * 0.95)
            i = j
        ws = [{'t': round(max(0.0, T[i][0]), 2), 'd': round(max(0.08, T[i][1]), 2), 'w': words[i][1]} for i in range(a, b)]
        for x, y in zip(ws, ws[1:]):  # aldrig bakåt i tiden, och inga överlapp
            y['t'] = max(y['t'], round(x['t'] + 0.05, 2))
            x['d'] = round(max(0.05, min(x['d'], y['t'] - x['t'])), 2)
        half = len(ws) // 2 if sum(len(w['w']) + 1 for w in ws) > 46 and len(ws) > 3 else 0
        for part in ([ws[:half], ws[half:]] if half else [ws]):
            lines.append({'t': part[0]['t'], 'd': round(part[-1]['t'] + part[-1]['d'] - part[0]['t'], 2), 'words': part})
    lines.sort(key=lambda x: x['t'])
    return [x for x in lines if x['t'] < duration]


def ask(params):
    """Sökning i LRCLIB. Är tjänsten upptagen väntar vi lite och försöker igen."""
    err = None
    for wait in (0, 2, 5, 10):
        time.sleep(wait)
        try:
            r = requests.get(f'{API}/search', params=params, headers=HEAD, timeout=15)
            if 400 <= r.status_code < 500 and r.status_code != 429:
                r.raise_for_status()
            j = r.json()
            if r.ok and isinstance(j, list):
                return j
            err = RuntimeError(f'svar {r.status_code}')
        except (requests.ConnectionError, requests.Timeout, ValueError) as e:
            err = e
    raise err


def fetch(artist, title, duration, heard):
    """Bästa texten som (rader, träffsäkerhet), eller (None, 0)."""
    found = {}
    for params in ({'track_name': title, 'artist_name': artist} if artist else None, {'q': f'{artist} {title}'.strip()}, {'q': title} if artist else None):
        if not params or len(found) >= 5:
            continue
        for x in ask(params):
            if not x.get('instrumental') and (x.get('syncedLyrics') or x.get('plainLyrics')):
                found[x['id']] = x
    cand = sorted(found.values(), key=lambda x: (abs((x.get('duration') or 0) - duration) > 8, not x.get('syncedLyrics'), abs((x.get('duration') or 0) - duration)))[:6]
    hw, best = [norm(h[2]) for h in heard], (None, 0.0)
    for x in cand:
        rows = parse(x)
        lw = [norm(w) for _, s in rows for w in s.split()]
        if len(rows) < 4:
            continue
        near = abs((x.get('duration') or 0) - duration) <= 3 and x.get('syncedLyrics')
        if len(hw) < 20:  # hördes för lite för att kontrollera: lita bara på rätt längd
            score = 0.4 if near else 0.0
        else:
            score = len(align(lw, hw)) / max(1, min(len(lw), len(hw)))
        if score > best[1] + (0.03 if best[0] else 0):
            best = (rows, score)
        if score > 0.85:
            break
    return best if best[1] >= 0.4 else (None, best[1])


def find(artist, title, duration, heard):
    rows, score = fetch(artist, title, duration, heard)
    return (build(rows, heard, duration), score) if rows else (None, score)
