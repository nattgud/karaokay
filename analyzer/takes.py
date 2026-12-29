"""Inspelningarna: mikrofonljudet från låtar som sjungits. Spelet lär sig av det, och raderar det så fort det är genomlyssnat.

Filerna ligger i mappen Karaokay-inspelningar bredvid låtarna. Till servern skickas bara siffror, aldrig ljud.
"""
import calendar, hashlib, json, os, re, shutil, subprocess, sys, threading, time
import requests

FOLDER, DAYS, ROOM = 'Karaokay-inspelningar', 2, 10e9  # hinner datorn inte lyssna försvinner ljudet ändå, efter två dagar eller när det tar mer plats än så
NAME, FILE = re.compile(r'\d{4}(-\d\d){5}-[A-Z0-9]{1,8}'), re.compile(r'(take\.json|\d{1,6}\.mic|svar\.json|sent)(\.part)?')


class Takes:
    def __init__(self, lib, base, idle=lambda: True):
        self.lib, self.idle, self.code, self.lock, self.count, self.bad = lib, idle, os.path.join(base, 'larande'), threading.Lock(), {'n': 0, 'size': 0}, {}

    def roots(self):
        """Mappen vi använder nu, och de vi har använt tidigare"""
        p = self.lib.d['place']
        now = os.path.join(os.path.dirname(p), FOLDER) if p else ''
        return [r for r in dict.fromkeys([now, *self.lib.d.get('takes', [])]) if r]

    def all(self):
        out = []
        for r in self.roots():
            if os.path.isdir(r):
                out += [os.path.join(r, n) for n in os.listdir(r) if NAME.fullmatch(n) and os.path.isdir(os.path.join(r, n))]
        return sorted(out, key=os.path.basename)

    def size(self, d):
        return sum(os.path.getsize(os.path.join(d, f)) for f in os.listdir(d) if FILE.fullmatch(f))

    def wipe(self, d):
        for f in os.listdir(d):
            if FILE.fullmatch(f):
                os.remove(os.path.join(d, f))
        try:
            os.rmdir(d)  # lyckas bara om mappen är tom
            os.rmdir(os.path.dirname(d))
        except OSError:
            pass

    def tidy(self):
        with self.lock:
            left = []
            for d in self.all():
                at = calendar.timegm(time.strptime(os.path.basename(d)[:19], '%Y-%m-%d-%H-%M-%S'))
                if time.time() - at > DAYS * 86400 or os.path.isfile(os.path.join(d, 'sent')):  # sent: genomlyssnad av en äldre version
                    self.wipe(d)
                else:
                    left.append((d, self.size(d)))
            total = sum(s for _, s in left)
            while total > ROOM and left:
                d, s = left.pop(0)
                self.wipe(d)
                total -= s
            self.count = {'n': len(left), 'size': total}

    def forget(self):
        with self.lock:
            for d in self.all():
                self.wipe(d)
            self.count = {'n': 0, 'size': 0}

    def receive(self, name, files, base, head):
        if not NAME.fullmatch(name) or not files or any(not re.fullmatch(r'take\.json|\d{1,6}\.mic', n) for n in files):
            raise RuntimeError('Okänd inspelning')
        root = self.roots()[0]
        d = os.path.join(root, name)
        with self.lock:
            if root not in self.lib.d.get('takes', []):  # byter man mapp ska de gamla fortfarande tas bort i tid
                self.lib.d['takes'] = [*self.lib.d.get('takes', []), root]
                self.lib.save()
            os.makedirs(d, exist_ok=True)
            try:
                for n in sorted(files, key=lambda n: n == 'take.json'):  # take.json sist: då är inspelningen hel
                    r = requests.get(f'{base}/{n}', headers=head, timeout=120)
                    r.raise_for_status()
                    if hashlib.sha256(r.content).hexdigest() != files[n]['sha']:
                        raise RuntimeError('Inspelningen kom inte fram hel')
                    with open(os.path.join(d, n + '.part'), 'wb') as f:
                        f.write(r.content)
                    os.replace(os.path.join(d, n + '.part'), os.path.join(d, n))
            except BaseException:
                self.wipe(d)
                raise
            self.count = {'n': self.count['n'] + 1, 'size': self.count['size'] + self.size(d)}

    # Lyssna igenom
    def program(self, url, head):
        r = requests.get(f'{url}/worker/learn', headers=head, timeout=30)
        r.raise_for_status()
        p = r.json()
        to = os.path.join(self.code, re.sub(r'\W', '', p['v']))
        if not os.path.isdir(to):
            shutil.rmtree(self.code, ignore_errors=True)
            for n, text in p['files'].items():
                if not re.fullmatch(r'(?:[\w-]+/)*[\w-]+\.(?:js|json)', n):
                    raise RuntimeError('Okänd fil i programmet')
                f = os.path.join(to + '.ny', *n.split('/'))
                os.makedirs(os.path.dirname(f), exist_ok=True)
                with open(f, 'w', encoding='utf8', newline='\n') as h:
                    h.write(text)
            os.rename(to + '.ny', to)
        return p['v'], os.path.join(to, *p['main'].split('/'))

    def study(self, d, url, head):
        with open(os.path.join(d, 'take.json'), encoding='utf8') as f:
            song = json.load(f)['song']['id']
        at = self.lib.folder(song)
        if not at:
            return False  # låten är borttagen
        v, main = self.program(url, head)
        deno, node = shutil.which('deno', path=os.path.dirname(sys.executable) + os.pathsep + os.environ.get('PATH', '')), shutil.which('node')
        if not deno and not node:
            raise RuntimeError('Hittar varken deno eller node')
        run = [deno, 'run', '--no-prompt', '--no-remote', '--allow-read=' + ','.join(x.replace(',', ',,') for x in (d, at)), main] if deno else [node, main]
        flags = getattr(subprocess, 'IDLE_PRIORITY_CLASS', 0) | getattr(subprocess, 'CREATE_NO_WINDOW', 0)
        r = subprocess.run([*run, d, at], capture_output=True, text=True, encoding='utf8', timeout=1800, creationflags=flags)
        if r.returncode:
            raise RuntimeError(r.stderr.strip()[-300:] or 'Programmet avbröts')
        out = {**json.loads(r.stdout.strip().splitlines()[-1]), 'v': v, 'take': os.path.basename(d)}
        with open(os.path.join(d, 'svar.json'), 'w', encoding='utf8') as f:
            json.dump(out, f)
        return True

    def step(self, url, head):
        """Gör en sak. Ger True om det kan finnas mer att göra."""
        for d in reversed(self.all()):
            has = lambda n: os.path.isfile(os.path.join(d, n))
            if not has('take.json') or self.bad.get(d, 0) > 2:
                continue
            try:
                if not has('svar.json'):
                    if not self.idle():
                        return False
                    print('Lyssnar igenom en inspelning ...')
                    if not self.study(d, url, head):
                        with self.lock:
                            self.wipe(d)  # låten finns inte kvar, så det finns inget att lära
                        return True
                with open(os.path.join(d, 'svar.json'), encoding='utf8') as f:
                    r = requests.post(f'{url}/worker/learned', json=json.load(f), headers=head, timeout=30)
                r.raise_for_status()
                if r.json().get('again'):  # servern har fått en ny version av programmet
                    os.remove(os.path.join(d, 'svar.json'))
                else:
                    with self.lock:
                        self.wipe(d)
                return True
            except requests.RequestException:
                return False
            except Exception as e:
                self.bad[d] = self.bad.get(d, 0) + 1
                print('Inspelningen gick inte att lyssna igenom:', e)
                return True
        return False

    def loop(self, url, head):
        while True:
            more = False
            try:
                if not self.lib.lost():
                    self.tidy()
                    more = self.step(url, head)
            except Exception as e:
                print('Fel i inspelningarna:', e)
            time.sleep(1 if more else float(os.environ.get('KARAOKAY_TAKES_WAIT', 20)))
