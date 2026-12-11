const BASE = 'https://anime3rb.com';
const ID_PREFIX = 'a3rb:';
const CACHE_SECONDS = 600;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': `public, max-age=${CACHE_SECONDS}`
    }
  });
}
function decode(s) {
  return (s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ').trim();
}
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)) out[m[1].toLowerCase()] = decode(m[3]);
  return out;
}
function text(html) {
  return decode((html || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
}
function absolute(href) {
  try { const u = new URL(href, BASE); return u.hostname.endsWith('anime3rb.com') ? u.href : null; } catch { return null; }
}
function titleId(url) { return ID_PREFIX + 'title:' + new URL(url).pathname.split('/').filter(Boolean).pop(); }
function titleUrl(id) {
  if (!id.startsWith(ID_PREFIX + 'title:')) return null;
  return BASE + '/titles/' + encodeURIComponent(id.slice((ID_PREFIX + 'title:').length));
}
function episodeId(url) { return ID_PREFIX + 'ep:' + btoa(url).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''); }
function episodeUrl(id) {
  if (!id.startsWith(ID_PREFIX + 'ep:')) return null;
  try {
    let b = id.slice((ID_PREFIX + 'ep:').length).replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    const url = atob(b); const u = new URL(url);
    return u.hostname.endsWith('anime3rb.com') && u.pathname.startsWith('/episode/') ? url : null;
  } catch { return null; }
}
async function getHtml(url, env, ctx) {
  const cache = caches.default;
  const key = new Request(url, { method: 'GET' });
  let response = await cache.match(key);
  if (response) return response.text();
  response = await fetch(url, { headers: {
    'user-agent': 'Mozilla/5.0 (compatible; Anime3rbStremioAddon/0.2)',
    'accept-language': 'ar,en-US;q=0.8,en;q=0.6'
  }, redirect: 'follow' });
  if (!response.ok) throw new Error(`Anime3rb HTTP ${response.status}`);
  const html = await response.text();
  const cached = new Response(html, { headers: { 'cache-control': `public, max-age=${CACHE_SECONDS}` } });
  ctx.waitUntil(cache.put(key, cached));
  return html;
}
async function catalog(search, env, ctx) {
  const url = search ? `${BASE}/search?q=${encodeURIComponent(search)}` : BASE + '/';
  const html = await getHtml(url, env, ctx);
  const found = new Map();
  for (const m of html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const tag = m[0].match(/^<a\b[^>]*>/i)?.[0] || '';
    const a = attrs(tag);
    const href = absolute(a.href || '');
    if (!href || !new URL(href).pathname.startsWith('/titles/')) continue;
    const name = text(m[0]) || decode(a.title || '');
    if (!name) continue;
    const imgTag = m[0].match(/<img\b[^>]*>/i)?.[0] || '';
    const img = attrs(imgTag);
    const poster = img['data-src'] || img['data-lazy-src'] || img.src || img['data-original'];
    const id = titleId(href);
    if (!found.has(id)) found.set(id, { id, type: 'series', name, ...(poster ? { poster: absolute(poster) || new URL(poster, BASE).href } : {}), description: 'المعلومات والحلقات من موقع Anime3rb' });
  }
  return [...found.values()].slice(0, 80);
}
async function meta(url, id, env, ctx) {
  const html = await getHtml(url, env, ctx);
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '';
  const ogTitle = html.match(/<meta\s+[^>]*property=["']og:title["'][^>]*>/i)?.[0] || '';
  const ogImage = html.match(/<meta\s+[^>]*property=["']og:image["'][^>]*>/i)?.[0] || '';
  const descTag = html.match(/<meta\s+[^>]*name=["']description["'][^>]*>/i)?.[0] || '';
  const name = text(h1) || attrs(ogTitle).content || 'Anime3rb';
  const poster = attrs(ogImage).content || '';
  const description = attrs(descTag).content || 'أنمي من مكتبة Anime3rb.';
  const videos = []; const seen = new Set();
  for (const m of html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const tag = m[0].match(/^<a\b[^>]*>/i)?.[0] || '';
    const href = absolute(attrs(tag).href || '');
    if (!href || !new URL(href).pathname.startsWith('/episode/') || seen.has(href)) continue;
    seen.add(href);
    const label = text(m[0]) || `حلقة ${videos.length + 1}`;
    const match = label.match(/(?:الحلقة|episode)\s*(\d+)/i) || href.match(/\/(\d+)(?:\?|$)/);
    videos.push({ id: episodeId(href), title: label, season: 1, episode: match ? Number(match[1]) : videos.length + 1, overview: 'افتح صفحة الحلقة على Anime3rb.' });
  }
  videos.sort((a, b) => a.episode - b.episode);
  return { id, type: 'series', name, ...(poster ? { poster: absolute(poster) || new URL(poster, BASE).href, background: absolute(poster) || new URL(poster, BASE).href } : {}), description, website: url, videos };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' } });
    if (url.pathname === '/manifest.json') return json({ id: 'community.anime3rb.public-catalog', version: '0.2.0', name: 'Anime3rb Arabic', description: 'كتالوج عربي عام لأنميات Anime3rb. يفتح صفحات الحلقات على الموقع.', resources: ['catalog', 'meta', 'stream'], types: ['series'], idPrefixes: [ID_PREFIX], catalogs: [{ type: 'series', id: 'anime3rb_recent', name: 'Anime3rb - أحدث الأنميات', extra: [{ name: 'search', isRequired: false }] }] });
    let m = url.pathname.match(/^\/catalog\/series\/anime3rb_recent(?:\/search=([^/]+))?\.json$/);
    if (m) { try { return json({ metas: await catalog(m[1] ? decodeURIComponent(m[1]) : '', env, ctx) }); } catch { return json({ metas: [] }); } }
    m = url.pathname.match(/^\/meta\/series\/(.+)\.json$/);
    if (m) { const id = decodeURIComponent(m[1]); const target = titleUrl(id); if (!target) return json({ meta: null }); try { return json({ meta: await meta(target, id, env, ctx) }); } catch { return json({ meta: null }); } }
    m = url.pathname.match(/^\/stream\/series\/(.+)\.json$/);
    if (m) { const target = episodeUrl(decodeURIComponent(m[1])); return json({ streams: target ? [{ name: 'Anime3rb', description: 'فتح صفحة الحلقة في المتصفح', externalUrl: target }] : [] }); }
    return json({ error: 'Not found' }, 404);
  }
};
