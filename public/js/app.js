import {
  ACHIEVEMENT_BADGES,
  ALL_BADGES,
  AVATARS,
  CLOUD_CONFIG,
  LISTENING_BADGES,
  SHOW_CONFIG,
  escapeHtml,
  formatDuration,
  formatPubDate
} from './config.js';
import { bindGlobalInlinePlayerEvents, renderInlinePlayerHtml } from './player.js';
import { mountArchiveView } from './archive.js';
import { mountGlobeView } from './globe.js';
import { mountPlaylistsView } from './playlists.js';
import { mountTriviaView } from './trivia.js';
import { mountFiveCluesView } from './five-clues.js';
import { mountTwoTruthsView } from './two-truths.js';
import { mountTipsView } from './tips.js';
import { mountSuggestView } from './suggest.js';
import { openShareModal } from './share.js';
import {
  bindGlobalLikeEvents,
  initLikesEngine,
  pickWeightedItem,
  renderLikeBtnHtml
} from './likes.js';
import {
  exportSyncCode,
  getState,
  importSyncCode,
  subscribeState,
  updateProfile
} from './storage.js';

let episodes = [];
let epByGuid = new Map();
let playlistsData = null;
let twoTruthsSets = [];
let fiveCluesPuzzles = [];
let tips = [];
let worldLand = null;
let liveLatestEpisode = null;
let isPatreonEdition = false;
let patreonAdFreeByTitle = null;

let currentView = 'home';
let currentSpotlightGuid = '';
let hasRenderedInitialView = false;
let currentCleanup = null;
let currentRandomEp = null;
let deferredInstallPrompt = null;

const appView = document.getElementById('app-view');
const modalBackdrop = document.getElementById('modal-backdrop');
const modalBody = document.getElementById('modal-body');

// ============================================================================
// Toasts & Confetti
// ============================================================================
function showToast(message, { isBadge = false } = {}) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${isBadge ? 'toast--badge' : ''}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, isBadge ? 4200 : 2800);
}

function fireConfetti() {
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#FFD23F', '#FF7A00', '#00A896', '#FF4D6D', '#3A86FF', '#C77DFF'];
  const pieces = Array.from({ length: 70 }, () => ({
    x: canvas.width * (0.2 + Math.random() * 0.6),
    y: canvas.height * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: -6 - Math.random() * 11,
    size: 6 + Math.random() * 6,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI * 2,
    vr: (Math.random() - 0.5) * 0.25
  }));
  let frame = 0;
  function step() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.34;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    frame += 1;
    if (frame < 78) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(step);
}

// ============================================================================
// Modal Helpers
// ============================================================================
function openModal(html) {
  modalBody.innerHTML = html;
  modalBackdrop.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  modalBackdrop.hidden = true;
  document.body.style.overflow = '';
}

document.getElementById('modal-close-btn')?.addEventListener('click', closeModal);
modalBackdrop?.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modalBackdrop.hidden) closeModal();
});

function handleShareCard(spec) {
  openShareModal(openModal, spec, showToast);
}

// ============================================================================
// Header Score & Badges Sync
// ============================================================================
function updateHeaderStats(s) {
  const ptsEl = document.getElementById('hdr-total-pts');
  const bdgEl = document.getElementById('hdr-badge-count');
  if (ptsEl) ptsEl.textContent = String(s.totalPoints || 0);
  if (bdgEl) bdgEl.textContent = `🏅 ${s.unlockedBadges?.length || 0}/${ALL_BADGES.length}`;
}

subscribeState(updateHeaderStats);

window.addEventListener('ffd:badges-unlocked', (e) => {
  const badges = e.detail || [];
  badges.forEach((b) => showToast(`🏅 Badge Unlocked: ${b.icon} ${b.title}!`, { isBadge: true }));
  if (badges.length) fireConfetti();
});

window.addEventListener('ffd:listen-credited', (e) => {
  const ep = e.detail;
  if (ep) showToast(`🎧 +100 pts Listening Bonus! Progress toward ${ep.primaryCategory} badge!`);
});

window.addEventListener('ffd:sleep-timer-changed', (e) => {
  const mode = e.detail;
  if (!mode) return;
  if (mode.id === 'off') showToast('🌙 Sleep timer turned off.');
  else if (mode.id === 'end') showToast('🌙 Sleep timer set: pause at end of current episode.');
  else showToast(`🌙 Sleep timer set for ${mode.label}.`);
});

window.addEventListener('ffd:sleep-timer-ended', () => {
  showToast('🌙 Sleep timer finished — playback paused. Sweet dreams!');
});

// ============================================================================
// Universal Scorecard & Badge Board Modal
// ============================================================================
function openScorecardModal() {
  const s = getState();
  const avatar = AVATARS.find((a) => a.id === s.profile.avatarId) || AVATARS[0];
  const unlockedSet = new Set(s.unlockedBadges || []);

  const renderBadgeGrid = (list) =>
    list
      .map((b) => {
        const unlocked = unlockedSet.has(b.id) || b.check(s);
        const [cur, max] = b.progress(s);
        const pct = Math.min(100, Math.round((cur / Math.max(1, max)) * 100));
        return `
          <div class="badge-tile ${unlocked ? 'is-unlocked' : ''}">
            <div class="badge-tile__top">
              <span class="badge-tile__icon">${b.icon}</span>
              <span class="mono-time">${unlocked ? '✓ Earned' : `${cur}/${max}`}</span>
            </div>
            <div class="badge-tile__title">${escapeHtml(b.title)}</div>
            <div class="badge-tile__desc">${escapeHtml(b.description)}</div>
            <div class="progress-bar"><div class="progress-bar__fill" style="width:${pct}%;background:${b.color};"></div></div>
          </div>
        `;
      })
      .join('');

  openModal(`
    <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:14px;">
      <div style="width:62px;height:62px;border-radius:18px;background:${avatar.bg};display:flex;align-items:center;justify-content:center;font-size:2rem;">
        ${avatar.emoji}
      </div>
      <div style="flex:1;min-width:180px;">
        <div class="page-eyebrow" style="margin-bottom:4px;">🏅 Universal Listener Scorecard</div>
        <h2 style="font-size:1.5rem;">${escapeHtml(s.profile.name)}</h2>
      </div>
      <button type="button" class="btn btn--primary btn--sm" id="btn-share-universal-scorecard">📣 Share Scorecard</button>
    </div>

    <div class="score-summary-grid">
      <div class="stat-box" style="background:var(--sun-soft);">
        <div class="stat-box__val">${s.totalPoints}</div>
        <div class="stat-box__lbl">⭐ Total Points</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${s.pointsBySource.trivia || 0}</div>
        <div class="stat-box__lbl">⚡ Trivia Pts</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${s.pointsBySource.twoTruths || 0}</div>
        <div class="stat-box__lbl">🎭 2 Truths Pts</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${s.pointsBySource.fiveClues || 0}</div>
        <div class="stat-box__lbl">🔍 5 Clues Pts</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${s.pointsBySource.playlistQuests || 0}</div>
        <div class="stat-box__lbl">📋 Playlist Quests</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__val">${s.listenedGuids?.length || 0}</div>
        <div class="stat-box__lbl">🎧 Episodes Heard</div>
      </div>
    </div>

    <!-- Profile Editor -->
    <details style="margin:14px 0;background:var(--bg);padding:12px 14px;border-radius:14px;border:1px solid var(--line);">
      <summary style="font-weight:700;cursor:pointer;">✏️ Customize Name, Avatar &amp; Device Sync Code</summary>
      <div style="margin-top:12px;display:flex;flex-direction:column;gap:12px;">
        <div class="input-row">
          <input type="text" id="prof-name-input" class="text-input" value="${escapeHtml(s.profile.name)}" maxlength="24" placeholder="Display Name" />
          <button type="button" class="btn btn--ink btn--sm" id="btn-save-prof-name">Save</button>
        </div>
        <div class="avatar-picker">
          ${AVATARS.map((a) => `
            <button type="button" class="avatar-chip ${a.id === s.profile.avatarId ? 'is-selected' : ''}" data-pick-avatar="${a.id}" title="${a.name}">${a.emoji}</button>
          `).join('')}
        </div>
        <div style="border-top:1px dashed var(--line-strong);padding-top:10px;">
          <div style="font-size:0.82rem;font-weight:700;margin-bottom:6px;">🔄 Sync Between Phone &amp; Tablet (Zero Login)</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <button type="button" class="btn btn--ghost btn--sm" id="btn-copy-sync-code">📋 Copy My Sync Code</button>
          </div>
          <div class="input-row">
            <input type="text" id="import-sync-input" class="text-input" placeholder="Paste sync code from another device..." />
            <button type="button" class="btn btn--teal btn--sm" id="btn-import-sync-code">Restore</button>
          </div>
        </div>
      </div>
    </details>

    ${(s.playlistScorecards || []).length ? `
      <h3 class="section-heading" style="margin-top:18px;">📋 Recent Playlist Quest Scorecards</h3>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${s.playlistScorecards.slice(0, 5).map((sc) => `
          <div class="card" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
            <div>
              <strong>${escapeHtml(sc.playlistTitle)}</strong>
              <div style="margin-top:4px;font-size:0.95rem;">${sc.results.map((r) => (r ? '🟩' : '🟥')).join('')}</div>
            </div>
            <span class="cat-badge" style="background:var(--sun-soft);">⭐ ${sc.points} pts (${sc.correctCount}/${sc.totalQuestions})</span>
          </div>
        `).join('')}
      </div>
    ` : ''}

    <h3 class="section-heading">🎧 Category Listening Badges</h3>
    <p style="margin:0 0 8px;font-size:0.84rem;color:var(--ink-soft);">Listen to episodes across different topics to unlock expert badges like Animal Expert, Food Historian &amp; Space Explorer!</p>
    <div class="badges-grid">${renderBadgeGrid(LISTENING_BADGES)}</div>

    <h3 class="section-heading">🏆 Hub Achievement Badges</h3>
    <div class="badges-grid">${renderBadgeGrid(ACHIEVEMENT_BADGES)}</div>
  `);

  document.getElementById('btn-save-prof-name')?.addEventListener('click', () => {
    const val = document.getElementById('prof-name-input')?.value || '';
    updateProfile({ name: val });
    showToast('Profile name updated!');
    openScorecardModal();
  });

  document.querySelectorAll('[data-pick-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateProfile({ avatarId: btn.getAttribute('data-pick-avatar') });
      openScorecardModal();
    });
  });

  document.getElementById('btn-copy-sync-code')?.addEventListener('click', async () => {
    const code = exportSyncCode();
    try {
      await navigator.clipboard.writeText(code);
      showToast('📋 Sync Code copied! Paste it on your phone or tablet.');
    } catch {
      prompt('Copy your Sync Code:', code);
    }
  });

  document.getElementById('btn-import-sync-code')?.addEventListener('click', () => {
    const val = document.getElementById('import-sync-input')?.value || '';
    try {
      importSyncCode(val);
      showToast('✅ Progress synced across devices!');
      openScorecardModal();
    } catch (err) {
      showToast(err.message || 'Could not read that Sync Code.');
    }
  });

  document.getElementById('btn-share-universal-scorecard')?.addEventListener('click', () => {
    const cur = getState();
    const earned = cur.unlockedBadges.length;
    handleShareCard({
      kind: 'universal-scorecard',
      hashRoute: 'home',
      badge: `${avatar.emoji} UNIVERSAL LISTENER SCORECARD`,
      title: cur.profile.name,
      stats: {
        totalPoints: cur.totalPoints,
        badgesUnlocked: earned,
        badgesTotal: ALL_BADGES.length,
        listenedCount: cur.listenedGuids.length,
        liesSpotted: cur.twoTruthsCorrect
      },
      body: `Trivia: ${cur.pointsBySource.trivia || 0} pts • 5 Clues: ${cur.pointsBySource.fiveClues || 0} pts • 2 Truths: ${cur.pointsBySource.twoTruths || 0} pts • Quests: ${cur.pointsBySource.playlistQuests || 0} pts`,
      footer: 'Play & listen at Fun Facts Daily Official Hub',
      shareText: `🏅 My Fun Facts Daily Scorecard (${cur.profile.name})\n⭐ ${cur.totalPoints} Universal Points\n🏅 ${earned}/${ALL_BADGES.length} Badges Unlocked\n🎧 ${cur.listenedGuids.length} Episodes Heard`
    });
  });
}

// ============================================================================
// Install to Home Screen (PWA) Modal
// ============================================================================
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

function openInstallModal() {
  openModal(`
    <div class="page-eyebrow">📲 Daily Visit Shortcut</div>
    <h2 style="font-size:1.45rem;margin-bottom:8px;">Add Fun Facts Daily to Your Phone or Tablet</h2>
    <p style="color:var(--ink-soft);font-size:0.92rem;margin:0 0 16px;">
      Save this web app straight to your home screen so it opens full-screen like a native app—perfect for quick daily visits!
    </p>
    ${deferredInstallPrompt ? `
      <button type="button" class="btn btn--primary" id="btn-pwa-native-install" style="width:100%;margin-bottom:16px;">📲 Install Fun Facts Daily App Now</button>
    ` : ''}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
      <div class="card" style="padding:14px;">
        <h4 style="margin-bottom:6px;">🍎 iPhone &amp; iPad (Safari)</h4>
        <ol style="margin:0;padding-left:18px;font-size:0.84rem;color:var(--ink-soft);display:flex;flex-direction:column;gap:4px;">
          <li>Tap the <strong>Share</strong> icon (square with upward arrow).</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
          <li>Tap <strong>Add</strong> in the top-right corner!</li>
        </ol>
      </div>
      <div class="card" style="padding:14px;">
        <h4 style="margin-bottom:6px;">🤖 Android (Chrome)</h4>
        <ol style="margin:0;padding-left:18px;font-size:0.84rem;color:var(--ink-soft);display:flex;flex-direction:column;gap:4px;">
          <li>Tap the <strong>⋮ Menu</strong> in the top-right corner.</li>
          <li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
          <li>Confirm to drop the Fun Facts icon on your screen!</li>
        </ol>
      </div>
    </div>
  `);

  document.getElementById('btn-pwa-native-install')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    closeModal();
  });
}

// ============================================================================
// HOME VIEW: Latest Episode + Random Fact Generator + Rabbit Hole
// ============================================================================
function pickRandomEpisode(excludeGuid = null) {
  const pool = episodes.length > 2 ? episodes.slice(1) : episodes;
  return pickWeightedItem(pool, (e) => e.guid, excludeGuid) || episodes[0];
}

function renderHomeView(container) {
  const latestEp = liveLatestEpisode || episodes[0];
  if (!currentRandomEp) currentRandomEp = pickRandomEpisode(latestEp?.guid);

  const renderRandomFactCard = () => {
    const ep = currentRandomEp;
    const related = (ep.relatedGuids || [])
      .map((g) => epByGuid.get(g))
      .filter((r) => r && r.guid !== ep.guid)
      .slice(0, 2);
    while (related.length < 2) {
      const fallback = pickRandomEpisode(ep.guid);
      if (fallback && !related.some((r) => r.guid === fallback.guid)) related.push(fallback);
      else break;
    }

    const host = container.querySelector('#random-fact-host');
    if (!host) return;
    host.innerHTML = `
      <div class="fact-generator-card">
        <div class="fact-generator__top">
          <div>
            <div class="page-eyebrow" style="margin-bottom:4px;">🎲 Random Fact Generator</div>
            <h2 style="font-size:1.45rem;">Dive Into the Archive</h2>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="cat-badge">${escapeHtml(ep.primaryCategory)}</span>
            ${renderLikeBtnHtml(ep.guid, 'fact')}
            <button type="button" class="btn btn--share" id="btn-share-random-fact">📣 Share Fact Card</button>
          </div>
        </div>

        <div class="fact-quote-box">
          <div class="fact-quote__topic">
            <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" style="width:36px;height:36px;border-radius:8px;object-fit:cover;" />
            <span>${escapeHtml(ep.title)}</span>
          </div>
          <p class="fact-quote__text">“${escapeHtml(ep.factoid)}”</p>
        </div>

        ${renderInlinePlayerHtml(ep, { label: 'Listen to the whole episode' })}

        <div class="rabbit-hole">
          <h3 class="rabbit-hole__heading">🐇 Go further down the rabbit hole</h3>
          <div class="rabbit-hole__grid">
            ${related
              .map(
                (rel) => `
              <button type="button" class="related-ep-card" data-rabbit-guid="${escapeHtml(rel.guid)}">
                <img src="${escapeHtml(rel.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(rel.title)}" class="related-ep-card__art" loading="lazy" />
                <div class="related-ep-card__info">
                  <div class="related-ep-card__cat">${escapeHtml(rel.primaryCategory)} • ${formatDuration(rel.durationSec)}</div>
                  <div class="related-ep-card__title">${escapeHtml(rel.title)}</div>
                </div>
              </button>
            `
              )
              .join('')}

            <button type="button" class="new-fact-tile" id="btn-new-random-fact">
              <span class="new-fact-tile__icon">🎲</span>
              <span>New Random Fact</span>
              <span style="font-family:var(--font-body);font-size:0.76rem;font-weight:600;color:var(--ink-soft);">Pull from ${episodes.length} episodes</span>
            </button>
          </div>
        </div>
      </div>
    `;

    host.querySelector('#btn-new-random-fact')?.addEventListener('click', () => {
      currentRandomEp = pickRandomEpisode(currentRandomEp.guid);
      renderRandomFactCard();
    });

    host.querySelectorAll('[data-rabbit-guid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextEp = epByGuid.get(btn.getAttribute('data-rabbit-guid'));
        if (nextEp) {
          currentRandomEp = nextEp;
          renderRandomFactCard();
          host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    });

    host.querySelector('#btn-share-random-fact')?.addEventListener('click', () => {
      handleShareCard({
        kind: 'fact',
        episodeGuid: ep.guid,
        badge: `🎲 FUN FACT • ${ep.primaryCategory.toUpperCase()}`,
        title: ep.topic,
        body: ep.factoid,
        footer: `Hear the full story: ${ep.title}`,
        shareText: `💡 Fun Fact from Fun Facts Daily!\n\n"${ep.factoid}"\n\n🎧 Listen to "${ep.title}"`
      });
    });
  };

  container.innerHTML = `
    <div class="home-stack">
      <!-- TOP: Latest Episode with Embedded Player -->
      <section class="latest-hero" aria-label="Latest Episode">
        <div class="latest-hero__art-wrap">
          <img src="${escapeHtml(latestEp.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(latestEp.title)}" class="latest-hero__art" />
          <span class="latest-hero__live-pill">🎙️ Latest Episode</span>
        </div>
        <div class="latest-hero__content">
          <div class="latest-hero__meta">
            <span class="cat-badge" style="background:var(--sun);">${escapeHtml(latestEp.primaryCategory || 'Latest')}</span>
            ${latestEp.pubDate ? `<span>📅 ${formatPubDate(latestEp.pubDate)}</span>` : ''}
            <span>⏱ ${formatDuration(latestEp.durationSec)}</span>
            ${latestEp._isLiveFeed ? `<span class="cat-badge" style="background:var(--teal-soft);color:#006d60;">📡 Live RSS</span>` : ''}
            <div style="margin-left:auto;display:flex;align-items:center;gap:6px;">
              ${renderLikeBtnHtml(latestEp.guid, 'episode')}
              <button type="button" class="btn btn--share" id="btn-share-latest">📣 Share</button>
            </div>
          </div>
          <h1 class="latest-hero__title">${escapeHtml(latestEp.title)}</h1>
          <p class="latest-hero__teaser">${escapeHtml(latestEp.shortFact)}</p>
          ${renderInlinePlayerHtml(latestEp, { label: 'Play Latest Episode' })}
        </div>
      </section>

      <!-- MIDDLE: Random Fact Generator + Go Further Down the Rabbit Hole -->
      <section id="random-fact-host" aria-label="Random Fact Generator"></section>

      <!-- BOTTOM: Explore the Whole Fun Facts Daily Hub -->
      <section>
        <h2 class="section-heading" style="margin-top:0;">✨ Explore More Ways to Listen &amp; Play</h2>
        <div class="feature-launchpad">
          <button type="button" class="launch-card" data-nav="archive">
            <span class="launch-card__icon">🔎</span>
            <span class="launch-card__title">Explore the Archives</span>
            <span class="launch-card__desc">Search every episode by topic or keyword, listen right in the card, and ❤️ your favorites.</span>
          </button>
          <button type="button" class="launch-card" data-nav="globe">
            <span class="launch-card__icon">🌍</span>
            <span class="launch-card__title">Global Explorer</span>
            <span class="launch-card__desc">Spin &amp; pinch-zoom the 3D globe to discover episodes from around the planet.</span>
          </button>
          <button type="button" class="launch-card" data-nav="playlists">
            <span class="launch-card__icon">🎧</span>
            <span class="launch-card__title">Playlists &amp; Quests</span>
            <span class="launch-card__desc">Pick from our playlists based on topics, vibes or curate your own. Then earn points with a Trivia Quest based on the episodes in your playlist.</span>
          </button>
          <button type="button" class="launch-card" data-nav="trivia">
            <span class="launch-card__icon">⚡</span>
            <span class="launch-card__title">Trivia Challenge</span>
            <span class="launch-card__desc">Play random archive trivia solo or host a live Play with Friends match.</span>
          </button>
          <button type="button" class="launch-card" data-nav="five-clues">
            <span class="launch-card__icon">🔍</span>
            <span class="launch-card__title">5 Clues, 1 Topic</span>
            <span class="launch-card__desc">Guess the mystery episode in 5 escalating clues—including an audio teaser!</span>
          </button>
          <button type="button" class="launch-card" data-nav="two-truths">
            <span class="launch-card__icon">🎭</span>
            <span class="launch-card__title">Two Truths &amp; a Lie</span>
            <span class="launch-card__desc">See how well you can tell fact from fiction. Earn points for each lie detected.</span>
          </button>
          <button type="button" class="launch-card" data-nav="tips">
            <span class="launch-card__icon">💡</span>
            <span class="launch-card__title">News You Can Use</span>
            <span class="launch-card__desc">Find helpful tips from every episode in the archives.</span>
          </button>
          <button type="button" class="launch-card" data-nav="suggest">
            <span class="launch-card__icon">📬</span>
            <span class="launch-card__title">Suggest a Topic</span>
            <span class="launch-card__desc">Share your curiosity and you might hear about it in a future episode.</span>
          </button>
        </div>
      </section>
    </div>
  `;

  container.querySelector('#btn-share-latest')?.addEventListener('click', () => {
    handleShareCard({
      kind: 'episode',
      episodeGuid: latestEp.guid,
      badge: '🎙️ LATEST EPISODE',
      title: latestEp.title,
      body: latestEp.shortFact,
      footer: 'Listen now on Fun Facts Daily Official Hub',
      shareText: `🎙️ Check out the latest episode of Fun Facts Daily: "${latestEp.title}"!\n\n${latestEp.shortFact}`
    });
  });

  renderRandomFactCard();
}

// ============================================================================
// DIRECT EPISODE SPOTLIGHT VIEW (#ep=<GUID> from Shared Cards & QR Codes)
// ============================================================================
function renderEpisodeSpotlightView(container, ep) {
  if (!ep) {
    renderHomeView(container);
    return;
  }

  const related = (ep.relatedGuids || [])
    .map((g) => epByGuid.get(g))
    .filter((r) => r && r.guid !== ep.guid)
    .slice(0, 2);
  while (related.length < 2) {
    const fallback = pickRandomEpisode(ep.guid);
    if (fallback && !related.some((r) => r.guid === fallback.guid)) related.push(fallback);
    else break;
  }

  container.innerHTML = `
    <div class="home-stack">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <button type="button" class="btn btn--ghost btn--sm" data-nav="home">← Back to Home</button>
        <button type="button" class="btn btn--ghost btn--sm" data-nav="archive">🔎 Browse All ${episodes.length} Episodes</button>
      </div>

      <section class="latest-hero" aria-label="Shared Episode">
        <div class="latest-hero__art-wrap">
          <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(ep.title)}" class="latest-hero__art" />
          <span class="latest-hero__live-pill">🎯 Shared Episode</span>
        </div>
        <div class="latest-hero__content">
          <div class="latest-hero__meta">
            <span class="cat-badge" style="background:var(--sun);">${escapeHtml(ep.primaryCategory || 'Episode')}</span>
            ${ep.pubDate ? `<span>📅 ${formatPubDate(ep.pubDate)}</span>` : ''}
            <span>⏱ ${formatDuration(ep.durationSec)}</span>
            <div style="margin-left:auto;display:flex;align-items:center;gap:6px;">
              ${renderLikeBtnHtml(ep.guid, 'episode')}
              <button type="button" class="btn btn--share" id="btn-share-spotlight">📣 Share</button>
            </div>
          </div>
          <h1 class="latest-hero__title">${escapeHtml(ep.title)}</h1>
          <p class="latest-hero__teaser">${escapeHtml(ep.factoid || ep.shortFact || '')}</p>
          ${renderInlinePlayerHtml(ep, { label: 'Listen to this episode' })}
        </div>
      </section>

      <section class="card">
        <h3 class="rabbit-hole__heading" style="margin-top:0;">🐇 Go further down the rabbit hole</h3>
        <div class="rabbit-hole__grid">
          ${related
            .map(
              (rel) => `
            <button type="button" class="related-ep-card" data-spotlight-guid="${escapeHtml(rel.guid)}">
              <img src="${escapeHtml(rel.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(rel.title)}" class="related-ep-card__art" loading="lazy" />
              <div class="related-ep-card__info">
                <div class="related-ep-card__cat">${escapeHtml(rel.primaryCategory)} • ${formatDuration(rel.durationSec)}</div>
                <div class="related-ep-card__title">${escapeHtml(rel.title)}</div>
              </div>
            </button>
          `
            )
            .join('')}
          <button type="button" class="new-fact-tile" data-nav="trivia">
            <span class="new-fact-tile__icon">⚡</span>
            <span>Play Trivia Challenge</span>
            <span style="font-family:var(--font-body);font-size:0.76rem;font-weight:600;color:var(--ink-soft);">Test your knowledge!</span>
          </button>
        </div>
      </section>
    </div>
  `;

  container.querySelector('#btn-share-spotlight')?.addEventListener('click', () => {
    handleShareCard({
      kind: 'episode',
      episodeGuid: ep.guid,
      badge: `🎧 ${String(ep.primaryCategory || 'EPISODE').toUpperCase()}`,
      title: ep.title,
      body: ep.factoid || ep.shortFact || '',
      footer: 'Listen on Fun Facts Daily Official Hub',
      shareText: `🎧 Check out "${ep.title}" on Fun Facts Daily!\n\n${ep.shortFact || ep.factoid || ''}`
    });
  });

  container.querySelectorAll('[data-spotlight-guid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = btn.getAttribute('data-spotlight-guid');
      navigate('episode', { episodeGuid: g });
    });
  });
}

const VALID_VIEWS = new Set(['home', 'archive', 'globe', 'playlists', 'trivia', 'five-clues', 'two-truths', 'tips', 'suggest', 'episode']);

function routeFromHash() {
  const raw = String(window.location.hash || '').replace(/^#\/?/, '').trim();
  if (/^ep=/i.test(raw)) {
    const guid = decodeURIComponent(raw.slice(3)).trim();
    if (guid) return { view: 'episode', episodeGuid: guid };
  }
  if (/^pl=/i.test(raw)) {
    const playlistId = decodeURIComponent(raw.slice(3)).trim();
    if (playlistId) return { view: 'playlists', playlistId };
  }
  if (/^kw=/i.test(raw)) {
    const keyword = decodeURIComponent(raw.slice(3)).trim();
    if (keyword) return { view: 'playlists', keyword };
  }
  if (/^mix=/i.test(raw)) {
    const [idsPart, ...rest] = raw.slice(4).split('&t=');
    const prefixes = decodeURIComponent(idsPart || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const title = rest.length ? decodeURIComponent(rest.join('&t=')).trim() : '';
    if (prefixes.length) return { view: 'playlists', mix: { prefixes, title } };
  }
  if (/^tip=/i.test(raw)) {
    const tipId = decodeURIComponent(raw.slice(4)).trim();
    if (tipId) return { view: 'tips', tipId };
  }
  if (/^two-truths=/i.test(raw)) {
    const twoTruthsSetId = decodeURIComponent(raw.slice(11)).trim();
    if (twoTruthsSetId) return { view: 'two-truths', twoTruthsSetId };
  }
  const lower = raw.toLowerCase();
  return { view: VALID_VIEWS.has(lower) && lower !== 'episode' ? lower : 'home' };
}

// ============================================================================
// SPA Router (with Hash Deep Links: #ep=, #pl=, #kw=, #mix=, #tip=, #two-truths=)
// ============================================================================
function navigate(viewName, opts = {}) {
  const safeView = VALID_VIEWS.has(viewName) ? viewName : 'home';
  if (currentCleanup) {
    try { currentCleanup(); } catch { /* ignore */ }
    currentCleanup = null;
  }
  currentView = safeView;
  currentSpotlightGuid = safeView === 'episode' ? String(opts.episodeGuid || '') : '';

  // Keep URL hash synced unless triggered by hashchange itself
  if (!opts.fromHash && !opts.roomCode) {
    let targetHash = '';
    if (safeView === 'episode' && opts.episodeGuid) {
      targetHash = `#ep=${encodeURIComponent(opts.episodeGuid)}`;
    } else if (safeView === 'playlists' && opts.playlistId) {
      targetHash = `#pl=${encodeURIComponent(opts.playlistId)}`;
    } else if (safeView === 'playlists' && opts.keyword) {
      targetHash = `#kw=${encodeURIComponent(opts.keyword)}`;
    } else if (safeView === 'playlists' && opts.mix?.prefixes?.length) {
      const tPart = opts.mix.title ? `&t=${encodeURIComponent(opts.mix.title)}` : '';
      targetHash = `#mix=${opts.mix.prefixes.join(',')}${tPart}`;
    } else if (safeView === 'tips' && opts.tipId) {
      targetHash = `#tip=${encodeURIComponent(opts.tipId)}`;
    } else if (safeView === 'two-truths' && opts.twoTruthsSetId) {
      targetHash = `#two-truths=${encodeURIComponent(opts.twoTruthsSetId)}`;
    } else if (safeView !== 'home') {
      targetHash = `#${safeView}`;
    }
    if (window.location.hash !== targetHash) {
      try {
        history.pushState(null, '', targetHash || `${window.location.pathname}${window.location.search}`);
      } catch {
        window.location.hash = targetHash;
      }
    }
  }

  // Update active states across desktop nav, mobile drawer, and bottom bar
  const navHighlight = safeView === 'episode' ? 'archive' : safeView;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const isMatch = el.getAttribute('data-nav') === navHighlight;
    if (el.classList.contains('nav-pill') || el.classList.contains('mbb-btn')) {
      el.classList.toggle('is-active', isMatch);
    }
  });

  const drawer = document.getElementById('mobile-nav-drawer');
  const menuBtn = document.getElementById('btn-mobile-menu');
  if (drawer) drawer.hidden = true;
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');

  window.scrollTo({ top: 0, behavior: 'instant' });

  if (safeView === 'episode') {
    const targetEp = epByGuid.get(opts.episodeGuid) || episodes[0];
    renderEpisodeSpotlightView(appView, targetEp);
  } else if (safeView === 'home') {
    renderHomeView(appView);
  } else if (safeView === 'archive') {
    mountArchiveView(appView, { episodes, onShareCard: handleShareCard });
  } else if (safeView === 'globe') {
    currentCleanup = mountGlobeView(appView, {
      episodes,
      worldLand,
      spaceStops: playlistsData?.spaceStops || [],
      onShareCard: handleShareCard
    });
  } else if (safeView === 'playlists') {
    mountPlaylistsView(appView, {
      episodes,
      playlistsData,
      initialPlaylistId: opts.playlistId || '',
      initialKeyword: opts.keyword || '',
      initialMix: opts.mix || null,
      onShareCard: handleShareCard,
      onToast: showToast,
      onConfetti: fireConfetti
    });
  } else if (safeView === 'trivia') {
    currentCleanup = mountTriviaView(appView, {
      episodes,
      initialRoomCode: opts.roomCode || '',
      onShareCard: handleShareCard,
      onToast: showToast,
      onConfetti: fireConfetti
    });
  } else if (safeView === 'five-clues') {
    currentCleanup = mountFiveCluesView(appView, {
      puzzles: fiveCluesPuzzles,
      episodes,
      onShareCard: handleShareCard,
      onToast: showToast,
      onConfetti: fireConfetti
    });
  } else if (safeView === 'two-truths') {
    mountTwoTruthsView(appView, {
      twoTruthsSets,
      episodes,
      initialSetId: opts.twoTruthsSetId || '',
      onShareCard: handleShareCard,
      onConfetti: fireConfetti
    });
  } else if (safeView === 'tips') {
    mountTipsView(appView, {
      tips,
      episodes,
      initialTipId: opts.tipId || '',
      onShareCard: handleShareCard
    });
  } else if (safeView === 'suggest') {
    mountSuggestView(appView, {
      onToast: showToast,
      onConfetti: fireConfetti
    });
  }
}

window.addEventListener('hashchange', () => {
  if (!episodes.length) return;
  const r = routeFromHash();
  navigate(r.view, { ...r, fromHash: true });
});

window.addEventListener('popstate', () => {
  if (!episodes.length) return;
  const r = routeFromHash();
  navigate(r.view, { ...r, fromHash: true });
});

// Global navigation click delegation
document.addEventListener('click', (e) => {
  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    navigate(navBtn.getAttribute('data-nav'));
  }
});

document.getElementById('btn-open-scorecard')?.addEventListener('click', openScorecardModal);
document.getElementById('mobile-btn-scorecard')?.addEventListener('click', () => {
  const drawer = document.getElementById('mobile-nav-drawer');
  if (drawer) drawer.hidden = true;
  openScorecardModal();
});
document.getElementById('btn-open-install')?.addEventListener('click', openInstallModal);

// Footer "All Podcast Apps" dropdown toggle
const appsToggleBtn = document.getElementById('btn-podcast-apps-toggle');
const appsPopover = document.getElementById('podcast-apps-popover');
appsToggleBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!appsPopover) return;
  const opening = appsPopover.hidden;
  appsPopover.hidden = !opening;
  appsToggleBtn.setAttribute('aria-expanded', String(opening));
});
document.addEventListener('click', (e) => {
  if (appsPopover && !appsPopover.hidden && !e.target.closest('#podcast-apps-menu')) {
    appsPopover.hidden = true;
    appsToggleBtn?.setAttribute('aria-expanded', 'false');
  }
});

document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
  const drawer = document.getElementById('mobile-nav-drawer');
  const btn = document.getElementById('btn-mobile-menu');
  if (!drawer || !btn) return;
  const opening = drawer.hidden;
  drawer.hidden = !opening;
  btn.setAttribute('aria-expanded', String(opening));
});

function normalizeEpTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/^(?:100th episode!\s*)?(?:family fun friday\s*\|\s*)?/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parsePubTime(pubDate) {
  if (!pubDate) return 0;
  const t = Date.parse(String(pubDate).trim());
  return Number.isFinite(t) ? t : 0;
}

function sortCatalogsNewestFirst() {
  episodes.sort((a, b) => {
    const diff = parsePubTime(b.pubDate) - parsePubTime(a.pubDate);
    if (diff !== 0) return diff;
    return (a.index ?? 999999) - (b.index ?? 999999);
  });
  episodes.forEach((ep, idx) => {
    ep.index = idx;
    ep._pubTs = parsePubTime(ep.pubDate);
  });

  if (tips.length) {
    tips.sort((a, b) => {
      const ta = epByGuid.get(a.guid)?._pubTs || parsePubTime(a.pubDate);
      const tb = epByGuid.get(b.guid)?._pubTs || parsePubTime(b.pubDate);
      return tb - ta;
    });
  }

  if (fiveCluesPuzzles.length) {
    fiveCluesPuzzles.sort((a, b) => {
      const ta = parsePubTime(a.pubDate) || epByGuid.get(a.guid)?._pubTs || 0;
      const tb = parsePubTime(b.pubDate) || epByGuid.get(b.guid)?._pubTs || 0;
      return tb - ta;
    });
  }
}

function makeCluePattern(topic) {
  return String(topic || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) =>
      w
        .split('')
        .map((ch, idx) => (!/[a-z]/i.test(ch) ? ch : idx === 0 || (w.length >= 5 && idx === Math.floor(w.length / 2)) ? ch.toUpperCase() : '_'))
        .join(' ')
    )
    .join('    ');
}

function applyAdFreeAudioToAllCatalogs() {
  if (!patreonAdFreeByTitle) return;
  const swap = (item, titleKey = 'title') => {
    if (!item) return;
    const match = patreonAdFreeByTitle[normalizeEpTitle(item[titleKey])];
    if (match) item.audioUrl = match;
  };
  episodes.forEach((ep) => swap(ep, 'title'));
  fiveCluesPuzzles.forEach((p) => swap(p, 'title'));
  tips.forEach((t) => swap(t, 'episodeTitle'));
  twoTruthsSets.forEach((set) => (set.cards || []).forEach((c) => swap(c, 'episodeTitle')));
  if (liveLatestEpisode) swap(liveLatestEpisode, 'title');
}

async function initPatreonEdition() {
  const previewParam = new URLSearchParams(window.location.search).get('preview_patreon') === '1';
  let status = { patreonMode: false, authenticated: false, memberName: null };
  try {
    const res = await fetch('/api/patreon/status');
    if (res.ok) status = await res.json();
  } catch {
    // ignore
  }

  if (previewParam && !status.patreonMode) {
    status = { patreonMode: true, authenticated: true, memberName: 'Patreon Preview' };
  }

  if (!status.patreonMode || !status.authenticated) return;

  isPatreonEdition = true;
  document.body.classList.add('is-patreon-edition');

  // Replace top Patreon support banner with classy Ad-Free Member strip
  const topBar = document.querySelector('.patreon-top-bar');
  if (topBar) {
    topBar.classList.add('patreon-top-bar--member');
    topBar.innerHTML = `
      <div class="patreon-member-strip">
        <span class="patreon-top-badge" style="background:var(--teal);">✨ AD-FREE MEMBER</span>
        <span>Welcome, <strong>${escapeHtml(status.memberName || 'Supporter')}</strong> — streaming 100% ad-free!</span>
        ${previewParam ? `<a href="./" class="patreon-signout-link">Exit Preview</a>` : `<a href="/api/patreon/logout" class="patreon-signout-link">Sign Out</a>`}
      </div>
    `;
  }

  // Fetch server-verified ad-free audio map and swap all episode streams seamlessly
  try {
    const mapRes = await fetch('/api/patreon/adfree-map');
    if (mapRes.ok) {
      const mapData = await mapRes.json();
      if (mapData?.byTitle) {
        patreonAdFreeByTitle = mapData.byTitle;
        applyAdFreeAudioToAllCatalogs();
      }
    }
  } catch {
    // ignore in local preview without Patreon feed
  }
}

async function mergeApprovedDrafts() {
  let rows = [];
  const rawUrl = String(CLOUD_CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1\/?$/, '');
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
  if (rawUrl && key && !rawUrl.includes('YOUR-PROJECT')) {
    try {
      const res = await fetch(`${rawUrl}/rest/v1/episode_drafts?status=eq.approved&select=*&order=approved_at.desc`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) rows = data;
      }
    } catch {
      // fallback below
    }
  }

  if (!rows.length) {
    try {
      const res = await fetch('/api/approved-drafts');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.drafts)) rows = data.drafts;
      }
    } catch {
      // ignore
    }
  }

  if (!rows.length) return;

  for (const row of rows) {
    const p = row.draft_payload || {};
    const cats = Array.isArray(p.categories) && p.categories.length ? p.categories : [p.primaryCategory || 'Science'];
    const primaryCat = p.primaryCategory || cats[0];
    const topic = p.fiveClues?.topic || String(row.title || '').replace(/^Fun Facts About (the |Your )?/i, '').trim() || row.title;
    const kw = Array.isArray(p.keywords) && p.keywords.length ? p.keywords : topic.toLowerCase().split(/\s+/).filter((w) => w.length > 2);

    const newEp = {
      index: -2,
      guid: row.guid,
      title: row.title,
      topic,
      pubDate: row.pub_date || '',
      durationSec: Number(row.duration_sec) || 840,
      artworkUrl: row.artwork_url || SHOW_CONFIG.defaultArtwork,
      audioUrl: row.audio_url || '',
      appleUrl: row.apple_url || SHOW_CONFIG.appleShowUrl,
      primaryCategory: primaryCat,
      categories: cats,
      cueSeconds: Number(p.trivia?.cueSeconds) || 180,
      factoid: p.factoid || row.raw_description || '',
      shortFact: p.shortFact || p.factoid || '',
      location: p.location || null,
      keywords: kw,
      relatedGuids: episodes.filter((e) => e.primaryCategory === primaryCat && e.guid !== row.guid).slice(0, 3).map((e) => e.guid),
      trivia: p.trivia && p.trivia.question ? p.trivia : undefined
    };

    const existingIdx = episodes.findIndex((e) => e.guid === row.guid);
    if (existingIdx >= 0) {
      episodes[existingIdx] = { ...episodes[existingIdx], ...newEp };
    } else {
      episodes.unshift(newEp);
    }
    epByGuid.set(newEp.guid, newEp);

    // Merge 5 Clues puzzle
    if (p.fiveClues && Array.isArray(p.fiveClues.clues) && p.fiveClues.clues.filter(Boolean).length === 5) {
      const puz = {
        id: 10000 + fiveCluesPuzzles.length,
        guid: row.guid,
        topic: p.fiveClues.topic || topic,
        aliases: p.fiveClues.aliases || [topic],
        title: row.title,
        pubDate: row.pub_date || '',
        durationSec: newEp.durationSec,
        category: primaryCat,
        artworkUrl: newEp.artworkUrl,
        audioUrl: newEp.audioUrl,
        appleUrl: newEp.appleUrl,
        cueSeconds: newEp.cueSeconds,
        featured: true,
        pattern: makeCluePattern(p.fiveClues.topic || topic),
        clues: p.fiveClues.clues,
        funTakeaway: p.fiveClues.funTakeaway || newEp.shortFact
      };
      const pIdx = fiveCluesPuzzles.findIndex((x) => x.guid === row.guid);
      if (pIdx >= 0) fiveCluesPuzzles[pIdx] = puz;
      else fiveCluesPuzzles.unshift(puz);
    }

    // Merge Two Truths & a Lie set
    if (p.twoTruths && Array.isArray(p.twoTruths.cards) && p.twoTruths.cards.length === 3 && p.twoTruths.cards.every((c) => c.statement)) {
      const setObj = {
        id: `draft-tt-${row.guid}`,
        title: p.twoTruths.title || topic,
        cards: p.twoTruths.cards.map((c, idx) => ({
          id: `draft-tt-${row.guid}-${idx + 1}`,
          guid: row.guid,
          episodeTitle: row.title,
          artworkUrl: newEp.artworkUrl,
          audioUrl: newEp.audioUrl,
          appleUrl: newEp.appleUrl,
          durationSec: newEp.durationSec,
          cueSeconds: newEp.cueSeconds,
          category: primaryCat,
          statement: c.statement,
          isLie: Boolean(c.isLie),
          revealNote: c.revealNote || ''
        }))
      };
      const ttIdx = twoTruthsSets.findIndex((x) => x.id === setObj.id);
      if (ttIdx >= 0) twoTruthsSets[ttIdx] = setObj;
      else twoTruthsSets.unshift(setObj);
    }

    // Merge News You Can Use tip (update in place if same id OR same episode guid)
    if (p.tip && p.tip.tip) {
      const tipObj = {
        id: `draft-tip-${row.guid}`,
        guid: row.guid,
        episodeTitle: row.title,
        topic,
        category: primaryCat,
        artworkUrl: newEp.artworkUrl,
        audioUrl: newEp.audioUrl,
        appleUrl: newEp.appleUrl,
        durationSec: newEp.durationSec,
        cueSeconds: newEp.cueSeconds,
        pubDate: row.pub_date || '',
        tip: p.tip.tip,
        keywords: Array.isArray(p.tip.keywords) ? p.tip.keywords : kw
      };
      const tIdx = tips.findIndex((x) => x.id === tipObj.id || x.guid === row.guid);
      if (tIdx >= 0) tips[tIdx] = { ...tips[tIdx], ...tipObj, id: tips[tIdx].id };
      else tips.unshift(tipObj);
    }
  }

  // Always sort episodes, tips, and puzzles strictly newest pubDate first
  sortCatalogsNewestFirst();

  // Refresh category counts & newest-first queues in playlistsData
  if (playlistsData?.categories) {
    for (const c of playlistsData.categories) {
      const matching = episodes.filter((ep) => (ep.categories || [ep.primaryCategory]).includes(c.title));
      c.totalMatching = matching.length;
      c.episodeGuids = matching.slice(0, 15).map((e) => e.guid);
    }
  }

  if (patreonAdFreeByTitle) {
    applyAdFreeAudioToAllCatalogs();
  }
}

// Silently fetch the newest episode metadata from Megaphone RSS (NO AI question generation!)
async function refreshLiveLatestEpisode({ rerender = true } = {}) {
  try {
    const res = await fetch('/api/latest-rss');
    if (!res.ok) return;
    const live = await res.json();
    if (!live || !live.guid || !live.audioUrl) return;

    const prevLatestGuid = (liveLatestEpisode || episodes[0])?.guid || '';

    // Match by GUID OR normalized title (prevents duplicate cards when Patreon RSS uses different GUIDs)
    const existing =
      epByGuid.get(live.guid) ||
      episodes.find((e) => normalizeEpTitle(e.title) === normalizeEpTitle(live.title));

    if (existing) {
      if (live.pubDate && !existing.pubDate) existing.pubDate = live.pubDate;
      if (live.isAdFree && live.audioUrl) existing.audioUrl = live.audioUrl;
      liveLatestEpisode = { ...existing, _isLiveFeed: true };
      sortCatalogsNewestFirst();
    } else {
      const cleanDesc = live.description || 'Listen to the newest episode of Fun Facts Daily with Kyle Wood!';
      const liveKeywords = `${live.title || ''} ${cleanDesc}`
        .toLowerCase()
        .match(/[a-z]{3,}/g) || [];
      const freshEp = {
        index: -1,
        guid: live.guid,
        title: live.title || 'Latest Fun Facts Daily Episode',
        topic: String(live.title || '').replace(/^Fun Facts About (the |Your )?/i, '').trim() || live.title,
        pubDate: live.pubDate || '',
        durationSec: Number(live.durationSec) || 840,
        artworkUrl: live.artworkUrl || SHOW_CONFIG.defaultArtwork,
        audioUrl: live.audioUrl,
        appleUrl: live.appleUrl || SHOW_CONFIG.appleShowUrl,
        primaryCategory: 'Latest',
        categories: ['Latest'],
        keywords: Array.from(new Set(liveKeywords)).slice(0, 20),
        relatedGuids: [],
        factoid: cleanDesc,
        shortFact: cleanDesc,
        _isLiveFeed: true
      };
      if (patreonAdFreeByTitle) {
        const match = patreonAdFreeByTitle[normalizeEpTitle(freshEp.title)];
        if (match) freshEp.audioUrl = match;
      }
      liveLatestEpisode = freshEp;
      episodes.unshift(freshEp);
      epByGuid.set(freshEp.guid, freshEp);
      sortCatalogsNewestFirst();
    }

    if (rerender && hasRenderedInitialView) {
      const nextLatestGuid = liveLatestEpisode?.guid || '';
      if (currentView === 'home' && nextLatestGuid && nextLatestGuid !== prevLatestGuid) {
        renderHomeView(appView);
      } else if (currentView === 'archive') {
        mountArchiveView(appView, { episodes, onShareCard: handleShareCard });
      } else if (currentView === 'episode' && currentSpotlightGuid === liveLatestEpisode?.guid) {
        renderEpisodeSpotlightView(appView, liveLatestEpisode);
      }
    }
  } catch {
    // Graceful fallback to static catalog when offline
  }
}

// Global fallback if any external podcast cover art fails to load
window.addEventListener('error', (e) => {
  const target = e.target;
  if (target && target.tagName === 'IMG' && !target.dataset.fallbackApplied) {
    target.dataset.fallbackApplied = '1';
    target.src = './icons/logo-512.png';
  }
}, true);

// ============================================================================
// Boot Application
// ============================================================================
async function boot() {
  updateHeaderStats(getState());

  try {
    const [epsRes, plRes, ttRes, fcRes, tipsRes, landRes] = await Promise.all([
      fetch('./data/episodes.json'),
      fetch('./data/playlists.json'),
      fetch('./data/two-truths.json'),
      fetch('./data/five-clues.json'),
      fetch('./data/news-you-can-use.json'),
      fetch('./data/world-land.json')
    ]);
    episodes = await epsRes.json();
    playlistsData = await plRes.json();
    twoTruthsSets = await ttRes.json();
    fiveCluesPuzzles = await fcRes.json();
    tips = await tipsRes.json();
    worldLand = await landRes.json();

    epByGuid = new Map(episodes.map((e) => [e.guid, e]));
    await Promise.all([mergeApprovedDrafts(), initPatreonEdition()]);
    sortCatalogsNewestFirst();
    // Race live RSS check against a quick 1.5s budget so Home displays the newest episode immediately on first paint!
    const liveRssPromise = refreshLiveLatestEpisode({ rerender: true });
    await Promise.race([liveRssPromise, new Promise((resolve) => setTimeout(resolve, 1500))]);

    bindGlobalInlinePlayerEvents((guid) => epByGuid.get(guid));
    bindGlobalLikeEvents(showToast);
    initLikesEngine();

    // Register Service Worker for PWA installability
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // Check for deep-linked Play with Friends room code (?room=CODE), query params (?ep=, ?pl=, ?kw=, ?tip=), or hash routes (#ep=, #pl=, #kw=, #mix=, #tip=, #two-truths=)
    const params = new URLSearchParams(window.location.search);
    const roomCode = params.get('room');
    const epParam = params.get('ep');
    const plParam = params.get('pl');
    const kwParam = params.get('kw');
    const tipParam = params.get('tip');
    if (roomCode) {
      navigate('trivia', { roomCode });
    } else if (epParam) {
      navigate('episode', { episodeGuid: epParam });
    } else if (plParam) {
      navigate('playlists', { playlistId: plParam });
    } else if (kwParam) {
      navigate('playlists', { keyword: kwParam });
    } else if (tipParam) {
      navigate('tips', { tipId: tipParam });
    } else {
      const r = routeFromHash();
      navigate(r.view, { ...r, fromHash: true });
    }
    hasRenderedInitialView = true;
  } catch (err) {
    appView.innerHTML = `
      <div class="card" style="text-align:center;padding:40px;">
        <h2>Oops! Couldn’t load the episode catalog.</h2>
        <p style="color:var(--ink-soft);">${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn--primary" onclick="location.reload()">Try Again</button>
      </div>
    `;
  }
}

boot();
