"""Låtbiblioteket på den här datorn: tar emot, lämnar ut och raderar ljudfiler åt servern.

Filerna ligger alltid i en egen mapp som heter Karaokay-låtar. Bara de filnamn som spelet använder rörs, aldrig något annat i mappen.
"""
import hashlib, json, os, re, shutil, sys, threading, time
import requests
from pitch import Pitch
from retune import Retune
from takes import Takes

MEDIA = ('backing.ogg', 'vocals.ogg', 'backing.wav', 'vocals.wav', 'ref_b.pcm', 'ref_v.pcm')
FOLDER, MARK = 'Karaokay-låtar', '.karaokay'


def digest(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while c := f.read(1 << 20):
            h.update(c)
    return h.hexdigest()


class Library:
    def __init__(self, base, default):
        self.conf, self.lock, self.error, self.failed = os.path.join(base, 'lagring.json'), threading.Lock(), '', None
        self.d = {'place': '', 'old': []}
        self.default = os.path.join(default, FOLDER)
        try:
            with open(self.conf, encoding='utf8') as f:
                self.d.update(json.load(f))
        except FileNotFoundError:
            pass

    def save(self):
        with open(self.conf + '.ny', 'w', encoding='utf8') as f:
            json.dump(self.d, f, ensure_ascii=False)
        os.replace(self.conf + '.ny', self.conf)

    def there(self, place):
        return os.path.isfile(os.path.join(place, MARK))

    def lost(self):
        """Mappen har funnits men går inte att nå, till exempel för att disken är urkopplad"""
        return bool(self.d['place']) and not self.there(self.d['place'])

    def use(self, want):
        """Ser till att mappen finns. En ny plats skapas, men en gammal som är borta ersätts aldrig med en tom."""
        want = (want or '').strip()
        to = os.path.normpath(want) if want else self.d['place'] or self.default
        if want and os.path.basename(to) != FOLDER:
            to = os.path.join(to, FOLDER)
        same = self.d['place'] and os.path.normcase(to) == os.path.normcase(self.d['place'])
        try:
            if same:
                self.error = f"{to} går inte att nå. Är disken ansluten?" if self.lost() else ''
                return
            if not os.path.isabs(to):
                raise OSError('skriv hela sökvägen')
            os.makedirs(to, exist_ok=True)
            with open(os.path.join(to, MARK), 'a', encoding='utf8'):
                pass
            with self.lock:
                self.d['old'] = [p for p in self.d['old'] + [self.d['place']] if p and os.path.normcase(p) != os.path.normcase(to)]
                self.d['place'] = to
                self.save()
            self.error = ''
        except OSError as e:
            self.error = f'{to} går inte att använda: {e.strerror or e}'

    def folder(self, song):
        if not re.fullmatch(r'[\w-]{1,64}', song, flags=re.A):
            raise ValueError('Ogiltig låt')
        for p in [self.d['place'], *self.d['old']]:
            if p and os.path.isdir(os.path.join(p, song)):
                return os.path.join(p, song)
        return None

    def wipe(self, path):
        for n in MEDIA:
            for x in (n, n + '.part'):
                if os.path.exists(os.path.join(path, x)):
                    os.remove(os.path.join(path, x))
        try:
            os.rmdir(path)  # lyckas bara om mappen är tom
        except OSError:
            pass

    def move_one(self):
        """Flyttar en låt från en tidigare mapp. Ger False när allt är flyttat."""
        with self.lock:
            for old in list(self.d['old']):
                if not self.there(old) or self.lost():
                    continue
                for s in sorted(os.listdir(old)):
                    a, b = os.path.join(old, s), os.path.join(self.d['place'], s)
                    files = [n for n in MEDIA if os.path.isfile(os.path.join(a, n))] if os.path.isdir(a) else []
                    if not files:
                        continue
                    if not os.path.isdir(b):  # finns den redan på nya platsen är den nyare
                        tmp = b + '.flyttas'
                        shutil.rmtree(tmp, ignore_errors=True)
                        os.makedirs(tmp)
                        for n in files:
                            shutil.copyfile(os.path.join(a, n), os.path.join(tmp, n))
                            if digest(os.path.join(a, n)) != digest(os.path.join(tmp, n)):
                                raise OSError(f'{s} gick inte att kopiera')
                        os.rename(tmp, b)
                    self.wipe(a)
                    return True
                self.d['old'].remove(old)
                self.save()
                os.remove(os.path.join(old, MARK))
                try:
                    os.rmdir(old)
                except OSError:
                    pass
        return False

    def mover(self):
        while True:
            try:
                more = self.move_one()
            except OSError as e:
                print('Fel vid flytt av låtar:', e)
                more = False
            time.sleep(0.01 if more else 5)

    def info(self):
        p = self.d['place'] or self.default
        at = p
        while at and not os.path.isdir(at) and os.path.dirname(at) != at:
            at = os.path.dirname(at)
        try:
            free = shutil.disk_usage(at).free
        except OSError:
            free = 0
        return {'place': p, 'free': free, 'error': self.error, 'lost': self.lost()}


def work(lib, takes, url, head, job):
    """Utför en sak åt servern och ger svaret"""
    base = f"{url}/worker/files/{job['id']}"
    if job['op'] in ('take', 'forget'):
        if lib.lost() or not lib.d['place']:
            raise RuntimeError('Mappen går inte att nå')
        return takes.receive(job['song'], job['files'], base, head) if job['op'] == 'take' else takes.forget()
    with lib.lock:
        if lib.lost():
            raise RuntimeError(f"{lib.d['place']} går inte att nå. Är disken ansluten?")
        if job['op'] == 'check':
            ok = []
            for s, files in job['songs'].items():
                d = lib.folder(s)
                if d and all(n in MEDIA and os.path.isfile(os.path.join(d, n)) and os.path.getsize(os.path.join(d, n)) == f['size'] and digest(os.path.join(d, n)) == f['sha'] for n, f in files.items()):
                    ok.append(s)
            return ok
        if job['op'] == 'del':
            for s in job['songs']:
                while d := lib.folder(s):
                    lib.wipe(d)
                    if os.path.isdir(d):  # något annat ligger kvar i mappen
                        break
            return None
        files = job['files']
        if not files or any(n not in MEDIA for n in files):
            raise RuntimeError('Okänd fil')
        if job['op'] == 'get':
            d = lib.folder(job['song'])
            for n in files:
                if not d or not os.path.isfile(os.path.join(d, n)):
                    raise RuntimeError('Låten saknas på datorn')
                with open(os.path.join(d, n), 'rb') as f:
                    requests.put(f'{base}/{n}', data=f, headers=head, timeout=600).raise_for_status()
            return None
        if job['op'] == 'put':
            if lib.error or not lib.d['place']:
                raise RuntimeError(lib.error or 'Ingen mapp är vald')
            lib.folder(job['song'])  # kontrollerar namnet
            d = os.path.join(lib.d['place'], job['song'])
            os.makedirs(d, exist_ok=True)
            try:
                for n, f in files.items():
                    p = os.path.join(d, n)
                    if os.path.isfile(p) and os.path.getsize(p) == f['size'] and digest(p) == f['sha']:
                        continue
                    h = hashlib.sha256()
                    with requests.get(f'{base}/{n}', headers=head, stream=True, timeout=60) as r, open(p + '.part', 'wb') as out:
                        r.raise_for_status()
                        for c in r.iter_content(1 << 18):
                            h.update(c)
                            out.write(c)
                        out.flush()
                        os.fsync(out.fileno())  # servern raderar sin kopia när vi svarar
                    if h.hexdigest() != f['sha']:
                        raise RuntimeError('Filen kom inte fram hel')
                    os.replace(p + '.part', p)
            finally:
                for n in files:
                    if os.path.exists(os.path.join(d, n + '.part')):
                        os.remove(os.path.join(d, n + '.part'))
            for n in MEDIA:  # rester från en äldre version av låten
                if n not in files and os.path.exists(os.path.join(d, n)):
                    os.remove(os.path.join(d, n))
            return None
    raise RuntimeError('Datorn behöver uppdateras')


def serve(url, head, name, base, default, idle=lambda: True):
    try:
        lib = Library(base, default)
    except (OSError, ValueError) as e:
        print('Låtbiblioteket gick inte att öppna:', e)  # hellre inget bibliotek än ett tomt
        return
    threading.Thread(target=lib.mover, daemon=True).start()
    takes = Takes(lib, base, idle)
    threading.Thread(target=takes.loop, args=(url, head), daemon=True).start()
    from apart import Apart
    calm = Retune(lib, idle)
    calm.make, calm.beat = (lambda *a: Apart().run('tones', *a)), (lambda *a: Apart().run('pace', *a))
    threading.Thread(target=calm.loop, args=(url, head), daemon=True).start()
    threading.Thread(target=Pitch(lib, apart=Apart(180)).loop, args=(url, head), daemon=True).start()
    while True:
        try:
            r = requests.post(f'{url}/worker/files/next', json={'name': name, 'takes': takes.count, **lib.info()}, headers=head, timeout=30)
            if r.status_code in (403, 404, 410):  # borttagen, eller en server utan den här funktionen
                time.sleep(30)
                continue
            r.raise_for_status()
            x = r.json()
        except (requests.RequestException, ValueError):
            time.sleep(2)
            continue
        if x.get('store') or lib.d['place']:
            lib.use(x.get('want'))
        job = x.get('job')
        if not job:
            continue
        stop, answer = threading.Event(), {}

        def beat():
            while not stop.wait(10):
                try:
                    requests.post(f"{url}/worker/files/{job['id']}/alive", json={}, headers=head, timeout=20)
                except requests.RequestException:
                    pass
        threading.Thread(target=beat, daemon=True).start()
        try:
            answer['result'] = work(lib, takes, url, head, job)
        except Exception as e:
            print('Fel i låtbiblioteket:', e)
            answer['error'] = ('Kontakten bröts under överföringen' if isinstance(e, requests.RequestException) else e.strerror if isinstance(e, OSError) and e.strerror else str(e))[:200] or type(e).__name__
        finally:
            stop.set()
        for _ in range(5):
            try:
                requests.post(f"{url}/worker/files/{job['id']}/done", json=answer, headers=head, timeout=20)
                break
            except requests.RequestException:
                time.sleep(2)


if __name__ == '__main__':  # för tester: bara biblioteket, utan analys
    k, n, b = os.environ['WORKER_KEY'], sys.argv[1], sys.argv[2]
    serve(os.environ['KARAOKAY_URL'].rstrip('/'), {'Authorization': f'Bearer {k}', 'X-Dator': n}, n, b, b)
