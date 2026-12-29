// Sidnummer: första, sista och de närmast den man är på. Sidorna räknas från 0, och data-p är sidan knappen går till.
export function pager(page, n, size) {
  const last = Math.ceil(n / size) - 1; if (last < 1) return '';
  const l = [...new Set([0, page - 1, page, page + 1, last, ...(page < 3 ? [1, 2, 3] : []), ...(page > last - 3 ? [last - 1, last - 2, last - 3] : [])])].filter((x) => x >= 0 && x <= last).sort((a, b) => a - b);
  const go = (p, text, name, off) => `<button type="button" data-p="${p}" aria-label="${name}"${off ? ' disabled' : ''}>${text}</button>`;
  return go(page - 1, '‹', 'Förra sidan', !page) + l.map((x, i) => `${i && x - l[i - 1] > 1 ? '<span aria-hidden="true">…</span>' : ''}<button type="button" data-p="${x}" aria-label="Sida ${x + 1} av ${last + 1}"${x === page ? ' aria-current="page"' : ''}>${x + 1}</button>`).join('') + go(page + 1, '›', 'Nästa sida', page === last);
}
