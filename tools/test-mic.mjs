// Mikrofonen i mobilen: hinner telefonen inte med ska ljudbufferten växa tills rösten är hel, och tiden ska ändå stämma.
let now = 1000, bad = 0; const check = (ok, s) => { console.log(`${ok ? '  ok ' : ' FEL '} ${s}`); if (!ok) bad++; }, made = [], store = new Map();
Object.defineProperty(globalThis, 'performance', { value: { now: () => now } }); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const node = () => ({ connect() {}, disconnect() {}, gain: {}, port: { postMessage() {} } }); let need = 0.1, opened = 0; // need: så stor buffert klarar telefonen
class AC { constructor(o) { this.hint = o.latencyHint; this.t = 0; this.state = 'running'; this.sampleRate = 48000; this.audioWorklet = { addModule: async () => {} }; made.push(this); } get currentTime() { return this.t; } async resume() {} async close() { this.state = 'closed'; } createMediaStreamSource() { return node(); } createGain() { return node(); } }
globalThis.window = { AudioContext: AC }; globalThis.AudioWorkletNode = class { constructor(ac) { Object.assign(this, node()); ac.node = this; } };
Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { enumerateDevices: async () => [], getUserMedia: async () => { opened++; const t = { label: 'Default', stop() {}, getSettings: () => ({}) }; return { getTracks: () => [t], getAudioTracks: () => [t] }; } } } });
const { Mic, BUFFER, kindOf } = await import('../public/js/mic.js');
async function run(secs, loss) { // loss(ac): andelen av ljudet som telefonen tappar
  const sent = [], m = new Mic({ toServer: (t) => t, joined: true, sock: { emit: (_, first, t, pcm) => sent.push([first, t, pcm.byteLength / 2]) } }); await m.start(); m.sending = true; let lost = 0;
  for (const end = now + secs * 1000; now < end;) { const ac = m.ac; now += 16; lost += 0.016 * loss(ac); ac.t += 0.016; if (lost > 0.003) { now += lost * 1000; lost = 0; } ac.node.port.onmessage?.({ data: { at: ac.t - 0.016, pcm: new Int16Array(256).buffer } }); await null; if (m.growing) { now += 150; for (let i = 0; i < 30; i++) await null; await new Promise((r) => setTimeout(r)); } }
  return { m, sent };
}
{ const { m, sent } = await run(60, (ac) => (ac.hint < need ? 0.14 : 0)), late = sent.slice(sent.length / 3), got = late.reduce((a, x) => a + x[2], 0), all = late.at(-1)[0] + 256 - late[0][0]; check(m.ac.hint > need && opened === 2, `bufferten växer en gång, till ${m.ac.hint} s`); check(got / all > 0.999, `sedan kommer ${(100 * got / all).toFixed(1)} % av rösten fram`); check(made[0].state === 'closed', 'det gamla ljudet stängs');
  const off = sent.map(([f, t]) => t - f / 16), a = off.slice(0, 20).reduce((x, y) => x + y) / 20, b = off.slice(-20).reduce((x, y) => x + y) / 20; check(Math.abs(a - b) < 60, `rösten ligger rätt i tid efter bytet (${Math.round(b - a)} ms)`); }
{ const n = made.length; await run(20, () => 0); check(made.length === n + 1 && made.at(-1).hint === BUFFER[1], 'telefonen minns vad den behöver, och ett felfritt ljud ändras inte'); }
{ store.clear(); const n = made.length, { m } = await run(60, () => 0.14); check(made.length === n + BUFFER.length && m.ac.hint === BUFFER.at(-1), 'en telefon som aldrig hinner med fastnar inte i omstarter'); }
{ store.clear(); const n = made.length; const { m } = await run(10, () => 0); now += 9000; for (let i = 0; i < 100; i++) { now += 16; m.ac.t += 0.016; m.ac.node.port.onmessage({ data: { at: m.ac.t - 0.016, pcm: new Int16Array(256).buffer } }); } check(made.length === n + 1, 'en släckt skärm räknas inte som hack'); }
check(kindOf('Default') === 'own' && kindOf('USB Audio') === 'ext' && kindOf('Default', 16000) === 'bt', 'telefonens standardmikrofon räknas som egen');
console.log(bad ? `${bad} fel` : 'Allt stämmer'); process.exit(bad ? 1 : 0);
