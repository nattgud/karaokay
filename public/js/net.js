// Anslutning och gemensam klocka
import { io } from '../vendor/socket.io.js';
export const BASE = new URL('.', location.href.split(/[?#]/)[0]).pathname;

export class Net {
  constructor(k) {
    this.offset = 0; this.joined = false; this.samples = [];
    this.sock = io({ path: `${BASE}socket.io`, auth: { k }, transports: ['websocket', 'polling'] });
    this.sock.on('connect', () => { this.samples = []; for (let i = 0; i < 8; i++) setTimeout(() => this.ping(), i * 120); }); this.sock.on('disconnect', () => { this.joined = false; });
    this.stale = false; this.onStale = () => location.reload(); this.sock.on('version', (v) => { this.v ??= v; if (v !== this.v) { this.stale = true; this.onStale(); } }); // spelet har uppdaterats medan sidan var öppen
    if (!k) this.sock.on('connect_error', (e) => { if (e.message === 'login') location.reload(); }); // lösenordet är bytt: visa inloggningen
    setInterval(() => this.ping(), 5000);
  }
  ping() { // snabbaste svaret ger bäst tid
    if (!this.sock.connected) return; const a = performance.now();
    this.sock.emit('time', (t) => { const b = performance.now(); this.samples.push({ rtt: b - a, off: t - (a + b) / 2 }); if (this.samples.length > 12) this.samples.shift(); this.offset = this.samples.reduce((x, y) => (y.rtt < x.rtt ? y : x)).off; });
  }
  toServer(p) { return p + this.offset; }
  now() { return performance.now() + this.offset; }
  call(ev, d = {}) { return new Promise((ok, no) => { const t = setTimeout(() => no(new Error('Servern svarar inte')), 35000); this.sock.emit(ev, d, (r) => { clearTimeout(t); r.ok ? ok(r) : no(new Error(r.error)); }); }); }
}
