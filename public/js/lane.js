// Tonbanan: melodin rullar mot nu-linjen och sångarnas toner ritas ovanpå.
const NAMES = { hit: 1, chord: 0.95, scale: 0.6, miss: 0.35 };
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
      if (n.g) { const k = g.globalAlpha, y = Y(n.m) - th * 0.8, h = th * 1.6; g.globalAlpha = k * 0.4; g.fillRect(a, y, w, h); g.globalAlpha = k; g.fillRect(a, y, Math.max(4, th * 0.3), h); if (!s.notes[i - 1]?.g || n.t - s.notes[i - 1].t > 3) { g.font = `700 ${big ? H * 0.035 : 12}px system-ui`; g.fillText('I takt', a, y - (big ? H * 0.03 : 9)); } } /* taktslag: kanten visar när rösten ska slå till */
      else bar(g, a, Y(n.m) - th / 2, w, th); }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(now - 1, top, 2, H - top);
    for (const p of players) {
      const l = this.trail.get(p.id); if (!l) continue; let prev = null; g.lineCap = 'round';
      for (const [u, m, kind] of l) { if (u < t - behind) { prev = null; continue; } if (m === null) { prev = null; continue; } const y = Y(this.near(m, u)), x = X(u); g.strokeStyle = p.color; g.globalAlpha = NAMES[kind] ?? 0.4; g.lineWidth = kind === 'miss' ? th * 0.25 : th * 0.5; if (prev && Math.abs(prev[1] - y) < row * 2.5) { g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(x, y); g.stroke(); } prev = [x, y, u]; }
      g.globalAlpha = 1; if (prev && t - prev[2] < 0.3) { // tonen är på väg genom nätet: dra ut den till nu-linjen
        g.strokeStyle = p.color; g.lineWidth = th * 0.5; g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(now, prev[1]); g.stroke(); prev[0] = now; g.fillStyle = p.color; g.beginPath(); g.arc(prev[0], prev[1], th * 0.55, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    }
  }
}
function bar(g, x, y, w, h) { const r = Math.min(h / 2, w / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill(); }
