"""Analysdatorn: hämtar jobb från spelservern, söker på YouTube, analyserar låtar och laddar upp resultatet.

Miljövariabler: KARAOKAY_URL (spelets adress) och WORKER_KEY (huvudnyckeln eller datorns egen nyckel).
KARAOKAY_HOME sätts av install.ps1. Då uppdaterar programmet sig självt när servern får en ny version.
"""
import faulthandler, json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time
if os.environ.get('KARAOKAY_HOME'):  # modellerna ska ligga i samma mapp som allt annat
    os.environ['XDG_CACHE_HOME'] = os.path.join(os.environ['KARAOKAY_HOME'], 'modeller')
    os.environ['TORCH_HOME'] = os.path.join(os.environ['XDG_CACHE_HOME'], 'torch')
from concurrent.futures import ThreadPoolExecutor
import requests
import yt_dlp
import power
from steps import Clock
from files import serve
from spotify import playlist
from apart import Apart
from lyrics import KIND, extra, find, split_title

URL = os.environ.get('KARAOKAY_URL', 'http://localhost:3200').rstrip('/')
KEY = os.environ.get('WORKER_KEY', '')
HOME = os.environ.get('KARAOKAY_HOME', '')
HERE = os.path.dirname(os.path.abspath(__file__))
NAME = socket.gethostname()
HEAD = {'Authorization': f'Bearer {KEY}', 'X-Dator': re.sub(r'[^\w-]', '', NAME, flags=re.A) or 'dator'}
UPDATED, REMOVED = 75, 76  # slutkoder till runner.py
os.environ['PATH'] = os.path.dirname(sys.executable) + os.pathsep + os.environ.get('PATH', '')  # deno ligger där
me = {'name': NAME, 'gpu': '', 'speed': 2.0, 'load': 0.0, 'cramped': False, 'v': ''}
busy = threading.Event()
born = time.time()
OPTS = {'quiet': True, 'no_warnings': True, 'noprogress': True, 'js_runtimes': {'node': {}, 'deno': {}}}


def say(text):
    """Visas av ikonen vid klockan (tray.py)"""
    if not HOME:
        return
    try:
        with open(os.path.join(HERE, 'status.new'), 'w', encoding='utf8') as f:
            f.write(text)
        os.replace(os.path.join(HERE, 'status.new'), os.path.join(HERE, 'status'))
    except OSError:  # ikonen läser den just nu
        pass


def tray():
    """Startar ikonen vid klockan om den inte redan är igång, och ser till att avinstallationen är den senaste"""
    pyw = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
    try:
        if os.path.exists(os.path.join(HERE, 'uninstall.txt')):
            with open(os.path.join(HERE, 'uninstall.txt'), encoding='utf8') as f:
                new = f.read()
            to = os.path.join(HOME, 'avinstallera.ps1')
            with open(to + '.new', 'w', encoding='utf-8-sig', newline='\r\n') as f:
                f.write(new)
            os.replace(to + '.new', to)
        if sys.platform == 'win32' and os.path.exists(pyw):
            subprocess.Popen([pyw, os.path.join(HERE, 'tray.py')], cwd=HOME)
    except OSError as e:
        print('Ikonen vid klockan startade inte:', e)


def smi():
    """Grafikkortets namn, belastning och lediga minne i MB"""
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=name,utilization.gpu,memory.free', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=8,
                             creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).stdout.strip().splitlines()[0]
        name, load, free = [x.strip() for x in out.rsplit(',', 2)]
        return name, float(load) / 100, float(free)
    except (OSError, subprocess.SubprocessError, IndexError, ValueError):
        return None


def watch():
    """Mäter hur upptagen datorn är av annat än oss, till exempel ett spel"""
    import psutil
    psutil.cpu_percent()
    while True:
        time.sleep(5)
        if busy.is_set():
            me['load'] = 0.0
            continue
        cpu, g = psutil.cpu_percent() / 100, smi() if me['gpu'] else None
        now = max(cpu, g[1]) if g else cpu
        me['load'] = round(me['load'] * 0.5 + now * 0.5, 2)
        me['cramped'] = bool(g and g[2] < 2500)


def measure_speed():
    """Provkör det tyngsta steget en gång och minns resultatet"""
    path, g = os.path.join(HERE, 'models', 'speed.json'), smi()
    try:
        with open(path, encoding='utf8') as f:
            old = json.load(f)
        who = g[0] if g else 'cpu'
        if who in old:
            me['speed'], me['gpu'] = old[who], who if g else ''
            return
    except (OSError, ValueError):
        pass
    print('Mäter hur snabb datorn är ...')
    me['gpu'], secs = Apart().run('speed')
    me['speed'] = round(secs * 4.6, 3)  # hela analysen tar ungefär 4,6 gånger så lång tid
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf8') as f:
        json.dump({me['gpu'] or 'cpu': me['speed']}, f)
    print(f"En låt på fyra minuter tar ungefär {max(1, round((20 + 240 * me['speed']) / 60))} min")


def version():
    try:
        with open(os.path.join(HERE, 'version'), encoding='utf8') as f:
            return f.read().strip()
    except OSError:
        return ''


def update():
    """Hämtar nya programfiler från servern och startar om"""
    print('Hämtar en ny version ...')
    say('Uppdaterar')
    r = requests.get(f'{URL}/worker/bundle', headers=HEAD, timeout=60)
    r.raise_for_status()
    b = r.json()
    files = {n: t for n, t in b['files'].items() if re.fullmatch(r'[\w-]+\.(py|txt)', n)}
    req = os.path.join(HERE, 'requirements.txt')
    try:
        with open(req, encoding='utf8') as f:
            old = f.read()
    except OSError:
        old = ''
    if files.get('requirements.txt', old) != old:
        with open(req + '.new', 'w', encoding='utf8') as f:
            f.write(files['requirements.txt'])
        subprocess.run([os.path.join(HOME, 'uv.exe'), 'pip', 'install', '--python', sys.executable, '-r', req + '.new'], check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        os.remove(req + '.new')
    for n, t in files.items():
        with open(os.path.join(HERE, n + '.new'), 'w', encoding='utf8', newline='\n') as f:
            f.write(t)
        os.replace(os.path.join(HERE, n + '.new'), os.path.join(HERE, n))
    with open(os.path.join(HERE, 'version'), 'w', encoding='utf8') as f:
        f.write(b['v'])
    os._exit(UPDATED)


def post(job, what, **data):
    r = requests.post(f'{URL}/worker/job/{job}/{what}', json=data, headers=HEAD, timeout=20)
    r.raise_for_status()
    power.use(r.headers.get('X-Power'))
    return r.json()


def restart(why):
    """Avslutar allt, även det som har hängt sig. runner.py eller tools/worker.mjs startar programmet igen."""
    print(why, '- startar om')
    faulthandler.dump_traceback(all_threads=True)  # visar i loggen var det tog stopp
    sys.stdout.flush()
    os._exit(UPDATED)


def stubborn(send):
    """Försöker i två minuter, så att en färdig låt inte går förlorad när servern startar om"""
    end = time.time() + 120
    while True:
        try:
            return send()
        except requests.RequestException as e:
            if (e.response is not None and e.response.status_code < 500) or time.time() > end:
                raise
            time.sleep(3)


def adult(yt):
    """Har videon åldersgräns? Sådana kräver inloggning och går inte att hämta. Går det inte att få veta visas den ändå."""
    try:
        from yt_dlp.extractor.youtube._base import INNERTUBE_CLIENTS
        r = requests.post('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', json={'context': {'client': {**INNERTUBE_CLIENTS['web']['INNERTUBE_CONTEXT']['client'], 'hl': 'en'}}, 'videoId': yt}, timeout=5)
        p = r.json().get('playabilityStatus') or {}
        return bool(p.get('desktopLegacyAgeGateReason')) or 'confirm your age' in (p.get('reason') or '')
    except Exception:
        return False


def search(q):
    with yt_dlp.YoutubeDL({**OPTS, 'extract_flat': True}) as y:
        res = y.extract_info(f'ytsearch16:{q}', download=False)
    hits = [e for e in res.get('entries', []) if e and re.fullmatch(r'[\w-]{11}', e.get('id', ''))]
    with ThreadPoolExecutor(8) as pool:
        old = list(pool.map(adult, [e['id'] for e in hits]))
    if any(old):
        print(f'{sum(old)} av {len(hits)} träffar har åldersgräns och visas inte')
    return [{'yt': e['id'], 'title': e.get('title') or '', 'channel': e.get('channel') or e.get('uploader') or '', 'duration': e.get('duration') or 0, 'views': e.get('view_count') or 0, 'real': bool(e.get('channel_is_verified')),
             'image': f"https://i.ytimg.com/vi/{e['id']}/mqdefault.jpg"} for e, a in zip(hits, old) if not a][:12]


def whose(job, i):
    """Artist och titel för en video. Den som laddade upp den räknas aldrig som artist. Högst en fråga till Spotify per låt."""
    import spotify
    video = i.get('title') or job['title']
    if job.get('artist') and job.get('name'):  # vald ur en lista, eller namnet ska behållas
        who = job['artist'] if job.get('keep') else spotify.main(job['artist'], f"{job['name']} {video}")  # keep: namnet som redan står på låten
        return who, job['name'] + extra(video, job['name'])
    artist, title = split_title(video)
    if i.get('track') and i.get('artist'):  # skivbolagets egna uppgifter
        artist, title = spotify.main(i['artist'], video), i['track'] + extra(video, i['track'])
    first = (spotify.names(artist) or [''])[0]
    h = spotify.choose(spotify.look(f'{first} {title}'.strip()), f'{first} - {title}' if i.get('track') and i.get('artist') else video, i.get('channel') or '', i.get('duration') or 0)
    if h:
        name = spotify.core(h['title'])
        artist, title = spotify.main(h['artist'], f"{h['title']} {video}"), name + extra(video, name)
    return artist, title


def fetch(yt, tmp):
    """Ljudet från ett klipp: (det YouTube säger om det, filen)"""
    d = tempfile.mkdtemp(dir=tmp)
    with yt_dlp.YoutubeDL({**OPTS, 'format': 'bestaudio/best', 'noplaylist': True, 'outtmpl': os.path.join(d, 'src.%(ext)s'), 'match_filter': yt_dlp.utils.match_filter_func('duration <= 600 & !is_live')}) as y:
        i = y.extract_info(f'https://www.youtube.com/watch?v={yt}', download=True)
    files = [f for f in os.listdir(d) if f.startswith('src.')]
    if not files:
        raise RuntimeError('Låten är längre än 10 minuter eller går inte att hämta')
    return i, os.path.join(d, files[0])


def rivals(job, disc):
    """Klipp som kan vara studioversionen av en låt i spelet"""
    import same
    from spotify import core, fold
    name, out = fold(re.sub(r'[(\[][^)\]]*[)\]]', ' ', core(job['name']))) or fold(job['name']), []
    for h in search(f"{job['artist'].split(',')[0]} {core(job['name'])}"):
        t = f" {fold(h['title'])} "
        more = t.replace(f' {name} ', ' ', 1)
        off = min((abs(h['duration'] - x) for x in disc.lengths), default=0)
        if h['yt'] != job['yt'] and more != t and off <= 45 and not same.LIVE.search(more) and not same.OTHER.search(more):
            out.append((off > 6, not h['channel'].endswith('- Topic'), h['yt']))
    return [yt for *_, yt in sorted(out, key=lambda x: x[:2])][:5]


def pick(job, tmp, progress):
    """Hämtar klippet och jämför ljudet med skivan. Är det inte studioinspelningen prövas nästa klipp, om servern har skickat med några."""
    first, disc, swap = None, None, job.get('studio')
    def compare(src, artist, title, secs):
        nonlocal disc
        try:
            if disc is None:
                import same
                disc = same.Disc(artist, title, secs)
            return disc.judge(src)
        except Exception as e:  # Deezer svarar inte: då duger klippet som det är
            print('Inspelningen gick inte att kontrollera:', e)
            return None
    if swap:
        import same
        disc = same.Disc(job['artist'], job['name'])
    todo = rivals(job, disc) if swap else [job['yt'], *job.get('alts', [])[:3]]
    for n, yt in enumerate(todo):
        progress('Hämtar från YouTube' if not n else 'Prövar ett annat klipp', 3)
        try:
            i, src = fetch(yt, tmp)
        except Exception as e:
            if not n and not swap:
                raise
            print(f'{yt} gick inte att hämta:', str(e)[:200])
            continue
        artist, title = whose(job, i)
        progress('Jämför med studioversionen', 4)
        kind = compare(src, artist, title, job.get('duration') or i.get('duration') or 0)
        sure = getattr(disc, 'sure', None) if kind else None
        print(f"  {yt}: {kind or 'går inte att jämföra'}")
        got = yt, src, artist, title, kind, sure
        first = first or got
        if kind == 'studio' or kind is None and not swap:
            return got
    if swap:
        raise RuntimeError('Hittade ingen studioversion på YouTube. Låten är kvar som den var.')
    return first


def song(job, tmp, progress):
    progress('Startar', 1)
    meta = {'id': job['songId'], 'title': job['title'], 'artist': ''}
    if job.get('yt'):
        progress('Hämtar från YouTube', 3)
        yt, src, artist, title, kind, sure = pick(job, tmp, progress)
        if yt != job['yt']:  # ett annat klipp än det servern föreslog
            r = post(job['id'], 'swap', yt=yt)
            if not r.get('songId'):
                raise RuntimeError(r.get('error') or 'Servern har gett låten till en annan dator')
            job.update(yt=yt, songId=r['songId'])
        if kind == 'live' and not job.get('want') and not re.search(KIND, title, re.I):
            title += ' (Live)'
        meta['rec'] = kind or 'okänd'
        if sure is not None:
            meta['sure'] = sure
        if job.get('want') is not None:  # versionen som är vald, tom för studioversionen
            meta['want'] = job['want']
        if job.get('own'):  # någon har själv valt klippet
            meta['ok'] = True
        meta.update(id=job['songId'], title=title, artist=artist, image=f"https://i.ytimg.com/vi/{job['yt']}/mqdefault.jpg")
    else:
        src = os.path.join(tmp, 'src')
        with requests.get(f"{URL}/worker/upload/{job['upload']}", headers=HEAD, stream=True, timeout=60) as r:
            r.raise_for_status()
            with open(src, 'wb') as f:
                shutil.copyfileobj(r.raw, f)
        import tags
        from analyze import FF
        meta['artist'], meta['title'], tag = tags.about(tags.read(FF, src), job['title'])
        if tag:
            meta['tag'] = tag
    out = os.path.join(tmp, 'out')
    secs = Apart().run('analyze', src, out, meta, say=progress)
    names = sorted(os.listdir(out), key=lambda n: n == 'song.json')  # song.json sist: då finns resten redan
    for k, n in enumerate(names):
        progress('Laddar upp', 92 + k)

        def send():
            with open(os.path.join(out, n), 'rb') as f:
                requests.put(f"{URL}/worker/song/{job['songId']}/{n}", data=f, headers={**HEAD, 'X-Job': job['id']}, timeout=600).raise_for_status()
        stubborn(send)
    return secs


def shelf(job):
    """Läser hela Spotify-listan vid sidan av, så att ingen som söker behöver vänta på den"""
    try:
        r = playlist(job['list'], alive=lambda n: post(job['id'], 'progress', step=f'{n} låtar', pct=50))
        print(f"Spotify-listan: {len(r['tracks'])} av {r['all']} låtar")
        stubborn(lambda: post(job['id'], 'done', result=r))
    except Exception as e:
        print('Spotify-listan gick inte att läsa:', e)
        try:
            post(job['id'], 'fail', error=str(e)[:280] or type(e).__name__)
        except requests.RequestException:
            pass


def handle(job):
    if job['kind'] == 'search':
        if job.get('list'):
            return threading.Thread(target=shelf, args=(job,), daemon=True).start()
        if job.get('lyrics'):
            q = job['lyrics']
            lines, score = find(q['artist'], q['title'], q['duration'], q['heard'])
            return post(job['id'], 'done', result={'lines': lines, 'score': round(score, 2)})
        return post(job['id'], 'done', result=search(job['q']))
    state, stop = ['Startar'], threading.Event()
    clock = Clock(os.path.join(HERE, 'models', 'steg.json'), job.get('duration'), power.now['level'], me['speed'] / 0.42)

    def tell(**more):
        pct, left = clock.view()
        say(f"Gör {job['title'][:60]}, {pct} %")
        return post(job['id'], 'progress', step=state[0], pct=pct, left=left, **more)['ok']

    def progress(step, pct=0):
        if not step:  # hur stor del av steget som är klar
            return clock.within(pct)
        state[0] = step
        clock.step(step)
        print(f"  {clock.view()[0]:3d} % {step}")
        try:
            ok = tell()
        except requests.RequestException:
            return
        if not ok:
            raise RuntimeError('Servern har gett låten till en annan dator')

    def beat():  # varje ny procent visas direkt, och servern ser att vi lever under långa steg
        shown, last = 0, time.time()
        while not stop.wait(1):
            clock.speed(power.now['level'])
            long = time.time() - last > 15
            if not long and clock.view()[0] == shown:
                continue
            shown = clock.view()[0]
            if long:
                last = time.time()
                faulthandler.dump_traceback_later(600, exit=True)  # står hela programmet still avslutas det ändå
            try:
                g = smi() if long and me['gpu'] else None  # visar i serverns logg om ett spel har tagit grafikkortets minne
                ok = tell(free=g[2] if g else None)
            except (requests.RequestException, ValueError):
                continue
            if not ok and not stop.wait(60):  # servern har tagit låten, men analysen kommer inte loss själv
                restart(f'Analysen fastnade på "{state[0]}"')
        faulthandler.cancel_dump_traceback_later()
    threading.Thread(target=beat, daemon=True).start()
    tmp = tempfile.mkdtemp(prefix='karaokay-')
    print(f"Analyserar {job['title']}")
    busy.set()
    try:
        secs = song(job, tmp, progress)
        clock.done()
    finally:
        busy.clear()
        stop.set()
        shutil.rmtree(tmp, ignore_errors=True)
        say('Ledig')
    stubborn(lambda: post(job['id'], 'done', result=None, secs=secs))


def loop(kind):
    down = False
    while True:
        try:
            r = requests.post(f'{URL}/worker/next/{kind}', json=me, headers=HEAD, timeout=30)
            if r.status_code == 410:
                print('Datorn är bortkopplad från servern')
                os._exit(REMOVED)
            if r.status_code == 403:
                print('Servern godkänner inte WORKER_KEY')
                time.sleep(30)
                continue
            r.raise_for_status()
            power.use(r.headers.get('X-Power'))
            job = r.json()
            if down and not busy.is_set():
                say('Ledig')
            down = False
        except (requests.RequestException, ValueError):
            if not down:
                print('Väntar på servern ...')
                if not busy.is_set():  # mitt i en låt fortsätter den visas
                    say('Får inte kontakt med spelet')
            down = True
            time.sleep(2)
            continue
        if not job:
            if HOME and kind == 'song' and time.time() - born > 3 * 86400:  # runner.py förnyar yt-dlp vid omstart
                os._exit(UPDATED)
            continue
        try:
            if job['kind'] == 'update':
                if HOME:
                    update()
                time.sleep(30)
                continue
            handle(job)
        except Exception as e:
            msg = re.sub(r'\x1b\[[0-9;]*m', '', str(e))[:280] or type(e).__name__
            print('Fel:', msg)
            try:
                post(job['id'], 'fail', error=msg)
            except (requests.RequestException, KeyError):
                time.sleep(5)


if __name__ == '__main__':
    if not KEY:
        sys.exit('WORKER_KEY saknas')
    try:  # stör inte den som använder datorn
        import psutil
        psutil.Process().nice(getattr(psutil, 'BELOW_NORMAL_PRIORITY_CLASS', 10))
    except Exception:
        pass
    me['v'] = version()
    if HOME:
        say('Startar')
        tray()
    threading.Thread(target=serve, args=(URL, HEAD, NAME, HOME or HERE, HOME or os.path.expanduser('~'), lambda: not busy.is_set() and me['load'] < 0.5 and power.now['level'] != 'off'), daemon=True).start()
    measure_speed()
    threading.Thread(target=watch, daemon=True).start()
    print(f'Analysdatorn är igång mot {URL}')
    say('Ledig')
    threading.Thread(target=loop, args=('search',), daemon=True).start()
    loop('song')
