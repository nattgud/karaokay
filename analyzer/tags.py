"""Artist, titel och genre ur en uppladdad fil. Metadatan går först, och filnamnet fyller i det som saknas."""
import re, subprocess

from lyrics import KIND, extra, split_title

EMPTY = re.compile(r'\W*((unknown|okänd|no)( artist| title| album| genre)|unknown|okänd|untitled|various( artists)?|diverse artister|(audio ?)?(track|spår)[\s_-]*\d*|other|misc|none|artist|title|genre)?\W*', re.I)  # säger inget om låten
ADDED = re.compile(r'\s*[(\[][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|musikvideo|hq|hd|4k)\b[^)\]]*[)\]]', re.I)
NUMBER = re.compile(r'^\s*\d{1,3}(\s*[.)]\s+|\s*[-_]\s*(?=.*\s[-–—]\s))')  # spårnumret i 03 - Artist - Titel


def parse(raw):
    """Formatet FFMETADATA: nyckel=värde, där \\ skyddar nästa tecken"""
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError:
        text = raw.decode('cp1252', 'replace')
    out = {}
    for line in re.findall(r'(?:\\[\s\S]|[^\\\n])+', text.replace('\r', '')):
        m = re.match(r'((?:\\.|[^\\=])+)=([\s\S]*)', line)
        if m and line[0] not in ';#[':
            out.setdefault(m[1].lower(), ' '.join(re.sub(r'\\([\s\S])', r'\1', m[2]).split()))
    return out


def read(ff, src):
    """Metadatan kan ligga på filen (mp3, m4a, flac) eller på ljudspåret (ogg, opus)"""
    out = {}
    for more in ([], ['-map_metadata', '0:s:a:0']):
        try:
            p = subprocess.run([ff, '-v', 'error', '-nostdin', '-i', src, *more, '-f', 'ffmetadata', '-'], capture_output=True, timeout=30)
        except (OSError, subprocess.TimeoutExpired):
            break
        out = {**parse(p.stdout), **out}
        if out.get('title') and out.get('artist'):
            break
    return out


def about(tags, filename):
    """(artist, titel, genre)"""
    def get(k):
        v = re.sub(r'[\x00-\x1f<>]', '', tags.get(k, '')).strip()[:100]
        return '' if EMPTY.fullmatch(v) else v
    name = NUMBER.sub('', filename)
    artist, title = split_title(name)
    if EMPTY.fullmatch(artist):
        artist = ''
    a = re.sub(r'(\s*-\s*Topic|VEVO)$', '', get('artist') or get('album_artist')).replace(';', ', ').strip()
    t = get('title')
    if t and not a:
        a, t = split_title(t)
    elif t:
        t = re.sub(r'^' + re.escape(a) + r'\s+[-–—]\s+', '', t, flags=re.I)
        t = ADDED.sub('', t).strip() or t
    if t and not re.search(KIND, t, re.I):
        t += extra(name, t)  # versionen kan stå bara i filnamnet
    return a or artist, t or title, re.split(r'[;/]', get('genre'))[0].strip()[:40]
