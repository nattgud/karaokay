// Synken mellan det man hör och det man ser i telefonen: ljudklockan, hur sent ljudet hörs, och ett kort test där man trycker i takt.
import { $ } from './ui.js';

// Ljudklockan i webbläsaren går i små ryck och läses av för sent när telefonen är upptagen. Den minsta skillnaden mot datorklockan stämmer bäst.
export class Clock {
  constructor(ac, now = () => performance.now()) { this.ac = ac; this.pc = now; this.off = null; this.late = []; }
  tick() { // skillnaden i ms mellan datorklockan och ljudklockan
    const d = this.pc() - this.ac.currentTime * 1000; this.off = this.off === null ? d : Math.min(this.off + 0.002, d);
    this.late = d - this.off > 60 ? [...this.late, d] : []; if (this.late.length >= 15) { this.off = Math.min(...this.late); this.late = []; } return this.off; // ljudet har stått still
  }
  now() { return (this.pc() - this.tick()) / 1000; } // ljudklockans tid, utan ryck
}
// Så sent hörs ljudet enligt telefonen själv, i sekunder. known: telefonen mäter det verkligen
export function latency(ac) {
  const s = ac.getOutputTimestamp?.(); if (s?.performanceTime > 0 && s.contextTime > 0) { const l = ac.currentTime - s.contextTime - (performance.now() - s.performanceTime) / 1000; if (l > 0.001 && l < 1) return l; }
  return ac.outputLatency || ac.baseLatency || 0;
}
// lag: så sent hörs ljudet, uppmätt av servern och utan mikrofonens egen del (se INPUT i server/rooms.js). picture: så länge väntar bilden i telefonen.
export const picture = (lag, tuned) => tuned ?? Math.max(0, Math.min(0.35, lag));
// TV:n behöver tid för att visa bilden, som varken webbläsaren eller servern kan mäta. trim: det som värden själv ställt in från mobilen
export const VIEW = 0.05, onTv = (lag, trim) => lag - VIEW + (trim || 0);

// Trycken jämförs med klicken: { ok, delay (s) }. Man trycker i takt med det man hör, så avståndet är hur sent ljudet kommer.
export function judge(taps, clicks) {
  const d = []; for (const t of taps) { let b = null; for (const c of clicks) if (b === null || Math.abs(t - c - 0.15) < Math.abs(b)) b = t - c - 0.15; if (b !== null && Math.abs(b) < 0.3) d.push(b + 0.15); }
  const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]; const L = d.slice(2); if (L.length < 6) return { ok: false }; const m = mid(L), spread = mid(L.map((x) => Math.abs(x - m))); const near = L.filter((x) => Math.abs(x - m) < 0.08);
  return { ok: spread < 0.045 && near.length >= 6, delay: near.reduce((a, x) => a + x, 0) / near.length, spread };
}

// Det som ställts in gäller så länge ljudet går samma väg. Kopplas hörlurar in ändras telefonens egen siffra, och då gäller automatiken igen.
const KEY = 'karaokay.sync';
export function tuned(out) { try { const x = JSON.parse(localStorage.getItem(KEY)); return x && Math.abs(x.out - out) < 0.05 ? x.d : null; } catch { return null; } }
const save = (d, out) => { try { d === null ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, JSON.stringify({ d, out })); } catch {} };

// Testet: tolv klick att trycka i takt med. Sedan visas en boll som ska slå i linjen precis när det klickar.
export function openTest(getCtx, done) {
  const box = $('#p-sync'), pad = $('#y-pad'), msg = $('#y-msg'), ball = $('#y-ball'), GAP = 0.6; let ac = getCtx(), clock = new Clock(ac), run = 0, taps = [], clicks = [], d = tuned(latency(ac)), out = 0, seen = [], nodes = [];
  const click = (t) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 1500; g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.06); clicks.push(t); nodes.push(o); };
  const stop = () => { run++; for (const o of nodes) try { o.stop(); } catch {} nodes = []; };
  const phase = (p) => { box.dataset.p = p; $('#y-fix').hidden = p !== 'show'; $('#y-ok').hidden = p !== 'show'; pad.hidden = p === 'show'; $('#y-view').hidden = p !== 'show'; };
  const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1] || 0;
  function test() {
    stop(); const me = run; taps = []; clicks = []; seen = []; phase('tap'); pad.textContent = 'Tryck här'; msg.textContent = 'Lyssna på klicken och tryck på knappen i takt med dem. Titta inte på skärmen, gå bara på det du hör.';
    const t0 = ac.currentTime + 1; for (let i = 0; i < 14; i++) click(t0 + i * GAP);
    const timer = setInterval(() => { if (me !== run) return clearInterval(timer); clock.tick(); seen.push(latency(ac)); if (ac.currentTime < t0 + 14 * GAP + 0.3) return; clearInterval(timer); out = mid(seen); const r = judge(taps.map((t) => t - out), clicks); if (!r.ok) { phase('again'); pad.textContent = 'Försök igen'; msg.textContent = taps.length < 8 ? 'Det blev för få tryck. Tryck en gång för varje klick.' : 'Trycken var för ojämna. Försök igen i lugn och ro.'; return; } d = Math.max(-0.1, Math.min(0.5, r.delay)); show(); }, 50);
  }
  function show() {
    stop(); const me = run; phase('show'); clicks = []; msg.textContent = 'Klart! Bollen ska slå i linjen precis när det klickar. Känns det fel kan du justera.'; let next = ac.currentTime + 0.4; const first = next;
    const frame = () => { if (me !== run) return; while (next < ac.currentTime + 0.5) { click(next); next += GAP; } const t = clock.now() - out - d - first, p = ((t / GAP) % 1 + 1) % 1; ball.style.transform = `translateY(${-4 * p * (1 - p) * 90}px)`; box.classList.toggle('hit', p < 0.12); requestAnimationFrame(frame); }; frame();
  }
  pad.onpointerdown = (e) => { e.preventDefault(); if (box.dataset.p !== 'tap') return test(); clock.tick(); const age = Math.max(0, Math.min(60, performance.now() - e.timeStamp)); taps.push(clock.now() - age / 1000); pad.classList.remove('go'); void pad.offsetWidth; pad.classList.add('go'); };
  $('#y-early').onclick = () => { d = Math.min(0.5, d + 0.02); }; $('#y-late').onclick = () => { d = Math.max(-0.1, d - 0.02); }; // bilden före: vänta mer. Bilden efter: vänta mindre
  $('#y-ok').onclick = () => { save(d, out); box.close(); }; $('#y-redo').onclick = test; $('#y-auto').onclick = () => { save(null); box.close(); }; $('#y-close').onclick = () => box.close(); box.onclose = () => { stop(); done?.(); };
  phase('start'); pad.textContent = 'Börja'; msg.textContent = 'Tar tio sekunder. Använd samma hörlurar eller högtalare som när du sjunger.'; $('#y-auto').hidden = d === null; box.showModal();
}
