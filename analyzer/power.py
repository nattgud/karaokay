"""Hur mycket av datorn analysen får använda. Väljs i adminpanelen eller i ikonen vid klockan.

Processorn begränsas till en del av kärnorna. Grafikkortet får vila mellan stegen, så att annat hinner före. Resultatet blir detsamma, det tar bara längre tid.
"""
import os, sys, threading, time

import pitch

HERE = os.path.dirname(os.path.abspath(__file__))
SHARE = {'full': 1, 'half': 0.5, 'low': 0.25, 'off': 0.25}  # off: gör klart låten den har, tar sedan inga nya
now = {'level': 'full', 'cores': None, 'threads': None, 'hook': False}
mine = threading.local()


def use(level):
    """level kommer med varje svar från servern"""
    if level not in SHARE or level == now['level']:
        return
    now['level'] = level
    print('Fart:', level)
    apply()
    import apart
    apart.level(level)
    try:  # ikonen visar vad som är valt
        with open(os.path.join(HERE, 'power'), 'w', encoding='utf8') as f:
            f.write(level)
    except OSError:
        pass


def cores():
    """Alla kärnor datorn har, även när vi just nu håller oss till några av dem"""
    if now['cores'] is None:
        try:
            import psutil
            now['cores'] = psutil.Process().cpu_affinity()
        except Exception:  # finns inte på alla system
            pass
    return now['cores']


def apply():
    """Anropas också mellan stegen, för trådarna ställs in i den tråd som räknar"""
    share = SHARE[now['level']]
    try:
        import psutil
        p = psutil.Process()
        cores()
        keep = now['cores'][:max(1, round(len(now['cores']) * share))]
        if p.cpu_affinity() != keep:
            p.cpu_affinity(keep)
            p.nice(getattr(psutil, 'BELOW_NORMAL_PRIORITY_CLASS', 10) if share == 1 else getattr(psutil, 'IDLE_PRIORITY_CLASS', 19))
    except Exception as e:  # bara en begränsning: analysen ska gå ändå
        print('Processorn gick inte att begränsa:', e)
    torch = sys.modules.get('torch')
    if not torch or not hasattr(torch, 'get_num_threads'):
        return
    if now['threads'] is None:
        now['threads'] = torch.get_num_threads()
    n = max(1, round(now['threads'] * share))
    if torch.get_num_threads() != n:
        torch.set_num_threads(n)
    if not now['hook'] and torch.cuda.is_available():
        now['hook'] = True
        torch.nn.modules.module.register_module_forward_hook(rest)


def rest(*_):
    """Efter varje bit på grafikkortet: vila så länge att vi bara använder vår del av tiden"""
    share, t = SHARE[now['level']], time.perf_counter()
    if share == 1 or pitch.want.is_set():  # någon väntar på att få sjunga i en ny tonart: då går det för fullt
        mine.t = None
        return
    last = getattr(mine, 't', None)
    if last is None:
        mine.t = t
    elif t - last > 0.02:
        torch = sys.modules['torch']
        if torch.cuda.is_initialized():
            torch.cuda.synchronize()
        time.sleep(min(time.perf_counter() - last, 2) * (1 / share - 1))
        mine.t = time.perf_counter()
