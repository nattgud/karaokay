"""Ikonen vid klockan i Windows: visar vad analysprogrammet gör och ställer in om det ska starta med Windows.
Startas av worker.py och stängs när runner.py slutar. Använder bara Windows egna funktioner, så inget extra behöver installeras.
"""
import base64, ctypes, hashlib, json, os, subprocess, sys, time, webbrowser, winreg
from ctypes import wintypes as w

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PYW = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
LINK = 'Karaokay analysdator.lnk'
APPROVED = r'Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
ICON = (
    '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'
)


def folder(n):  # 7 = Autostart, 2 = Startmenyn
    b = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, n, None, 0, b)
    return os.path.join(b.value, LINK)


def shortcut(path):
    ps = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:K_LNK);$s.TargetPath=$env:K_EXE;$s.Arguments=$env:K_ARG;$s.WorkingDirectory=$env:K_DIR;$s.Save()"
    env = {**os.environ, 'K_LNK': path, 'K_EXE': PYW, 'K_ARG': f'"{os.path.join(HERE, "runner.py")}"', 'K_DIR': ROOT}
    subprocess.run(['powershell', '-NoProfile', '-Command', ps], env=env, creationflags=HIDDEN, timeout=60, capture_output=True)
    return os.path.exists(path)


def config():
    with open(os.path.join(ROOT, 'config.json'), encoding='utf-8-sig') as f:
        return json.load(f)


def autostart():
    if not os.path.exists(folder(7)):
        return False
    try:  # avstängd i Windows egen lista (Aktivitetshanteraren)?
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPROVED) as k:
            return not winreg.QueryValueEx(k, LINK)[0][0] & 1
    except (OSError, IndexError, TypeError):
        return True


def set_autostart(on):
    path = folder(7)
    if not on:
        if os.path.exists(path):
            os.remove(path)
        return not os.path.exists(path)
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPROVED, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, LINK)
    except OSError:
        pass
    if not shortcut(path):
        return False
    c = config()
    if c.get('start') != path:  # avinstallationen tar bort genvägen som står här
        f = os.path.join(ROOT, 'config.json')
        with open(f + '.new', 'w', encoding='utf8') as o:
            json.dump({**c, 'start': path}, o)
        os.replace(f + '.new', f)
    return True


def doing():
    try:
        with open(os.path.join(HERE, 'status'), encoding='utf8') as f:
            return f.read().strip() or 'Startar'
    except OSError:
        return 'Startar'


LEVELS = [('full', 'Full fart'), ('half', 'Halv fart'), ('low', 'Låg fart'), ('off', 'Pausad')]


def level():
    try:
        with open(os.path.join(HERE, 'power'), encoding='utf8') as f:
            return f.read().strip() or 'full'
    except OSError:
        return 'full'


def set_level(v):
    """Sparas på servern, så att adminpanelen visar samma sak. Analysen får veta det inom en kvart minut."""
    import requests
    c = config()
    requests.post(c['url'].rstrip('/') + '/worker/power', json={'level': v}, headers={'Authorization': 'Bearer ' + c['key']}, timeout=8).raise_for_status()
    with open(os.path.join(HERE, 'power'), 'w', encoding='utf8') as f:
        f.write(v)


def runners():
    import psutil
    want, out = os.path.join(HERE, 'runner.py').lower(), []
    for p in psutil.process_iter(['name']):
        try:
            if (p.info['name'] or '').lower() in ('pythonw.exe', 'python.exe') and any(a.lower() == want for a in p.cmdline()):
                out.append(p)
        except psutil.Error:
            pass
    return out


def show_icon():
    """Windows 11 gömmer nya ikoner bakom pilen. Lyft fram den en gång, men rör inget användaren har valt själv."""
    exe = ctypes.create_unicode_buffer(1024)
    ctypes.windll.kernel32.GetModuleFileNameW(None, exe, 1024)
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Control Panel\NotifyIconSettings') as top:
            for i in range(winreg.QueryInfoKey(top)[0]):
                with winreg.OpenKey(top, winreg.EnumKey(top, i), 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as k:
                    v = {winreg.EnumValue(k, n)[0]: winreg.EnumValue(k, n)[1] for n in range(winreg.QueryInfoKey(k)[1])}
                    if str(v.get('InitialTooltip', '')).startswith('Karaokay') and os.path.basename(str(v.get('ExecutablePath', ''))).lower() == os.path.basename(exe.value).lower():
                        if 'IsPromoted' not in v:
                            winreg.SetValueEx(k, 'IsPromoted', 0, winreg.REG_DWORD, 1)
                        return True
    except OSError:
        pass
    return False


LRESULT = ctypes.c_ssize_t
PROC = ctypes.WINFUNCTYPE(LRESULT, w.HWND, w.UINT, w.WPARAM, w.LPARAM)


class WNDCLASS(ctypes.Structure):
    _fields_ = [('style', w.UINT), ('proc', PROC), ('a', ctypes.c_int), ('b', ctypes.c_int), ('inst', w.HINSTANCE), ('icon', w.HANDLE), ('cursor', w.HANDLE), ('brush', w.HANDLE), ('menu', w.LPCWSTR), ('name', w.LPCWSTR)]


class NID(ctypes.Structure):
    _fields_ = [('size', w.DWORD), ('hwnd', w.HWND), ('id', w.UINT), ('flags', w.UINT), ('msg', w.UINT), ('icon', w.HANDLE), ('tip', w.WCHAR * 128), ('state', w.DWORD), ('mask', w.DWORD),
                ('info', w.WCHAR * 256), ('ver', w.UINT), ('title', w.WCHAR * 64), ('iflags', w.DWORD), ('guid', ctypes.c_byte * 16), ('balloon', w.HANDLE)]


def main():
    import msvcrt
    lock = open(os.path.join(HERE, 'tray.lock'), 'w')
    try:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)  # bara en ikon
    except OSError:
        return
    u, s = ctypes.WinDLL('user32'), ctypes.WinDLL('shell32')
    k32 = ctypes.WinDLL('kernel32')
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)  # skarp text i menyn
    except (OSError, AttributeError):
        pass
    k32.GetModuleHandleW.restype, k32.GetModuleHandleW.argtypes = w.HMODULE, [w.LPCWSTR]
    u.DefWindowProcW.restype, u.DefWindowProcW.argtypes = LRESULT, [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
    u.CreateWindowExW.restype = w.HWND
    u.CreateWindowExW.argtypes = [w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD] + [ctypes.c_int] * 4 + [w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID]
    u.CreateIconFromResourceEx.restype = w.HANDLE
    u.CreateIconFromResourceEx.argtypes = [ctypes.c_char_p, w.DWORD, w.BOOL, w.DWORD, ctypes.c_int, ctypes.c_int, w.UINT]
    u.CreatePopupMenu.restype = w.HMENU
    u.AppendMenuW.argtypes = [w.HMENU, w.UINT, ctypes.c_size_t, w.LPCWSTR]
    u.TrackPopupMenu.argtypes = [w.HMENU, w.UINT, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.HWND, w.LPVOID]
    u.DestroyMenu.argtypes = [w.HMENU]
    u.SetForegroundWindow.argtypes = [w.HWND]
    u.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
    u.SetTimer.argtypes = [w.HWND, ctypes.c_size_t, w.UINT, w.LPVOID]
    u.MessageBoxW.argtypes = [w.HWND, w.LPCWSTR, w.LPCWSTR, w.UINT]
    s.Shell_NotifyIconW.argtypes = [w.DWORD, ctypes.POINTER(NID)]

    png = base64.b64decode(''.join(ICON))
    icon = u.CreateIconFromResourceEx(png, len(png), True, 0x30000, u.GetSystemMetrics(49), u.GetSystemMetrics(50), 0)
    reborn = u.RegisterWindowMessageW('TaskbarCreated')  # Utforskaren har startat om
    with open(__file__, 'rb') as f:
        mine = hashlib.sha256(f.read()).digest()
    st = {'tip': '', 'n': 0, 'run': [], 'lost': 0, 'shown': False, 'open': False}

    def tip():
        return f'Karaokay: {doing()}'[:127]

    def put(op, hwnd):
        st['tip'] = tip()
        n = NID(size=ctypes.sizeof(NID), hwnd=hwnd, id=1, flags=7, msg=0x8001, icon=icon, tip=st['tip'])
        return s.Shell_NotifyIconW(op, ctypes.byref(n))

    def box(text, flags):
        return u.MessageBoxW(None, text, 'Karaokay', flags | 0x50000)  # överst

    def leave(hwnd):
        put(2, hwnd)
        lock.close()

    def quit_all(hwnd):
        import psutil
        text = 'Vill du stänga analysprogrammet?'
        try:
            with open(os.path.join(ROOT, 'lagring.json'), encoding='utf-8-sig') as f:
                if json.load(f).get('place'):
                    text += '\n\nSpelets låtar ligger på den här datorn. De går inte att sjunga förrän programmet är igång igen.'
        except (OSError, ValueError, AttributeError):
            pass
        text += f'\n\nDu startar det igen från startmenyn: {LINK[:-4]}.'
        if box(text, 0x24) != 6:
            return
        me, all_ = os.getpid(), []
        for r in runners():  # runner.py först, annars startar den programmet på nytt
            try:
                all_ += [r] + r.children(recursive=True)
            except psutil.Error:
                pass
        mine_too = {me} | {p.pid for p in psutil.Process().parents()[:1]}  # python.exe i venv startar den riktiga
        for p in all_:
            try:
                if p.pid not in mine_too:
                    p.kill()
            except psutil.Error:
                pass
        leave(hwnd)
        os._exit(0)

    def menu(hwnd):
        m, on = u.CreatePopupMenu(), autostart()
        u.AppendMenuW(m, 0x2, 0, doing().replace('&', '&&'))
        u.AppendMenuW(m, 0x800, 0, None)
        u.AppendMenuW(m, 0x8 if on else 0, 1, 'Starta med Windows')
        sub, cur = u.CreatePopupMenu(), level()
        for i, (k, name) in enumerate(LEVELS):
            u.AppendMenuW(sub, 0x8 if k == cur else 0, 10 + i, name)
        u.AppendMenuW(m, 0x10, sub, 'Så mycket får datorn användas')
        u.AppendMenuW(m, 0, 2, 'Öppna adminpanelen')
        u.AppendMenuW(m, 0x800, 0, None)
        u.AppendMenuW(m, 0, 3, 'Stäng analysprogrammet')
        p = w.POINT()
        u.GetCursorPos(ctypes.byref(p))
        u.SetForegroundWindow(hwnd)  # annars stängs inte menyn när man klickar bredvid
        c = u.TrackPopupMenu(m, 0x100 | 0x2, p.x, p.y, 0, hwnd, None)
        u.PostMessageW(hwnd, 0, 0, 0)
        u.DestroyMenu(m)
        if c == 1:
            try:
                ok = set_autostart(not on)
            except (OSError, ValueError, subprocess.SubprocessError):
                ok = False
            if not ok:
                box('Det gick inte att ändra autostarten.', 0x30)
        elif c == 2:
            webbrowser.open(config()['url'].rstrip('/') + '/admin.html#pcs')
        elif c == 3:
            quit_all(hwnd)
        elif c >= 10:
            try:
                set_level(LEVELS[c - 10][0])
            except Exception as e:
                print('Farten:', e, flush=True)
                box('Det gick inte att nå spelet. Försök igen om en stund.', 0x30)

    def tick(hwnd):
        st['n'] += 1
        if tip() != st['tip'] and not put(1, hwnd):
            put(0, hwnd)
        if not st['shown'] and st['n'] < 30:
            st['shown'] = show_icon()
        if st['n'] % 5:
            return
        with open(__file__, 'rb') as f:
            new = hashlib.sha256(f.read()).digest()
        if new != mine:  # programmet har uppdaterats
            leave(hwnd)
            subprocess.Popen([PYW, os.path.abspath(__file__)], cwd=ROOT)
            os._exit(0)
        if not any(p.is_running() for p in st['run']):
            st['run'] = runners()
            st['lost'] = 0 if st['run'] else st['lost'] + 1
            if st['lost'] >= 3:
                leave(hwnd)
                os._exit(0)

    @PROC
    def proc(hwnd, msg, wp, lp):
        try:
            if msg == 0x8001 and lp in (0x202, 0x205) and not st['open']:
                st['open'] = True
                try:
                    menu(hwnd)
                finally:
                    st['open'] = False
                return 0
            if msg == 0x113:
                tick(hwnd)
                return 0
            if msg == reborn:
                put(0, hwnd)
                return 0
        except Exception as e:
            print('Ikonen:', e, flush=True)
        return u.DefWindowProcW(hwnd, msg, wp, lp)

    inst = k32.GetModuleHandleW(None)
    c = WNDCLASS(proc=proc, inst=inst, name='KaraokayIkon')
    u.RegisterClassW(ctypes.byref(c))
    hwnd = u.CreateWindowExW(0, 'KaraokayIkon', 'Karaokay', 0, 0, 0, 0, 0, None, None, inst, None)
    for _ in range(60):  # vid inloggning kan aktivitetsfältet dröja
        if put(0, hwnd):
            break
        time.sleep(1)
    try:
        if not os.path.exists(folder(2)):  # så att programmet går att starta igen
            shortcut(folder(2))
    except (OSError, subprocess.SubprocessError):
        pass
    u.SetTimer(hwnd, 1, 2000, None)
    m = w.MSG()
    while u.GetMessageW(ctypes.byref(m), None, 0, 0) > 0:
        u.TranslateMessage(ctypes.byref(m))
        u.DispatchMessageW(ctypes.byref(m))


if __name__ == '__main__':
    main()
