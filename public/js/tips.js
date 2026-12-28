import { SHOW_CONFIG, escapeHtml } from './config.js';
import { renderInlinePlayerHtml } from './player.js';
import { pickWeightedItem, renderLikeBtnHtml } from './likes.js';
import { recordTipFlipped } from './storage.js';

const TIPS_PAGE_SIZE = 24;

export function mountTipsView(container, { tips, episodes, initialTipId = '', onShareCard }) {
  const epByGuid = new Map(episodes.map((e) => [e.guid, e]));

  let featuredTip =
    (initialTipId && tips.find((t) => t.id === initialTipId)) ||
    pickWeightedItem(tips, (t) => t.guid) ||
    tips[0];
  let searchQuery = '';
  let visibleCount = TIPS_PAGE_SIZE;
  const flippedIds = new Set();

  function pickRandomFeatured() {
    featuredTip = pickWeightedItem(tips, (t) => t.guid, featuredTip?.guid) || tips[0];
    renderFeatured();
  }

  function getFilteredTips() {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tips;
    return tips.filter((t) => {
      const hay = `${t.topic} ${t.episodeTitle} ${t.tip} ${t.category} ${(t.keywords || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function renderFeatured() {
    const host = container.querySelector('#tips-featured-host');
    if (!host || !featuredTip) return;
    const ep = epByGuid.get(featuredTip.guid) || featuredTip;
    host.innerHTML = `
      <div class="latest-hero" style="background:linear-gradient(135deg,#fffdf6 0%,#e7fbf8 100%);border-color:rgba(0,168,150,0.35);">
        <div class="latest-hero__art-wrap">
          <img src="${escapeHtml(featuredTip.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(featuredTip.episodeTitle)}" class="latest-hero__art" />
          <span class="latest-hero__live-pill" style="background:var(--teal);color:#fff;">💡 Random Tip</span>
        </div>
        <div class="latest-hero__content">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
            <span class="cat-badge" style="background:var(--teal-soft);color:#006d60;">${escapeHtml(featuredTip.category)} • ${escapeHtml(featuredTip.topic)}</span>
            <div style="display:flex;align-items:center;gap:8px;">
              ${renderLikeBtnHtml(featuredTip.guid, 'tip')}
              <button type="button" class="btn btn--share" id="btn-share-featured-tip">📣 Share Tip</button>
            </div>
          </div>
          <h2 style="font-size:clamp(1.18rem, 2vw, 1.45rem);line-height:1.38;">${escapeHtml(featuredTip.tip)}</h2>
          ${renderInlinePlayerHtml(ep, { compact: true, label: `From: ${featuredTip.episodeTitle}` })}
          <div>
            <button type="button" class="btn btn--primary btn--sm" id="btn-new-random-tip">🎲 Show Another Random Tip</button>
          </div>
        </div>
      </div>
    `;

    host.querySelector('#btn-new-random-tip')?.addEventListener('click', pickRandomFeatured);
    host.querySelector('#btn-share-featured-tip')?.addEventListener('click', () => {
      onShareCard({
        kind: 'tip',
        tipId: featuredTip.id,
        badge: `💡 NEWS YOU CAN USE • ${featuredTip.topic.toUpperCase()}`,
        title: `Everyday Tip from ${featuredTip.topic}`,
        body: featuredTip.tip,
        footer: `Listen: ${featuredTip.episodeTitle}`,
        shareText: `💡 Fun Facts Daily — News You Can Use!\n\n${featuredTip.tip}\n\n🎧 From: ${featuredTip.episodeTitle}`
      });
    });
  }

  function renderGallery() {
    const grid = container.querySelector('#tips-gallery-grid');
    const countEl = container.querySelector('#tips-count-badge');
    const paginationHost = container.querySelector('#tips-pagination-host');
    if (!grid) return;

    const filtered = getFilteredTips();
    if (countEl) countEl.textContent = `${filtered.length} episode tips`;

    if (!filtered.length) {
      grid.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--ink-muted);">No tips matched "${escapeHtml(searchQuery)}". Try keywords like <em>sleep</em>, <em>kitchen</em>, <em>coffee</em>, <em>dogs</em>, or <em>travel</em>!</div>`;
      if (paginationHost) paginationHost.innerHTML = '';
      return;
    }

    const visibleTips = filtered.slice(0, visibleCount);
    grid.innerHTML = visibleTips.map((tip) => {
      const ep = epByGuid.get(tip.guid) || tip;
      const isFlipped = flippedIds.has(tip.id);
      return `
        <div class="flip-scene">
          <div class="flip-card tip-flip-card ${isFlipped ? 'is-flipped' : ''}" data-tip-card="${escapeHtml(tip.id)}">
            <!-- FRONT: Cover Art -->
            <div class="flip-face flip-face--front tip-cover-front" data-flip-tip="${escapeHtml(tip.id)}" role="button" tabindex="0">
              <img src="${escapeHtml(tip.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(tip.episodeTitle)}" class="tip-cover-img" loading="lazy" />
              <div class="tip-cover-overlay">
                <span class="tip-cover-hint">✨ Tap cover to flip for tip</span>
                <div class="tip-cover-title">${escapeHtml(tip.topic)}</div>
              </div>
            </div>

            <!-- BACK: Tip Summary + Player -->
            <div class="flip-face flip-face--back tip-back-face">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;">
                  <span class="cat-badge" style="background:var(--sun-soft);">💡 ${escapeHtml(tip.topic)}</span>
                  <button type="button" class="queue-icon-btn" data-unflip-tip="${escapeHtml(tip.id)}" title="Flip back to cover art">↺</button>
                </div>
                <p class="tip-back-text">${escapeHtml(tip.tip)}</p>
              </div>
              <div>
                ${renderInlinePlayerHtml(ep, { compact: true })}
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;">
                  ${renderLikeBtnHtml(tip.guid, 'tip', { compact: true })}
                  <button type="button" class="btn btn--share" data-share-tip="${escapeHtml(tip.id)}">📣 Share</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-flip-tip]').forEach((front) => {
      const flip = () => {
        const id = front.getAttribute('data-flip-tip');
        flippedIds.add(id);
        recordTipFlipped(id);
        const card = grid.querySelector(`[data-tip-card="${CSS.escape(id)}"]`);
        card?.classList.add('is-flipped');
      };
      front.addEventListener('click', flip);
      front.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
      });
    });

    grid.querySelectorAll('[data-unflip-tip]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-unflip-tip');
        flippedIds.delete(id);
        const card = grid.querySelector(`[data-tip-card="${CSS.escape(id)}"]`);
        card?.classList.remove('is-flipped');
      });
    });

    grid.querySelectorAll('[data-share-tip]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-share-tip');
        const tip = tips.find((t) => t.id === id);
        if (!tip) return;
        onShareCard({
          kind: 'tip',
          tipId: tip.id,
          badge: `💡 NEWS YOU CAN USE • ${tip.topic.toUpperCase()}`,
          title: tip.episodeTitle,
          body: tip.tip,
          footer: 'Fun Facts Daily — Practical Episode Tips',
          shareText: `💡 Fun Facts Daily — News You Can Use!\n\n${tip.tip}\n\n🎧 ${tip.episodeTitle}`
        });
      });
    });

    if (paginationHost) {
      const remaining = filtered.length - visibleTips.length;
      if (remaining > 0) {
        const nextBatch = Math.min(TIPS_PAGE_SIZE, remaining);
        paginationHost.innerHTML = `
          <div style="text-align:center;margin-top:24px;display:flex;flex-direction:column;align-items:center;gap:10px;">
            <div style="font-size:0.86rem;color:var(--ink-muted);font-weight:600;">
              Showing ${visibleTips.length} of ${filtered.length} episode tips
            </div>
            <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;">
              <button type="button" class="btn btn--primary" id="btn-tips-load-more">
                ➕ Load More Tips (+${nextBatch})
              </button>
              <button type="button" class="btn btn--ghost" id="btn-tips-show-all">
                Show All ${filtered.length}
              </button>
            </div>
          </div>
        `;
        paginationHost.querySelector('#btn-tips-load-more')?.addEventListener('click', () => {
          visibleCount += TIPS_PAGE_SIZE;
          renderGallery();
        });
        paginationHost.querySelector('#btn-tips-show-all')?.addEventListener('click', () => {
          visibleCount = filtered.length;
          renderGallery();
        });
      } else {
        paginationHost.innerHTML = `
          <div style="text-align:center;margin-top:20px;font-size:0.84rem;color:var(--ink-muted);font-weight:600;">
            Showing all ${filtered.length} episode tips ✨
          </div>
        `;
      }
    }
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">💡 Practical Takeaways</div>
        <h1 class="page-title">News You Can Use</h1>
        <p class="page-desc">Find helpful tips from every episode in the archives.</p>
      </div>
      <div class="cat-badge" id="tips-count-badge">${tips.length} episode tips</div>
    </div>

    <div id="tips-featured-host" style="margin-bottom:28px;"></div>

    <div class="card" style="padding:16px 18px;margin-bottom:10px;">
      <div class="input-row">
        <input type="search" class="text-input" id="tips-search-input" placeholder="Search tips by keyword (e.g. sleep, kitchen, coffee, dogs, travel, storage)..." />
        <button type="button" class="btn btn--ghost" id="tips-search-clear">Clear</button>
      </div>
    </div>

    <div class="tips-gallery" id="tips-gallery-grid"></div>
    <div id="tips-pagination-host"></div>
  `;

  container.querySelector('#tips-search-input')?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    visibleCount = TIPS_PAGE_SIZE;
    renderGallery();
  });

  container.querySelector('#tips-search-clear')?.addEventListener('click', () => {
    searchQuery = '';
    visibleCount = TIPS_PAGE_SIZE;
    const inp = container.querySelector('#tips-search-input');
    if (inp) inp.value = '';
    renderGallery();
  });

  renderFeatured();
  renderGallery();
}
