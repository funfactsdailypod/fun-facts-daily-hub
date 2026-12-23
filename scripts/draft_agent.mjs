#!/usr/bin/env node
/**
 * Fun Facts Daily — Weekday Human-in-the-Loop Draft Agent
 * Runs Monday–Friday via GitHub Actions:
 *   1. Checks Kyle's Megaphone RSS feed for any newly published episodes
 *   2. Calls Gemini 2.5 Flash to draft Trivia, 5 Clues, Two Truths & a Lie, and News You Can Use
 *   3. Saves each proposal to Supabase with status = 'pending' (NEVER auto-publishes!)
 *   4. Kyle reviews, edits, regenerates, and clicks Approve in /review.html!
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EPISODES_PATH = path.resolve(__dirname, '../public/data/episodes.json');
const RSS_URL = 'https://feeds.megaphone.fm/ARML3789803370';
const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://bvxpgmhceljtoqppjhvy.supabase.co').replace(/\/+$/, '');
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2eHBnbWhjZWxqdG9xcHBqaHZ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQwNzMyMDIsImV4cCI6MjEwOTY0OTIwMn0.CnB5eFwkDJRPBBOLp9vS0x2tuXjP8PYZsHIh7JbSQJA';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const REVIEW_ADMIN_PASSWORD = process.env.REVIEW_ADMIN_PASSWORD || '';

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

function cleanDescription(raw) {
  return String(raw || '')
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
}

function matchTag(item, pattern) {
  const m = item.match(pattern);
  return m ? m[1].trim() : '';
}

function parseDurationSec(raw) {
  const s = String(raw || '').trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10) || 840;
  const parts = s.split(':').map((n) => parseInt(n, 10) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 840;
}

async function rpc(fnName, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase RPC ${fnName} failed (${res.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

async function generateDraftWithGemini(ep) {
  const prompt = `You are the content editor for Kyle Wood's family-friendly podcast "Fun Facts Daily".
Strictly ground EVERY fact, trivia question, clue, truth/lie card, and practical tip in the episode show notes below. Keep tone warm, clear, witty, and family-friendly.

Episode Title: ${ep.title}
Episode Show Notes:
${ep.description}

Return ONLY a valid JSON object (no markdown fences) with ALL of these keys:
{
  "categories": [1 to 3 exact matches from: ${JSON.stringify(HUB_CATEGORIES)}],
  "primaryCategory": "first item of categories",
  "factoid": "2 engaging sentences sharing the coolest verified fact from the show notes",
  "shortFact": "1 punchy sentence takeaway",
  "keywords": [8-12 lowercase topic keywords],
  "location": null OR { "name": "City/Place, Country", "region": one of ["North America","South America","Europe & Arctic","Africa","Asia","Oceania","Antarctica"], "lat": number, "lng": number },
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

  const models = [
    ...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []),
    'gemini-3.5-flash-lite',
    'gemini-3.0-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash'
  ];

  let lastErr = '';
  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' }
      })
    });
    if (res.ok) {
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim());
    }
    const errText = await res.text();
    lastErr = `Gemini error (${res.status} on ${model}): ${errText.slice(0, 220)}`;
    if (res.status !== 404) throw new Error(lastErr);
  }
  throw new Error(lastErr || 'No supported Gemini model available.');
}

async function main() {
  if (!GEMINI_API_KEY) throw new Error('Missing GEMINI_API_KEY secret.');
  if (!REVIEW_ADMIN_PASSWORD) throw new Error('Missing REVIEW_ADMIN_PASSWORD secret.');

  const staticEpisodes = JSON.parse(fs.readFileSync(EPISODES_PATH, 'utf8'));
  const knownGuids = new Set(staticEpisodes.map((e) => e.guid));

  // Fetch existing drafts from Supabase (also keeps free-tier Supabase awake every weekday!)
  const existingDrafts = (await rpc('ffd_admin_list_drafts', { p_password: REVIEW_ADMIN_PASSWORD })) || [];
  for (const d of existingDrafts) knownGuids.add(d.guid);

  console.log(`Loaded ${staticEpisodes.length} static episodes and ${existingDrafts.length} Supabase drafts.`);

  const rssRes = await fetch(RSS_URL, { headers: { 'User-Agent': 'FunFactsDailyDraftAgent/1.0' } });
  if (!rssRes.ok) throw new Error(`RSS fetch failed (${rssRes.status})`);
  const xml = await rssRes.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];

  const toDraft = [];
  for (const item of items.slice(0, 20)) {
    const title = matchTag(item, /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i).replace(/\s+/g, ' ').trim();
    const epType = matchTag(item, /<itunes:episodeType>([\s\S]*?)<\/itunes:episodeType>/i).toLowerCase();
    if (epType === 'trailer' || epType === 'bonus' || /^(You Might Also Like|Introducing|Preview|Trailer)/i.test(title)) {
      continue;
    }
    const guid = matchTag(item, /<guid[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/guid>/i);
    if (!guid || knownGuids.has(guid)) continue;

    const pubDate = matchTag(item, /<pubDate>([\s\S]*?)<\/pubDate>/i);
    const durationSec = parseDurationSec(matchTag(item, /<itunes:duration>([\s\S]*?)<\/itunes:duration>/i));
    const rawImg = matchTag(item, /<itunes:image[^>]*href="([^"]+)"/i).replace(/&amp;/g, '&');
    const artworkUrl = rawImg.replace('max-w=3000&max-h=3000', 'max-w=600&max-h=600');
    const audioUrl = matchTag(item, /<enclosure[^>]*url="([^"]+)"/i);
    const rawDesc =
      matchTag(item, /<content:encoded>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/content:encoded>/i) ||
      matchTag(item, /<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i);

    toDraft.push({ guid, title, pubDate, durationSec, artworkUrl, audioUrl, description: cleanDescription(rawDesc) });
    if (toDraft.length >= 3) break;
  }

  if (!toDraft.length) {
    console.log('✓ All recent episodes are already drafted or published!');
    return;
  }

  for (const ep of toDraft) {
    console.log(`✨ Drafting pending proposal for: "${ep.title}"...`);
    const generated = await generateDraftWithGemini(ep);
    await rpc('ffd_admin_upsert_draft', {
      p_password: REVIEW_ADMIN_PASSWORD,
      p_guid: ep.guid,
      p_status: 'pending',
      p_title: ep.title,
      p_pub_date: ep.pubDate,
      p_duration_sec: ep.durationSec,
      p_artwork_url: ep.artworkUrl,
      p_audio_url: ep.audioUrl,
      p_apple_url: 'https://podcasts.apple.com/us/podcast/fun-facts-daily/id1810507693',
      p_raw_description: ep.description,
      p_draft_payload: generated
    });
    console.log(`✓ Saved "${ep.title}" to Pending Review queue!`);
  }
}

main().catch((err) => {
  console.error('Draft agent error:', err);
  process.exit(1);
});
