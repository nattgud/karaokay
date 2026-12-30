"""Skiljer huvudsångaren från kören och musiken, så att melodin följer rätt röst.

Modellen är en BS-RoFormer (Lu m.fl. 2023) tränad av anvuew, GPL-3.0: https://huggingface.co/anvuew/karaoke_bs_roformer
"""
import hashlib, os, threading
import numpy as np

SR, FFT, HOP, CHUNK = 44100, 2048, 512, 640000
MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models', 'lead.ckpt')
URL, SHA = 'https://huggingface.co/anvuew/karaoke_bs_roformer/resolve/main/karaoke_bs_roformer_anvuew.ckpt', '206d04757cb5f75ca3b55f8a0a48f5c26aa2351d4ff3c7adbfc9affa30ea3ae4'
BANDS = [2] * 24 + [4] * 12 + [12] * 8 + [24] * 8 + [48] * 8 + [128, 129]
_net, _lock = None, threading.Lock()


def ensure_model():
    """Hämtar modellen första gången (204 MB)"""
    fetch(URL, SHA, MODEL, 'modellen som hittar huvudsångaren (204 MB)')


def fetch(url, sha, path, what):
    """Hämtar en modell en enda gång och ser till att det är rätt fil"""
    if os.path.exists(path):
        return
    import requests
    os.makedirs(os.path.dirname(path), exist_ok=True)
    print(f'Hämtar {what} ...')
    h, part = hashlib.sha256(), path + '.part'
    try:
        with requests.get(url, stream=True, timeout=60) as r, open(part, 'wb') as f:
            r.raise_for_status()
            for c in r.iter_content(1 << 20):
                h.update(c)
                f.write(c)
        if h.hexdigest() != sha:
            raise RuntimeError('Modellen är inte den väntade')
        os.replace(part, path)
    finally:
        if os.path.exists(part):
            os.remove(part)


def build():
    import torch
    from torch import nn
    import torch.nn.functional as F

    class Norm(nn.Module):
        def __init__(self, d):
            super().__init__()
            self.gamma, self.k = nn.Parameter(torch.ones(d)), d ** 0.5

        def forward(self, x):
            return F.normalize(x, dim=-1) * self.k * self.gamma

    class Rotary(nn.Module):  # läget i tid eller tonhöjd vrids in i varje jämförelse
        def __init__(self, d):
            super().__init__()
            self.freqs = nn.Parameter(torch.zeros(d // 2))

        def forward(self, x):
            a = torch.arange(x.shape[-2], device=x.device, dtype=torch.float32)[:, None] * self.freqs.float()
            c, s = a.cos().to(x.dtype), a.sin().to(x.dtype)
            p, q = x[..., 0::2], x[..., 1::2]
            return torch.stack((p * c - q * s, q * c + p * s), -1).flatten(-2)

    class Attention(nn.Module):
        def __init__(self, d, heads=8, head=64):
            super().__init__()
            self.h, self.rotary_embed, self.norm = heads, Rotary(head), Norm(d)
            self.to_qkv, self.to_gates = nn.Linear(d, heads * head * 3, bias=False), nn.Linear(d, heads)
            self.to_out = nn.Sequential(nn.Linear(heads * head, d, bias=False))

        def forward(self, x):
            x = self.norm(x)
            b, n, _ = x.shape
            q, k, v = self.to_qkv(x).view(b, n, 3, self.h, -1).permute(2, 0, 3, 1, 4)
            o = F.scaled_dot_product_attention(self.rotary_embed(q), self.rotary_embed(k), v)
            return self.to_out((o * self.to_gates(x).transpose(1, 2)[..., None].sigmoid()).transpose(1, 2).reshape(b, n, -1))

    class Feed(nn.Module):
        def __init__(self, d):
            super().__init__()
            self.net = nn.Sequential(Norm(d), nn.Linear(d, d * 4), nn.GELU(), nn.Identity(), nn.Linear(d * 4, d))

        def forward(self, x):
            return self.net(x)

    class Block(nn.Module):
        def __init__(self, d):
            super().__init__()
            self.layers = nn.ModuleList([nn.ModuleList([Attention(d), Feed(d)])])

        def forward(self, x):
            for a, f in self.layers:
                x = x + a(x)
                x = x + f(x)
            return x

    class Split(nn.Module):
        def __init__(self, d):
            super().__init__()
            self.w = [4 * b for b in BANDS]
            self.to_features = nn.ModuleList([nn.Sequential(Norm(w), nn.Linear(w, d)) for w in self.w])

        def forward(self, x):
            return torch.stack([f(y) for y, f in zip(x.split(self.w, -1), self.to_features)], -2)

    class Mask(nn.Module):
        def __init__(self, d):
            super().__init__()
            self.to_freqs = nn.ModuleList([nn.Sequential(nn.Sequential(nn.Linear(d, d * 4), nn.Tanh(), nn.Linear(d * 4, 8 * b)), nn.GLU(-1)) for b in BANDS])

        def forward(self, x):
            return torch.cat([f(y) for y, f in zip(x.unbind(-2), self.to_freqs)], -1)

    class Net(nn.Module):
        def __init__(self, d=256, depth=12):
            super().__init__()
            self.layers = nn.ModuleList([nn.ModuleList([Block(d), Block(d)]) for _ in range(depth)])
            self.final_norm, self.band_split, self.mask_estimators = Norm(d), Split(d), nn.ModuleList([Mask(d)])

        def forward(self, wav):  # wav: (antal, 2, sampel)
            b, _, n = wav.shape
            win = torch.hann_window(FFT, device=wav.device)
            S = torch.stft(wav.reshape(b * 2, n), FFT, HOP, window=win, return_complex=True)
            f, t = S.shape[-2:]
            S = S.view(b, 2, f, t).permute(0, 3, 2, 1)  # antal, tid, frekvens, kanal
            with torch.autocast(wav.device.type, torch.float16, enabled=wav.device.type == 'cuda'):
                x = self.band_split(torch.view_as_real(S).reshape(b, t, -1))
                k = x.shape[2]
                for time, freq in self.layers:
                    x = time(x.transpose(1, 2).reshape(b * k, t, -1)).view(b, k, t, -1).transpose(1, 2)
                    x = freq(x.reshape(b * t, k, -1)).view(b, t, k, -1)
                m = self.mask_estimators[0](self.final_norm(x))
            S = S * torch.view_as_complex(m.float().reshape(b, t, f, 2, 2).contiguous())
            return torch.istft(S.permute(0, 3, 2, 1).reshape(b * 2, f, t), FFT, HOP, window=win, length=n).view(b, 2, n)

    return Net()


def lead(x, progress=lambda p: None):
    """x: hela låten (2, sampel) i 44,1 kHz. Ger huvudsångaren, lika lång."""
    with _lock:  # en låt i taget får plats på grafikkortet
        return _lead(x, progress)


def _lead(x, progress):
    global _net
    import torch
    from pitch import step_aside
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    if _net is None:
        ensure_model()
        n = build()
        n.load_state_dict(torch.load(MODEL, map_location='cpu', weights_only=True))
        _net = n.eval()
    net = _net.to(dev)
    n, step, fade = x.shape[1], CHUNK // 2, CHUNK // 10
    pad = CHUNK // 4
    y = np.pad(x, ((0, 0), (pad, pad + CHUNK)))
    out, tot = np.zeros_like(y), np.zeros(y.shape[1], np.float32)
    w = np.ones(CHUNK, np.float32)
    w[:fade], w[-fade:] = np.linspace(0, 1, fade), np.linspace(1, 0, fade)
    w += 1e-4
    starts = list(range(0, n + pad, step))
    try:
        with torch.inference_mode():
            for i, a in enumerate(starts):
                step_aside()
                r = net(torch.from_numpy(y[:, a:a + CHUNK].astype(np.float32))[None].to(dev))[0].float().cpu().numpy()
                out[:, a:a + CHUNK] += r * w
                tot[a:a + CHUNK] += w
                progress((i + 1) / len(starts))
    finally:
        _net.to('cpu')
        if dev == 'cuda':
            torch.cuda.empty_cache()
    return (out / np.maximum(tot, 1e-4))[:, pad:pad + n]


def splice(own, full, words, hop=0.01):
    """Melodin följer huvudsångaren, men kören där texten sjungs av kören och sångaren är tyst.
    own, full: (toner, säkerhet, fin tonhöjd) från huvudsångaren och från all sång. words: [(start, längd)]"""
    n = min(len(own[0]), len(full[0]))
    out, use = [x[:n].copy() for x in own], np.zeros(n, bool)
    for t, d in words:
        a, b = int(t / hop), min(n, int((t + max(d, 0.15)) / hop))
        if b - a > 4 and np.mean(~np.isnan(own[0][a:b])) < 0.2 and np.mean(~np.isnan(full[0][a:b])) > 0.4:
            use[a:b] = True
    for x, y in zip(out, full):
        x[use] = y[:n][use]
    return out, float(use.mean())


def melody(mix, voc, sr, full, tuning, pcs, heard, lines, progress=lambda p: None):
    """Tonerna och tonkurvan för det huvudsångaren sjunger. full: tonmätningen av all sång, om den redan är gjord. lines: låttexten"""
    from analyze import to_notes
    from melody import clean, measure
    full = full or measure(voc, sr)
    global _net
    voice = lead(mix, progress)
    del mix
    _net = None  # behövs inte mer för den här låten
    own = measure(voice, sr)
    (midi, sure, fine), part = splice(own, full, [(w['t'], w['d']) for x in lines for w in x['words']])
    notes = clean(to_notes(midi, tuning), midi, sure, fine, tuning, pcs, heard, [(x['t'], x['d']) for x in lines])
    print(f'Huvudsångaren: {len(notes)} toner, kören tar över i {part:.1%} av låten')
    return notes, midi
