// Kopplade analysdatorer: egen nyckel för varje dator, kopplingskoder och programfilerna de hämtar.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex'), ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', HOUR = 3600e3;

export class Computers {
  constructor(file, src) { this.file = file; this.src = src; this.codes = new Map(); this.tries = []; try { this.d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.d = {}; } this.d.list ||= []; if (this.d.pace !== 2) Object.assign(this.d, { speed: {}, pace: 2 }); this.d.speed ||= {}; // farten lärdes in fel förut, så alla börjar om från sitt eget prov
    this.d.keep ||= {}; }
  save() { fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d), { mode: 0o600 }); fs.renameSync(`${this.file}.part`, this.file); }
  shares(id) { return !!this.d.group?.on && !this.d.keep?.[id]; }
  get speeds() { return { share: (id) => this.shares(id), power: (id) => this.power(id), get: (id) => this.d.speed[id] || null, set: (id, v) => { this.d.speed[id] = Math.round(v * 1000) / 1000; this.save(); } }; }
  // Hur mycket av datorn analysen får använda. off: den gör klart sin låt och tar inga nya
  power(id) { return this.d.power?.[id] || 'full'; }
  setPower(id, v) { if (!['full', 'half', 'low', 'off'].includes(v)) throw new Error('Okänd fart'); this.d.power ||= {}; if (v === 'full') delete this.d.power[id]; else this.d.power[id] = v; this.save(); }
  // En kod räcker till flera datorer och gäller i en timme
  code() { const now = Date.now(); for (const [c, t] of this.codes) if (t < now) this.codes.delete(c); const c = Array.from(crypto.randomBytes(10), (b) => ABC[b % ABC.length]).join(''); this.codes.set(c, now + HOUR); return c; }
  codeOk(c) { const now = Date.now(); this.tries = this.tries.filter((t) => now - t < 60000); if (this.tries.length >= 20) return false; const ok = (this.codes.get(String(c)) || 0) > now; if (!ok) this.tries.push(now); return ok; }
  pair(name) { const key = crypto.randomBytes(32).toString('base64url'), id = crypto.randomBytes(6).toString('hex'); this.d.list.push({ id, name: String(name || 'Dator').replace(/[\u0000-\u001f<>]/g, '').slice(0, 40), hash: sha(key), at: new Date().toISOString().slice(0, 10) }); this.save(); return { id, key }; }
  find(key) { const h = sha(String(key)); return this.d.list.find((c) => c.hash === h) || null; }
  // Nyckeln minns vi, så att datorn får veta att den är bortkopplad och kan avsluta sig själv
  remove(id) { const c = this.d.list.find((x) => x.id === id && !x.gone); if (!c) throw new Error('Datorn finns inte'); c.gone = true; delete this.d.speed[id]; this.save(); }
  list() { return this.d.list.filter((c) => !c.gone).map(({ id, name }) => ({ id, name })); }
  // Analysprogrammets filer. v ändras när någon fil ändras, och då uppdaterar datorerna sig själva.
  bundle() {
    if (this.b) return this.b; const files = {}; for (const f of fs.readdirSync(this.src).filter((x) => /^[\w-]+\.(py|txt)$/.test(x)).sort()) files[f] = fs.readFileSync(path.join(this.src, f), 'utf8').replace(/\r\n/g, '\n');
    const un = /avinstallera\.ps1'\), @'\n([\s\S]*?)\n'@/.exec(fs.readFileSync(path.join(this.src, 'install.ps1'), 'utf8').replace(/\r\n/g, '\n')); if (un) files['uninstall.txt'] = `${un[1]}\n`; // så att redan installerade datorer får den senaste avinstallationen
    return (this.b = { v: sha(JSON.stringify(files)).slice(0, 16), files });
  }
}
