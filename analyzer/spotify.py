"""Läser en offentlig Spotify-spellista genom att öppna den vanliga sidan i en osynlig webbläsare och bläddra igenom den.
Den inbäddade sidan som servern läser stannar vid 100 låtar. Inget konto och ingen nyckel används.
"""
import base64, json, os, re, shutil, socket, struct, subprocess, sys, tempfile, time, unicodedata
from contextlib import contextmanager
from urllib.parse import quote
import requests

MOST = 3000
# Raderna i själva listan, inte i förslagen under den. Bara det som syns finns på sidan, så allt samlas medan den bläddrar.
READ = r"""(() => {
  const g = [...document.querySelectorAll('[role=grid][aria-rowcount]')].find((x) => x.querySelector('[aria-colindex="1"]') && x.closest('[data-testid=playlist-tracklist]')) || document.querySelector('[data-testid=playlist-tracklist] [role=grid], [data-testid=playlist-tracklist][role=grid]');
  if (!g) return null;
  const rows = [...g.querySelectorAll('[role=row][aria-rowindex]')], out = [];
  for (const r of rows) {
    const a = r.querySelector('a[href*="/track/"]'), n = Number(r.getAttribute('aria-rowindex')); if (n < 2) continue;
    const time = [...r.querySelectorAll('div,span')].map((x) => x.children.length ? '' : x.textContent.trim()).filter((x) => /^\d+(:\d\d)+$/.test(x)).pop() || '';
    out.push([n - 1, a ? a.getAttribute('href').split('/track/')[1].slice(0, 22) : '', a ? a.textContent : '', [...new Set([...r.querySelectorAll('a[href*="/artist/"]')].map((x) => x.textContent))].join(', '), time]);
  }
  rows.at(-1)?.scrollIntoView({ block: 'start' });
  return { name: document.querySelector('main h1')?.textContent || '', all: Number(g.getAttribute('aria-rowcount')) - 1, rows: out };
})()"""


def browser():
    """Edge finns i Windows. Annars går Chrome eller Chromium lika bra."""
    dirs = [os.environ.get(k, '') for k in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA')]
    for tail in (r'Microsoft\Edge\Application\msedge.exe', r'Google\Chrome\Application\chrome.exe'):
        for d in dirs:
            if d and os.path.exists(os.path.join(d, tail)):
                return os.path.join(d, tail)
    return next((p for p in map(shutil.which, ('msedge', 'microsoft-edge', 'google-chrome', 'chromium', 'chromium-browser')) if p), None)


class Page:
    """Så mycket av webbläsarens styrning som behövs: ett kommando i taget över en websocket"""

    def __init__(self, port, path):
        self.s, self.n, self.buf = socket.create_connection(('127.0.0.1', port), timeout=10), 0, b''
        self.s.sendall(f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        while b'\r\n\r\n' not in self.buf:
            self.more()
        head, self.buf = self.buf.split(b'\r\n\r\n', 1)
        if b' 101 ' not in head.split(b'\r\n')[0]:
            raise RuntimeError('Webbläsaren svarade inte')

    def more(self):
        d = self.s.recv(1 << 16)
        if not d:
            raise RuntimeError('Webbläsaren stängdes')
        self.buf += d

    def take(self, n):
        while len(self.buf) < n:
            self.more()
        d, self.buf = self.buf[:n], self.buf[n:]
        return d

    def message(self):
        text = b''
        while True:
            a, b = self.take(2)
            n = b & 127
            if n > 125:
                n = struct.unpack('>H', self.take(2))[0] if n == 126 else struct.unpack('>Q', self.take(8))[0]
            d = self.take(n)
            if a & 15 in (0, 1):
                text += d
                if a & 128:
                    return json.loads(text)
            elif a & 15 == 8:
                raise RuntimeError('Webbläsaren stängdes')

    def call(self, method, **params):
        self.n += 1
        d, mask = json.dumps({'id': self.n, 'method': method, 'params': params}).encode(), os.urandom(4)
        n = bytes([0x80 | len(d)]) if len(d) < 126 else b'\xfe' + struct.pack('>H', len(d))
        self.s.sendall(b'\x81' + n + mask + bytes(x ^ mask[i & 3] for i, x in enumerate(d)))
        while True:
            m = self.message()
            if m.get('id') == self.n:
                return m.get('result') or {}


def seconds(t):
    s = 0
    for x in t.split(':') if t else []:
        s = s * 60 + int(x)
    return s


@contextmanager
def opened():
    """En osynlig webbläsare med en tom sida, som städas bort efteråt"""
    exe = browser()
    if not exe:
        raise RuntimeError('Ingen webbläsare hittades')
    home, end = tempfile.mkdtemp(prefix='karaokay-lista-'), time.time() + 30
    p = subprocess.Popen([exe, '--headless=new', '--disable-gpu', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--blink-settings=imagesEnabled=false', '--remote-debugging-port=0', f'--user-data-dir={home}', '--window-size=1300,6000', 'about:blank'],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    try:
        f = os.path.join(home, 'DevToolsActivePort')
        while not (os.path.exists(f) and os.path.getsize(f)):
            if time.time() > end or p.poll() is not None:
                raise RuntimeError('Webbläsaren startade inte')
            time.sleep(0.1)
        with open(f, encoding='utf8') as h:
            port = int(h.readline())
        tab = next(t for t in requests.get(f'http://127.0.0.1:{port}/json/list', timeout=5).json() if t['type'] == 'page')
        yield Page(port, '/devtools/page/' + tab['id'])
    finally:
        if sys.platform == 'win32':  # webbläsaren har flera processer
            subprocess.run(['taskkill', '/pid', str(p.pid), '/t', '/f'], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            p.kill()
        p.wait(10)
        for _ in range(10):
            shutil.rmtree(home, ignore_errors=True)
            if not os.path.exists(home):
                break
            time.sleep(0.3)


def playlist(ref, wait=300, alive=lambda n: None):
    """ref är playlist/<id>. alive(n) anropas ibland, med antalet hittills. Ger {name, all, rows, tracks}: så många låtar listan säger sig ha, så många rader som gick att läsa, och låtarna."""
    end = time.time() + wait
    with opened() as page:
        page.call('Page.navigate', url=f'https://open.spotify.com/{ref}')
        got, name, total, moved, told = {}, '', 0, time.time(), time.time()
        while time.time() < end:
            time.sleep(0.25)
            v = page.call('Runtime.evaluate', expression=READ, returnByValue=True).get('result', {}).get('value')
            if not v:
                if time.time() - moved > 25:
                    break
                continue
            before, name, total = len(got), v['name'] or name, max(total, v['all'])
            for n, *t in v['rows']:
                if t[0] or n not in got:
                    got[n] = t
            if len(got) > before:
                moved = time.time()
            if time.time() - told > 15:
                told = time.time()
                alive(len(got))
            if len(got) >= min(total, MOST) or time.time() - moved > 12:
                break
        seen, tracks = set(), []
        for n in sorted(got):
            i, title, artist, t = got[n]
            if re.fullmatch(r'[A-Za-z0-9]{22}', i) and title and i not in seen:
                seen.add(i)
                tracks.append({'id': i, 'title': title, 'artist': artist, 'duration': seconds(t)})
        return {'name': name, 'all': total, 'rows': len(got), 'tracks': tracks[:MOST]}


# Träffarna på söksidan: titel, artister och längd
HITS = r"""(() => [...document.querySelectorAll('[role=row][aria-rowindex]')].map((r) => { const a = r.querySelector('a[href*="/track/"]'); return a && [a.textContent, [...new Set([...r.querySelectorAll('a[href*="/artist/"]')].map((x) => x.textContent))].join(', '), [...r.querySelectorAll('div,span')].map((x) => x.children.length ? '' : x.textContent.trim()).filter((x) => /^\d+(:\d\d)+$/.test(x)).pop() || '']; }).filter(Boolean))()"""
rest = 0  # svarar Spotify inte lämnas det i fred ett tag


def look(q, wait=20):
    """En sökning på den vanliga söksidan. Ger [{title, artist, duration}], eller [] om det inte gick."""
    global rest
    if time.time() < rest:
        return []
    try:
        end = time.time() + wait
        with opened() as page:
            page.call('Page.navigate', url='https://open.spotify.com/search/' + quote(q[:120], safe='') + '/tracks')
            while time.time() < end:
                time.sleep(0.4)
                v = page.call('Runtime.evaluate', expression=HITS, returnByValue=True).get('result', {}).get('value')
                if v:
                    return [{'title': t, 'artist': a, 'duration': seconds(d)} for t, a, d in v if t and a]
        raise RuntimeError('inga träffar visades')
    except Exception as e:
        rest = time.time() + 1800
        print('Spotify svarade inte, försöker igen om en halvtimme:', e)
        return []


def fold(x):
    x = unicodedata.normalize('NFKD', x.lower().replace('&', ' and '))
    return ' '.join(re.sub(r"[^\w]+", ' ', re.sub(r"[\u0300-\u036f'’´`]", '', x)).split())


COMMA = re.compile(r"(earth, wind (&|and) fire|tyler, the creator|blood, sweat (&|and) tears|emerson, lake (&|and) (palmer|powell)|peter, paul (&|and) mary|crosby, stills(, nash)?( (&|and) (nash|young))?|dave dee, dozy, beaky, mick (&|and) tich)(?=,|$)", re.I)


def names(artists):
    """'Eminem, Rihanna' -> ['Eminem', 'Rihanna']. Några band har komma i namnet."""
    m = COMMA.match(artists.strip())
    first, left = (m[0], artists.strip()[m.end():]) if m else ('', artists)
    return [x for x in [first, *(p.strip() for p in left.split(','))] if x]


def main(artists, text=''):
    """Artisten eller bandet. Spotify och YouTube räknar också upp bandmedlemmar och låtskrivare, med den riktiga artisten först.
    En gäst eller duettpartner följer med om titeln säger det: 'ft. Rihanna'."""
    l, t = names(artists), f' {fold(text)} '
    if not l:
        return ''
    out = l[:1]
    for x in l[1:]:
        if fold(x) and re.search(rf' (feat|ft|featuring|with|and|och|med|x|duet|duett) (the )?{re.escape(fold(x))} ', t):
            out.append(x)
    return ', '.join(out)


def core(title):
    """Titeln utan '- Remastered 2011' och '(feat. …)'"""
    return re.sub(r'\s*[(\[](feat|ft|with)\b[^)\]]*[)\]]', '', re.split(r'\s+[-–—]\s+', title)[0], flags=re.I).strip() or title


def choose(hits, title, channel='', duration=0):
    """Träffen som videon säger att den är. Artisten ska stå i videons titel. Står bara låten där räcker det att kanalen heter som artisten hos Spotify och att längden stämmer.
    Annars None: många låtar heter lika, så titeln ensam säger inte vem som sjunger."""
    has = lambda a, b: f' {b} ' in f' {a} '
    full, plain = fold(title), fold(re.sub(r'[(\[][^)\]]*[)\]]', ' ', title))
    chan, best, top = fold(channel).replace(' ', ''), None, 0
    for h in hits:
        t, a = fold(core(h['title'])), re.sub(r'^the ', '', fold((names(h['artist']) or [''])[0]))
        bare = fold(re.sub(r'[(\[][^)\]]*[)\]]', ' ', core(h['title']))) or t
        if not t or not a:
            continue
        rest_ = f' {full} '.replace(f' {a} ', ' ', 1)
        name = next((x for x in (t, bare) if has(rest_, x)), None)
        if has(full, a) and name:
            share = (len(name) + len(a)) / max(1, len(plain))
            n = 2 + min(share, 1) if share >= 0.5 else 0
        elif bare == plain and len(a) > 2 and chan.startswith(re.sub(r'^the', '', a.replace(' ', ''))) and duration and abs(h['duration'] - duration) <= 15:
            n = 1
        else:
            n = 0
        if n > top:
            best, top = h, n
    return best
