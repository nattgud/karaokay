// Hur säkert är det att klippet är låten på skiva? Datorn jämför ljudet: rec är vad den hörde, sure är 0-100, ok att någon har godkänt klippet, want vilken version som är vald (Live, Körversion …), tomt för studioversionen.
// Ger [nivå 0-3, text], eller null för filer som inte kommer från YouTube.
export function match(s) {
  if (!/^yt-/.test(s?.id || '')) return null; if (s.ok || s.rec === 'vald') return [3, 'Godkänd'];
  if (s.want) return s.rec === 'studio' && /live|akustisk|remix|piano|orkester|demo|cover|karaoke/i.test(s.want) ? /* andra versioner, som den svenska, finns också på skiva */ [1, `Studioversion, inte ${s.want.toLowerCase()}`] : [3, `${s.want}, som valt`];
  if (s.rec === 'studio') return (s.sure ?? 99) >= 80 ? [3, 'Säker'] : [2, 'Ganska säker'];
  if (s.rec === 'live') return [0, 'Live']; if (s.rec === 'annan') return s.sure >= 20 ? [1, 'Osäker'] : [0, 'Troligen fel'];
  return [1, s.rec === 'okänd' ? 'Går inte att jämföra' : 'Inte kontrollerad'];
}
export const unsure = (s) => (match(s)?.[0] ?? 3) < 2;
// Går att byta till studioversionen: bara när det är den som är vald
export const swappable = (s) => unsure(s) && !s.want && (s.rec === 'live' || s.rec === 'annan');
