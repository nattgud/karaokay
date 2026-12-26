// Mobilens mikrofon: startar den utan telefonens egna filter och strömmar ljudet till servern.
export class Mic {
  constructor(net) { this.net = net; this.on = false; this.n = 0; this.queue = []; this.level = 0; this.onLost = () => {}; }
  async start() {
    if (this.on) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Mikrofonen kräver en https-adress');
    const A = window.AudioContext || window.webkitAudioContext; this.ac ||= new A({ latencyHint: 0 }); this.ac.resume();
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); } catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'Du behöver tillåta mikrofonen' : 'Hittade ingen mikrofon'); }
    if (!this.ready) this.ready = this.ac.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url)); await this.ready; await this.ac.resume();
    this.src = this.ac.createMediaStreamSource(this.stream); this.node = new AudioWorkletNode(this.ac, 'mic', { numberOfOutputs: 1 }); const mute = this.ac.createGain(); mute.gain.value = 0;
    this.src.connect(this.node); this.node.connect(mute); mute.connect(this.ac.destination); this.off = null; this.late = [];
    this.node.port.onmessage = ({ data }) => this.chunk(data);
    this.stream.getTracks()[0].onended = () => { this.stop(); this.onLost(); }; this.on = true;
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch {}
  }
  async wake() { if (!this.on) return; if (this.ac.state !== 'running') this.ac.resume().catch(() => {}); try { this.lock = await navigator.wakeLock?.request('screen'); } catch {} } // skärmen släcktes eller appen byttes
  stop() { this.on = false; this.stream?.getTracks().forEach((t) => t.stop()); this.src?.disconnect(); this.node?.disconnect(); this.lock?.release?.().catch(() => {}); this.lock = null; this.queue = []; }
  chunk({ at, pcm }) {
    // Avståndet mellan ljudklockan och datorklockan: det minsta värdet är minst fördröjt
    const d = performance.now() - this.ac.currentTime * 1000; this.off = this.off === null ? d : Math.min(this.off + 0.002, d);
    // Har telefonen pausat ljudet (släckt skärm, samtal, byte av app) står ljudklockan still medan tiden går. Hoppa fram lika långt, annars hamnar resten av låten ur takt.
    this.late = d - this.off > 40 ? [...this.late, d] : []; if (this.late.length >= 20) { const off = Math.min(...this.late); this.n += Math.round((off - this.off) * 16); this.off = off; this.late = []; }
    const x = new Int16Array(pcm); let s = 0; for (let i = 0; i < x.length; i += 4) s += x[i] * x[i]; this.level = Math.max(Math.sqrt((s * 4) / x.length) / 32768, this.level * 0.94);
    const first = this.n; this.n += x.length; if (!this.sending) { this.queue = []; return; }
    this.queue.push([first, this.net.toServer(at * 1000 + this.off), pcm]); if (this.queue.length > 1000) this.queue.shift(); // högst 16 s väntar vid dåligt nät
    if (this.net.joined) { for (const q of this.queue) this.net.sock.emit('a', ...q); this.queue = []; }
  }
}
