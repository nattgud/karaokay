"""Kör det tunga i ett eget program som stängs efteråt.

AI-verktygen tar flera hundra MB bara av att laddas, och lämnar aldrig tillbaka det så länge programmet är igång. Därför laddas de aldrig i worker.py.
"""
import multiprocessing as mp
import queue, sys, threading
import requests

ctx = mp.get_context('spawn')
want, held = ctx.Event(), ctx.Event()  # se pitch.py. Delas av analysen och den som byter tonart
live = set()


def level(v):
    """En ny fart gäller direkt, även mitt i en låt"""
    for a in list(live):
        a.send('level', v)


class Apart:
    def __init__(self, keep=0):
        self.keep, self.p, self.c, self.timer = keep, None, None, None  # keep: sekunder det får ligga kvar i väntan på mer
        self.lock, self.pen = threading.Lock(), threading.Lock()

    def send(self, *x):
        with self.pen:
            try:
                self.c.send(x)
            except (OSError, AttributeError, ValueError):  # redan stängt
                pass

    def run(self, what, *args, say=None):
        import power
        with self.lock:
            if self.timer:
                self.timer.cancel()
            if not self.p or not self.p.is_alive():
                self.close()
                self.c, far = ctx.Pipe()
                self.p = ctx.Process(target=child, args=(far, want, held, power.now['level'], power.cores()), daemon=True)
                self.p.start()
                far.close()
                live.add(self)
            done = False
            try:
                self.send('do', what, args)
                while True:
                    try:
                        kind, *v = self.c.recv()
                    except (EOFError, OSError):
                        raise RuntimeError('Analysen stängdes oväntat. Minnet kan ha tagit slut.') from None
                    if kind == 'print':
                        print(v[0], end='', flush=True)
                    elif kind == 'say':
                        if say:
                            say(*v)
                    elif kind == 'ok':
                        done = True
                        return v[0]
                    else:
                        raise (requests.RequestException if v[1] else RuntimeError)(v[0])
            finally:
                if done and self.keep:
                    self.timer = threading.Timer(self.keep, self.rest)
                    self.timer.daemon = True
                    self.timer.start()
                else:
                    self.close()

    def rest(self):
        if self.lock.acquire(blocking=False):  # annars har den fått mer att göra
            try:
                self.close()
            finally:
                self.lock.release()

    def close(self):
        live.discard(self)
        if self.p:
            self.p.kill()
            self.p.join(10)
            self.c.close()
        self.p = self.c = None


# Resten körs i det egna programmet

class Out:
    encoding = 'utf-8'

    def __init__(self, send):
        self.to = send

    def write(self, s):
        if s:
            self.to('print', s)
        return len(s)

    def flush(self):
        pass

    def isatty(self):
        return False


def child(c, w, h, lev, cores):
    import os
    pen, todo = threading.Lock(), queue.Queue()

    def send(*x):
        with pen:
            c.send(x)
    sys.stdout = sys.stderr = Out(send)
    import pitch, power
    pitch.want, pitch.held = w, h
    power.now.update(level=lev, cores=cores)
    power.apply()

    def hear():
        try:
            while True:
                kind, *x = c.recv()
                if kind == 'level':
                    power.now['level'] = x[0]
                    power.apply()
                else:
                    todo.put(x)
        except (EOFError, OSError):  # worker.py har stängts
            os._exit(0)
    threading.Thread(target=hear, daemon=True).start()

    def say(*x):
        send('say', *x)
        power.apply()
        if len(x) == 2 and x[0]:  # analysen, mellan två steg
            ease()
            pitch.step_aside()  # någon kan vänta på en ny tonart
    while True:
        what, args = todo.get()
        try:
            r = TASKS[what](say, *args)
        except Exception as e:
            send('fail', str(e) or type(e).__name__, isinstance(e, requests.RequestException))
        else:
            send('ok', r)


def ease():
    """Lämnar tillbaka minnet från det förra steget. Grafikkortets program tar 1 GB när det startar, men använder nästan inget av det sedan."""
    import gc
    gc.collect()
    if sys.platform == 'win32':
        import ctypes
        ctypes.windll.psapi.EmptyWorkingSet(ctypes.c_void_p(-1))


def analyze(say, *args):
    from analyze import analyze
    return analyze(*args, say)['duration']


def tones(say, *args):
    from retune import tones
    return tones(*args)


def pace(say, *args):
    from retune import pace
    return pace(*args)


_pitch = None


def key(say, *args):
    global _pitch
    from pitch import Pitch
    _pitch = _pitch or Pitch(None)  # minns den senaste låtens trummor
    return _pitch.make(*args, say)


def speed(say):
    """Provkör det tyngsta steget. Ger grafikkortets namn och sekunder per sekund musik."""
    import time
    import numpy as np
    import torch
    from analyze import separate
    x = np.random.default_rng(1).normal(0, .1, (2, 44100 * 10)).astype(np.float32)
    hush = lambda *_: None
    separate(x, hush)  # första gången laddas modellen
    a = time.time()
    separate(x, hush)
    return torch.cuda.get_device_name(0) if torch.cuda.is_available() else '', (time.time() - a) / 10


TASKS = {'analyze': analyze, 'tones': tones, 'pace': pace, 'key': key, 'speed': speed}
