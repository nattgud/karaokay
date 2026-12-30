// En inklistrad länk till ett klipp på YouTube. Titeln och kanalen frågas hos YouTube (gratis, utan nyckel; bara klippets id skickas).
export function link(q) {
  const m = /^(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/(\S*)$/i.exec(String(q).trim()); if (!m) return null;
  return /(?:^|[?&])v=([\w-]{11})(?![\w-])/.exec(m[1])?.[1] || /^(?:(?:shorts|embed|live|v)\/)?([\w-]{11})(?![\w-])/.exec(m[1])?.[1] || '';
}
export async function clip(yt, get = fetch) {
  const h = { yt, title: 'Klippet i länken', channel: '', duration: 0, views: 0, real: false, image: `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` };
  const r = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${yt}`)}`, { signal: AbortSignal.timeout(6000) }).catch(() => null); if (r && [400, 404].includes(r.status)) throw new Error('Klippet finns inte på YouTube');
  const x = r?.ok ? await r.json().catch(() => ({})) : {}, s = (v) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 150); return { ...h, title: s(x.title) || h.title, channel: s(x.author_name) };
}
