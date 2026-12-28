// En låt som sjungs: tar emot mobilernas ljud, jämför sångarna med varandra och delar ut poäng.
import { Singer, RATE, FROM } from './dsp/singer.js';
import { Quiet } from './dsp/quiet.js';
import { centre } from '../public/js/vibrato.js';
import { sections } from '../public/js/sections.js';
import { Scorer, LEVELS, fold } from './score.js';
import { chirp, CHIRPS } from '../public/js/chirp.js';

const CH = chirp(RATE);
// TV-ljudet på 16 kHz: startsignalen före låten, sedan komp och eventuell ledsång
export function makeRef(back, voc, guide) {
  return (i, out) => {
    for (let j = 0; j < out.length; j++) {
      const k = i + j; let v = 0;
      if (k >= 0) v = ((back[k] || 0) + (guide ? guide * (voc?.[k] || 0) : 0)) / 32768;
      else for (const t of CHIRPS) { const u = k - Math.round(t * RATE); if (u >= 0 && u < CH.length) v = CH[u]; }
      out[j] = v;
    }
  };
}

export class Match {
  constructor(song, ref, t0, lag = null, own = false, tune = { tv: 1, own: 1 }) { this.tune = tune; this.known = lag; this.own = own; /* own: musiken spelas i sångarens egen telefon, kanske i hörlurar */ this.song = song; this.ref = ref; this.t0 = t0; this.p = new Map(); this.parts = sections(song).filter((x) => x.k && x.k !== 'Mellanspel'); }
  add(id, level, part, ext = false, late = 0) { // ext: en Bluetooth-mikrofon eller ett ljudkort, som kanske aldrig hör TV:n. late: så sen är mikrofonen själv
    const p = { late, own: this.own || ext, level, part, shift: 0, tried: 0, frames: [], done: 0, shown: 0, gone: [], lv: LEVELS[level] || LEVELS.normal, run: [], sure: false, scorer: new Scorer(this.song, level, part), fx: [], cal: null, online: true, blocked: 0, due: 0, heard: 0, near: [], told: 0, quiet: new Quiet() };
    const known = [...this.p.values()].filter((x) => x.cal?.ok).map((x) => x.cal.delay);
    p.singer = new Singer({ tune: p.own ? this.tune.own : this.tune.tv, ref: this.ref, t0: this.t0, fallback: known[0] ?? this.known, onFrame: (f) => { f.t -= p.shift; p.quiet.add(f.over, this.pause(f.t)); f.voice = f.voice && p.quiet.voice(f.over); f.quick.t -= p.shift; f.m0 = f.midi; p.frames.push(f); },
      onRedo: (F) => { const k = p.frames.length - F.length; F.forEach((f, i) => { if (k + i < p.done || !p.frames[k + i]) return; f.t -= p.shift; f.voice = f.voice && p.quiet.voice(f.over); f.quick.t -= p.shift; f.m0 = f.midi; const o = p.frames[k + i]; if (k + i < p.shown && o.quick.midi !== null && f.quick.midi === null) p.gone.push(+o.quick.t.toFixed(3)); p.frames[k + i] = f; }); }, onCalibrated: (c) => { p.cal = c; } });
    this.p.set(id, p);
  }
  // Ingen sång på en stund åt något håll: det som hörs är TV:n och rummet
  pause(t) { const N = this.song.notes, near = (this.at ||= { i: 0 }); if (near.i && N[near.i - 1].t > t) near.i = 0; while (near.i < N.length && N[near.i].t + N[near.i].d < t - 1.2) near.i++; return !N[near.i] || N[near.i].t > t + 1.2; }
  air() { return this.lag((p) => p.late); } // så sent hörs ljudet i rummet: hela vägen utan mikrofonens egen del
  lag(less = () => 0) { const l = [...this.p.values()].filter((p) => p.cal?.ok).map((p) => p.cal.delay - less(p) + Math.round(((p.clock ?? 0) - (p.clock0 ?? 0)) / 10) / 100).sort((a, b) => a - b); return l.length ? l[l.length >> 1] : null; } // så sent hörs TV:n i rummet. clock: telefonens första klockslag är ofta några hundradelar för sent, och rättas när de snabbaste ljudbitarna kommit
  push(id, first, t, pcm) { const p = this.p.get(id); if (!p) return; if (t >= this.t0 + FROM * 1000) { const c = t - first / 16; p.clock0 ??= c; p.clock = Math.min(p.clock ?? c, c); } p.singer.push(first, t, pcm); }
  // now: låttid. Väntar in alla mobiler en kort stund så att sångarna kan jämföras.
  step(now, flush = false) {
    now -= this.lag() ?? this.known ?? 0; // hela rummet hör låten så mycket senare
    const heads = [...this.p.values()].filter((p) => p.online).map((p) => p.frames.at(-1)?.t ?? -1);
    const until = flush ? Infinity : Math.max(now - 1.5, Math.min(...heads, Infinity));
    for (const [id, p] of this.p) {
      while (p.done < p.frames.length && p.frames[p.done].t <= until && (flush || p.done + 17 < p.frames.length || now - p.frames[p.done].t > 1.5)) {
        const f = p.frames[p.done++];
        if (f.midi !== null && !this.steady(p.frames, p.done - 1)) f.midi = null; // knäpp och brus
        if (f.midi !== null) { if (this.leaks(id, f)) { f.midi = null; f.blocked = true; if (p.done <= p.shown) p.gone.push(+f.quick.t.toFixed(3)); } }
        const F = p.frames; const v = f.midi === null ? null : centre((k) => F[k]?.m0 ?? null, p.done - 1); f.mid = v && v.m; f.vib = !!v && v.w >= 0.5 && v.w <= 3.2; // mitten gäller alltid. Bara ett tydligt och lagom brett vibrato ger extra
        const n = p.scorer.melodyAt(f.t); if (f.voice && (f.blocked || (n?.g && this.louder(id, f)))) { f.voice = false; if (p.done <= p.shown) p.gone.push(+f.quick.t.toFixed(3)); }
        f.amp = f.rms; if (f.blocked) p.blocked++; if (n) { const on = +(n.g ? f.voice : f.midi !== null); p.due++; p.heard += on; p.near.push(on); if (p.near.length > 500) p.near.shift(); } // hur mycket av sången mobilen hör, totalt och de senaste åtta sekunderna
        const r = p.scorer.frame(f); if (r.fx) p.fx.push(r.fx);
      }
    }
    for (const p of this.p.values()) if (p.own && (flush || p.done - p.tried > 125)) { p.tried = p.done; this.follow(p); }
    if (flush) for (const p of this.p.values()) p.scorer.close();
  }
  // I hörlurar hör mikrofonen aldrig musiken. Då mäts fördröjningen på sången: den förskjutning där flest sjungna toner stämmer med melodin.
  // Allt som redan sjungits räknas om med rätt tid, så början av låten går inte förlorad.
  follow(p) {
    if (!p.cal || (p.cal.ok && !p.cal.voice)) return; const F = p.frames.slice(0, p.done).filter((f) => f.midi !== null).slice(-4000); if (F.length < 300) return;
    const N = (this.song.raw || this.song.notes).filter((n) => !n.g && !n.u), tune = this.song.tuning || 0, now = p.cal.delay, S = []; if (!N.length) return;
    for (let d = -0.1; d <= 0.601; d += 0.02) { // d: den fördröjning som prövas
      let i = 0, hit = 0; for (const f of F) { const t = f.t + now - d; while (i < N.length - 1 && N[i].t + N[i].d <= t) i++; const n = N[i]; if (t >= n.t && t < n.t + n.d && fold(f.m0 - n.m - tune) < 0.7) hit++; } S.push([d, hit / F.length]);
    }
    const top = Math.max(...S.map((x) => x[1])), low = Math.min(...S.map((x) => x[1])); if (top < 0.35 || top - low < 0.08) return; // sjungs något annat än melodin går det inte att mäta
    const best = S.filter((x) => x[1] > top - 0.1 * (top - low)), delay = best.reduce((a, x) => a + x[0], 0) / best.length, move = delay - now; if (best.at(-1)[0] - best[0][0] > 0.3) return;
    if (p.cal.voice && Math.abs(move) < 0.03) return; p.cal = { ...p.cal, ok: true, voice: true, delay }; p.shift += move;
    for (const f of p.frames) { f.t -= move; f.quick.t -= move; }
    p.scorer = new Scorer(this.song, p.level, p.part); for (let i = 0; i < p.done; i++) p.scorer.frame(p.frames[i]);
  }
  // En röst håller tonen i minst fyra steg (64 ms). Brus hoppar runt. Svaga djupa toner kan vara musikens bas och måste hållas i 0,2 sekunder.
  steady(F, i) { const need = F[i].weak ? 13 : 4; let n = 1; for (const d of [-1, 1]) for (let k = 1, m = F[i].m0; k < need; k++) { const x = F[i + d * k]?.m0; if (x == null || Math.abs(x - m) > 1.2) break; m = x; n++; } return n >= need; }
  // Grannen hörs: samma ton mycket starkare i en annan mobil, eller exakt samma tonkurva och starkare. Två personer på samma ton skiljer sig alltid lite.
  leaks(id, f) {
    const p = this.p.get(id); for (const [o, q] of this.p) {
      if (o === id || !q.frames.length) continue;
      const i = Math.round((f.t - q.frames[0].t) / 0.016), g = q.frames[i];
      if (!g || g.rms < f.rms * 1.25) continue;
      if (g.rms < f.rms * 3) { if (this.twin(p.frames, q.frames, i)) return true; continue; }
      if ([g, q.frames[i - 2], q.frames[i + 2]].some((x) => x && x.midi !== null && fold(x.midi - f.midi) < 0.6)) return true;
    }
    return false;
  }
  // Growl har ingen ton att jämföra: där gäller den mobil som hör rösten klart starkast
  louder(id, f) { for (const [o, q] of this.p) { if (o === id || !q.frames.length) continue; const g = q.frames[Math.round((f.t - q.frames[0].t) / 0.016)]; if (g?.voice && g.rms > f.rms * 2) return true; } return false; }
  twin(A, B, i) { // i: rutan i B som hör till den senast räknade i A. Jämför senaste sekunden där båda har ton, och en kvarts sekund framåt.
    const o = Math.round((B[0].t - A[0].t) / 0.016), d = []; for (let k = i + 16; k > i - 120 && d.length < 60; k--) { const x = A[k + o]?.m0, y = B[k]?.m0; if (x != null && y != null) d.push(fold(x - y)); }
    return d.length >= 8 && d.sort((x, y) => x - y)[d.length >> 1] < 0.11;
  }
  // Nya toner, direkt när ljudet kommit. Bara för bilden: poängen räknas i step(), när sångarna kunnat jämföras.
  fresh(id) {
    const p = this.p.get(id), r = []; if (!p) return r;
    const put = (f, on) => {
      const { t } = f.quick, midi = f.quick.mid ?? f.quick.midi, s = p.scorer; let kind = on && !f.blocked ? (s.melody(t, midi) > 0.4 ? 'hit' : s.sung(t) ? s.harmony(t, midi) || 'miss' : s.open(t) && s.clear(f.rms) ? s.harmony(t, midi) : null) : null; let m = midi; // det som hörs när ingen sång pågår ritas inte
      const now = s.melodyAt(t), off = now && midi !== null ? ((((midi - now.m - s.tuning) % 12) + 18) % 12) - 6 : 9; if (kind === 'hit') p.held = { n: now, t }; else if (kind && now && p.held?.n === now && t - p.held.t < 0.1 && Math.abs(off) < 2.2) kind = 'hit'; // ett vibrato som just börjat: vänta in att det svänger tillbaka
      if (kind === 'hit' && now) m = midi - off + off * p.lv.snap; // i sångarens egen oktav, så att bilden kan följa rösten upp och ner
      if (kind === 'hit' && !now) { const n = s.melodyAt(t - 0.08) || s.melodyAt(t + 0.08); if (n) { const d = ((((midi - n.m - s.tuning) % 12) + 18) % 12) - 6; m = midi - d + d * p.lv.snap; } } // träffar dras mot tonen, mer ju lättare nivå
      r.push([+t.toFixed(3), kind ? +m.toFixed(2) : null, kind]);
    };
    for (; p.shown < p.frames.length; p.shown++) { // en ny ton visas först när den har hållits i tre steg (två om den är rätt), och ritas då från sin början
      const f = p.frames[p.shown], n = p.scorer.melodyAt(f.quick.t); if (n?.g) { for (const x of p.run) put(x, p.sure); p.run = []; p.sure = false; p.lastQ = null; r.push([+f.quick.t.toFixed(3), f.voice ? +(n.m + p.scorer.tuning).toFixed(2) : null, f.voice ? 'hit' : null]); continue; } // taktrad: rösten ritas på slaget
      const { midi } = f.quick, F = p.frames; f.quick.mid = midi === null ? null : centre((k) => F[k]?.quick.midi ?? null, p.shown, 24, 0)?.m ?? null; const same = midi !== null && p.lastQ != null && Math.abs(midi - p.lastQ) < 1.5; p.lastQ = midi;
      if (!same) { for (const x of p.run) put(x, false); p.run = []; p.sure = false; } if (midi === null) { put(f, false); continue; }
      if (p.sure) put(f, true); else { p.run.push(f); if (p.run.length >= 3 || (p.run.length === 2 && p.run.every((x) => p.scorer.melody(x.quick.t, x.quick.midi) > 0.4))) { for (const x of p.run) put(x, true); p.run = []; p.sure = true; } }
    }
    return r;
  }
  // Verser och refränger som just sjungits klart: [start, procent]
  done(p, now) { const l = []; while (p.told < this.parts.length && now > this.parts[p.told].e + 0.3) { const x = this.parts[p.told++], v = p.scorer.part(x.t, x.e); if (v !== null) l.push([x.t, v]); } return l.length ? { parts: l } : {}; }
  live(now) { // s: snittet hittills. sum: andelen av hela låten som redan är hemma, växer från noll. poäng och utmärkelser sedan sist. gone: toner som visade sig vara grannen
    const r = {}; for (const [id, p] of this.p) { r[id] = { gone: p.gone, fx: p.fx, s: p.scorer.score(now), sum: p.scorer.score(Infinity).total, cal: p.cal ? p.cal.ok : null, beat: p.scorer.beatOff(), low: p.near.length >= 500 && p.near.reduce((a, b) => a + b, 0) < 125, ...this.done(p, now) }; p.gone = []; p.fx = []; } return r;
  }
}
