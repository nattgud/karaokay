// Ackordnamn → toner. Delas av redigeraren och servern. H och B betyder samma ton här, som i analysen.
const ROOT = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11, B: 11 }, KIND = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7], sus2: [0, 2, 7], dim: [0, 3, 6], aug: [0, 4, 8], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 5: [0, 7] };
export function chordTones(name) {
  const m = /^([A-H])([#b]?)(.*)$/.exec(String(name).trim()); if (!m || !Object.hasOwn(KIND, m[3])) return null;
  const r = ROOT[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); return KIND[m[3]].map((i) => (r + i + 12) % 12).sort((a, b) => a - b);
}
export const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
export const keyOf = (root, minor) => ({ name: `${NAMES[root]} ${minor ? 'moll' : 'dur'}`, pcs: (minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((i) => (i + root) % 12).sort((a, b) => a - b) });
