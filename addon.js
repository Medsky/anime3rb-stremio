'use strict';

const { addonBuilder, serveHTTP } = require('stremio-addon-sdk');
const cheerio = require('cheerio');

const BASE = (process.env.ANIME3RB_BASE_URL || 'https://anime3rb.com').replace(/\/$/, '');
const PORT = Number(process.env.PORT || 7000);
const ID_PREFIX = 'a3rb:';
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

function absolute(href) {
  try {
    const u = new URL(href, BASE);
    return u.hostname.endsWith('anime3rb.com') ? u.href : null;
  } catch { return null; }
}
function textOf($, node) { return $(node).text().replace(/\s+/g, ' ').trim(); }
function idForTitle(url) {
  const slug = new URL(url).pathname.split('/').filter(Boolean).pop();
  return ID_PREFIX + 'title:' + slug;
}
function titleUrlFromId(id) {
  if (!id.startsWith(ID_PREFIX + 'title:')) return null;
  return BASE + '/titles/' + encodeURIComponent(id.slice((ID_PREFIX + 'title:').length));
}
function episodeId(url) {
  return ID_PREFIX + 'ep:' + Buffer.from(url).toString('base64url');
}
function episodeUrlFromId(id) {
  if (!id.startsWith(ID_PREFIX + 'ep:')) return null;
  try {
    const url = Buffer.from(id.slice((ID_PREFIX + 'ep:').length), 'base64url').toString();
    const parsed = new URL(url);
    return parsed.hostname.endsWith('anime3rb.com') && parsed.pathname.startsWith('/episode/') ? url : null;
  } catch { return null; }
}
async function getHtml(url) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.html;
  const response = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; Anime3rbStremioAddon/0.1; +https://stremio.com)',
      'accept-language': 'ar,en-US;q=0.8,en;q=0.6'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`Anime3rb returned HTTP ${response.status}`);
  const html = await response.text();
  cache.set(url, { time: Date.now(), html });
  return html;
}
function imageFrom($, node) {
  const img = $(node).find('img').first();
  const src = img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src') || img.attr('data-original');
  if (!src) return undefined;
  try { return new URL(src, BASE).href; } catch { return undefined; }
}

async function scrapeCatalog(search) {
  const pageUrl = search
    ? `${BASE}/search?q=${encodeURIComponent(search)}`
    : BASE + '/';
  const html = await getHtml(pageUrl);
  const $ = cheerio.load(html);
  const found = new Map();
  $('a[href*="/titles/"]').each((_, a) => {
    const href = absolute($(a).attr('href'));
    if (!href || !new URL(href).pathname.startsWith('/titles/')) return;
    const name = textOf($, a) || $(a).find('img').attr('alt') || '';
    if (!name) return;
    const poster = imageFrom($, a) || imageFrom($, $(a).parent());
    const id = idForTitle(href);
    if (!found.has(id)) found.set(id, {
      id, type: 'series', name: name.replace(/\s+/g, ' ').trim(), poster,
      description: 'المعلومات والحلقات من موقع Anime3rb',
      website: href
    });
  });
  return [...found.values()].slice(0, 80);
}

async function scrapeMeta(url, id) {
  const html = await getHtml(url);
  const $ = cheerio.load(html);
  const h1 = $('h1').first();
  const name = textOf($, h1) || $('meta[property="og:title"]').attr('content') || 'Anime3rb';
  const poster = $('meta[property="og:image"]').attr('content') || imageFrom($, $('main').first()) || imageFrom($, 'body');
  const description = $('meta[name="description"]').attr('content') || textOf($, $('main p').first()) || 'أنمي من مكتبة Anime3rb.';
  const videos = [];
  const seen = new Set();
  $('a[href*="/episode/"]').each((_, a) => {
    const href = absolute($(a).attr('href'));
    if (!href || !new URL(href).pathname.startsWith('/episode/') || seen.has(href)) return;
    seen.add(href);
    const label = textOf($, a) || `حلقة ${videos.length + 1}`;
    const match = label.match(/(?:الحلقة|episode)\s*(\d+)/i) || href.match(/\/(\d+)(?:\?|$)/);
    const number = match ? Number(match[1]) : videos.length + 1;
    videos.push({
      id: episodeId(href),
      title: label,
      season: 1,
      episode: number,
      released: undefined,
      overview: 'اضغط لفتح صفحة الحلقة على Anime3rb.'
    });
  });
  videos.sort((a, b) => a.episode - b.episode);
  return {
    id, type: 'series', name, poster, background: poster,
    description,
    genres: [],
    website: url,
    videos
  };
}

const builder = new addonBuilder({
  id: 'community.anime3rb.public-catalog',
  version: '0.1.0',
  name: 'Anime3rb Arabic (Public Catalog)',
  description: 'كتالوج عربي عام لأنميات Anime3rb. يفتح صفحات الحلقات على الموقع؛ لا يستخرج أو يتجاوز روابط البث المحمية.',
  resources: ['catalog', 'meta', 'stream'],
  types: ['series'],
  idPrefixes: [ID_PREFIX],
  catalogs: [{
    type: 'series',
    id: 'anime3rb_recent',
    name: 'Anime3rb - أحدث الأنميات',
    extra: [{ name: 'search', isRequired: false }]
  }],
  behaviorHints: { configurable: false, configurationRequired: false }
});

builder.defineCatalogHandler(async ({ extra = {} }) => {
  try {
    const metas = await scrapeCatalog(extra.search || '');
    return { metas: metas.map(({ website, ...meta }) => meta) };
  } catch (err) {
    console.error('Catalog error:', err.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ id }) => {
  const url = titleUrlFromId(id);
  if (!url) return { meta: null };
  try { return { meta: await scrapeMeta(url, id) }; }
  catch (err) { console.error('Meta error:', err.message); return { meta: null }; }
});

// externalUrl opens the episode page in a browser. It is not an in-app video stream.
builder.defineStreamHandler(async ({ id }) => {
  const url = episodeUrlFromId(id);
  if (!url) return { streams: [] };
  return {
    streams: [{
      name: 'Anime3rb',
      description: 'فتح صفحة الحلقة على موقع Anime3rb في المتصفح',
      externalUrl: url
    }]
  };
});

serveHTTP(builder.getInterface(), { port: PORT });
console.log(`Anime3rb addon running: http://127.0.0.1:${PORT}/manifest.json`);
console.log('For installation on another device, deploy this service on a public HTTPS host.');
