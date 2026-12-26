// Tonbanan: melodin rullar mot nu-linjen och sångarnas toner ritas ovanpå.
export class Lane {
  constructor(cv) { this.cv = cv; this.song = null; this.trail = new Map(); this.mid = 60; this.fx = []; }
  load(song) { this.song = song; this.tint = null; this.trail.clear(); this.fx = []; const m = song.notes.map((n) => n.m).sort((a, b) => a - b); this.lo = m[Math.floor(m.length * 0.02)]; this.hi = m[Math.floor(m.length * 0.98)]; const pad = Math.max(3, (15 - (this.hi - this.lo)) / 2); this.lo -= pad; this.hi += pad; }
  // I en duett får varje ton sin sångares färg. Gemensamma toner är vita.
  paint(parts, a, b) { this.tint = parts && parts.map((p) => (p === 'a' ? a : p === 'b' ? b : null)); }
  add(id, frames) { const l = this.trail.get(id) || []; l.push(...frames); if (l.length > 900) l.splice(0, l.length - 900); this.trail.set(id, l); }
  drop(id, ts) { if (ts.length) { const s = new Set(ts); for (const f of this.trail.get(id) || []) if (s.has(f[0])) f[1] = null; } }
  // Oktaven spelar ingen roll: rita rösten i samma oktav som melodin
  near(m, t) { const n = this.noteAt(t), c = n ? n.m : (this.lo + this.hi) / 2; m -= this.song.tuning || 0; while (m - c > 6) m -= 12; while (c - m > 6) m += 12; return m; }
  noteAt(t) { let best = null; for (const n of this.song.notes) { if (n.t > t + 1) break; if (n.t + n.d > t - 1) best = n; if (n.t <= t && n.t + n.d > t) return n; } return best; }
  draw(t, players, { ahead = 5, behind = 2.5, big = false } = {}) {
    const cv = this.cv, dpr = Math.min(devicePixelRatio || 1, big ? 1.5 : 2), W = cv.clientWidth, H = cv.clientHeight; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = W * dpr; cv.height = H * dpr; }
    const g = cv.getContext('2d'), s = this.song; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (!s) return;
    const X = (u) => ((u - t + behind) / (ahead + behind)) * W, top = big ? H * 0.12 : 26, row = (H - top - 8) / (this.hi - this.lo + 1), Y = (m) => top + (this.hi - m + 0.5) * row, now = X(t), th = Math.max(6, Math.min(row * 0.85, big ? 30 : 16));
    g.lineWidth = 1; for (const b of s.beats) if (b > t - behind && b < t + ahead) { g.strokeStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.moveTo(X(b), top); g.lineTo(X(b), H); g.stroke(); }
    g.textBaseline = 'middle'; g.font = `700 ${big ? H * 0.045 : 14}px system-ui`;
    for (const c of s.chords) {
      if (c.t + c.d < t - behind || c.t > t + ahead) continue; const a = Math.max(0, X(c.t)), z = X(c.t + c.d), on = c.t <= t && c.t + c.d > t;
      if (on && s.notes.some((n) => !n.g && n.t < t + 0.8 && n.t + n.d > t - 0.8)) for (let m = Math.ceil(this.lo); m <= this.hi; m++) if (c.pcs.includes(((m % 12) + 12) % 12)) { g.fillStyle = 'rgba(255,210,63,.13)'; g.fillRect(now, Y(m) - row / 2, z - now, row); } // ackordets toner: här finns stilpoängen
      g.fillStyle = on ? '#ffd23f' : 'rgba(255,255,255,.45)'; if (z - a > g.measureText(c.name).width + 8) g.fillText(c.name, a + 6, top / 2);
    }
    for (let i = 0; i < s.notes.length; i++) { const n = s.notes[i]; if (n.t + n.d < t - behind || n.t > t + ahead) continue; const a = X(n.t), w = Math.max(th * 0.8, X(n.t + n.d) - a - 2); g.fillStyle = this.tint?.[i] || '#fff'; g.globalAlpha = n.t <= t && n.t + n.d > t ? 1 : n.t > t ? 0.55 : 0.2; if (n.u) g.globalAlpha *= 0.35; /* osäker ton: räknas inte */
      if (n.g) { const k = g.globalAlpha, y = Y(n.m) - th * 0.8, h = th * 1.6; g.globalAlpha = k * 0.4; bar(g, a, y, w, h, Math.min(w / 2, h * 0.2)); g.globalAlpha = k; bar(g, a, y, Math.max(4, th * 0.3), h, 2); if (!s.notes[i - 1]?.g || n.t - s.notes[i - 1].t > 3) { g.font = `700 ${big ? H * 0.035 : 12}px system-ui`; g.fillText('I takt', a, y - (big ? H * 0.03 : 9)); } } /* taktslag: kanten visar när rösten ska slå till */
      else bar(g, a, Y(n.m) - th / 2, w, th); }
    g.globalAlpha = 1; const on = players.filter((p) => this.trail.get(p.id)?.length);
    on.forEach((p, i) => this.voice(g, p, t, { X, Y, th, row, from: t - behind, now, half: on.length > 1 ? (i ? 1 : -1) : 0 }));
    g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(now - 1, top, 2, H - top); on.forEach((p) => this.ball(g, p, t, { Y, th, now }));
  }
  // Sångarens spår. Träffar fyller själva tonen med sångarens färg. Det som är fel ritas som en tunn, mjuk linje där rösten låg.
  voice(g, p, t, { X, Y, th, row, from, half }) {
    const N = this.song.notes, runs = [], lines = []; let run = null, line = null, last = null, k = 0; p.at = null;
    for (const [u, m, kind] of this.trail.get(p.id)) {
      if (u < from - 4) continue; if (m === null) { line = null; continue; }
      while (k < N.length - 1 && N[k].t + N[k].d < u - 0.02) k++; let i = k; if (N[i].t > u + 0.02 && i && u - N[i - 1].t - N[i - 1].d < N[i].t - u) i--; const n = N[i];
      if (kind === 'hit') { if (run && run.i === i && u - run.b < 0.12) run.b = u + 0.016; else runs.push((run = { i, a: u, b: u + 0.016 })); line = null; last = [u, n.m]; } // korta glapp i en träffad ton syns inte
      else { const y = this.near(m, u); if (!line || line.kind !== kind || Math.abs(line.p[line.p.length - 1][1] - y) > 3 || u - line.p[line.p.length - 1][0] > 0.1) { const old = line, z = old ? old.p[old.p.length - 1] : last; line = { kind, p: z && u - z[0] < 0.06 && Math.abs(z[1] - y) < 1.2 ? [z] : [] }; lines.push(line); } line.p.push([u, y]); last = [u, y]; }
      p.at = { u, m, y: last[1], hit: kind === 'hit', kind, n };
    }
    const live = p.at && t - p.at.u < 0.3; g.lineCap = g.lineJoin = 'round';
    for (const l of lines) { // rösten utanför tonen: jämnad, så att den inte hackar
      const q = l.p, tail = live && l === lines[lines.length - 1] && !p.at.hit, P = q.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 4); j <= Math.min(q.length - 1, i + 4); j++) { s += q[j][1]; c++; } return [X(q[i][0]), Y(i ? s / c : q[0][1])]; }); if (tail) { P.push([X(t), P[P.length - 1][1]]); } if (P.length < 4) continue;
      const style = l.kind === 'chord'; g.strokeStyle = style ? '#ffd23f' : p.color; g.globalAlpha = style ? 0.95 : l.kind === 'scale' ? 0.6 : 0.5; g.lineWidth = th * (style ? 0.42 : 0.24); g.beginPath(); g.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length - 1; i++) g.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2); g.lineTo(P[P.length - 1][0], P[P.length - 1][1]); g.stroke();
    }
    const got = new Map();
    for (const r of runs) {
      const n = N[r.i], end = n.t + n.d, side = this.tint?.[r.i] ? 0 : half; let a = Math.max(n.t, r.a), b = Math.min(end, r.b); if (a - n.t < 0.12) a = n.t; if (live && r === run && p.at.hit) b = Math.min(end, t); else if (end - b < 0.12 && t > end) b = end; if (b <= a) continue; got.set(r.i, (got.get(r.i) || 0) + b - a);
      const h = (n.g ? th * 1.6 : th) * (side ? 0.5 : 1), y = Y(n.m) + (side * h) / 2 - h / 2, x = X(a), w = Math.max(h * 0.9, X(b) - x - 2), now = live && r === run && p.at.hit && end > t;
      if (now) { g.globalAlpha = 0.28; g.fillStyle = p.color; bar(g, x - h * 0.28, y - h * 0.28, w + h * 0.56, h * 1.56, n.g ? h * 0.3 : 0); } // sken runt tonen som träffas just nu
      g.globalAlpha = now ? 1 : 0.92; g.fillStyle = p.color; bar(g, x, y, w, h, n.g ? h * 0.2 : 0); g.globalAlpha = 0.35; g.fillStyle = '#fff'; if (w > h) bar(g, x + h * 0.3, y + h * 0.16, w - h * 0.6, h * 0.2);
    }
    for (const [i, sum] of got) { // hela tonen satt: ljus kant, och gnistor just när den tar slut
      const n = N[i], end = n.t + n.d; if (n.u || t < end || sum < n.d * 0.8 || n.d < 0.12) continue; const x = X(n.t), w = Math.max(th * 0.8, X(end) - x - 2), h = n.g ? th * 1.6 : th; g.globalAlpha = 0.95; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.5, th * 0.1); bar(g, x, Y(n.m) - h / 2, w, h, n.g ? h * 0.2 : 0, true);
      const age = (t - end) / 0.55; if (age < 1 && n.d > 0.25) { g.fillStyle = '#ffd23f'; g.globalAlpha = 1 - age; const cx = X(end), cy = Y(n.m), R = th * (0.6 + 1.6 * Math.sqrt(age)); for (let s = 0; s < 8; s++) { const v = (s / 8) * 6.283 + i; g.beginPath(); g.arc(cx + Math.cos(v) * R, cy + Math.sin(v) * R, th * 0.15 * (1 - age * 0.6), 0, 7); g.fill(); } }
    }
    g.globalAlpha = 1;
  }
  // Kulan vid nu-linjen: fylld med vit ring när tonen sitter, annars ihålig med en pil åt det håll rösten ska
  ball(g, p, t, { Y, th, now }) {
    const a = p.at; if (!a || t - a.u > 0.3) return; const y = Y(a.y), r = th * (a.hit ? 0.72 : 0.5); if (a.hit) { g.globalAlpha = 0.3; g.fillStyle = p.color; g.beginPath(); g.arc(now, y, r * (1.5 + 0.12 * Math.sin(t * 12)), 0, 7); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = a.hit ? p.color : '#130a28'; g.strokeStyle = a.hit ? '#fff' : a.kind === 'chord' ? '#ffd23f' : p.color; g.lineWidth = Math.max(2, th * 0.14); g.beginPath(); g.arc(now, y, r, 0, 7); g.fill(); g.stroke();
    const n = this.noteAt(t); if (a.hit || a.kind === 'chord' || !n || n.g || t < n.t - 0.05 || t > n.t + n.d) return; const d = n.m - a.y; if (Math.abs(d) < 0.6) return; const s = d > 0 ? -1 : 1, k = th * 0.5, b = y + s * (r + th * 0.35); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(now, b + s * k * 1.2); g.lineTo(now - k, b); g.lineTo(now + k, b); g.closePath(); g.fill();
  }
}
function bar(g, x, y, w, h, r = 0, line = false) { r = r || Math.min(h / 2, w / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); line ? g.stroke() : g.fill(); }
