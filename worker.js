/**
 * Cloudflare Worker entry point for Fun Facts Daily Official Podcast Hub.
 * - Serves /api/latest-rss directly from Kyle's Megaphone RSS feed (metadata-only, zero AI)
 * - Serves all static files from ./public via the ASSETS binding
 */

const RSS_URL = 'https://feeds.megaphone.fm/ARML3789803370';

function cleanDescription(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/\s*Listen Ad-Free on Patreon[\s\S]*$/i, '')
    .replace(/\s*More to explore:[\s\S]*$/i, '')
    .replace(/\s*Want to learn more\?[\s\S]*$/i, '')
    .replace(/\s*Fun Facts Daily is an Airwave Media Podcast[\s\S]*$/i, '')
    .trim()
    .slice(0, 320);
}

function matchTag(item, pattern) {
  const m = item.match(pattern);
  return m ? m[1].trim() : '';
}

function parseDurationSec(raw) {
  const s = String(raw || '').trim();
  if (!s) return 840;
  if (/^\d+$/.test(s)) return parseInt(s, 10) || 840;
  const parts = s.split(':').map((n) => parseInt(n, 10) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 840;
}

async function handleLatestRss() {
  try {
    const res = await fetch(RSS_URL, {
      headers: { 'User-Agent': 'FunFactsDailyHub-Worker/2.0' },
      cf: { cacheTtl: 300, cacheEverything: true }
    });

    if (!res.ok) {
      return Response.json({ error: 'Unable to reach Megaphone RSS feed' }, { status: 502 });
    }

    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];

    for (const item of items) {
      const title = matchTag(item, /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
      const epType = matchTag(item, /<itunes:episodeType>([\s\S]*?)<\/itunes:episodeType>/i).toLowerCase();
      if (
        epType === 'trailer' ||
        epType === 'bonus' ||
        /^(You Might Also Like|Introducing|Preview|Trailer)/i.test(title)
      ) {
        continue;
      }

      const guid = matchTag(item, /<guid[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/guid>/i);
      const pubDate = matchTag(item, /<pubDate>([\s\S]*?)<\/pubDate>/i);
      const durationSec = parseDurationSec(matchTag(item, /<itunes:duration>([\s\S]*?)<\/itunes:duration>/i));
      const rawImg = matchTag(item, /<itunes:image[^>]*href="([^"]+)"/i).replace(/&amp;/g, '&');
      const artworkUrl = rawImg.replace('max-w=3000&max-h=3000', 'max-w=600&max-h=600');
      const audioUrl = matchTag(item, /<enclosure[^>]*url="([^"]+)"/i);
      const rawDesc =
        matchTag(item, /<content:encoded>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/content:encoded>/i) ||
        matchTag(item, /<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i);

      return new Response(
        JSON.stringify({
          guid,
          title,
          pubDate,
          durationSec,
          artworkUrl,
          audioUrl,
          description: cleanDescription(rawDesc)
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }

    return Response.json({ error: 'No episode found in feed' }, { status: 404 });
  } catch (err) {
    return Response.json({ error: String(err?.message || 'RSS fetch failed') }, { status: 500 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/latest-rss') {
      return handleLatestRss();
    }

    return env.ASSETS.fetch(request);
  }
};
