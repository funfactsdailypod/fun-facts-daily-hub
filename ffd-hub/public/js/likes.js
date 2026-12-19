import { CLOUD_CONFIG, escapeHtml } from './config.js';
import { getState, isLocallyLiked, toggleLocalLike } from './storage.js';

/**
 * Unified Likes, Heavy-Rotation Weighting & Creator Popularity Spreadsheet Engine.
 * - Persists user's own likes locally (powers "My Liked Favorites" playlist immediately)
 * - Aggregates global community likes via Supabase (when `episode_likes` table is enabled)
 *   OR local `/api/likes` (when running `server.rb`)
 * - Weights Random Fact & Random Tip selection so most-liked cards rotate more frequently
 * - Exports RFC-4180 CSV spreadsheets for Episodes & Categories for Kyle's show planning!
 */

const AGG_CACHE_KEY = 'ffd_hub_global_likes_cache_v1';
let globalLikes = loadCachedGlobalLikes(); // { [guid]: { total, fact, episode, tip, updatedAt } }
let likesSource = 'local'; // 'supabase' | 'local-server' | 'local'

function loadCachedGlobalLikes() {
  try {
    return JSON.parse(localStorage.getItem(AGG_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveCachedGlobalLikes() {
  try {
    localStorage.setItem(AGG_CACHE_KEY, JSON.stringify(globalLikes));
  } catch {
    // ignore
  }
}

function getSupabaseEndpoint() {
  const raw = String(CLOUD_CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1\/?$/, '');
  return raw ? `${raw}/rest/v1` : '';
}

export async function initLikesEngine() {
  // 1. Try Supabase episode_likes table if configured
  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
  if (endpoint && key && !endpoint.includes('YOUR-PROJECT')) {
    try {
      const res = await fetch(`${endpoint}/episode_likes?select=guid,total_likes,fact_likes,episode_likes,tip_likes`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` }
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) {
          const next = {};
          for (const r of rows) {
            next[r.guid] = {
              total: Number(r.total_likes) || 0,
              fact: Number(r.fact_likes) || 0,
              episode: Number(r.episode_likes) || 0,
              tip: Number(r.tip_likes) || 0
            };
          }
          globalLikes = next;
          likesSource = 'supabase';
          saveCachedGlobalLikes();
          syncAllLikeButtons();
          return;
        }
      }
    } catch {
      // Fallback to local server
    }
  }

  // 2. Try local server `/api/likes`
  try {
    const res = await fetch('/api/likes');
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        globalLikes = data;
        likesSource = 'local-server';
        saveCachedGlobalLikes();
        syncAllLikeButtons();
        return;
      }
    }
  } catch {
    // Offline/local-only
  }
}

export function getLikeCount(guid) {
  const entry = globalLikes[guid];
  const base = Number(entry?.total || 0);
  if (likesSource === 'local' && isLocallyLiked(guid)) {
    return Math.max(1, base);
  }
  return base;
}

export function getAllLikeStats() {
  return { likes: globalLikes, source: likesSource };
}

export async function handleLikeToggle(guid, kind = 'episode', onToast = null) {
  if (!guid) return false;
  const likedNow = toggleLocalLike(guid, kind);
  const delta = likedNow ? 1 : -1;

  // Optimistic local count update
  const cur = globalLikes[guid] || { total: 0, fact: 0, episode: 0, tip: 0 };
  cur.total = Math.max(0, (Number(cur.total) || 0) + delta);
  if (kind === 'fact') cur.fact = Math.max(0, (Number(cur.fact) || 0) + delta);
  else if (kind === 'tip') cur.tip = Math.max(0, (Number(cur.tip) || 0) + delta);
  else cur.episode = Math.max(0, (Number(cur.episode) || 0) + delta);
  globalLikes[guid] = cur;
  saveCachedGlobalLikes();
  syncAllLikeButtons();

  if (onToast) {
    onToast(likedNow ? '❤️ Added to your Liked Favorites playlist!' : 'Removed from Liked Favorites.');
  }

  // Push delta to Supabase RPC or local server
  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
  if (likesSource === 'supabase' && endpoint && key) {
    try {
      await fetch(`${endpoint}/rpc/ffd_increment_like`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ p_guid: guid, p_kind: kind, p_delta: delta })
      });
    } catch {
      // ignore network error
    }
  } else {
    try {
      const res = await fetch('/api/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guid, kind, delta })
      });
      if (res.ok) {
        const updated = await res.json();
        if (updated && typeof updated === 'object') {
          globalLikes = updated;
          likesSource = 'local-server';
          saveCachedGlobalLikes();
          syncAllLikeButtons();
        }
      }
    } catch {
      // ignore if static without server
    }
  }

  window.dispatchEvent(new CustomEvent('ffd:likes-changed', { detail: { guid, likedNow } }));
  return likedNow;
}

/**
 * Weighted random picker that puts more-liked items into heavier rotation!
 * Base weight = 1; each like adds +1.6 weight (capped gracefully so the whole archive stays discoverable).
 */
export function pickWeightedItem(items, getGuid, excludeGuid = null) {
  if (!Array.isArray(items) || !items.length) return null;
  const pool = excludeGuid && items.length > 1
    ? items.filter((it) => getGuid(it) !== excludeGuid)
    : items;
  if (!pool.length) return items[0];

  const weights = pool.map((it) => {
    const g = getGuid(it);
    const likes = getLikeCount(g);
    const localBoost = isLocallyLiked(g) ? 0.5 : 0;
    return 1 + Math.min(25, likes * 1.6) + localBoost;
  });

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/**
 * Renders a reusable Like button that stays synced across every card in the app.
 */
export function renderLikeBtnHtml(guid, kind = 'episode', { compact = false } = {}) {
  const liked = isLocallyLiked(guid);
  const count = getLikeCount(guid);
  return `
    <button
      type="button"
      class="like-btn ${liked ? 'is-liked' : ''} ${compact ? 'like-btn--compact' : ''}"
      data-action="toggle-like"
      data-like-guid="${escapeHtml(guid)}"
      data-like-kind="${escapeHtml(kind)}"
      aria-pressed="${liked ? 'true' : 'false'}"
      title="${liked ? 'Unlike' : 'Like & save to Favorites playlist'}"
    >
      <span class="like-heart">${liked ? '❤️' : '🤍'}</span>
      <span class="like-count">${count > 0 ? count : (compact ? '' : 'Like')}</span>
    </button>
  `;
}

export function syncAllLikeButtons() {
  document.querySelectorAll('[data-action="toggle-like"]').forEach((btn) => {
    const guid = btn.getAttribute('data-like-guid');
    const compact = btn.classList.contains('like-btn--compact');
    const liked = isLocallyLiked(guid);
    const count = getLikeCount(guid);
    btn.classList.toggle('is-liked', liked);
    btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
    const heart = btn.querySelector('.like-heart');
    const cnt = btn.querySelector('.like-count');
    if (heart) heart.textContent = liked ? '❤️' : '🤍';
    if (cnt) cnt.textContent = count > 0 ? String(count) : (compact ? '' : 'Like');
  });
}

export function bindGlobalLikeEvents(onToast) {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="toggle-like"]');
    if (!btn) return;
    e.stopPropagation();
    const guid = btn.getAttribute('data-like-guid');
    const kind = btn.getAttribute('data-like-kind') || 'episode';
    handleLikeToggle(guid, kind, onToast);
  });
}

// ============================================================================
// Creator Popularity Analytics & CSV Spreadsheet Exporter
// ============================================================================
function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename, headers, rows) {
  const bom = '\uFEFF'; // UTF-8 BOM for crisp Excel & Numbers import
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(','))
  ];
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function computePopularityReport(episodes) {
  const localLikedSet = new Set(getState().likedGuids || []);
  const epRows = episodes.map((ep) => {
    const rec = globalLikes[ep.guid] || { total: 0, fact: 0, episode: 0, tip: 0 };
    const total = likesSource === 'local' && localLikedSet.has(ep.guid)
      ? Math.max(1, Number(rec.total) || 0)
      : Number(rec.total) || 0;
    return {
      ep,
      totalLikes: total,
      factLikes: Number(rec.fact) || 0,
      episodeLikes: Number(rec.episode) || 0,
      tipLikes: Number(rec.tip) || 0,
      rotationWeight: +(1 + Math.min(25, total * 1.6)).toFixed(2)
    };
  });

  epRows.sort((a, b) => b.totalLikes - a.totalLikes || a.ep.index - b.ep.index);

  const catMap = new Map();
  for (const row of epRows) {
    const cats = row.ep.categories?.length ? row.ep.categories : [row.ep.primaryCategory || 'Science'];
    for (const c of cats) {
      if (!catMap.has(c)) {
        catMap.set(c, { category: c, totalLikes: 0, likedEpisodes: 0, totalEpisodes: 0 });
      }
      const bucket = catMap.get(c);
      bucket.totalEpisodes += 1;
      bucket.totalLikes += row.totalLikes;
      if (row.totalLikes > 0) bucket.likedEpisodes += 1;
    }
  }

  const categoryRows = Array.from(catMap.values())
    .map((c) => ({
      ...c,
      avgLikesPerEpisode: c.totalEpisodes ? +(c.totalLikes / c.totalEpisodes).toFixed(2) : 0
    }))
    .sort((a, b) => b.totalLikes - a.totalLikes || b.avgLikesPerEpisode - a.avgLikesPerEpisode);

  const totalLikesAll = epRows.reduce((s, r) => s + r.totalLikes, 0);
  const likedEpisodesCount = epRows.filter((r) => r.totalLikes > 0).length;

  return { epRows, categoryRows, totalLikesAll, likedEpisodesCount, source: likesSource };
}

export function openCreatorAnalyticsModal(openModal, episodes, onToast) {
  const report = computePopularityReport(episodes);
  const topEps = report.epRows.filter((r) => r.totalLikes > 0).slice(0, 15);
  const maxCatLikes = Math.max(1, ...report.categoryRows.map((c) => c.totalLikes));
  const sourceLabel =
    report.source === 'supabase' ? '☁️ Global Cloud Likes (Supabase)'
    : report.source === 'local-server' ? '🖥️ Local Server Likes (data/likes.json)'
    : '📱 This Browser Likes';

  openModal(`
    <div class="page-eyebrow">📊 Creator Insights &amp; Show Planning</div>
    <h2 style="font-size:1.5rem;margin-bottom:4px;">Listener Likes &amp; Popularity Report</h2>
    <p style="margin:0 0 14px;font-size:0.88rem;color:var(--ink-soft);">
      See which episodes and categories listeners love most—most-liked cards automatically rotate more often in the Random Fact Generator!
      <br/><span style="font-size:0.78rem;color:var(--teal);font-weight:700;">Data source: ${sourceLabel}</span>
    </p>

    <div class="score-summary-grid">
      <div class="stat-box" style="background:var(--coral-soft);">
        <div class="stat-box__val">${report.totalLikesAll}</div>
        <div class="stat-box__lbl">❤️ Total Likes</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${report.likedEpisodesCount}</div>
        <div class="stat-box__lbl">🎙️ Liked Episodes</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${escapeHtml(report.categoryRows[0]?.totalLikes > 0 ? report.categoryRows[0].category : '—')}</div>
        <div class="stat-box__lbl">🏆 #1 Category</div>
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 20px;">
      <button type="button" class="btn btn--primary" id="btn-export-ep-csv">⬇️ Download Episodes Spreadsheet (.csv)</button>
      <button type="button" class="btn btn--ink" id="btn-export-cat-csv">⬇️ Download Categories Spreadsheet (.csv)</button>
    </div>

    <h3 class="section-heading" style="margin-top:8px;">📚 Category Popularity</h3>
    <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;">
      ${report.categoryRows.map((c) => {
        const pct = Math.round((c.totalLikes / maxCatLikes) * 100);
        return `
          <div style="background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 12px;">
            <div style="display:flex;justify-content:space-between;font-size:0.86rem;font-weight:700;margin-bottom:4px;">
              <span>${escapeHtml(c.category)} <span style="font-weight:500;color:var(--ink-muted);">(${c.totalEpisodes} eps)</span></span>
              <span>❤️ ${c.totalLikes} likes • avg ${c.avgLikesPerEpisode}/ep</span>
            </div>
            <div class="progress-bar"><div class="progress-bar__fill" style="width:${c.totalLikes > 0 ? Math.max(4, pct) : 0}%;background:var(--coral);"></div></div>
          </div>
        `;
      }).join('')}
    </div>

    <h3 class="section-heading">🔥 Top Most-Liked Episodes (Heavier Rotation)</h3>
    ${topEps.length ? `
      <div style="display:flex;flex-direction:column;gap:7px;">
        ${topEps.map((r, i) => `
          <div class="leaderboard-row ${i === 0 ? 'leaderboard-row--top' : ''}">
            <div style="min-width:0;flex:1;">
              <strong>#${i + 1} ${escapeHtml(r.ep.title)}</strong>
              <div style="font-size:0.75rem;color:var(--ink-muted);">${escapeHtml(r.ep.primaryCategory)} • Rotation Weight: ${r.rotationWeight}×</div>
            </div>
            <span class="cat-badge" style="background:var(--coral-soft);color:#b91c1c;">❤️ ${r.totalLikes}</span>
          </div>
        `).join('')}
      </div>
    ` : `<p style="color:var(--ink-muted);font-size:0.88rem;">No likes recorded yet—click the ❤️ button on any card across the site and watch your popularity rankings and spreadsheets populate live!</p>`}
  `);

  document.getElementById('btn-export-ep-csv')?.addEventListener('click', () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const headers = [
      'Rank', 'Episode Title', 'Topic', 'Primary Category', 'All Categories',
      'Total Likes', 'Fact Likes', 'Episode Likes', 'Tip Likes',
      'Rotation Weight', 'Globe Region', 'Duration (sec)', 'Publish Date', 'GUID'
    ];
    const rows = report.epRows.map((r, idx) => [
      idx + 1,
      r.ep.title,
      r.ep.topic,
      r.ep.primaryCategory,
      (r.ep.categories || []).join(' | '),
      r.totalLikes,
      r.factLikes,
      r.episodeLikes,
      r.tipLikes,
      r.rotationWeight,
      r.ep.location?.region || '',
      r.ep.durationSec || '',
      r.ep.pubDate || '',
      r.ep.guid
    ]);
    downloadCsv(`fun-facts-daily-episode-popularity-${dateStamp}.csv`, headers, rows);
    onToast('📊 Downloaded Episodes Popularity Spreadsheet (.csv)!');
  });

  document.getElementById('btn-export-cat-csv')?.addEventListener('click', () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const headers = ['Rank', 'Category', 'Total Likes', 'Liked Episodes', 'Total Episodes in Category', 'Avg Likes per Episode'];
    const rows = report.categoryRows.map((c, idx) => [
      idx + 1,
      c.category,
      c.totalLikes,
      c.likedEpisodes,
      c.totalEpisodes,
      c.avgLikesPerEpisode
    ]);
    downloadCsv(`fun-facts-daily-category-popularity-${dateStamp}.csv`, headers, rows);
    onToast('📊 Downloaded Category Popularity Spreadsheet (.csv)!');
  });
}
