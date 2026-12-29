"""Tonarten: gör en kopia av en låt som ligger högre eller lägre. Hör ihop med server/keys.js.

Trummorna lämnas orörda, resten av musiken och sången flyttas var för sig. Originalet ändras aldrig.
"""
import math, os, tempfile, threading, time
import requests

ROOM = 1500  # MB som måste vara lediga på grafikkortet. Själva delningen tar under 800.
want, held = threading.Event(), threading.Event()  # want: någon väntar på att få sjunga. held: analysen har pausat


def step_aside():
    """Anropas av analysen mellan två steg. Väntar någon på en ny tonart får den grafikkortet först, i högst två minuter."""
    if not want.is_set():
        return
    import torch
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    held.set()
    end = time.time() + 120
    while want.is_set() and time.time() < end:
        time.sleep(0.1)
    held.clear()


def shift(x, semis, voice=False):
    import numpy as np
    from analyze import SR, ff
    how = f"rubberband=pitch={2 ** (semis / 12):.9f}:pitchq=quality:channels=together{':formant=preserved' if voice else ''}"
    y = np.frombuffer(ff(['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', how, '-f', 'f32le', '-'], x.T.astype(np.float32).tobytes()), np.float32).reshape(-1, 2).T
    n = x.shape[1]
    return np.pad(y, ((0, 0), (0, max(0, n - y.shape[1]))))[:, :n]  # exakt lika lång som originalet


def drums(x, say=lambda p: None, wait=180):
    """Trummorna för sig. say får hur stor del som är klar, 0 till 1."""
    want.set()
    try:
        return split(x, say, wait)
    finally:
        want.clear()


def split(x, say, wait):
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    dev, end = 'cpu', time.time() + wait
    while torch.cuda.is_available() and time.time() < end:
        if torch.cuda.mem_get_info()[0] / 2 ** 20 > (900 if held.is_set() else ROOM):
            dev = 'cuda'
            break
        time.sleep(0.3)
    m = get_model('htdemucs')  # en egen modell: analysen kan använda sin samtidigt
    m.eval()
    core, n = (m.models[0] if hasattr(m, 'models') else m), [0, math.ceil(x.shape[1] / 44100 / (7.8 * 0.9))]

    def tick(*_):
        n[0] += 1
        say(min(1, n[0] / n[1]))
    core.register_forward_hook(tick)
    ref = x.mean(0)
    a, s = ref.mean(), ref.std() + 1e-8
    try:
        with torch.no_grad():
            out = apply_model(m, torch.from_numpy((x - a) / s)[None], device=dev, shifts=0, split=True, overlap=0.1)[0]
        return out[m.sources.index('drums')].cpu().numpy() * s
    finally:
        del m, core
        if dev == 'cuda':
            torch.cuda.empty_cache()


class Pitch:
    def __init__(self, lib, drums=drums):
        self.lib, self.drums, self.last = lib, drums, (None, None)  # den senaste låtens trummor: provar man flera tonarter går nästa fortare

    def make(self, back, voc, mark, semis, out, say):
        import numpy as np
        from analyze import decode, encode, pcm16k
        x, v = decode(back), decode(voc)
        say(5)
        if self.last[0] != mark:
            self.last = (mark, self.drums(x, lambda p: say(5 + round(40 * p))).astype(np.float16))
        d = self.last[1].astype(np.float32)
        say(45)
        done = {}
        t = threading.Thread(target=lambda: done.update(v=shift(v, semis, True)), daemon=True)
        t.start()
        y = d + shift(x - d, semis)
        say(65)
        t.join()
        v = done['v']  # KeyError: sången gick inte att flytta
        say(75)
        n = min(y.shape[1], v.shape[1])
        g = min(1, 0.98 / max(np.abs(y).max(), np.abs(y[:, :n] + v[:, :n]).max(), 1e-6))  # får aldrig slå i taket
        y, v = y * g, v * g
        encode(y, os.path.join(out, 'backing.ogg'))
        encode(v, os.path.join(out, 'vocals.ogg'))
        pcm16k(y, os.path.join(out, 'ref_b.pcm'))
        pcm16k(v, os.path.join(out, 'ref_v.pcm'))
        say(85)

    def step(self, url, head):
        r = requests.post(f'{url}/worker/keys/next', json={}, headers=head, timeout=40)
        if r.status_code != 200:  # en server utan tonarter
            time.sleep(60)
            return
        job = r.json()
        if not job:
            return
        base, stop, pct = f"{url}/worker/keys/{job['id']}", threading.Event(), [1]

        def beat():
            while not stop.wait(3):
                try:
                    requests.post(f'{base}/alive', json={'pct': pct[0]}, headers=head, timeout=20)
                except requests.RequestException:
                    pass
        threading.Thread(target=beat, daemon=True).start()
        error = None
        try:
            print(f"Byter tonart på {job['title']}, {job['semis']:+d}")
            with tempfile.TemporaryDirectory(prefix='karaokay-ton-') as tmp:
                d, src = self.lib.folder(job['song']), {}
                for k, n in job['files'].items():  # ljudet ligger här eller på servern
                    n = os.path.basename(n)
                    src[k] = os.path.join(d or tmp, n)
                    if not os.path.isfile(src[k]):
                        src[k] = os.path.join(tmp, 'src-' + n)
                        with requests.get(f'{base}/{k}', headers=head, stream=True, timeout=60) as q, open(src[k], 'wb') as f:
                            q.raise_for_status()
                            for c in q.iter_content(1 << 18):
                                f.write(c)
                self.make(src['backing'], src['vocals'], (job['song'], job['mark']), job['semis'], tmp, lambda p: pct.__setitem__(0, p))
                for i, n in enumerate(('ref_b.pcm', 'ref_v.pcm', 'vocals.ogg', 'backing.ogg')):
                    with open(os.path.join(tmp, n), 'rb') as f:
                        requests.put(f'{base}/{n}', data=f, headers=head, timeout=600).raise_for_status()
                    pct[0] = 88 + 3 * i
        except Exception as e:
            print('Tonarten gick inte att byta:', e)
            error = str(e)[:200] or type(e).__name__
        finally:
            stop.set()
        requests.post(f'{base}/done', json={'error': error}, headers=head, timeout=30)

    def loop(self, url, head):
        while True:
            try:
                self.step(url, head)
            except Exception as e:
                if not isinstance(e, requests.RequestException):
                    print('Fel när en tonart skulle bytas:', e)
                time.sleep(5)
