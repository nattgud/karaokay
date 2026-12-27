// Spelet lär sig av inspelningarna. Analysdatorn lyssnar igenom dem och skickar hit siffror, aldrig ljud.
//   Toner: när minst två personer, i minst tre inspelningar, sjunger samma andra ton än analysen, är det troligen analysen som har fel.
//   Mikrofonen: den känslighet som hör mest rätt sång utan att annat ljud räknas.
// Inget skrivs i låten själv. Ändringarna läggs på när den laddas, så allt går att ta tillbaka.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STEPS, signed } from './replay.js';
const BASE = STEPS.indexOf(1), KEEP = 40, HEAR = 200, sha = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 16), num = (x, a, z) => Number.isFinite(x) && x >= a && x <= z;
export const sigOf = (s) => sha(JSON.stringify(s.notes.map((n) => [n.t, n.d, n.m, n.e || n.g || n.u || 0])) + (s.tuning || 0)); // ändras tonerna börjar låten om från början
// Programmet som analysdatorn kör: study.js och allt den använder
export function program() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), files = { 'package.json': '{"type":"module"}' }, add = (f) => { const k = path.relative(root, f).replace(/\\/g, '/'); if (files[k]) return; files[k] = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); for (const m of files[k].matchAll(/from\s*'(\.[^']+)'/g)) add(path.resolve(path.dirname(f), m[1])); };
  add(path.join(root, 'server/study.js')); return { v: sha(JSON.stringify(files)), main: 'server/study.js', files };
}

export class Learn {
  constructor(file) { this.file = file; this.prog = program(); this.d = { songs: {}, hear: [], n: 0, seen: [] }; try { this.d = { ...this.d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {} this.fit(); }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.part`, this.file); }
  reset() { this.d = { songs: {}, hear: [], n: 0, seen: this.d.seen }; this.fit(); this.save(); }
  forget(id) { if (this.d.songs[id]) { delete this.d.songs[id]; this.save(); } }
  // x: { take, v, song, sig, singers }. Samma inspelning räknas bara en gång.
  add(x) {
    const take = String(x?.take || '').slice(0, 60); if (!take || this.d.seen.includes(take) || !Array.isArray(x.singers)) return false; const at = Date.now();
    for (const s of x.singers.slice(0, 8)) {
      if (Array.isArray(s.hear) && s.hear.length === STEPS.length && s.hear.every((h) => num(h?.sing, -1, 1) && num(h?.noise, 0, 1))) this.d.hear.push({ v: String(x.v), own: !!s.own, h: s.hear.map((h) => [h.sing, h.noise]) });
      if (!s.notes || typeof s.notes !== 'object' || !/^[\w-]{1,64}$/.test(x.song) || !/^[0-9a-f]{16}$/.test(x.sig)) continue; let r = Object.hasOwn(this.d.songs, x.song) ? this.d.songs[x.song] : null; if (r?.sig !== x.sig) r = this.d.songs[x.song] = { sig: x.sig, l: [] };
      r.l.push({ who: String(s.who || '').slice(0, 20), at, n: Object.fromEntries(Object.entries(s.notes).filter(([k, v]) => /^\d{1,4}$/.test(k) && num(v, -6, 6)).slice(0, 5000)) }); r.l = r.l.slice(-KEEP);
    }
    this.d.hear = this.d.hear.slice(-HEAR); this.d.seen = [...this.d.seen, take].slice(-2000); this.d.n++; this.fit(); this.save(); return true;
  }
  // Känsligheten väljs för sig med TV och för sig med egen telefon eller extern mikrofon. Den ändras bara när det finns en tydlig vinst.
  fit() {
    this.tune = { tv: 1, own: 1 }; for (const k of ['tv', 'own']) {
      const l = this.d.hear.filter((x) => x.v === this.prog.v && x.own === (k === 'own')); if (l.length < 6) continue; const reach = l.length < 20 ? 1 : 2, gain = STEPS.map((_, i) => l.reduce((a, x) => a + x.h[i][0] - x.h[i][1], 0) / l.length);
      let b = BASE; for (let i = Math.max(0, BASE - reach); i <= Math.min(STEPS.length - 1, BASE + reach); i++) if (gain[i] > gain[b]) b = i; if (gain[b] - gain[BASE] > 0.01) this.tune[k] = STEPS[b];
    }
  }
  // Tonerna som ska ändras i en låt: nummer -> ny ton, i halvtoner från den gamla (0 = tonen var osäker men stämmer)
  fixes(s) {
    const r = Object.hasOwn(this.d.songs, s.id) ? this.d.songs[s.id] : null, out = new Map(); if (!r || r.l.length < 3 || r.sig !== sigOf(s)) return out;
    s.notes.forEach((n, i) => {
      if (n.g || n.e) return; const by = new Map(); let k = 0; for (const x of r.l) if (x.n[i] !== undefined) { k++; by.set(x.who, [...(by.get(x.who) || []), x.n[i]]); } if (k < 3 || by.size < 2) return;
      // Varje person väger lika mycket, hur många gånger de än har sjungit låten
      const one = [...by.values()].map((v) => { const c = v[v.length >> 1]; return signed(c + v.map((y) => signed(y - c)).sort((a, b) => a - b)[v.length >> 1]); }), c = one[0], d = Math.round(signed(c + one.reduce((a, y) => a + signed(y - c), 0) / one.length)), all = r.l.map((x) => x.n[i]).filter((v) => v !== undefined);
      if (one.some((y) => Math.abs(signed(y - d)) > 0.6) || all.filter((y) => Math.abs(signed(y - d)) <= 0.6).length < all.length * 0.75) return; if (d || n.u) out.set(i, signed(d));
    });
    return [...out.values()].filter(Boolean).length > s.notes.length * 0.15 ? new Map() : out; // så mycket fel har inte analysen: då är det något annat
  }
  apply(s) { const f = this.fixes(s); return f.size ? { ...s, notes: s.notes.map((n, i) => { if (!f.has(i)) return n; const { u, ...x } = n; return f.get(i) ? { ...x, m: x.m + f.get(i), e: 1 } : x; /* e: ska inte rättas tillbaka av förenklingen */ }) } : s; }
  view(lib) { let notes = 0, songs = 0; for (const id of Object.keys(this.d.songs)) { const s = this.d.songs[id].l.length >= 3 && lib.raw(id), n = s ? this.fixes(s).size : 0; notes += n; songs += !!n; } return { n: this.d.n, notes, songs, tuned: this.tune.tv !== 1 || this.tune.own !== 1 }; }
}
