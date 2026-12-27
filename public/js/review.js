import { CATEGORIES, CLOUD_CONFIG, SHOW_CONFIG, escapeHtml, formatDuration, formatPubDate } from './config.js';

const root = document.getElementById('review-root');
const headerActions = document.getElementById('review-header-actions');
const SESSION_KEY = 'ffd_review_admin_pw';
const REAL_CATS = CATEGORIES.filter((c) => c.id !== 'ALL').map((c) => c.id);
const REGIONS = ['', 'North America', 'South America', 'Europe & Arctic', 'Africa', 'Asia', 'Oceania', 'Antarctica'];

let adminPassword = sessionStorage.getItem(SESSION_KEY) || '';
let drafts = [];
let communityPlaylists = [];
let staticGuids = new Set();
let undraftedRssEpisodes = [];
let activeTab = 'pending'; // pending | approved | rejected | community
let backendMode = 'supabase'; // supabase | local

function getSupabaseEndpoint() {
  const raw = String(CLOUD_CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1\/?$/, '');
  return raw ? `${raw}/rest/v1` : '';
}

function showToast(msg) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

// ============================================================================
// Admin API Layer (Supabase RPCs + Worker AI Draft Endpoints + Local Fallback)
// ============================================================================
async function rpcCall(fnName, body) {
  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
  const res = await fetch(`${endpoint}/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Request failed (${res.status})`);
  }
  return json;
}

async function verifyPassword(pw) {
  // Try Supabase RPC first; fallback to local server if drafts_schema.sql not run yet
  try {
    const ok = await rpcCall('ffd_verify_admin', { p_password: pw });
    if (ok === true) {
      backendMode = 'supabase';
      return true;
    }
    return false;
  } catch (err) {
    // Check if local Ruby server admin API is available for local testing
    try {
      const res = await fetch('/api/admin/local-drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', password: pw })
      });
      if (res.ok) {
        const d = await res.json();
        if (d.ok) {
          backendMode = 'local';
          return true;
        }
      }
    } catch {
      // ignore
    }
    throw err;
  }
}

async function loadAllDrafts() {
  if (backendMode === 'local') {
    const res = await fetch('/api/admin/local-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'list', password: adminPassword })
    });
    const data = await res.json();
    drafts = Array.isArray(data.drafts) ? data.drafts : [];
    return;
  }
  const rows = await rpcCall('ffd_admin_list_drafts', { p_password: adminPassword });
  drafts = Array.isArray(rows) ? rows : [];
}

async function saveDraftToBackend(draftRow) {
  if (backendMode === 'local') {
    const res = await fetch('/api/admin/local-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsert', password: adminPassword, draft: draftRow })
    });
    if (!res.ok) throw new Error('Could not save draft locally.');
    const data = await res.json();
    return data.draft;
  }

  return await rpcCall('ffd_admin_upsert_draft', {
    p_password: adminPassword,
    p_guid: draftRow.guid,
    p_status: draftRow.status,
    p_title: draftRow.title,
    p_pub_date: draftRow.pub_date || '',
    p_duration_sec: Number(draftRow.duration_sec) || 840,
    p_artwork_url: draftRow.artwork_url || '',
    p_audio_url: draftRow.audio_url || '',
    p_apple_url: draftRow.apple_url || SHOW_CONFIG.appleShowUrl,
    p_raw_description: draftRow.raw_description || '',
    p_draft_payload: draftRow.draft_payload || {}
  });
}

async function deleteDraftFromBackend(guid) {
  if (backendMode === 'local') {
    await fetch('/api/admin/local-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', password: adminPassword, guid })
    });
    return;
  }
  await rpcCall('ffd_admin_delete_draft', { p_password: adminPassword, p_guid: guid });
}

async function loadCommunityPlaylistsForReview() {
  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
  if (backendMode === 'supabase' && endpoint && key) {
    try {
      const res = await fetch(`${endpoint}/public_playlists?select=*&order=created_at.desc&limit=100`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` }
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) {
          communityPlaylists = rows;
          return;
        }
      }
    } catch {
      // fallback below
    }
  }
  try {
    const res = await fetch('/api/public-playlists');
    if (res.ok) {
      const data = await res.json();
      communityPlaylists = Array.isArray(data.playlists) ? data.playlists : [];
    }
  } catch {
    communityPlaylists = [];
  }
}

async function deleteCommunityPlaylistAdmin(id) {
  if (backendMode === 'local') {
    const res = await fetch('/api/public-playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', password: adminPassword, id })
    });
    if (!res.ok) throw new Error('Could not delete playlist locally.');
    return;
  }
  await rpcCall('ffd_admin_delete_public_playlist', { p_password: adminPassword, p_id: id });
}

async function fetchRecentRssEpisodes() {
  const res = await fetch('/api/admin/rss-recent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPassword })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not check Megaphone RSS feed.');
  const existingDraftGuids = new Set(drafts.map((d) => d.guid));
  undraftedRssEpisodes = (data.episodes || []).filter((e) => !staticGuids.has(e.guid) && !existingDraftGuids.has(e.guid));
  return undraftedRssEpisodes;
}

async function requestAiDraft(episode, section = 'all', feedback = '') {
  const res = await fetch('/api/admin/generate-draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPassword, episode, section, feedback })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'AI draft generation failed.');
  return data.generated;
}

function createBlankPayload(ep) {
  const topic = String(ep.title || '').replace(/^Fun Facts About (the |Your )?/i, '').trim() || ep.title;
  return {
    categories: ['Science'],
    primaryCategory: 'Science',
    factoid: ep.description || '',
    shortFact: (ep.description || '').split(/(?<=[.?!])\s+/)[0] || '',
    keywords: topic.toLowerCase().split(/\s+/).filter((w) => w.length > 2),
    location: null,
    trivia: {
      question: '',
      options: ['', '', '', ''],
      correctIndex: 0,
      explanation: '',
      cueSeconds: 180
    },
    fiveClues: {
      topic,
      aliases: [topic],
      clues: ['', '', '', '', ''],
      funTakeaway: ''
    },
    twoTruths: {
      title: topic,
      cards: [
        { statement: '', isLie: false, revealNote: 'TRUTH! ' },
        { statement: '', isLie: false, revealNote: 'TRUTH! ' },
        { statement: '', isLie: true, revealNote: 'LIE! ' }
      ]
    },
    tip: {
      tip: '',
      keywords: [topic.toLowerCase()]
    }
  };
}

// ============================================================================
// UI Rendering
// ============================================================================
function renderLogin(errorMsg = '') {
  root.innerHTML = `
    <div class="card card--warm review-login-card">
      <div class="page-eyebrow">🔒 Host Quality Control</div>
      <h1 style="font-size:1.75rem;margin-bottom:8px;">Daily Content Review</h1>
      <p style="color:var(--ink-soft);font-size:0.9rem;margin:0 0 18px;">
        Sign in to review, edit, regenerate, or approve proposed Trivia, 5 Clues, Two Truths &amp; a Lie, and News You Can Use updates before they go live.
      </p>
      ${errorMsg ? `<div style="background:var(--red-soft);color:#991b1b;padding:10px 12px;border-radius:10px;font-size:0.84rem;font-weight:700;margin-bottom:14px;">${escapeHtml(errorMsg)}</div>` : ''}
      <form id="review-login-form" style="display:flex;flex-direction:column;gap:10px;">
        <input type="password" id="review-pw-input" class="text-input" placeholder="Enter your Review Admin Password" required autofocus />
        <button type="submit" class="btn btn--primary" id="btn-review-login">🔓 Sign In to Review Queue</button>
      </form>
      <p style="margin:16px 0 0;font-size:0.78rem;color:var(--ink-muted);">
        First time? Run <code>supabase/drafts_schema.sql</code> in Supabase SQL Editor to set your password.
      </p>
    </div>
  `;

  document.getElementById('review-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = document.getElementById('review-pw-input').value;
    const btn = document.getElementById('btn-review-login');
    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
      const ok = await verifyPassword(pw);
      if (!ok) {
        renderLogin('Incorrect password. Please try again.');
        return;
      }
      adminPassword = pw;
      sessionStorage.setItem(SESSION_KEY, pw);
      await loadDashboardData();
    } catch (err) {
      renderLogin(err.message || 'Could not verify password (make sure drafts_schema.sql has been run in Supabase).');
    }
  });
}

function readDraftFormFromDom(cardEl, originalRow) {
  const payload = structuredClone(originalRow.draft_payload || createBlankPayload(originalRow));
  const checkedCats = Array.from(cardEl.querySelectorAll('[data-f-cat]:checked')).map((el) => el.value);
  payload.categories = checkedCats.length ? checkedCats : ['Science'];
  payload.primaryCategory = payload.categories[0];

  payload.factoid = cardEl.querySelector('[data-f="factoid"]')?.value.trim() || '';
  payload.shortFact = cardEl.querySelector('[data-f="shortFact"]')?.value.trim() || '';

  const locName = cardEl.querySelector('[data-f="loc-name"]')?.value.trim() || '';
  const locRegion = cardEl.querySelector('[data-f="loc-region"]')?.value || '';
  const locLat = parseFloat(cardEl.querySelector('[data-f="loc-lat"]')?.value);
  const locLng = parseFloat(cardEl.querySelector('[data-f="loc-lng"]')?.value);
  payload.location =
    locName && locRegion && Number.isFinite(locLat) && Number.isFinite(locLng)
      ? { name: locName, region: locRegion, lat: locLat, lng: locLng }
      : null;

  payload.trivia = {
    question: cardEl.querySelector('[data-f="tr-q"]')?.value.trim() || '',
    options: [0, 1, 2, 3].map((i) => cardEl.querySelector(`[data-f="tr-opt-${i}"]`)?.value.trim() || ''),
    correctIndex: Number(cardEl.querySelector('[data-f="tr-correct"]')?.value || 0),
    explanation: cardEl.querySelector('[data-f="tr-exp"]')?.value.trim() || '',
    cueSeconds: Number(cardEl.querySelector('[data-f="tr-cue"]')?.value || 180)
  };

  payload.fiveClues = {
    topic: cardEl.querySelector('[data-f="fc-topic"]')?.value.trim() || '',
    aliases: (cardEl.querySelector('[data-f="fc-aliases"]')?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    clues: [0, 1, 2, 3, 4].map((i) => cardEl.querySelector(`[data-f="fc-clue-${i}"]`)?.value.trim() || ''),
    funTakeaway: cardEl.querySelector('[data-f="fc-takeaway"]')?.value.trim() || ''
  };

  payload.twoTruths = {
    title: cardEl.querySelector('[data-f="tt-title"]')?.value.trim() || payload.fiveClues.topic || originalRow.title,
    cards: [0, 1, 2].map((i) => ({
      statement: cardEl.querySelector(`[data-f="tt-stmt-${i}"]`)?.value.trim() || '',
      isLie: cardEl.querySelector(`[data-f="tt-verdict-${i}"]`)?.value === 'lie',
      revealNote: cardEl.querySelector(`[data-f="tt-note-${i}"]`)?.value.trim() || ''
    }))
  };

  payload.tip = {
    tip: cardEl.querySelector('[data-f="tip-text"]')?.value.trim() || '',
    keywords: (cardEl.querySelector('[data-f="tip-kw"]')?.value || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  };

  return {
    ...originalRow,
    title: cardEl.querySelector('[data-f="ep-title"]')?.value.trim() || originalRow.title,
    draft_payload: payload
  };
}

function renderDraftCardHtml(row) {
  const p = row.draft_payload || createBlankPayload(row);
  const tr = p.trivia || { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', cueSeconds: 180 };
  const fc = p.fiveClues || { topic: '', aliases: [], clues: ['', '', '', '', ''], funTakeaway: '' };
  const tt = p.twoTruths || { title: '', cards: [{}, {}, {}] };
  const tip = p.tip || { tip: '', keywords: [] };
  const loc = p.location || { name: '', region: '', lat: '', lng: '' };
  const selectedCats = new Set(p.categories || [p.primaryCategory || 'Science']);

  return `
    <article class="draft-editor ${row.status === 'approved' ? 'draft-editor--approved' : ''}" data-draft-guid="${escapeHtml(row.guid)}">
      <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;margin-bottom:14px;">
        <img src="${escapeHtml(row.artwork_url || SHOW_CONFIG.defaultArtwork)}" alt="" style="width:74px;height:74px;border-radius:14px;object-fit:cover;flex-shrink:0;" />
        <div style="flex:1;min-width:220px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="status-pill status-pill--${row.status}">${row.status}</span>
            ${row.pub_date ? `<span class="mono-time">📅 ${formatPubDate(row.pub_date)}</span>` : ''}
            <span class="mono-time">⏱ ${formatDuration(row.duration_sec)}</span>
          </div>
          <input type="text" class="text-input" data-f="ep-title" value="${escapeHtml(row.title)}" style="font-family:var(--font-display);font-size:1.15rem;font-weight:700;" />
        </div>
      </div>

      <!-- 1. Categories, Factoid & Globe Pin -->
      <div class="draft-section">
        <div class="draft-section__head">
          <h3 style="font-size:1.02rem;">☀️ Categories, Factoid &amp; Optional Globe Pin</h3>
        </div>
        <div class="draft-cat-checks" style="margin-bottom:12px;">
          ${REAL_CATS.map((c) => `
            <label class="draft-cat-chip">
              <input type="checkbox" data-f-cat value="${escapeHtml(c)}" ${selectedCats.has(c) ? 'checked' : ''} />
              ${escapeHtml(c)}
            </label>
          `).join('')}
        </div>
        <div class="form-field">
          <label class="form-label">Random Factoid (Home Generator)</label>
          <textarea class="text-area" rows="2" data-f="factoid">${escapeHtml(p.factoid || '')}</textarea>
        </div>
        <div class="form-field">
          <label class="form-label">Short 1-Sentence Teaser</label>
          <input type="text" class="text-input" data-f="shortFact" value="${escapeHtml(p.shortFact || '')}" />
        </div>
        <div class="draft-grid-2">
          <input type="text" class="text-input" data-f="loc-name" value="${escapeHtml(loc.name || '')}" placeholder="Globe Pin Name (optional, e.g. Atlanta, Georgia)" />
          <select class="select-input" data-f="loc-region">
            ${REGIONS.map((r) => `<option value="${escapeHtml(r)}" ${loc.region === r ? 'selected' : ''}>${r || 'No Globe Pin (Optional)'}</option>`).join('')}
          </select>
          <input type="number" step="any" class="text-input" data-f="loc-lat" value="${escapeHtml(loc.lat ?? '')}" placeholder="Latitude (e.g. 33.749)" />
          <input type="number" step="any" class="text-input" data-f="loc-lng" value="${escapeHtml(loc.lng ?? '')}" placeholder="Longitude (e.g. -84.388)" />
        </div>
      </div>

      <!-- 2. Trivia Challenge -->
      <div class="draft-section">
        <div class="draft-section__head">
          <h3 style="font-size:1.02rem;">⚡ Trivia Challenge Question</h3>
          <button type="button" class="btn btn--ghost btn--sm" data-redraft="trivia">✨ Ask Agent to Redraft Trivia</button>
        </div>
        <div class="form-field">
          <label class="form-label">Question</label>
          <input type="text" class="text-input" data-f="tr-q" value="${escapeHtml(tr.question || '')}" />
        </div>
        <div class="draft-grid-2" style="margin-bottom:10px;">
          ${[0, 1, 2, 3].map((i) => `
            <div>
              <label class="form-label" style="font-size:0.78rem;">Option ${['A', 'B', 'C', 'D'][i]}</label>
              <input type="text" class="text-input" data-f="tr-opt-${i}" value="${escapeHtml(tr.options?.[i] || '')}" />
            </div>
          `).join('')}
        </div>
        <div class="draft-grid-2" style="margin-bottom:10px;">
          <div>
            <label class="form-label">Correct Answer</label>
            <select class="select-input" data-f="tr-correct">
              ${['Option A', 'Option B', 'Option C', 'Option D'].map((lbl, i) => `<option value="${i}" ${Number(tr.correctIndex) === i ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label">Audio Cue (seconds)</label>
            <input type="number" class="text-input" data-f="tr-cue" value="${Number(tr.cueSeconds || 180)}" />
          </div>
        </div>
        <div class="form-field" style="margin:0;">
          <label class="form-label">Explanation</label>
          <textarea class="text-area" rows="2" data-f="tr-exp">${escapeHtml(tr.explanation || '')}</textarea>
        </div>
      </div>

      <!-- 3. 5 Clues, 1 Topic -->
      <div class="draft-section">
        <div class="draft-section__head">
          <h3 style="font-size:1.02rem;">🔍 5 Clues, 1 Topic</h3>
          <button type="button" class="btn btn--ghost btn--sm" data-redraft="fiveClues">✨ Ask Agent to Redraft 5 Clues</button>
        </div>
        <div class="draft-grid-2" style="margin-bottom:10px;">
          <div>
            <label class="form-label">Secret Topic Answer</label>
            <input type="text" class="text-input" data-f="fc-topic" value="${escapeHtml(fc.topic || '')}" />
          </div>
          <div>
            <label class="form-label">Accepted Aliases (comma-separated)</label>
            <input type="text" class="text-input" data-f="fc-aliases" value="${escapeHtml((fc.aliases || []).join(', '))}" />
          </div>
        </div>
        ${[0, 1, 2, 3, 4].map((i) => `
          <div class="form-field" style="margin-bottom:8px;">
            <label class="form-label" style="font-size:0.78rem;">Clue #${i + 1} (${[500, 400, 300, 200, 100][i]} pts)</label>
            <input type="text" class="text-input" data-f="fc-clue-${i}" value="${escapeHtml(fc.clues?.[i] || '')}" />
          </div>
        `).join('')}
        <div class="form-field" style="margin:0;">
          <label class="form-label">Fun Takeaway</label>
          <input type="text" class="text-input" data-f="fc-takeaway" value="${escapeHtml(fc.funTakeaway || '')}" />
        </div>
      </div>

      <!-- 4. Two Truths & a Lie -->
      <div class="draft-section">
        <div class="draft-section__head">
          <h3 style="font-size:1.02rem;">🎭 Two Truths &amp; a Lie (2 Truths + 1 Lie)</h3>
          <button type="button" class="btn btn--ghost btn--sm" data-redraft="twoTruths">✨ Ask Agent to Redraft 2 Truths</button>
        </div>
        <div class="form-field">
          <label class="form-label">Round Theme Title</label>
          <input type="text" class="text-input" data-f="tt-title" value="${escapeHtml(tt.title || '')}" />
        </div>
        ${[0, 1, 2].map((i) => {
          const c = tt.cards?.[i] || { statement: '', isLie: i === 2, revealNote: '' };
          return `
            <div class="tt-edit-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                <strong style="font-size:0.84rem;">Card #${i + 1}</strong>
                <select class="select-input" data-f="tt-verdict-${i}" style="width:auto;padding:5px 10px;font-size:0.8rem;">
                  <option value="truth" ${!c.isLie ? 'selected' : ''}>✓ TRUTH</option>
                  <option value="lie" ${c.isLie ? 'selected' : ''}>✕ LIE</option>
                </select>
              </div>
              <input type="text" class="text-input" data-f="tt-stmt-${i}" value="${escapeHtml(c.statement || '')}" placeholder="Card statement..." style="margin-bottom:6px;" />
              <input type="text" class="text-input" data-f="tt-note-${i}" value="${escapeHtml(c.revealNote || '')}" placeholder="Reveal explanation (TRUTH! ... or LIE! ...)" />
            </div>
          `;
        }).join('')}
      </div>

      <!-- 5. News You Can Use -->
      <div class="draft-section">
        <div class="draft-section__head">
          <h3 style="font-size:1.02rem;">💡 News You Can Use Tip</h3>
          <button type="button" class="btn btn--ghost btn--sm" data-redraft="tip">✨ Ask Agent to Redraft Tip</button>
        </div>
        <div class="form-field">
          <label class="form-label">Practical Tip (1–2 sentences)</label>
          <textarea class="text-area" rows="2" data-f="tip-text">${escapeHtml(tip.tip || '')}</textarea>
        </div>
        <div class="form-field" style="margin:0;">
          <label class="form-label">Search Keywords (comma-separated)</label>
          <input type="text" class="text-input" data-f="tip-kw" value="${escapeHtml((tip.keywords || []).join(', '))}" />
        </div>
      </div>

      <!-- AI Steering Prompt + Save / Approve Controls -->
      <div class="redraft-row">
        <input type="text" class="text-input" data-f="ai-feedback" placeholder="Optional instruction for the AI agent (e.g. 'Make the trivia harder' or 'Focus on the food science')..." />
        <button type="button" class="btn btn--ghost btn--sm" data-redraft="all">✨ Redraft Entire Episode</button>
      </div>

      <div class="draft-actions-bar">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn--primary" data-save-status="approved">✅ Approve &amp; Publish Live</button>
          <button type="button" class="btn btn--ink btn--sm" data-save-status="pending">💾 Save Draft</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${row.status !== 'rejected' ? `<button type="button" class="btn btn--ghost btn--sm" data-save-status="rejected">🚫 Archive / Unpublish</button>` : ''}
          <button type="button" class="btn btn--ghost btn--sm" style="color:var(--red);" data-delete-draft>🗑 Delete</button>
        </div>
      </div>
    </article>
  `;
}

function renderDashboard() {
  headerActions.innerHTML = `
    <a href="./creator-stats.html" class="btn btn--ghost btn--sm">📊 Stats</a>
    <a href="./" class="btn btn--ghost btn--sm">← Hub</a>
    <button type="button" class="btn btn--ghost btn--sm" id="btn-review-signout">Sign Out</button>
  `;
  document.getElementById('btn-review-signout')?.addEventListener('click', () => {
    sessionStorage.removeItem(SESSION_KEY);
    adminPassword = '';
    renderLogin();
  });

  const pending = drafts.filter((d) => d.status === 'pending');
  const approved = drafts.filter((d) => d.status === 'approved');
  const rejected = drafts.filter((d) => d.status === 'rejected');

  const visibleDrafts =
    activeTab === 'pending' ? pending : activeTab === 'approved' ? approved : activeTab === 'rejected' ? rejected : [];

  root.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">✨ Human-in-the-Loop Quality Control</div>
        <h1 class="page-title">Daily Content Review Queue</h1>
        <p class="page-desc">
          Review, edit, or regenerate AI-proposed Trivia, 5 Clues, Two Truths &amp; a Lie, and News You Can Use cards. Nothing goes live until you click <strong>✅ Approve &amp; Publish Live</strong>!
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn--primary" id="btn-check-rss">🔄 Check Feed for New Episodes</button>
      </div>
    </div>

    ${undraftedRssEpisodes.length ? `
      <div class="card card--warm" style="margin-bottom:22px;">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <div>
            <h3 style="font-size:1.15rem;">🆕 ${undraftedRssEpisodes.length} New Episode${undraftedRssEpisodes.length === 1 ? '' : 's'} Ready to Draft</h3>
            <p style="margin:2px 0 0;font-size:0.84rem;color:var(--ink-soft);">Click "Draft with AI" to generate proposed cards into your Pending Review queue, or "Draft Manually" to type them yourself.</p>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${undraftedRssEpisodes.map((ep) => `
            <div class="queue-row">
              <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" class="queue-art" />
              <div class="queue-info">
                <div class="queue-title">${escapeHtml(ep.title)}</div>
                <div class="queue-sub">${formatPubDate(ep.pubDate)} • ${formatDuration(ep.durationSec)}</div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn--primary btn--sm" data-ai-draft-rss="${escapeHtml(ep.guid)}">✨ Draft with AI</button>
                <button type="button" class="btn btn--ghost btn--sm" data-manual-draft-rss="${escapeHtml(ep.guid)}">✏️ Draft Manually</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    <div class="region-pills" style="margin-bottom:20px;">
      <button type="button" class="region-pill ${activeTab === 'pending' ? 'is-active' : ''}" data-rev-tab="pending">🕒 Pending Review (${pending.length})</button>
      <button type="button" class="region-pill ${activeTab === 'approved' ? 'is-active' : ''}" data-rev-tab="approved">✅ Approved &amp; Live (${approved.length})</button>
      <button type="button" class="region-pill ${activeTab === 'rejected' ? 'is-active' : ''}" data-rev-tab="rejected">🚫 Archived (${rejected.length})</button>
      <button type="button" class="region-pill ${activeTab === 'community' ? 'is-active' : ''}" data-rev-tab="community">🌐 Community Playlists (${communityPlaylists.length})</button>
    </div>

    <div id="drafts-list">
      ${
        activeTab === 'community'
          ? communityPlaylists.length
            ? `<div class="card">
                <h3 style="font-size:1.15rem;margin-bottom:12px;">🌐 Public Community Playlists Moderation</h3>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  ${communityPlaylists.map((pl) => {
                    const epsArr = Array.isArray(pl.episode_guids) ? pl.episode_guids : (pl.episodeGuids || []);
                    const creator = pl.creator_name || pl.creatorName || 'Curious Listener';
                    const likes = Number(pl.likes_count ?? pl.likesCount ?? 0);
                    return `
                      <div class="queue-row">
                        <span style="font-size:1.5rem;">${escapeHtml(pl.icon || '🌐')}</span>
                        <div class="queue-info">
                          <div class="queue-title">${escapeHtml(pl.title)}</div>
                          <div class="queue-sub">By ${escapeHtml(creator)} • ${epsArr.length} episodes • ❤️ ${likes} likes${pl.tagline ? ` — ${escapeHtml(pl.tagline)}` : ''}</div>
                        </div>
                        <button type="button" class="btn btn--ghost btn--sm" style="color:var(--red);" data-del-comm-pl="${escapeHtml(pl.id)}">🗑 Remove</button>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>`
            : `<div class="card" style="text-align:center;padding:40px 20px;color:var(--ink-muted);">No public community playlists submitted yet.</div>`
          : visibleDrafts.length
          ? visibleDrafts.map(renderDraftCardHtml).join('')
          : `<div class="card" style="text-align:center;padding:40px 20px;color:var(--ink-muted);">
              <div style="font-size:2rem;margin-bottom:6px;">${activeTab === 'pending' ? '🎉' : '📂'}</div>
              <h3 style="margin-bottom:6px;">${activeTab === 'pending' ? 'All caught up! No pending drafts.' : 'Nothing in this tab yet.'}</h3>
              <p style="margin:0;font-size:0.9rem;">Click <strong>🔄 Check Feed for New Episodes</strong> above to check Megaphone for newly released episodes.</p>
            </div>`
      }
    </div>
  `;

  bindDashboardEvents();
}

function bindDashboardEvents() {
  document.querySelectorAll('[data-rev-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.getAttribute('data-rev-tab');
      renderDashboard();
    });
  });

  document.getElementById('btn-check-rss')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Checking Megaphone RSS...';
    try {
      const found = await fetchRecentRssEpisodes();
      showToast(found.length ? `🆕 Found ${found.length} new undrafted episode(s)!` : '✓ Every recent episode is already drafted or in the catalog!');
      renderDashboard();
    } catch (err) {
      showToast(`Error: ${err.message}`);
      btn.disabled = false;
      btn.textContent = '🔄 Check Feed for New Episodes';
    }
  });

  document.querySelectorAll('[data-ai-draft-rss]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const g = btn.getAttribute('data-ai-draft-rss');
      const ep = undraftedRssEpisodes.find((e) => e.guid === g);
      if (!ep) return;
      btn.disabled = true;
      btn.textContent = '✨ Drafting...';
      try {
        const generated = await requestAiDraft(ep, 'all', '');
        const saved = await saveDraftToBackend({
          guid: ep.guid,
          status: 'pending',
          title: ep.title,
          pub_date: ep.pubDate,
          duration_sec: ep.durationSec,
          artwork_url: ep.artworkUrl,
          audio_url: ep.audioUrl,
          apple_url: SHOW_CONFIG.appleShowUrl,
          raw_description: ep.description,
          draft_payload: generated
        });
        drafts.unshift(saved);
        undraftedRssEpisodes = undraftedRssEpisodes.filter((e) => e.guid !== g);
        activeTab = 'pending';
        showToast(`✨ AI drafted "${ep.title}" into Pending Review!`);
        renderDashboard();
      } catch (err) {
        showToast(`AI Draft Error: ${err.message}`);
        btn.disabled = false;
        btn.textContent = '✨ Draft with AI';
      }
    });
  });

  document.querySelectorAll('[data-manual-draft-rss]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const g = btn.getAttribute('data-manual-draft-rss');
      const ep = undraftedRssEpisodes.find((e) => e.guid === g);
      if (!ep) return;
      try {
        const saved = await saveDraftToBackend({
          guid: ep.guid,
          status: 'pending',
          title: ep.title,
          pub_date: ep.pubDate,
          duration_sec: ep.durationSec,
          artwork_url: ep.artworkUrl,
          audio_url: ep.audioUrl,
          apple_url: SHOW_CONFIG.appleShowUrl,
          raw_description: ep.description,
          draft_payload: createBlankPayload(ep)
        });
        drafts.unshift(saved);
        undraftedRssEpisodes = undraftedRssEpisodes.filter((e) => e.guid !== g);
        activeTab = 'pending';
        showToast(`✏️ Created manual draft for "${ep.title}"!`);
        renderDashboard();
      } catch (err) {
        showToast(`Save Error: ${err.message}`);
      }
    });
  });

  document.querySelectorAll('[data-del-comm-pl]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pid = btn.getAttribute('data-del-comm-pl');
      const target = communityPlaylists.find((p) => p.id === pid);
      if (!confirm(`Remove public playlist "${target?.title || pid}" from the community library?`)) return;
      btn.disabled = true;
      try {
        await deleteCommunityPlaylistAdmin(pid);
        communityPlaylists = communityPlaylists.filter((p) => p.id !== pid);
        showToast('🗑 Removed public community playlist.');
        renderDashboard();
      } catch (err) {
        showToast(`Remove failed: ${err.message}`);
        btn.disabled = false;
      }
    });
  });

  // Per-card Save / Approve / Archive / Delete / Redraft
  document.querySelectorAll('[data-draft-guid]').forEach((cardEl) => {
    const guid = cardEl.getAttribute('data-draft-guid');
    const row = drafts.find((d) => d.guid === guid);
    if (!row) return;

    cardEl.querySelectorAll('[data-save-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextStatus = btn.getAttribute('data-save-status');
        const updated = readDraftFormFromDom(cardEl, row);
        updated.status = nextStatus;
        btn.disabled = true;
        try {
          const saved = await saveDraftToBackend(updated);
          const idx = drafts.findIndex((d) => d.guid === guid);
          if (idx >= 0) drafts[idx] = saved;
          showToast(
            nextStatus === 'approved'
              ? `✅ Approved & Published "${saved.title}" LIVE!`
              : nextStatus === 'rejected'
              ? `🚫 Archived "${saved.title}".`
              : `💾 Saved edits to "${saved.title}".`
          );
          renderDashboard();
        } catch (err) {
          showToast(`Save failed: ${err.message}`);
          btn.disabled = false;
        }
      });
    });

    cardEl.querySelector('[data-delete-draft]')?.addEventListener('click', async () => {
      if (!confirm(`Delete draft for "${row.title}" permanently?`)) return;
      try {
        await deleteDraftFromBackend(guid);
        drafts = drafts.filter((d) => d.guid !== guid);
        showToast('🗑 Draft deleted.');
        renderDashboard();
      } catch (err) {
        showToast(`Delete failed: ${err.message}`);
      }
    });

    cardEl.querySelectorAll('[data-redraft]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const section = btn.getAttribute('data-redraft');
        const feedback = cardEl.querySelector('[data-f="ai-feedback"]')?.value.trim() || '';
        const origLabel = btn.textContent;
        btn.disabled = true;
        btn.textContent = '✨ Thinking...';
        try {
          const current = readDraftFormFromDom(cardEl, row);
          const generated = await requestAiDraft(
            { title: current.title, description: current.raw_description || current.draft_payload?.factoid || '' },
            section,
            feedback
          );
          if (section === 'all') {
            current.draft_payload = generated;
          } else {
            current.draft_payload = { ...(current.draft_payload || {}), ...generated };
          }
          const saved = await saveDraftToBackend(current);
          const idx = drafts.findIndex((d) => d.guid === guid);
          if (idx >= 0) drafts[idx] = saved;
          showToast(`✨ Fresh AI draft ready for ${section === 'all' ? 'the whole episode' : section}!`);
          renderDashboard();
        } catch (err) {
          showToast(`Redraft error: ${err.message}`);
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      });
    });
  });
}

async function loadDashboardData() {
  root.innerHTML = `<div class="loading-shell"><div class="loading-spinner"></div><p>Loading your review queue...</p></div>`;
  try {
    const [epsRes] = await Promise.all([fetch('./data/episodes.json'), loadAllDrafts(), loadCommunityPlaylistsForReview()]);
    const staticEps = await epsRes.json();
    staticGuids = new Set(staticEps.map((e) => e.guid));
    // Auto-check RSS for newly published undrafted episodes in the background
    fetchRecentRssEpisodes().then(() => renderDashboard()).catch(() => {});
    renderDashboard();
  } catch (err) {
    renderLogin(err.message || 'Could not load drafts.');
  }
}

async function boot() {
  if (adminPassword) {
    try {
      const ok = await verifyPassword(adminPassword);
      if (ok) {
        await loadDashboardData();
        return;
      }
    } catch {
      // fall through to login
    }
    sessionStorage.removeItem(SESSION_KEY);
    adminPassword = '';
  }
  renderLogin();
}

boot();
