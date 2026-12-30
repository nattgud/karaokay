"""Hur långt analysen har kommit, procent för procent, och ungefär hur lång tid som är kvar.

Varje steg får så stor del av procenten som det brukar ta av tiden på den här datorn. Tiderna lärs in av varje färdig låt.
"""
import json, os, time

# Sekunder på ett RTX 2060: fast tid, och tid per minut musik
STEPS = [('Startar', 1, 0), ('Hämtar från YouTube', 12, 0), ('Jämför med studioversionen', 3, 0), ('Läser låten', 2, 0), ('Separerar sång och komp', 6, 3), ('Följer melodin', 1, 4), ('Hittar takt, tonart och ackord', 2, 4),
         ('Lyssnar på ackorden', 8, 1), ('Lyssnar på sångtexten', 5, 7), ('Hämtar sångtexten', 5, 1), ('Skiljer sångaren från kören', 5, 10), ('Sparar', 1, 1.2), ('Laddar upp', 4, 0)]
NAMES = [s[0] for s in STEPS]
SLOW = {'full': 1, 'half': 1.7, 'low': 3, 'off': 3}  # samma som i server/jobs.js


class Clock:
    def __init__(self, path, duration=0, level='full', pace=1, now=time.time):
        """pace: hur mycket långsammare än ett RTX 2060 datorn är. Används tills den har lärt sig."""
        self.path, self.now, self.level, self.dur, self.pace = path, now, level, duration or 240, pace
        self.at, self.since, self.part, self.join, self.top, self.took, self.pure = 0, now(), None, None, 1, {}, True
        try:
            with open(path, encoding='utf8') as f:
                self.known = {k: float(v) for k, v in json.load(f).items() if k in NAMES}
        except (OSError, ValueError, AttributeError, TypeError):
            self.known = {}

    def usual(self, i):
        """Väntad tid för steget, i sekunder"""
        name, a, b = STEPS[i]
        slow = SLOW.get(self.level, 1) if i > 3 and name != 'Laddar upp' else 1
        return max(0.5, (a + b * self.dur / 60) * self.known.get(name, self.pace if b else 1) * slow)

    def step(self, name):
        if name not in NAMES or NAMES.index(name) == self.at:
            return
        i, t = NAMES.index(name), self.now()
        self.took[self.at] = self.took.get(self.at, 0) + t - self.since
        self.at, self.since, self.part, self.join = i, t, None, None

    def within(self, part):
        """Hur stor del av steget som är klar på riktigt, 0 till 1"""
        self.part = (max(0.0, min(1.0, part)), self.now())

    def speed(self, level):
        if level != self.level:
            self.level, self.pure = level, False  # blandade farter säger inget om datorn

    def view(self):
        """(procent, sekunder kvar)"""
        w, gone = [self.usual(i) for i in range(len(STEPS))], self.now() - self.since
        full = w[self.at]
        f = gone / full
        f = f if f < 0.8 else 1 - 0.2 / (1 + (f - 0.8) / 0.2)  # tar det längre än väntat går det saktare, men står aldrig still
        if self.part and self.part[0] > 0.04:  # stegets riktiga tid börjar synas
            p, t = self.part
            full = (t - self.since) / p
            real = min(0.98, max(p, min(gone / max(full, 0.1), p + 0.1)))
            if self.join is None:
                self.join = (min(f, 0.9), min(real, 0.9))
            f, r = self.join  # fortsätt mjukt därifrån siffran var
            f += (1 - f) * max(0, real - r) / (1 - r)
        left = max(full - gone, full * 0.03) + sum(w[self.at + 1:])
        pct = 100 * (sum(w[:self.at]) + f * w[self.at]) / sum(w)
        self.top = max(self.top, min(99, int(pct)))
        return self.top, round(left)

    def done(self):
        """Låten är klar: minns hur lång tid varje steg tog"""
        self.step('Startar' if self.at else 'Laddar upp')
        if not self.pure:
            return
        for i, t in self.took.items():
            name, base = NAMES[i], self.usual(i) / self.known.get(NAMES[i], self.pace if STEPS[i][2] else 1)
            new = max(0.05, min(30, t / base))
            self.known[name] = round(self.known[name] * 0.7 + new * 0.3 if name in self.known else new, 3)
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(self.path + '.new', 'w', encoding='utf8') as f:
                json.dump(self.known, f, ensure_ascii=False)
            os.replace(self.path + '.new', self.path)
        except OSError:
            pass
