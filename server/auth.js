// Lösenordet. Det som sätts i adminpanelen gäller, tills någon ändrar SITE_PASSWORD i serverns inställningar (så räddar man ett glömt lösenord).
import crypto from 'crypto';
import fs from 'fs';
const hash = (x, salt) => crypto.scryptSync(String(x), salt, 32).toString('base64url'), same = (a, b) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
export class Auth {
  constructor(file, env) { this.file = file; this.env = env; this.d = null; try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (same(d.env, hash(env, d.salt))) this.d = d; } catch (e) { if (e.code !== 'ENOENT') console.error('password.json gick inte att läsa. Lösenordet från inställningarna gäller.'); } this.make(); }
  make() { this.token = crypto.createHmac('sha256', this.d ? this.d.hash : this.env).update('karaokay-login').digest('base64url'); }
  get need() { return !!(this.d || this.env); }
  check(x) { return this.d ? same(hash(x, this.d.salt), this.d.hash) : same(x, this.env); }
  full(headers) { return !this.need || same((/(?:^|;\s*)karaokay=([^;]+)/.exec(headers.cookie || '') || [])[1] || '', this.token); }
  set(x) {
    if (typeof x !== 'string' || x.length < 8 || x.length > 200 || x !== x.trim()) throw new Error('Lösenordet måste ha minst 8 tecken'); const salt = crypto.randomBytes(16).toString('base64url');
    this.d = { salt, hash: hash(x, salt), env: hash(this.env, salt) }; fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.d), { mode: 0o600 }); fs.renameSync(`${this.file}.part`, this.file); this.make();
  }
}
