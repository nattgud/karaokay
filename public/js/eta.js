// Ungefär hur länge det dröjer tills varje låt i kön börjar. Mellan låtarna går det 10 till 30 sekunder.
const GAP = 20;
export const playing = (room) => room.phase === 'load' || room.phase === 'play';
// Sekunder till start för varje låt i kön. null: låten spelas nu. Står rummet stilla räknas det som att första låten startar nu.
export function waits(room, songs, now = Date.now()) {
  const len = (id) => songs.find((s) => s.id === id)?.duration || 240, on = playing(room); room.at ||= now; let t = 0; // room.at: när beskedet från servern kom
  return room.queue.map((q, i) => { if (on && !i) { t = Math.max(0, (room.left ?? len(q.id) + 5) - (now - room.at) / 1000) + GAP; return null; } const w = t; t += len(q.id) + GAP; return w; });
}
export function soon(s) {
  if (s < 45) return 'strax'; const m = Math.max(1, Math.round(s / 60)), n = m > 20 ? Math.round(m / 5) * 5 : m; // långt fram är det ändå en gissning
  return n < 60 ? `om ca ${n} min` : `om ca ${Math.floor(n / 60)} tim${n % 60 ? ` ${n % 60} min` : ''}`;
}
