"""Hämtar sångtext från LRCLIB (gratis, ingen nyckel) och tidsätter varje ord med det som hörs i låten.

Bara artist, titel och längd skickas. Texten används bara om den stämmer med det Whisper hörde i sången.
"""
import re, time, unicodedata
from difflib import SequenceMatcher
from statistics import median
import requests

API = 'https://lrclib.net/api'
HEAD = {'User-Agent': 'lyrics-client/1.0'}
JUNK = re.compile(r'[(\[][^)\]]*(official|video|audio|lyrics?|visuali[sz]er|remaster|musikvideo|h\.?q|hd|4k|live|karaoke|text)[^)\]]*[)\]]', re.I)

KIND = r"\b(live|acoustic|akustisk|unplugged|choir|choral|gospel|k[öo]r(?:version)?|orchestral?|symphonic|orkester|piano|remix|\w+'?s version)\b"


def extra(title, name):
    """Versionen som annars försvinner ur titeln: ('Artist - Låt | Live at Wembley', 'Låt') -> ' (Live at Wembley)'"""
    if re.search(KIND, ' '.join(re.findall(r'[(\[][^)\]]*[)\]]?', name)), re.I):
        return ''
    parts = re.findall(r'[(\[]([^)\]]*)[)\]]', title) + re.split(r'\s+[-–—]\s+|\s*[|•]\s*', re.sub(r'[(\[][^)\]]*[)\]]', '', title))[2:]
    hit = next((p for p in parts if re.search(KIND, p, re.I)), '')
    hit = re.sub(r'\b(official|music|video|audio|lyrics?|hd|hq|4k)\b', '', hit, flags=re.I)
    return f" ({' '.join(hit.split())[:40]})" if hit.strip() else ''


def split_title(title, channel=''):
    artist, name = _split(title, channel)
    return artist, name + extra(title, name)


def _split(title, channel=''):
    """'Artist - Låt (Official Video) | Winner 1991' -> ('Artist', 'Låt')"""
    t = re.sub(r'\s+', ' ', JUNK.sub('', title)).strip(' -|')
    parts = [p.strip(' "\'') for p in re.split(r'\s+[-–—]\s+|\s*[|•]\s*', t) if p.strip(' "\'')]
    chan = re.sub(r'(\s*-\s*Topic|VEVO)$', '', channel or '').strip()
    if len(parts) >= 2 and re.search(r'\s[-–—]\s', t.split('|')[0]):
        artist, name = parts[0], parts[1]
    else:
        artist, name = chan, parts[0] if parts else t
    return artist, re.sub(r'\s+(official|lyrics?|music)[\w ]*video\s*$|\s+(with |\+ ?)?(lyrics|text)\s*$|\s+[(\[]?(ft|feat)\.? .*$', '', name, flags=re.I).strip() or name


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
    return [(t, re.sub(r'\s+', ' ', s).strip()) for t, s in out if s.strip() and not re.fullmatch(r'\s*[\[(].*[\])]\s*|[♪♫\s]+', s)]


def stanzas(rec, rows):
    """Radnummer där ett nytt stycke börjar, enligt de tomma raderna i texten"""
    best = set()
    for raw in (rec.get('plainLyrics') or '', re.sub(r'(?m)^\s*\[[\d:.]+\]\s*', '', rec.get('syncedLyrics') or '')):
        flat, new = [], True
        for x in raw.splitlines():
            if not x.strip() or re.fullmatch(r'\s*\[.*\]\s*|[♪♫\s]+', x):
                new = True
                continue
            flat.append((''.join(norm(w) for w in x.split()), new))
            new = False
        hit = align([''.join(norm(w) for w in s.split()) for _, s in rows], [f[0] for f in flat]) if flat else {}
        b = {i for i, j in hit.items() if flat[j][1]}
        if len(b) > len(best) and len(b) <= 0.7 * len(rows):
            best = b
    return best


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


def build(rows, heard, duration, breaks=()):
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
        for n, part in enumerate([ws[:half], ws[half:]] if half else [ws]):
            lines.append({'b': 1} if k in breaks and not n else {})
            lines[-1].update({'t': part[0]['t'], 'd': round(part[-1]['t'] + part[-1]['d'] - part[0]['t'], 2), 'words': part})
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


def covered(lines, t, slack=0.7):
    return any(x['t'] - slack <= t <= x['t'] + x['d'] + slack for x in lines)


def grade(lines, heard, sung):
    """Hur väl raderna täcker låten: hörda ord och sjungna toner som har text, minus text där ingen sjunger."""
    h = sum(covered(lines, w[0] + w[1] / 2) for w in heard) / max(1, len(heard))
    tot = sum(d for _, d in sung)
    c = sum(d for t, d in sung if covered(lines, t + d / 2)) / tot if tot else h
    ws = [w for x in lines for w in x['words']]
    lost = sum(not any(t - 1 <= w['t'] <= t + d + 1 for t, d in sung) for w in ws) / max(1, len(ws)) if sung else 0
    squeezed = sum(x['d'] < 0.11 * len(x['words']) for x in lines) / max(1, len(lines))  # rader som inte får plats: texten hör till en längre utgåva
    return h + c - lost - 2 * squeezed


def fetch(artist, title, duration, heard, sung=()):
    """Bästa texten som (färdiga rader, träffsäkerhet), eller (None, 0). Flera texter jämförs: många saknar slutet eller upprepade refränger."""
    found = {}
    plain = re.sub(r'\s*[(\[][^)\]]*' + KIND + r'[^)\]]*[)\]]', '', title, flags=re.I).strip() or title  # texten är oftast densamma i alla versioner
    names = [title] if plain == title else [title, plain]
    for params in [p for n in names for p in ({'track_name': n, 'artist_name': artist} if artist else None, {'q': f'{artist} {n}'.strip()}, {'q': n} if artist else None)]:
        if not params or len(found) >= 5:
            continue
        for x in ask(params):
            if not x.get('instrumental') and (x.get('syncedLyrics') or x.get('plainLyrics')):
                found[x['id']] = x
    return choose(list(found.values()), duration, heard, sung)


def choose(found, duration, heard, sung=()):
    far = lambda x: abs((x.get('duration') or 0) - duration)
    cand, seen = [], set()
    for x in sorted(found, key=lambda x: (far(x) > 8, not x.get('syncedLyrics'), far(x))):
        rows = parse(x)
        key = tuple(s.lower() for _, s in rows), rows[0][0] is None if rows else None
        if len(rows) >= 4 and key not in seen:
            seen.add(key)
            cand.append((x, rows))
    hw, best = [norm(h[2]) for h in heard], (None, 0.0, -9)
    texts = {x.get('plainLyrics') or x.get('syncedLyrics'): x for x in found}.values()
    for x, rows in cand[:14]:
        lw = [norm(w) for _, s in rows for w in s.split()]
        if len(hw) < 20:  # hördes för lite för att kontrollera: lita bara på rätt längd
            score = 0.4 if far(x) <= 3 and x.get('syncedLyrics') else 0.0
        else:
            score = len(align(lw, hw)) / max(1, min(len(lw), len(hw)))
        if score < 0.4:
            best = best if best[0] else (None, max(best[1], score), -9)
            continue
        cuts = stanzas(x, rows)
        lines = build(rows, heard, duration, cuts)
        g = grade(lines, heard, sung) + 0.5 * score
        if g > best[2] + 0.01:
            best = (lines, score, g)
            keep = (rows, cuts)
    if best[0] and len(keep[1]) < 3:  # texten saknar stycken: ta indelningen från en annan utgåva av samma text
        rows = keep[0]
        best = (build(rows, heard, duration, max((stanzas(x, rows) for x in texts), key=len)), *best[1:])
    return best[0], best[1]


def holes(lines, sung, least=1.5):
    """[(från, till)] där det sjungs men ingen text finns"""
    out = []
    for t, d in sung:
        if covered(lines, t + d / 2):
            continue
        if out and t - out[-1][1] < 3 and t + d - out[-1][0] < 28 and not any(out[-1][1] < x['t'] < t for x in lines):
            out[-1][1:] = [t + d, out[-1][2] + d]
        else:
            out.append([t, t + d, d])
    return [(a, b) for a, b, d in out if d >= least]


def fill(lines, heard):
    """Det som hördes tydligt men saknas i texten: egna rader av de hörda orden."""
    out, cur = [], []

    def flush():
        n = len({norm(w['w']) for w in cur})
        if len(cur) >= 3 and n >= 2 and cur[-1]['t'] - cur[0]['t'] > 0.5:
            out.append({'t': cur[0]['t'], 'd': round(cur[-1]['t'] + cur[-1]['d'] - cur[0]['t'], 2), 'words': list(cur)})
        cur.clear()
    for t, d, w in heard:
        if covered(lines, t + d / 2, 0.25):
            flush()
            continue
        if cur and (t - cur[-1]['t'] - cur[-1]['d'] > 0.9 or sum(len(x['w']) + 1 for x in cur) + len(w) > 40):
            flush()
        cur.append({'t': round(t, 2), 'd': round(max(0.08, d), 2), 'w': w})
    flush()
    return sorted(lines + out, key=lambda x: x['t'])


def find(artist, title, duration, heard, sung=()):
    """sung: [(t, d)] där det sjungs enligt melodin."""
    lines, score = fetch(artist, title, duration, heard, sung)
    return (fill(lines, heard), score) if lines else (None, score)
