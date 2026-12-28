"""Räknar om tonerna i låtar som analyserades innan huvudsångaren kunde skiljas från kören.

Ljudet finns redan i låtbiblioteket, så inget laddas ner igen. En låt i taget, när datorn är ledig. Bara tonerna skickas till servern.
"""
import os, threading, time
import requests


def gpu():
    try:
        import torch
        return torch.cuda.is_available()
    except Exception:
        return False


def tones(vocals, backing, tuning, pcs, heard, lyrics):
    """Ger { notes, contour } för melodin som huvudsångaren sjunger"""
    import numpy as np
    from analyze import SR, contour, decode
    from lead import melody
    voc, back = decode(vocals), decode(backing)
    n = min(voc.shape[1], back.shape[1])
    notes, midi = melody(voc[:, :n] + back[:, :n], voc[:, :n], SR, None, tuning, set(pcs), heard, lyrics)
    return {'notes': notes, 'contour': contour(midi)}


def pace(vocals, backing, beats):
    """Ger { beats, bpm } om tempot ändras under låten, annars tomt"""
    from pace import again
    return again(vocals, backing, beats)


class Retune:
    def __init__(self, lib, idle):
        self.lib, self.idle, self.make, self.beat = lib, idle, tones, pace

    def step(self, url, head):
        """Räknar om en låt. Ger True om det kan finnas fler."""
        r = requests.get(f'{url}/worker/retune', headers=head, timeout=30)
        if r.status_code != 200:
            return False
        s = r.json()
        if not s:
            return False
        out = {'id': s['id'], 'v': s['v'], **({'kind': s['kind']} if s.get('kind') else {})}
        d = self.lib.folder(s['id'])
        files = [os.path.join(d or '', f) for f in ('vocals.ogg', 'backing.ogg')]
        if not d or not all(os.path.isfile(f) for f in files):
            out['error'] = 'Ljudet saknas'
        else:
            print(f"{'Kontrollerar takten' if s.get('kind') else 'Förfinar tonerna'} i {s['title']} ...")
            late = threading.Timer(1800, self.stuck, (url, head, out))
            late.daemon = True
            late.start()
            try:
                out.update(self.beat(*files, s['beats']) if s.get('kind') else self.make(*files, s['tuning'], s['pcs'], s['heard'], s['lyrics']))
            except requests.RequestException:  # modellen gick inte att hämta: försök igen senare
                raise
            except Exception as e:
                print('Tonerna gick inte att förfina:', e)
                out['error'] = str(e)[:200] or type(e).__name__
            finally:
                late.cancel()
        requests.post(f'{url}/worker/retuned', json=out, headers=head, timeout=60).raise_for_status()
        return True

    def stuck(self, url, head, out):
        """Hoppar över låten och startar om programmet"""
        print('Tonerna tog orimligt lång tid - startar om', flush=True)
        try:
            requests.post(f'{url}/worker/retuned', json={'id': out['id'], 'v': out['v'], 'kind': out.get('kind'), 'error': 'Tog för lång tid'}, headers=head, timeout=60)
        finally:
            os._exit(75)

    def loop(self, url, head):
        time.sleep(60)  # nyss startad: låt det viktiga komma först
        if not gpu():
            return  # utan grafikkort tar varje låt för lång tid
        while True:
            more = False
            try:
                more = not self.lib.lost() and bool(self.lib.d['place']) and self.idle() and self.step(url, head)
            except Exception as e:
                if not isinstance(e, requests.RequestException):
                    print('Fel när toner skulle förfinas:', e)
            time.sleep(5 if more else 120)
