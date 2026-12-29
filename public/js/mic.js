// Mobilens mikrofon: startar den utan telefonens egna filter och strömmar ljudet till servern.
// Det kan vara den inbyggda, en Bluetooth-mikrofon eller en mikrofon i ett externt ljudkort.
import { sweep, trip, GAP, LAST, LOW, HIGH } from './gauge.js';
const BT = /bluetooth|hands-?free|airpods|buds|\bbt\b|wireless|trådlös/i, OWN = /speakerphone|högtalartelefon|earpiece|hörlur.*telefon|built|inbygg|intern|iphone|ipad|array|realtek|främre|bakre|front|back|bottom/i;
const BTLATE = 150; // ms: så sent kommer ljudet från en Bluetooth-mikrofon, ungefär. Resten mäts med synkljudet eller på sången.
// Ljudbufferten i sekunder. För liten: telefonen hinner inte med och rösten hackar. Den växer av sig själv om det händer, och telefonen minns vad den behöver.
export const BUFFER = [0.08, 0.16, 0.3]; const OWNLATE = 'karaokay.mikrofontid', ROOM = 'karaokay.buffert', recall = () => { try { return Math.min(BUFFER.length - 1, Math.max(0, +localStorage.getItem(ROOM) || 0)); } catch { return 0; } };
export const kindOf = (label, rate = 0) => (/^(default|standard)$/i.test(label.trim()) ? (rate > 0 && rate <= 24000 ? 'bt' : 'own') : BT.test(label) || (rate > 0 && rate <= 24000 && !OWN.test(label)) ? 'bt' : !label || OWN.test(label) ? 'own' : 'ext');
export async function devices() { const l = (await Promise.race([navigator.mediaDevices?.enumerateDevices?.().catch(() => []), new Promise((r) => setTimeout(r, 1500))])) || []; return l.filter((d) => d.kind === 'audioinput' && d.label && !['default', 'communications', ''].includes(d.deviceId)).map((d) => ({ id: d.deviceId, label: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, ''), kind: kindOf(d.label) })); }
const find = async (w) => { const l = await devices(); return (l.find((d) => d.id === w.id) || l.find((d) => d.label === w.label))?.id || null; }; // id kan bytas när den kopplas in igen
export class Mic {
  constructor(net) { this.net = net; this.on = false; this.n = 0; this.queue = []; this.level = 0; this.late0 = 0; this.kind = 'own'; this.label = this.id = ''; this.next = null; this.onLost = this.onSwap = () => {}; this.keep = null; this.size = recall(); this.skips = []; this.want = null; this.probe = this.ear = null; this.tried = {}; }
  // Hur sent mikrofonen är, i sekunder. Beror på telefonen och ljudbufferten. null: inte uppmätt
  get spot() { return `${this.label}|${this.size}`; }
  get input() { try { const v = JSON.parse(localStorage.getItem(OWNLATE) || '{}')[this.spot]; return this.kind === 'own' && v > 0 ? v : null; } catch { return null; } }
  // Mäter mikrofonen med två korta svep ur telefonens högtalare. Görs en gång per telefon. true: ett nytt värde finns
  async gauge() {
    if (!this.on || this.kind !== 'own' || this.input !== null || this.probe || (this.tried[this.spot] || 0) >= 2) return false; const ac = this.ac, spot = this.spot; this.tried[spot] = (this.tried[spot] || 0) + 1; const got = (this.probe = []), outs = [];
    try {
      const d = sweep(ac.sampleRate), b = ac.createBuffer(1, d.length, ac.sampleRate), at = ac.currentTime + 0.4; b.getChannelData(0).set(d); for (const t of [at, at + GAP]) { const s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(t); }
      while (ac.currentTime < at + LAST + 0.4) { const s = ac.getOutputTimestamp?.(); if (s?.performanceTime > 0 && s.contextTime > 0) outs.push(s.performanceTime - s.contextTime * 1000); await new Promise((r) => setTimeout(r, 60)); if (this.ac !== ac || !this.on || ac.state !== 'running') return false; }
      if (!got.length) return false; const x = new Float32Array(got.length * 256); let i = 0; for (const [, p] of got) for (const v of p) x[i++] = v / 32768;
      const r = trip(x.subarray(0, i), got[0][0], at); if (r === null) return false;
      const heard = outs.length ? outs.sort((p, q) => p - q)[outs.length >> 1] - this.off : (ac.outputLatency || ac.baseLatency || 0) * 1000; // så sent lämnar ljudet högtalaren
      const v = r - heard / 1000; if (!(v > 0 && v < 0.4)) return false;
      const all = JSON.parse(localStorage.getItem(OWNLATE) || '{}'); all[spot] = +Math.min(HIGH, Math.max(LOW, v)).toFixed(3); localStorage.setItem(OWNLATE, JSON.stringify(all)); return true;
    } catch { return false; } finally { this.probe = null; }
  }
  record(keep) { if (this.keep === keep) return; this.keep = keep; this.whole = false; this.node?.port.postMessage({ full: !!keep }); } // keep: tar emot ljudet i full kvalitet under en låt
  // want: { id, label } för en viss mikrofon, null för den som telefonen väljer själv
  start(want = null) { return this.turn(() => this.open(want)); }
  turn(f) { const p = (this.busy || Promise.resolve()).then(f); this.busy = p.catch(() => {}); return p; } // ett byte i taget
  async open(want) {
    if (this.on) return; this.want = want;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Mikrofonen kräver en https-adress');
    const A = window.AudioContext || window.webkitAudioContext; this.ac ||= new A({ latencyHint: BUFFER[this.size] }); this.ac.resume();
    const open = (id) => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: id ? { ideal: 2 } : 1, ...(id && { deviceId: { exact: id } }) } }); // ett ljudkort har ofta mikrofonen i bara en av två kanaler
    const no = (e) => { throw new Error(e.name === 'NotAllowedError' ? 'Du behöver tillåta mikrofonen' : 'Hittade ingen mikrofon'); }; let id = want && (await find(want));
    this.stream = id ? await open(id).catch((e) => { if (e.name === 'NotAllowedError') no(e); id = null; return open().catch(no); }) : await open().catch(no);
    if (want && !id && (id = await find(want))) { const s = await open(id).catch(() => null); if (s) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = s; } } // namnen syns först när mikrofonen är tillåten
    const tr = this.stream.getAudioTracks()[0], set = tr.getSettings?.() || {}; this.id = set.deviceId || id || ''; this.label = tr.label; this.kind = kindOf(tr.label, set.sampleRate); this.late0 = this.kind === 'bt' ? BTLATE : 0;
    if (!this.ready) this.ready = this.ac.audioWorklet.addModule(new URL(`./mic-worklet.js${new URL(import.meta.url).search}`, import.meta.url)); /* samma version som resten, inte en gammal ur mellanlagret */ await this.ready; await this.ac.resume();
    this.src = this.ac.createMediaStreamSource(this.stream); this.node = new AudioWorkletNode(this.ac, 'mic', { numberOfOutputs: 1 }); const mute = this.ac.createGain(); mute.gain.value = 0;
    this.src.connect(this.node); this.node.connect(mute); mute.connect(this.ac.destination); this.off = null; this.late = []; this.jump = this.next !== null;
    this.node.port.onmessage = ({ data }) => (data.full ? (this.whole = true) && this.off !== null && this.keep?.add(this.net.toServer(data.at * 1000 + this.off - this.late0), new Int16Array(data.full), this.ac.sampleRate) : this.chunk(data)); if (this.keep) this.node.port.postMessage({ full: true });
    tr.onended = async () => { const had = this.kind; this.stop(); if (had !== 'own') try { await this.start(); return this.onSwap(); } catch {} this.onLost(); }; this.on = true; // urdragen mikrofon: fortsätt med telefonens egen
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch {}
  }
  async wake() { if (!this.on) return; if (this.ac.state !== 'running') this.ac.resume().catch(() => {}); try { this.lock = await navigator.wakeLock?.request('screen'); } catch {} } // skärmen släcktes eller appen byttes
  use(want) { return this.turn(async () => { const old = this.on; this.stop(); try { await this.open(want); } catch (e) { if (old) await this.open(null).catch(() => this.onLost()); throw e; } }); }
  stop() { this.on = false; this.stream?.getTracks().forEach((t) => t.stop()); this.src?.disconnect(); this.node?.disconnect(); this.lock?.release?.().catch(() => {}); this.lock = null; this.queue = []; }
  // Ljudet hackar: börja om med en större buffert. Räknaren hoppar fram lika långt som bytet tog.
  grow() {
    if (this.size >= BUFFER.length - 1 || this.growing) return; this.growing = true; this.size++; try { localStorage.setItem(ROOM, this.size); } catch {}
    return this.turn(async () => { if (!this.on) return; const old = this.ac; this.stop(); this.ac = this.ready = null; old.close?.().catch(() => {}); await this.open(this.want); }).catch(() => this.onLost()).finally(() => { this.growing = false; this.skips = []; });
  }
  chunk({ at, pcm }) {
    if (!this.ac) return; // sista biten från en buffert som just bytts ut
    // Avståndet mellan ljudklockan och datorklockan: det minsta värdet är minst fördröjt
    const d = performance.now() - this.ac.currentTime * 1000; this.off = this.off === null ? d : Math.min(this.off + 0.002, d);
    // Har telefonen pausat ljudet (släckt skärm, samtal, byte av app) står ljudklockan still medan tiden går. Hoppa fram lika långt, annars hamnar resten av låten ur takt.
    this.late = d - this.off > 40 + BUFFER[this.size] * 500 ? [...this.late, d] : []; if (this.late.length >= 20) { const off = Math.min(...this.late), now = performance.now(); if (off - this.off < 500) { this.skips = [...this.skips.filter((x) => now - x < 8000), now]; if (this.skips.length >= 3) this.grow(); } this.n += Math.round((off - this.off) * 16); this.off = off; this.late = []; }
    const x = new Int16Array(pcm); this.probe?.push([at, x.slice()]); this.ear?.(x); let s = 0; for (let i = 0; i < x.length; i += 4) s += x[i] * x[i]; this.level = Math.max(Math.sqrt((s * 4) / x.length) / 32768, this.level * 0.94);
    const t = at * 1000 + this.off - this.late0; if (this.jump) { this.n = Math.max(0, this.n + Math.round((t - this.next) * 16)); this.jump = false; } // bytt mikrofon: hoppa över tiden som bytet tog
    if (this.keep && !this.whole) this.keep.add(this.net.toServer(t), x, 16000); // reserv om ljudet i full kvalitet inte kommer
    const first = this.n; this.n += x.length; this.next = t + x.length / 16; if (!this.sending) { this.queue = []; return; }
    this.queue.push([first, this.net.toServer(t), pcm]); if (this.queue.length > 1000) this.queue.shift(); // högst 16 s väntar vid dåligt nät
    if (this.net.joined) { for (const q of this.queue) this.net.sock.emit('a', ...q); this.queue = []; }
  }
}
