"""Håller analysprogrammet igång i bakgrunden på en kopplad dator. Startas av Windows vid inloggning (se install.ps1)."""
import json, os, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REMOVED, UPDATED = 76, 75


def source():
    with open(os.path.abspath(__file__), 'rb') as f:
        return f.read()


def main():
    import msvcrt
    mine = source()
    lock = open(os.path.join(ROOT, 'lock'), 'w')
    try:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)  # bara en i taget
    except OSError:
        return
    with open(os.path.join(ROOT, 'config.json'), encoding='utf-8-sig') as f:
        c = json.load(f)
    env = {**os.environ, 'KARAOKAY_URL': c['url'], 'WORKER_KEY': c['key'], 'KARAOKAY_HOME': ROOT, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUNBUFFERED': '1'}
    log = os.path.join(ROOT, 'logg.txt')
    fresh = os.path.join(ROOT, 'yt-dlp.txt')
    while True:
        # YouTube ändrar sig ofta, så hämtningsprogrammet förnyas var tredje dag
        if not os.path.exists(fresh) or time.time() - os.path.getmtime(fresh) > 3 * 86400:
            try:
                ok = subprocess.run([os.path.join(ROOT, 'uv.exe'), 'pip', 'install', '-U', '--python', sys.executable, 'yt-dlp[default]'], capture_output=True, timeout=300, creationflags=subprocess.CREATE_NO_WINDOW).returncode == 0
            except (OSError, subprocess.SubprocessError):
                ok = False
            if ok:
                open(fresh, 'w').close()
        if os.path.exists(log) and os.path.getsize(log) > 2e6:
            os.replace(log, log + '.old')
        with open(log, 'a', encoding='utf8') as f:
            code = subprocess.run([os.path.join(os.path.dirname(sys.executable), 'python.exe'), os.path.join(ROOT, 'app', 'worker.py')], env=env, stdout=f, stderr=f, creationflags=subprocess.CREATE_NO_WINDOW).returncode
        if code == REMOVED:  # borttagen i spelet: starta inte igen
            try:
                os.remove(c['start'])
            except (OSError, KeyError):
                pass
            return
        if code == UPDATED and source() != mine:  # även den här filen har uppdaterats
            lock.close()
            subprocess.Popen([sys.executable, os.path.abspath(__file__)], cwd=ROOT)
            return
        time.sleep(1 if code == UPDATED else 10)


main()
