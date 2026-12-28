/**
 * Cloudflare Worker entry point for Fun Facts Daily Official Podcast Hub.
 * Serves ALL THREE domains cleanly from one Worker:
 *   1) Official Podcast Website / Landing Page (www.funfactsdailypodcast.com & funfactsdailypodcast.com) -> /landing.html
 *   2) Free Interactive Web App (app.funfactsdailypodcast.com) -> /index.html
 *   3) Ad-Free Patreon Supporter Hub (patreon.funfactsdailypodcast.com) -> protected by official Patreon OAuth 2.0
 *
 * Plus edge APIs:
 *   - GET  /api/latest-rss           -> Metadata-only newest episode from Megaphone RSS
 *   - GET  /api/patreon/login        -> Official Patreon OAuth 2.0 redirect
 *   - GET  /api/patreon/callback     -> Verifies active paid patron & sets signed HttpOnly cookie
 *   - GET  /api/patreon/logout       -> Clears member session cookie
 *   - GET  /api/patreon/status       -> Reports patreonMode + authenticated member status
 *   - GET  /api/patreon/adfree-map   -> (Authenticated patrons only) Maps all episodes to ad-free audio URLs
 *   - POST /api/admin/rss-recent     -> Returns recent Megaphone episodes + show notes for /review.html
 *   - POST /api/admin/generate-draft -> (Admin password verified) Calls Gemini 2.5 Flash to draft/redraft cards
 *
 * Required Cloudflare Worker Secrets (Settings -> Variables and Secrets):
 *   - GEMINI_API_KEY        (for /review.html on-demand Draft & Regenerate buttons)
 *   - PATREON_CLIENT_ID     (from patreon.com/portal/registration/register-clients)
 *   - PATREON_CLIENT_SECRET (from Patreon developer portal)
 *   - SESSION_SECRET        (any long random string for signing member cookies)
 * Optional:
 *   - PATREON_CAMPAIGN_ID   (optional exact campaign ID; defaults to matching Fun Facts Daily / funfactsdailypod)
 *   - PATREON_RSS_URL       (defaults to https://feeds.megaphone.fm/ARML2154983401)
 */

const PUBLIC_RSS_URL = 'https://feeds.megaphone.fm/ARML3789803370';
const DEFAULT_PATREON_RSS_URL = 'https://feeds.megaphone.fm/ARML2154983401';
const SUPABASE_URL = 'https://bvxpgmhceljtoqppjhvy.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2eHBnbWhjZWxqdG9xcHBqaHZ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQwNzMyMDIsImV4cCI6MjEwOTY0OTIwMn0.CnB5eFwkDJRPBBOLp9vS0x2tuXjP8PYZsHIh7JbSQJA';
const PATREON_JOIN_URL = 'https://www.patreon.com/cw/FunFactsDailyPod';
const SESSION_COOKIE = 'ffd_patreon_session';
const STATE_COOKIE = 'ffd_patreon_state';
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days (re-verifies Patreon membership weekly)

const HUB_CATEGORIES = [
  'Food',
  'Animals',
  'History',
  'Science',
  'Space',
  'Art',
  'Music',
  'Geography',
  'Everyday Objects',
  'People',
  'The Human Body'
];

// ============================================================================
// RSS Parsing Helpers
// ============================================================================
function cleanDescription(raw, maxLen = 320) {
  const cleaned = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*Listen Ad-Free on Patreon[\s\S]*$/i, '')
    .replace(/\s*More to explore:[\s\S]*$/i, '')
    .replace(/\s*Want to learn more\?[\s\S]*$/i, '')
    .replace(/\s*Fun Facts Daily is an Airwave Media Podcast[\s\S]*$/i, '')
    .trim();
  return maxLen ? cleaned.slice(0, maxLen) : cleaned;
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

export function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/^(?:100th episode!\s*)?(?:family fun friday\s*\|\s*)?/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function fetchParsedFeed(feedUrl, limit = 25, fullDesc = false) {
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'FunFactsDailyHub-Worker/3.0' },
    cf: { cacheTtl: 300, cacheEverything: true }
  });
  if (!res.ok) throw new Error(`RSS fetch failed (${res.status})`);
  const xml = await res.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  const episodes = [];

  for (const item of items) {
    const title = matchTag(item, /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i).replace(/\s+/g, ' ').trim();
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

    if (!guid || !audioUrl) continue;

    episodes.push({
      guid,
      title,
      pubDate,
      durationSec,
      artworkUrl,
      audioUrl,
      description: cleanDescription(rawDesc, fullDesc ? 0 : 320)
    });

    if (limit && episodes.length >= limit) break;
  }

  return episodes;
}

// ============================================================================
// Cookie & HMAC-SHA256 Session Helpers (Zero Dependencies)
// ============================================================================
function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      map[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return map;
}

function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSign(secret, text) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return toBase64Url(new Uint8Array(sig));
}

async function createSessionToken(payload, secret) {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSign(secret, body);
  return `${body}.${sig}`;
}

async function verifySessionToken(token, secret) {
  if (!token || !secret || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = await hmacSign(secret, body);
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    if (!data || Number(data.exp) < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function getSessionSecret(env) {
  return env.SESSION_SECRET || env.PATREON_CLIENT_SECRET || '';
}

// ============================================================================
// Patreon OAuth Gate & Ad-Free Audio Endpoints
// ============================================================================
function renderPatreonGateHtml({ errorMsg = '', notConfigured = false } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Fun Facts Daily — Ad-Free Patreon Supporter Hub</title>
  <meta name="robots" content="noindex, nofollow" />
  <link rel="icon" type="image/png" sizes="64x64" href="/icons/favicon-64.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Fredoka:wght@600;700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
      background: #FAF8F4;
      background-image:
        radial-gradient(circle at 18% 15%, rgba(255, 210, 63, 0.28), transparent 36%),
        radial-gradient(circle at 86% 80%, rgba(0, 168, 150, 0.16), transparent 40%);
      color: #181824;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .gate-card {
      width: min(500px, 100%);
      background: #fff;
      border: 2px solid rgba(24, 24, 36, 0.12);
      border-top: 6px solid #FFD23F;
      border-radius: 26px;
      padding: 36px 28px;
      text-align: center;
      box-shadow: 0 20px 50px rgba(24, 24, 36, 0.1);
    }
    .gate-logo {
      width: 86px;
      height: 86px;
      border-radius: 22px;
      margin: 0 auto 16px;
      border: 3px solid #FFD23F;
      box-shadow: 0 8px 20px rgba(255, 122, 0, 0.22);
    }
    .eyebrow {
      display: inline-block;
      background: #FFF6D1;
      color: #b45309;
      font-weight: 800;
      font-size: 0.74rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 5px 12px;
      border-radius: 999px;
      margin-bottom: 12px;
    }
    h1 {
      font-family: 'Fredoka', system-ui, sans-serif;
      font-size: 1.9rem;
      margin: 0 0 10px;
      line-height: 1.15;
    }
    p {
      color: #4e5064;
      font-size: 0.96rem;
      line-height: 1.55;
      margin: 0 0 22px;
    }
    .btn-patreon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 100%;
      padding: 15px 22px;
      border-radius: 14px;
      background: #181824;
      color: #FFD23F;
      font-weight: 800;
      font-size: 1rem;
      text-decoration: none;
      box-shadow: 0 6px 18px rgba(24, 24, 36, 0.22);
      transition: transform 0.14s ease, background 0.14s ease;
    }
    .btn-patreon:hover { transform: translateY(-1px); background: #27273b; }
    .btn-join {
      display: inline-block;
      margin-top: 16px;
      color: #FF7A00;
      font-weight: 700;
      font-size: 0.88rem;
      text-decoration: none;
    }
    .btn-join:hover { text-decoration: underline; }
    .error-box {
      background: #fee2e2;
      color: #991b1b;
      border: 1px solid #fca5a5;
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 0.86rem;
      font-weight: 600;
      margin-bottom: 18px;
      text-align: left;
    }
    .perks {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin: 0 0 22px;
      text-align: left;
      font-size: 0.82rem;
      font-weight: 600;
      color: #3f4155;
    }
    .perks div {
      background: #FAF8F4;
      padding: 8px 10px;
      border-radius: 10px;
    }
  </style>
</head>
<body>
  <div class="gate-card">
    <img src="/icons/logo-192.png" alt="Fun Facts Daily" class="gate-logo" />
    <div class="eyebrow">✨ Ad-Free Supporter Edition</div>
    <h1>Fun Facts Daily<br/>Patreon Member Hub</h1>
    <p>Sign in with your Patreon account to unlock 100% ad-free streaming across all 435+ episodes, playlists, the 3D globe, and every game.</p>

    <div class="perks">
      <div>🎧 100% Ad-Free Audio</div>
      <div>🌍 3D Global Explorer</div>
      <div>⚡ Trivia &amp; 5 Clues</div>
      <div>🎭 Two Truths &amp; Tips</div>
    </div>

    ${errorMsg ? `<div class="error-box">${errorMsg}</div>` : ''}
    ${
      notConfigured
        ? `<div class="error-box">Patreon OAuth secrets (<code>PATREON_CLIENT_ID</code> &amp; <code>PATREON_CLIENT_SECRET</code>) haven't been added in Cloudflare Worker Settings yet.</div>`
        : `<a href="/api/patreon/login" class="btn-patreon">💛 Sign in with Patreon →</a>`
    }

    <a href="${PATREON_JOIN_URL}" target="_blank" rel="noopener" class="btn-join">Not a supporter yet? Join Fun Facts Daily on Patreon ↗</a>
  </div>
</body>
</html>`;
}

async function handlePatreonLogin(request, url, env) {
  if (!env.PATREON_CLIENT_ID || !env.PATREON_CLIENT_SECRET) {
    return new Response(renderPatreonGateHtml({ notConfigured: true }), {
      status: 500,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }

  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = toBase64Url(stateBytes);
  const redirectUri = `${url.origin}/api/patreon/callback`;

  const authUrl = new URL('https://www.patreon.com/oauth2/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', env.PATREON_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'identity identity.memberships');
  authUrl.searchParams.set('state', state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      'Set-Cookie': `${STATE_COOKIE}=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
    }
  });
}

async function handlePatreonCallback(request, url, env) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const errParam = url.searchParams.get('error');
  const cookies = parseCookies(request);

  if (errParam) {
    return new Response(renderPatreonGateHtml({ errorMsg: 'Patreon sign-in was cancelled. Click below to try again.' }), {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }

  if (!code || !state || cookies[STATE_COOKIE] !== state) {
    return new Response(renderPatreonGateHtml({ errorMsg: 'Sign-in session expired. Please click Sign in with Patreon again.' }), {
      status: 400,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }

  const redirectUri = `${url.origin}/api/patreon/callback`;
  const tokenBody = new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    client_id: env.PATREON_CLIENT_ID,
    client_secret: env.PATREON_CLIENT_SECRET,
    redirect_uri: redirectUri
  });

  const tokenRes = await fetch('https://www.patreon.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString()
  });

  if (!tokenRes.ok) {
    return new Response(renderPatreonGateHtml({ errorMsg: 'Could not complete Patreon sign-in. Please try again.' }), {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }

  const tokenJson = await tokenRes.json();
  const accessToken = tokenJson.access_token;

  const idUrl =
    'https://www.patreon.com/api/oauth2/v2/identity' +
    '?include=memberships.campaign,campaign' +
    '&fields[user]=full_name,vanity' +
    '&fields[member]=patron_status,currently_entitled_amount_cents' +
    '&fields[campaign]=vanity,creation_name';

  const idRes = await fetch(idUrl, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!idRes.ok) {
    return new Response(renderPatreonGateHtml({ errorMsg: 'Unable to verify your Patreon membership right now. Please try again.' }), {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }

  const idData = await idRes.json();
  const included = Array.isArray(idData.included) ? idData.included : [];
  const targetCampaignId = String(env.PATREON_CAMPAIGN_ID || '').trim();

  const campaignsById = {};
  for (const item of included) {
    if (item.type === 'campaign') campaignsById[item.id] = item.attributes || {};
  }

  const matchesShowCampaign = (campId) => {
    if (targetCampaignId) return String(campId) === targetCampaignId;
    const attrs = campaignsById[campId] || {};
    const vanity = String(attrs.vanity || '').toLowerCase();
    const name = String(attrs.creation_name || '').toLowerCase();
    return vanity.includes('funfactsdaily') || name.includes('fun facts daily');
  };

  // Check if user is the show creator themselves
  const ownedCampaignId = idData.data?.relationships?.campaign?.data?.id;
  const isCreator = Boolean(ownedCampaignId && matchesShowCampaign(ownedCampaignId));

  // Check if user has an active paid membership to Fun Facts Daily
  let isActivePatron = false;
  for (const item of included) {
    if (item.type !== 'member') continue;
    const status = item.attributes?.patron_status;
    const cents = Number(item.attributes?.currently_entitled_amount_cents || 0);
    const campId = item.relationships?.campaign?.data?.id;
    if (status === 'active_patron' && cents > 0 && matchesShowCampaign(campId)) {
      isActivePatron = true;
      break;
    }
  }

  if (!isActivePatron && !isCreator) {
    return new Response(
      renderPatreonGateHtml({
        errorMsg:
          'We signed you into Patreon, but we didn’t find an active paid Fun Facts Daily membership on that account. Make sure you sign in with the Patreon account subscribed to Fun Facts Daily!'
      }),
      { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }

  const memberName = idData.data?.attributes?.full_name || 'Patreon Supporter';
  const sessionToken = await createSessionToken(
    {
      uid: idData.data?.id || 'member',
      name: memberName,
      isCreator,
      exp: Date.now() + SESSION_MAX_AGE * 1000
    },
    getSessionSecret(env)
  );

  const headers = new Headers();
  headers.append('Location', '/');
  headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`
  );
  headers.append('Set-Cookie', `${STATE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return new Response(null, { status: 302, headers });
}

// ============================================================================
// Admin Password Verification & Gemini 2.5 Flash Draft Generator
// ============================================================================
async function verifyAdminPassword(password) {
  if (!password) return false;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ffd_verify_admin`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_password: password })
  });
  if (!res.ok) return false;
  const result = await res.json();
  return result === true;
}

async function generateGeminiDraft({ apiKey, envModel = '', episode, section = 'all', feedback = '' }) {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY secret is not configured in Cloudflare Worker Settings.');
  }

  const sectionInstructions =
    section === 'trivia'
      ? 'Return ONLY a JSON object with key "trivia": { "question", "options": [4 strings], "correctIndex": 0-3, "explanation", "cueSeconds": integer }.'
      : section === 'fiveClues'
      ? 'Return ONLY a JSON object with key "fiveClues": { "topic", "aliases": [2-4 strings], "clues": [5 escalating redacted clues from hardest to easiest NEVER naming the topic], "funTakeaway" }.'
      : section === 'twoTruths'
      ? 'Return ONLY a JSON object with key "twoTruths": { "title": short 3-5 word theme title, "cards": [3 objects: 2 with isLie:false (surprising true facts directly from the show notes) and 1 with isLie:true (plausible fun myth/lie contradicted by the episode), each with "statement", "isLie", "revealNote" starting with "TRUTH!" or "LIE!"] }.'
      : section === 'tip'
      ? 'Return ONLY a JSON object with key "tip": { "tip": "1-2 sentence practical actionable News You Can Use tip grounded in the episode", "keywords": [4-6 lowercase single-word tags] }.'
      : `Return ONLY a valid JSON object with ALL of these keys:
{
  "categories": [1 to 3 exact matches from: ${JSON.stringify(HUB_CATEGORIES)}],
  "primaryCategory": "first item of categories",
  "factoid": "2 engaging sentences sharing the coolest verified fact from the show notes",
  "shortFact": "1 punchy sentence takeaway",
  "keywords": [8-12 lowercase topic keywords],
  "location": null OR { "name": "City/Place, Country", "region": one of ["North America","South America","Europe & Arctic","Africa","Asia","Oceania","Antarctica"], "lat": number, "lng": number } (ONLY include location if the episode is strongly tied to a real place on Earth, else null),
  "trivia": { "question": "...", "options": ["...", "...", "...", "..."], "correctIndex": 0, "explanation": "...", "cueSeconds": 180 },
  "fiveClues": { "topic": "clean topic name", "aliases": ["..."], "clues": ["hardest clue 1", "clue 2", "clue 3", "clue 4", "easiest clue 5"], "funTakeaway": "..." },
  "twoTruths": {
    "title": "short 3-5 word theme",
    "cards": [
      { "statement": "true surprising fact 1", "isLie": false, "revealNote": "TRUTH! ..." },
      { "statement": "true surprising fact 2", "isLie": false, "revealNote": "TRUTH! ..." },
      { "statement": "plausible myth/falsehood", "isLie": true, "revealNote": "LIE! ..." }
    ]
  },
  "tip": { "tip": "1-2 sentence genuinely useful News You Can Use tip from the episode", "keywords": ["..."] }
}`;

  const prompt = `You are the content editor for Kyle Wood's family-friendly podcast "Fun Facts Daily".
Strictly ground EVERY fact, trivia answer, clue, truth/lie explanation, and practical tip in the episode show notes below. Never invent fake statistics or obscure trivia not backed by the notes. Keep tone warm, clear, witty, and family-friendly.

Episode Title: ${episode.title}
Episode Show Notes:
${episode.description || '(No show notes provided—use verified encyclopedia facts about the topic.)'}

${feedback ? `Host Kyle's Revision Request: ${feedback}\n` : ''}
${sectionInstructions}

Respond with pure JSON only (no markdown fences, no commentary).`;

  const models = [
    ...(envModel ? [envModel] : []),
    'gemini-3.5-flash-lite',
    'gemini-3.0-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash'
  ];

  let lastErr = '';
  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: 'application/json'
        }
      })
    });

    if (res.ok) {
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      return JSON.parse(cleaned);
    }

    const errText = await res.text();
    lastErr = `Gemini API error (${res.status} on ${model}): ${errText.slice(0, 220)}`;
    if (res.status !== 404) {
      throw new Error(lastErr);
    }
  }

  throw new Error(lastErr || 'No supported Gemini model available.');
}

// ============================================================================
// Main Worker Fetch Handler
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isPatreonHost = url.hostname.toLowerCase().startsWith('patreon.');
    const cookies = parseCookies(request);
    const session = isPatreonHost ? await verifySessionToken(cookies[SESSION_COOKIE], getSessionSecret(env)) : null;

    // 1. Patreon Auth Routes
    if (url.pathname === '/api/patreon/login') {
      return handlePatreonLogin(request, url, env);
    }
    if (url.pathname === '/api/patreon/callback') {
      return handlePatreonCallback(request, url, env);
    }
    if (url.pathname === '/api/patreon/logout') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/',
          'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
        }
      });
    }
    if (url.pathname === '/api/patreon/status') {
      return Response.json({
        patreonMode: isPatreonHost,
        authenticated: Boolean(session),
        memberName: session?.name || null
      });
    }
    if (url.pathname === '/api/patreon/adfree-map') {
      if (!isPatreonHost || !session) {
        return Response.json({ error: 'Patreon supporter sign-in required' }, { status: 401 });
      }
      try {
        const adFreeUrl = env.PATREON_RSS_URL || DEFAULT_PATREON_RSS_URL;
        const eps = await fetchParsedFeed(adFreeUrl, 600, false);
        const byTitle = {};
        for (const ep of eps) {
          byTitle[normalizeTitle(ep.title)] = ep.audioUrl;
        }
        return new Response(JSON.stringify({ byTitle, latest: eps[0] || null }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'private, max-age=300'
          }
        });
      } catch (err) {
        return Response.json({ error: String(err.message) }, { status: 502 });
      }
    }

    // 2. Public / Member Live Latest Episode Route
    if (url.pathname === '/api/latest-rss') {
      try {
        const feedUrl = isPatreonHost && session ? (env.PATREON_RSS_URL || DEFAULT_PATREON_RSS_URL) : PUBLIC_RSS_URL;
        const eps = await fetchParsedFeed(feedUrl, 1, false);
        if (!eps.length) return Response.json({ error: 'No episode found' }, { status: 404 });
        return new Response(JSON.stringify({ ...eps[0], isAdFree: Boolean(isPatreonHost && session) }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': isPatreonHost ? 'private, max-age=300' : 'public, max-age=300'
          }
        });
      } catch (err) {
        return Response.json({ error: String(err.message) }, { status: 502 });
      }
    }

    // 3. Admin Review Dashboard APIs (Protected by Supabase Admin Password)
    if (url.pathname === '/api/admin/rss-recent' && request.method === 'POST') {
      try {
        const body = await request.json();
        const ok = await verifyAdminPassword(body.password);
        if (!ok) return Response.json({ error: 'Invalid admin password' }, { status: 401 });
        const eps = await fetchParsedFeed(PUBLIC_RSS_URL, 25, true);
        return Response.json({ episodes: eps });
      } catch (err) {
        return Response.json({ error: String(err.message) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/admin/generate-draft' && request.method === 'POST') {
      try {
        const body = await request.json();
        const ok = await verifyAdminPassword(body.password);
        if (!ok) return Response.json({ error: 'Invalid admin password' }, { status: 401 });
        const generated = await generateGeminiDraft({
          apiKey: env.GEMINI_API_KEY,
          envModel: env.GEMINI_MODEL || '',
          episode: body.episode,
          section: body.section || 'all',
          feedback: body.feedback || ''
        });
        return Response.json({ generated });
      } catch (err) {
        return Response.json({ error: String(err.message) }, { status: 500 });
      }
    }

    // 4. Official Landing Page on www.funfactsdailypodcast.com & apex funfactsdailypodcast.com
    const host = url.hostname.toLowerCase();
    const isLandingHost =
      host === 'www.funfactsdailypodcast.com' ||
      host === 'funfactsdailypodcast.com' ||
      host === 'www.funfactsdailypod.com' ||
      host === 'funfactsdailypod.com';

    if (isLandingHost && (url.pathname === '/' || url.pathname === '/index.html')) {
      const publicBase = (env.PUBLIC_HUB_URL || 'https://app.funfactsdailypodcast.com').replace(/\/+$/, '');
      const roomCode = url.searchParams.get('room');
      if (roomCode) {
        return Response.redirect(`${publicBase}/?room=${encodeURIComponent(roomCode)}`, 302);
      }
      const landingUrl = new URL('/landing.html', url.origin);
      return env.ASSETS.fetch(new Request(landingUrl.toString(), request));
    }

    // 5. Gate Patreon Subdomain (Allow only icons/manifest for gate UI; redirect ?room= invites to public no-paywall hub!)
    if (isPatreonHost && !session) {
      const roomCode = url.searchParams.get('room');
      if (roomCode) {
        const publicBase = (env.PUBLIC_HUB_URL || 'https://app.funfactsdailypodcast.com').replace(/\/+$/, '');
        return Response.redirect(`${publicBase}/?room=${encodeURIComponent(roomCode)}`, 302);
      }
      const publicGateAsset =
        url.pathname.startsWith('/icons/') ||
        url.pathname === '/manifest.webmanifest' ||
        url.pathname === '/robots.txt';
      if (!publicGateAsset) {
        return new Response(renderPatreonGateHtml(), {
          status: 401,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      }
    }

    // 6. Serve static assets from ./public
    return env.ASSETS.fetch(request);
  }
};
