/**
 * Cloudflare Pages Function: /api/latest-rss
 * Automatically fetches ONLY the newest episode's metadata from Kyle's Megaphone RSS feed
 * (zero AI question generation!) with 10-minute edge caching so the Home "Latest Episode"
 * player stays fresh every single weekday at $0/month.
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
    .replace(/\s*Fun Facts Daily is an Airwave Media Podcast[\s\S]*$/i, '')
    .trim()
    .slice(0, 320);
}

function matchTag(item, pattern) {
  const m = item.match(pattern);
  return m ? m[1].trim() : '';
}

export async function onRequestGet() {
  try {
    const res = await fetch(RSS_URL, {
      headers: { 'User-Agent': 'FunFactsDailyHub-Cloudflare/2.0' },
      cf: { cacheTtl: 600, cacheEverything: true }
    });
    if (!res.ok) {
      return new Response(JSON.stringify({ error: 'Unable to reach RSS feed' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
    for (const item of items) {
      const title = matchTag(item, /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
      const epType = matchTag(item, /<itunes:episodeType>([\s\S]*?)<\/itunes:episodeType>/i).toLowerCase();
      if (epType === 'trailer' || epType === 'bonus' || /^(You Might Also Like|Introducing|Preview|Trailer)/i.test(title)) {
        continue;
      }

      const guid = matchTag(item, /<guid[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/guid>/i);
      const pubDate = matchTag(item, /<pubDate>([\s\S]*?)<\/pubDate>/i);
      const durationSec = parseInt(matchTag(item, /<itunes:duration>([\s\S]*?)<\/itunes:duration>/i) || '840', 10) || 840;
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
            'Cache-Control': 'public, max-age=300'
          }
        }
      );
    }

    return new Response(JSON.stringify({ error: 'No episode found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err?.message || 'RSS error') }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
