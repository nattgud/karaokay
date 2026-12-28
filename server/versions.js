// Olika versioner av samma låt: körversion, live, akustisk … Titeln avslöjar vilken det är.
export const fold = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’´`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KINDS = { choir: /\b(choir|choral|chorale|gospel|kor|korversion)\b/, orchestra: /\b(orchestra|orchestral|symphonic|symphony|philharmonic|orkester|orkesterversion)\b/, piano: /\bpiano\b/, live: /\b(live|konsert|concert|unplugged|mtv unplugged)\b/, acoustic: /\b(acoustic|akustisk|unplugged|stripped)\b/, remix: /\b(remix|mashup|bootleg|club mix|dance mix|extended|rework)\b/, demo: /\bdemo\b/, cover: /\b(cover|covered|tribute|in the style of)\b/, karaoke: /\b(karaoke|instrumental|backing track|minus one|playback|sing along|singback|sing king)\b/, odd: /\b(andrad version|sped up|speed up|slowed|reverb|nightcore|8d|reaction|tutorial|lesson|how to play|guitar tab|drum cam|bass boosted|loop|1 hour|10 hours|teaser|trailer|snippet|parody|isolated|acapella|a cappella)\b/ };
const NAMES = { choir: 'Körversion', orchestra: 'Orkester', piano: 'Piano', live: 'Live', acoustic: 'Akustisk', remix: 'Remix', demo: 'Demo', cover: 'Cover', karaoke: 'Karaoke', odd: 'Ändrad version' };
const SAME = /\b(7|12|\d{4}|uk|us|album|single|radio|original|video|lp|ep|remaster|remastered|long|short|full|explicit|clean|stereo|mono|alternate|main|edit|official|lyrics?|audio|hd|hq|deluxe)\b/; // samma inspelning, eller så gott som
export const kinds = (t) => Object.keys(KINDS).filter((k) => KINDS[k].test(t));

// "Hello - Live at Wembley" -> själva titeln och vilken sorts version det är
export function split(title) {
  const m = /^(.+?)(\s+[-–—]\s+.*|\s*[([].*)?$/.exec(String(title).trim()), core = m?.[1] || title, tail = m?.[2] || ''; return { core, tail: tail.replace(/^[\s\-–—([]+|[)\]]+$/g, ''), kinds: kinds(fold(tail)) };
}
// Versionens namn att visa, eller tomt för den vanliga inspelningen. Det som inte känns igen behåller sitt eget namn: (Taylor's Version)
export function version(title) {
  const s = split(title); if (s.kinds.length) return s.kinds.slice(0, 2).map((k) => NAMES[k]).join(', ');
  return s.tail.split(/[)\]]\s*[([]?|\s[-–—]\s|[([]/).map((x) => x.replace(/\s+from\s.*$/i, '').trim()).find((x) => /\b(version|mix)\b/.test(fold(x)) && !SAME.test(fold(x)) && !/^(version|mix)$/.test(fold(x)))?.slice(0, 40) || '';
}
export const named = (title, v) => (v && !version(title) ? `${title} (${v})` : title);
// Samma artist och låt, oavsett version
export const work = (artist, title) => fold(`${String(artist || '').split(',')[0]} ${split(title).core}`);
// Våra egna namn på engelska, för sökningar
export const abroad = (t) => t.replace(/körversion/gi, 'choir version').replace(/akustisk/gi, 'acoustic').replace(/\borkester\b/gi, 'orchestra').replace(/ändrad version/gi, '');
