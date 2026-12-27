// En låts poäng, samma i övning, tävling och topplista. Hela låten rätt är 10 000 poäng, och stil och vibrato ger högst en femtedel till.
// total: procenten plus bonusen. En svårare nivå ger lägre procent, så den är värd mer: då lönar det sig aldrig att välja en nivå som inte passar.
export const WORTH = { easy: 1, normal: 1.15, hard: 1.5 };
export const points = (total, level) => Math.round(Math.max(0, total) * 100 * (WORTH[level] || 1));
export const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0'); // 12 345
// Ställningen, bäst först. Lika poäng ger samma plats.
export function standings(contest, players, extra = {}) {
  const l = contest.who.map((id) => players.find((p) => p.id === id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name, color: p.color, on: p.on, sung: contest.sung[p.id] || 0, pts: (contest.points[p.id] || 0) + (extra[p.id] || 0) })).sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name, 'sv'));
  for (const x of l) x.place = 1 + l.filter((y) => y.pts > x.pts).length; return l;
}
