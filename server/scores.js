// Topplistan för varje låt: data/scores.json
import fs from 'fs';
import { points } from '../public/js/points.js';
const OLD = { easy: 0.92, normal: 0.79, hard: 0.7 }; // resultat från när nivåerna var snällare (v saknas) räknas om, så att de går att slå
export class Scores {
  constructor(file) { this.file = file; try { this.d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') { fs.copyFileSync(file, `${file}.trasig`); console.error('scores.json gick inte att läsa. En kopia sparades.'); } this.d = {}; } }
  top(id) { return (this.d[id] || []).map((x) => { const total = Math.round(10 * Math.min(130, x.total * (x.v ? 1 : OLD[x.level] || 1))) / 10; return { ...x, total, pts: points(total, x.level) }; }).sort((a, b) => b.pts - a.pts); }
  // Ger placeringen (1–5) för varje resultat, eller null
  add(id, list) {
    const rows = list.filter((x) => x.total > 0).map((x) => ({ name: x.name, total: x.total, level: x.level, v: 2, pts: points(x.total, x.level), at: new Date().toISOString().slice(0, 10), pid: x.id })), all = [...this.top(id), ...rows].sort((a, b) => b.pts - a.pts).slice(0, 5);
    const rank = Object.fromEntries(list.map((x) => { const i = all.findIndex((r) => r.pid === x.id); return [x.id, i < 0 ? null : i + 1]; }));
    this.d[id] = all.map(({ pid, pts, ...r }) => ({ ...r, v: 2 })); this.save(); return rank;
  }
  remove(id) { delete this.d[id]; this.save(); }
  save() { fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.d)); fs.renameSync(`${this.file}.tmp`, this.file); }
}
