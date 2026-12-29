// Tonbanan: melodin rullar mot nu-linjen och sångarnas toner ritas ovanpå.
export class Lane {
  constructor(cv) { this.cv = cv; this.song = null; this.trail = new Map(); this.path = []; this.marks = []; }
  load(song) { this.song = song; this.tint = null; this.trail.clear(); this.balls = new Map(); this.glide(); this.look(0); }
  // Fönstret visar bara en bit av tonhöjden, så att varje steg upp och ner syns. Det glider mjukt med melodin och är framme innan tonerna ska sjungas.
  glide() {
    const N = this.song.notes, D = this.song.duration || 0, STEP = 0.1, PAD = 2, C = []; let a0 = 0;
    const span = (t, back, ahead) => { let lo = 999, hi = -999; for (let i = a0; i < N.length && N[i].t < t + ahead; i++) if (N[i].t + N[i].d > t - back) { lo = Math.min(lo, N[i].m); hi = Math.max(hi, N[i].m); } return hi < lo ? null : [lo, hi]; };
    const L = []; for (let t = 0; t <= D; t += 1) { while (a0 < N.length && N[a0].t + N[a0].d < t - 6) a0++; const x = span(t, 1, 4.5); if (x) L.push(x[1] - x[0]); } L.sort((x, y) => x - y); a0 = 0;
    this.span = Math.max(14, Math.min(22, (L[Math.floor(L.length * 0.9)] || 0) + 2 * PAD + 1)); const room = this.span - 1 - 2 * PAD; let c = null;
    for (let t = 0; t <= D + STEP; t += STEP) {
      while (a0 < N.length && N[a0].t + N[a0].d < t - 6) a0++; let x = null; for (const w of [4.5, 3, 1.8, 0.9]) { x = span(t, w > 1 ? 0.8 : 0.2, w); if (!x || x[1] - x[0] <= room) break; } // ryms inte allt går det närmaste först
      if (x) { const a = x[1] - room / 2, b = x[0] + room / 2; if (c === null) c = (x[0] + x[1]) / 2; c = a > b ? (a + b) / 2 : Math.max(a, Math.min(b, c)); } C.push(c);
    }
    const f = C.find((v) => v !== null); let P = C.map((v) => v ?? f ?? 60); for (let k = 0; k < 2; k++) { const R = 6, S = [0]; for (const v of P) S.push(S[S.length - 1] + v); P = P.map((_, i) => { const a = Math.max(0, i - R), b = Math.min(P.length, i + R + 1); return (S[b] - S[a]) / (b - a); }); } this.path = P;
  }
  look(t) { const P = this.path, x = Math.max(0, Math.min(P.length - 1, t * 10)), i = Math.floor(x), c = P.length ? P[i] + ((P[i + 1] ?? P[i]) - P[i]) * (x - i) : 60, h = (this.span - 1) / 2; this.lo = c - h; this.hi = c + h; }
  // I en duett får varje ton sin sångares färg. Gemensamma toner är vita.
  paint(parts, a, b) { this.tint = parts && parts.map((p) => (p === 'a' ? a : p === 'b' ? b : null)); }
  add(id, frames) { const l = this.trail.get(id) || []; l.push(...frames); if (l.length > 900) l.splice(0, l.length - 900); this.trail.set(id, l); }
  drop(id, ts) { if (ts.length) { const s = new Set(ts); for (const f of this.trail.get(id) || []) if (s.has(f[0])) f[1] = null; } }
  // Oktaven spelar ingen roll för poängen: rösten flyttas hela oktaver till melodin. Flytten ligger kvar medan man sjunger, så att rösten alltid ritas uppåt när den går upp och neråt när den går ner.
  near(o, m, u, n, hit) { m -= this.song.tuning || 0; const c = n ? n.m : (this.lo + this.hi) / 2; if (hit || o.u === undefined || u - o.u > 0.6 || Math.abs(m + o.k - c) > 9) o.k = Math.round((c - m) / 12) * 12; o.u = u; return m + o.k; }
  // Uppehåll i sången där man får hitta på eget (samma gräns som OPEN i server/score.js)
  open(t) { const N = this.song.notes; if (t < 0 || !N.length) return null; let i = 0, z = N.length; while (i < z) { const m = (i + z) >> 1; if (N[m].t <= t) i = m + 1; else z = m; } const p = N[i - 1], a = p ? p.t + p.d : 0, b = N[i] ? N[i].t : this.song.duration || a; return t >= a && b - a >= 2.5 ? { a, b } : null; }
  noteAt(t) { let best = null; for (const n of this.song.notes) { if (n.t > t + 1) break; if (n.t + n.d > t - 1) best = n; if (n.t <= t && n.t + n.d > t) return n; } return best; }
  draw(t, players, { ahead = 5, behind = 2.5, big = false } = {}) {
    const cv = this.cv, dpr = Math.min(devicePixelRatio || 1, big ? 1.5 : 2), W = cv.clientWidth, H = cv.clientHeight; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = W * dpr; cv.height = H * dpr; }
    const g = cv.getContext('2d'), s = this.song; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (!s) return; this.look(t);
    const X = (u) => ((u - t + behind) / (ahead + behind)) * W, top = big ? H * 0.12 : 26, end = H, row = (H - top - 8) / (this.hi - this.lo + 1), Y = (m) => top + (this.hi - m + 0.5) * row, now = X(t), th = Math.max(6, Math.min(row * 0.85, big ? 30 : 16));
    // Notrader för tonartens toner. De glider med fönstret, och grundtonen är tydligast.
    g.save(); g.beginPath(); g.rect(0, top, W, end - top); g.clip(); const pcs = s.key?.pcs || []; for (let m = Math.floor(this.lo) - 1; m <= this.hi + 1; m++) { const pc = ((m % 12) + 12) % 12; if (!pcs.includes(pc)) continue; g.fillStyle = pc === pcs[0] ? 'rgba(255,255,255,.11)' : 'rgba(255,255,255,.035)'; g.fillRect(0, Y(m) - row / 2, W, row - 1); } g.restore();
    g.lineWidth = 1; for (const b of s.beats) if (b > t - behind && b < t + ahead) { const f = Math.max(0, 1 - Math.abs(t - b - 0.05) / 0.2); g.lineWidth = 1 + 2 * f; g.strokeStyle = `rgba(255,255,255,${0.07 + 0.3 * f})`; g.beginPath(); g.moveTo(X(b), top); g.lineTo(X(b), H); g.stroke(); }
    g.textBaseline = 'middle'; g.font = `700 ${big ? H * 0.045 : 14}px system-ui`;
    const free = this.open(t); for (const c of s.chords) {
      if (c.t + c.d < t - behind || c.t > t + ahead) continue; const a = Math.max(0, X(c.t)), z = X(c.t + c.d), on = c.t <= t && c.t + c.d > t;
      if (on && (free || s.notes.some((n) => !n.g && n.t < t + 0.8 && n.t + n.d > t - 0.8))) for (let m = Math.ceil(this.lo); m <= this.hi; m++) if (c.pcs.includes(((m % 12) + 12) % 12)) { g.fillStyle = free ? 'rgba(255,210,63,.24)' : 'rgba(255,210,63,.13)'; g.fillRect(now, Y(m) - row / 2, z - now, row); } // ackordets toner: här finns stilpoängen
      g.fillStyle = on ? '#ffd23f' : 'rgba(255,255,255,.45)'; if (z - a > g.measureText(c.name).width + 8) g.fillText(c.name, a + 6, top / 2);
    }
    g.save(); g.beginPath(); g.rect(0, top, W, end - top); g.clip();
    // Där en vers eller refräng börjar rullar en flagga in med tonerna
    for (const x of this.marks) { if (x.t < t - behind || x.t > t + ahead) continue; const a = X(x.t) - 6, big2 = big ? H * 0.042 : 13; g.font = `800 ${big2}px system-ui`; const w = g.measureText(x.k).width + big2, c = x.k === 'Refräng' ? '#ffd23f' : x.k === 'Vers' ? '#7cc4ff' : '#c9bfe0'; g.globalAlpha = x.t < t ? 0.35 : 1; g.fillStyle = c; g.fillRect(a, top, big ? 4 : 2, end - top); g.fillRect(a, end - big2 * 1.6, w, big2 * 1.6); g.fillStyle = '#1b1035'; g.fillText(x.k, a + big2 * 0.5, end - big2 * 0.78); } g.globalAlpha = 1;
    // Tunna trappsteg mellan tonerna visar om nästa ton går upp eller ner
    g.lineWidth = Math.max(2, th * 0.14); g.strokeStyle = '#fff'; for (let i = 1; i < s.notes.length; i++) { const p = s.notes[i - 1], n = s.notes[i], e = p.t + p.d; if (n.t > t + ahead) break; if (n.t < t - behind || n.t - e > 0.7 || p.g || n.g || p.m === n.m) continue; g.globalAlpha = n.t > t ? 0.4 : 0.15; const a = X(e) - th * 0.4, b = X(n.t) + th * 0.4; g.beginPath(); g.moveTo(a, Y(p.m)); g.bezierCurveTo((a + b) / 2, Y(p.m), (a + b) / 2, Y(n.m), b, Y(n.m)); g.stroke(); } g.globalAlpha = 1;
    for (let i = 0; i < s.notes.length; i++) { const n = s.notes[i]; if (n.t + n.d < t - behind || n.t > t + ahead) continue; const a = X(n.t), w = Math.max(th * 0.8, X(n.t + n.d) - a - 2); g.fillStyle = this.tint?.[i] || '#fff'; g.globalAlpha = n.t <= t && n.t + n.d > t ? 1 : n.t > t ? 0.55 : 0.2; if (n.u) g.globalAlpha *= 0.35; /* osäker ton: räknas inte */
      if (n.g) { const k = g.globalAlpha, y = Y(n.m) - th * 0.8, h = th * 1.6; g.globalAlpha = k * 0.4; bar(g, a, y, w, h, Math.min(w / 2, h * 0.2)); g.globalAlpha = k; bar(g, a, y, Math.max(4, th * 0.3), h, 2); if (!s.notes[i - 1]?.g || n.t - s.notes[i - 1].t > 3) { g.font = `700 ${big ? H * 0.035 : 12}px system-ui`; g.fillText('I takt', a, y - (big ? H * 0.03 : 9)); } } /* taktslag: kanten visar när rösten ska slå till */
      else bar(g, a, Y(n.m) - th / 2, w, th); }
    if (free && s.chords.length && free.b - free.a > 4 && free.b - t > 1.5) { g.font = `800 ${big ? H * 0.055 : 15}px system-ui`; g.textAlign = 'center'; g.fillStyle = '#ffd23f'; g.globalAlpha = Math.max(0, Math.min(1, (t - free.a) * 2, (free.b - t - 1.5) * 2)); g.fillText(big ? 'Fritt fram! Sjung vad du vill på de gula fälten' : 'Fritt fram! Sikta på de gula fälten', W / 2, top + (big ? H * 0.06 : 16)); g.textAlign = 'left'; }
    g.globalAlpha = 1; const on = players.filter((p) => this.trail.get(p.id)?.length);
    on.forEach((p, i) => this.voice(g, p, t, { X, Y, th, row, from: t - behind, now, half: on.length > 1 ? (i ? 1 : -1) : 0 }));
    this.pulse(g, t, { Y, th, now, top, H }); on.forEach((p) => this.ball(g, p, t, { Y, th, now, top, end })); g.restore();
  }
  // Nu-linjen slår i takt med musiken. Före en ny fras krymper en ring in mot första tonen och är framme precis när man ska börja.
  pulse(g, t, { Y, th, now, top, H }) {
    const B = this.song.beats, N = this.song.notes; let i = 0, z = B.length - 1; while (i < z) { const m = (i + z + 1) >> 1; if (B[m] <= t) i = m; else z = m - 1; } const age = B.length && B[i] <= t ? t - B[i] : 9, k = Math.max(0, 1 - age / 0.22), w = 2 + th * 0.35 * k * k;
    g.fillStyle = `rgba(255,255,255,${0.7 + 0.3 * k})`; g.fillRect(now - w / 2, top, w, H - top); const j = N.findIndex((n) => n.t > t), n = N[j]; if (!n || n.t > t + 1.2 || (j && n.t - N[j - 1].t - N[j - 1].d < 1.2)) return;
    const f = (n.t - t) / 1.2; g.strokeStyle = '#ffd23f'; g.globalAlpha = Math.min(1, 2 * (1 - f)); g.lineWidth = Math.max(2, th * 0.16); g.beginPath(); g.arc(now, Math.max(top + th, Math.min(H - th, Y(n.m))), th * (0.6 + 3 * f), 0, 7); g.stroke(); g.globalAlpha = 1;
  }
  // Sångarens spår. Träffar fyller själva tonen med sångarens färg. Det som är fel ritas som en tunn, mjuk linje där rösten låg.
  voice(g, p, t, { X, Y, th, row, from, half }) {
    const N = this.song.notes, runs = [], lines = []; let run = null, line = null, last = null, k = 0; p.at = null; const o = {};
    for (const [u, m, kind] of this.trail.get(p.id)) {
      if (u < from - 4) continue; if (m === null) { line = null; continue; }
      while (k < N.length - 1 && N[k].t + N[k].d < u - 0.02) k++; let i = k; if (N[i].t > u + 0.02 && i && u - N[i - 1].t - N[i - 1].d < N[i].t - u) i--; const n = N[i];
      const v = this.near(o, m, u, u > n.t - 1 && u < n.t + n.d + 1 ? n : null, kind === 'hit'); if (kind === 'hit') { if (run && run.i === i && u - run.b < 0.12) run.b = u + 0.016; else runs.push((run = { i, a: u, b: u + 0.016 })); line = null; last = [u, n.m]; } // korta glapp i en träffad ton syns inte
      else { const y = v; if (!line || line.kind !== kind || Math.abs(line.p[line.p.length - 1][1] - y) > 3 || u - line.p[line.p.length - 1][0] > 0.1) { const old = line, z = old ? old.p[old.p.length - 1] : last; line = { kind, p: z && u - z[0] < 0.06 && Math.abs(z[1] - y) < 1.2 ? [z] : [] }; lines.push(line); } line.p.push([u, y]); last = [u, y]; }
      p.at = { u, m, y: last[1], hit: kind === 'hit', kind, n };
    }
    const live = p.at && t - p.at.u < 0.3, fill = (p.ball = this.calm(p, t)).fill * p.ball.on; g.lineCap = g.lineJoin = 'round';
    for (const l of lines) { // rösten utanför tonen: jämnad, så att den inte hackar
      const q = l.p, tail = live && l === lines[lines.length - 1] && !p.at.hit && fill < 0.5, P = q.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 4); j <= Math.min(q.length - 1, i + 4); j++) { s += q[j][1]; c++; } return [X(q[i][0]), Y(i ? s / c : q[0][1])]; }); if (tail) { P.push([X(t), P[P.length - 1][1]]); } if (P.length < 4) continue;
      const style = l.kind === 'chord'; g.strokeStyle = style ? '#ffd23f' : p.color; g.globalAlpha = style ? 0.95 : l.kind === 'scale' ? 0.6 : 0.5; g.lineWidth = th * (style ? 0.42 : 0.24); g.beginPath(); g.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length - 1; i++) g.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2); g.lineTo(P[P.length - 1][0], P[P.length - 1][1]); g.stroke();
    }
    const got = new Map();
    for (const r of runs) {
      const n = N[r.i], end = n.t + n.d, side = this.tint?.[r.i] ? 0 : half; let a = Math.max(n.t, r.a), b = Math.min(end, r.b); if (a - n.t < 0.12) a = n.t; if (r === run && t - r.b < 0.4 && fill > 0.02) b = Math.min(end, b + Math.max(0, t - b) * fill); else if (end - b < 0.12 && t > end) b = end; if (b <= a) continue; got.set(r.i, (got.get(r.i) || 0) + b - a);
      const h = (n.g ? th * 1.6 : th) * (side ? 0.5 : 1), y = Y(n.m) + (side * h) / 2 - h / 2, x = X(a), w = Math.max(h * 0.9, X(b) - x - 2), now = r === run && t - r.b < 0.4 && end > t ? fill : 0;
      if (now > 0.02) { g.globalAlpha = 0.28 * now; g.fillStyle = p.color; bar(g, x - h * 0.28, y - h * 0.28, w + h * 0.56, h * 1.56, n.g ? h * 0.3 : 0); } // sken runt tonen som träffas just nu
      g.globalAlpha = 0.92 + 0.08 * now; g.fillStyle = p.color; bar(g, x, y, w, h, n.g ? h * 0.2 : 0); g.globalAlpha = 0.35; g.fillStyle = '#fff'; if (w > h) bar(g, x + h * 0.3, y + h * 0.16, w - h * 0.6, h * 0.2);
    }
    for (const [i, sum] of got) { // hela tonen satt: ljus kant, och gnistor just när den tar slut
      const n = N[i], end = n.t + n.d; if (n.u || t < end || sum < n.d * 0.8 || n.d < 0.12) continue; const x = X(n.t), w = Math.max(th * 0.8, X(end) - x - 2), h = n.g ? th * 1.6 : th; g.globalAlpha = 0.95; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.5, th * 0.1); bar(g, x, Y(n.m) - h / 2, w, h, n.g ? h * 0.2 : 0, true);
      const age = (t - end) / 0.55; if (age < 1 && n.d > 0.25) { g.fillStyle = '#ffd23f'; g.globalAlpha = 1 - age; const cx = X(end), cy = Y(n.m), R = th * (0.6 + 1.6 * Math.sqrt(age)); for (let s = 0; s < 8; s++) { const v = (s / 8) * 6.283 + i; g.beginPath(); g.arc(cx + Math.cos(v) * R, cy + Math.sin(v) * R, th * 0.15 * (1 - age * 0.6), 0, 7); g.fill(); } }
    }
    g.globalAlpha = 1;
  }
  // Kulans läge jämnas ut, så att den glider och tonar i stället för att blinka när rösten vinglar. on: hur synlig, fill: hur fylld (1 när tonen sitter), dir: pilen åt det håll rösten ska
  calm(p, t) {
    const a = p.at, live = !!a && t - a.u < 0.3, M = (this.balls ||= new Map()); let b = M.get(p.id); if (!b || Math.abs(t - b.t) > 1) M.set(p.id, (b = { t, y: null, on: 0, fill: 0, gold: 0, dir: 0, arrow: 0, off: 0, way: 0, seen: -9 })); const dt = Math.max(0, t - b.t), to = (v, w, s) => v + (w - v) * (1 - Math.exp(-dt / s)); b.t = t;
    if (live) { b.seen = t; if (b.y === null || b.on < 0.05) { b.y = a.y; b.fill = +a.hit; } } const show = t - b.seen < 0.35; b.on = to(b.on, show ? 1 : 0, show ? 0.05 : 0.2); if (!live) { b.off = 0; b.arrow = to(b.arrow, 0, 0.1); return b; }
    b.y = to(b.y, a.y, 0.06); b.fill = to(b.fill, a.hit ? 1 : 0, a.hit ? 0.05 : 0.3); b.gold = to(b.gold, a.kind === 'chord' ? 1 : 0, 0.12);
    const n = this.noteAt(t), d = n ? n.m - a.y : 0, way = a.hit || a.kind === 'chord' || !n || n.g || t < n.t - 0.05 || t > n.t + n.d || Math.abs(d) < 0.6 ? 0 : Math.sign(d); // pilen kommer först när rösten legat fel åt samma håll en stund
    if (way && way === b.way) b.off += dt; else if (way) { b.off = 0; b.way = way; } else b.off = Math.max(0, b.off - 2 * dt); const want = b.off > 0.18; if (want && b.arrow < 0.1) b.dir = b.way; b.arrow = to(b.arrow, want && b.dir === b.way ? 1 : 0, 0.08); return b;
  }
  // Kulan vid nu-linjen: fylld när tonen sitter, annars ihålig med en pil åt det håll rösten ska
  ball(g, p, t, { Y, th, now, top, end }) {
    const b = p.ball; if (!b || b.y === null || b.on < 0.02) return; const r = th * 0.64, y = Math.max(top + r * 1.3, Math.min(end - r * 1.3, Y(b.y))), dot = (k) => { g.beginPath(); g.arc(now, y, k, 0, 7); }; // utanför fönstret stannar kulan vid kanten
    g.fillStyle = p.color; g.globalAlpha = 0.3 * b.fill * b.on; dot(r * 1.55); g.fill(); g.globalAlpha = b.on; g.fillStyle = '#130a28'; dot(r); g.fill(); g.fillStyle = p.color; g.globalAlpha = b.on * b.fill; dot(r); g.fill();
    g.lineWidth = Math.max(2, th * 0.14); for (const [c, k] of [[p.color, 1], ['#ffd23f', b.gold], ['#fff', b.fill]]) if (k > 0.02) { g.strokeStyle = c; g.globalAlpha = b.on * k; dot(r); g.stroke(); }
    if (b.arrow > 0.03) { const s = b.dir > 0 ? -1 : 1, k = th * 0.5, q = y + s * (r + th * 0.35); g.globalAlpha = b.on * b.arrow; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(now, q + s * k * 1.2); g.lineTo(now - k, q); g.lineTo(now + k, q); g.closePath(); g.fill(); } g.globalAlpha = 1;
  }
}
function bar(g, x, y, w, h, r = 0, line = false) { r = r || Math.min(h / 2, w / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); line ? g.stroke() : g.fill(); }
