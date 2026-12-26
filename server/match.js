// En låt som sjungs: tar emot mobilernas ljud, jämför sångarna med varandra och delar ut poäng.
import { Singer, RATE } from './dsp/singer.js';
import { Scorer, fold } from './score.js';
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
  constructor(song, ref, t0) { this.song = song; this.ref = ref; this.t0 = t0; this.p = new Map(); }
  add(id, level, part) {
    const p = { frames: [], done: 0, shown: 0, gone: [], scorer: new Scorer(this.song, level, part), fx: [], cal: null, online: true, blocked: 0, voiced: 0 };
    const known = [...this.p.values()].filter((x) => x.cal?.ok).map((x) => x.cal.delay);
    p.singer = new Singer({ ref: this.ref, t0: this.t0, fallback: known[0] ?? null, onFrame: (f) => p.frames.push(f), onCalibrated: (c) => { p.cal = c; } });
    this.p.set(id, p);
  }
  push(id, first, t, pcm) { this.p.get(id)?.singer.push(first, t, pcm); }
  // now: låttid. Väntar in alla mobiler en kort stund så att sångarna kan jämföras.
  step(now, flush = false) {
    const heads = [...this.p.values()].filter((p) => p.online).map((p) => p.frames.at(-1)?.t ?? -1);
    const until = flush ? Infinity : Math.max(now - 1.5, Math.min(...heads, Infinity));
    for (const [id, p] of this.p) {
      while (p.done < p.frames.length && p.frames[p.done].t <= until) {
        const f = p.frames[p.done++];
        if (f.midi !== null) { p.voiced++; if (this.leaks(id, f)) { f.midi = null; f.blocked = true; if (p.done <= p.shown) p.gone.push(+f.quick.t.toFixed(3)); } }
        if (f.blocked) p.blocked++;
        const r = p.scorer.frame(f); if (r.fx) p.fx.push(r.fx);
      }
    }
    if (flush) for (const p of this.p.values()) p.scorer.close();
  }
  // Samma ton mycket starkare i en annan mobil: det är grannen som hörs
  leaks(id, f) {
    for (const [o, q] of this.p) {
      if (o === id || !q.frames.length) continue;
      const i = Math.round((f.t - q.frames[0].t) / 0.016), g = q.frames[i];
      if (!g || g.rms < f.rms * 3) continue;
      if ([g, q.frames[i - 2], q.frames[i + 2]].some((x) => x && x.midi !== null && fold(x.midi - f.midi) < 0.6)) return true;
    }
    return false;
  }
  // Nya toner, direkt när ljudet kommit. Bara för bilden: poängen räknas i step(), när sångarna kunnat jämföras.
  fresh(id) {
    const p = this.p.get(id), r = []; if (!p) return r;
    for (; p.shown < p.frames.length; p.shown++) {
      const { t, midi } = p.frames[p.shown].quick, on = midi !== null;
      r.push([+t.toFixed(3), on ? +midi.toFixed(2) : null, on ? (p.scorer.melody(t, midi) > 0.4 ? 'hit' : (p.scorer.sung(t) && p.scorer.harmony(t, midi)) || 'miss') : null]);
    }
    return r;
  }
  live(now) { // poäng och utmärkelser sedan sist. gone: toner som visade sig vara grannen
    const r = {}; for (const [id, p] of this.p) { r[id] = { gone: p.gone, fx: p.fx, s: p.scorer.score(now), cal: p.cal ? p.cal.ok : null }; p.gone = []; p.fx = []; } return r;
  }
}
