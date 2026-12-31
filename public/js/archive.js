import { CATEGORIES, SHOW_CONFIG, escapeHtml, formatDuration, formatPubDate } from './config.js';
import { renderInlinePlayerHtml } from './player.js';
import { getLikeCount, renderLikeBtnHtml } from './likes.js';

const PAGE_SIZE = 24;

function getPubTimestamp(ep) {
  if (!ep || !ep.pubDate) return 0;
  const t = Date.parse(String(ep.pubDate).trim());
  return Number.isFinite(t) ? t : 0;
}

export function mountArchiveView(container, { episodes, onShareCard }) {
  let query = '';
  let activeCategory = 'ALL';
  let sortBy = 'newest'; // newest | popular | shortest | az
  let visibleCount = PAGE_SIZE;

  function getFiltered() {
    const q = query.trim().toLowerCase();
    let list = episodes.filter((ep) => {
      if (activeCategory !== 'ALL') {
        const cats = ep.categories || [ep.primaryCategory];
        if (!cats.includes(activeCategory)) return false;
      }
      if (q) {
        const hay = `${ep.title || ''} ${ep.topic || ''} ${(ep.categories || []).join(' ')} ${(ep.keywords || []).join(' ')} ${ep.factoid || ''} ${ep.shortFact || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    if (sortBy === 'newest') {
      list = [...list].sort((a, b) => getPubTimestamp(b) - getPubTimestamp(a) || (a.index ?? 999999) - (b.index ?? 999999));
    } else if (sortBy === 'popular') {
      list = [...list].sort((a, b) => getLikeCount(b.guid) - getLikeCount(a.guid) || getPubTimestamp(b) - getPubTimestamp(a));
    } else if (sortBy === 'shortest') {
      list = [...list].sort((a, b) => (a.durationSec || 9999) - (b.durationSec || 9999));
    } else if (sortBy === 'az') {
      list = [...list].sort((a, b) => (a.topic || a.title || '').localeCompare(b.topic || b.title || ''));
    }

    return list;
  }

  function renderResults() {
    const list = getFiltered();
    const grid = container.querySelector('#archive-grid');
    const countEl = container.querySelector('#archive-count-pill');
    const loadMoreWrap = container.querySelector('#archive-load-more-wrap');
    if (!grid) return;

    if (countEl) {
      countEl.textContent = `${list.length} episode${list.length === 1 ? '' : 's'}`;
    }

    if (!list.length) {
      grid.innerHTML = `
        <div class="card" style="grid-column:1/-1;text-align:center;padding:36px 20px;">
          <div style="font-size:2rem;margin-bottom:8px;">🔎</div>
          <h3 style="margin-bottom:6px;">No episodes matched "${escapeHtml(query)}"</h3>
          <p style="margin:0 0 14px;color:var(--ink-soft);font-size:0.9rem;">Try a broader topic word like <em>sharks</em>, <em>chocolate</em>, <em>space</em>, <em>Egypt</em>, or switch back to All Topics.</p>
          <button type="button" class="btn btn--primary btn--sm" id="btn-archive-reset-empty">Reset Search</button>
        </div>
      `;
      if (loadMoreWrap) loadMoreWrap.innerHTML = '';
      grid.querySelector('#btn-archive-reset-empty')?.addEventListener('click', () => {
        query = '';
        activeCategory = 'ALL';
        visibleCount = PAGE_SIZE;
        const inp = container.querySelector('#archive-search-input');
        if (inp) inp.value = '';
        renderPills();
        renderResults();
      });
      return;
    }

    const slice = list.slice(0, visibleCount);
    grid.innerHTML = slice
      .map(
        (ep) => `
      <article class="archive-ep-card">
        <div class="archive-ep-card__head">
          <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(ep.title)}" class="archive-ep-card__art" loading="lazy" />
          <div class="archive-ep-card__meta">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="cat-badge" style="background:var(--sun-soft);">${escapeHtml(ep.primaryCategory || 'Episode')}</span>
              ${ep.pubDate ? `<span class="archive-ep-card__date">${formatPubDate(ep.pubDate)}</span>` : ''}
            </div>
            <h3 class="archive-ep-card__title">${escapeHtml(ep.title)}</h3>
            <div class="archive-ep-card__dur">⏱ ${formatDuration(ep.durationSec)}</div>
          </div>
        </div>
        <p class="archive-ep-card__summary">${escapeHtml(ep.shortFact || ep.factoid || '')}</p>
        <div class="archive-ep-card__player">
          ${renderInlinePlayerHtml(ep, { compact: true })}
        </div>
        <div class="archive-ep-card__footer">
          ${renderLikeBtnHtml(ep.guid, 'episode')}
          <button type="button" class="btn btn--share" data-archive-share="${escapeHtml(ep.guid)}">📣 Share</button>
        </div>
      </article>
    `
      )
      .join('');

    grid.querySelectorAll('[data-archive-share]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.getAttribute('data-archive-share');
        const ep = episodes.find((e) => e.guid === g);
        if (!ep) return;
        onShareCard({
          kind: 'episode',
          episodeGuid: ep.guid,
          badge: `🎧 ${String(ep.primaryCategory || 'EPISODE').toUpperCase()}`,
          title: ep.title,
          body: ep.shortFact || ep.factoid || '',
          footer: 'Listen to Fun Facts Daily Official Hub',
          shareText: `🎧 Check out "${ep.title}" on Fun Facts Daily!\n\n${ep.shortFact || ep.factoid || ''}`
        });
      });
    });

    if (loadMoreWrap) {
      const remaining = list.length - slice.length;
      if (remaining > 0) {
        loadMoreWrap.innerHTML = `
          <div style="display:flex;justify-content:center;gap:10px;margin-top:24px;flex-wrap:wrap;">
            <button type="button" class="btn btn--primary" id="btn-archive-load-more">
              ➕ Load More Episodes (${Math.min(PAGE_SIZE, remaining)} of ${remaining} remaining)
            </button>
            <button type="button" class="btn btn--ghost" id="btn-archive-show-all">
              Show All ${list.length}
            </button>
          </div>
        `;
        loadMoreWrap.querySelector('#btn-archive-load-more')?.addEventListener('click', () => {
          visibleCount += PAGE_SIZE;
          renderResults();
        });
        loadMoreWrap.querySelector('#btn-archive-show-all')?.addEventListener('click', () => {
          visibleCount = list.length;
          renderResults();
        });
      } else {
        loadMoreWrap.innerHTML =
          list.length > PAGE_SIZE
            ? `<p style="text-align:center;color:var(--ink-muted);font-size:0.84rem;margin-top:20px;">Showing all ${list.length} matching episodes.</p>`
            : '';
      }
    }
  }

  function renderPills() {
    const wrap = container.querySelector('#archive-cat-pills');
    if (!wrap) return;
    wrap.innerHTML = CATEGORIES.map((c) => `
      <button type="button" class="region-pill ${activeCategory === c.id ? 'is-active' : ''}" data-arch-cat="${escapeHtml(c.id)}">
        ${c.icon} ${escapeHtml(c.label)}
      </button>
    `).join('');

    wrap.querySelectorAll('[data-arch-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-arch-cat');
        visibleCount = PAGE_SIZE;
        renderPills();
        renderResults();
      });
    });
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">🔎 Full Episode Catalog</div>
        <h1 class="page-title">Explore the Archives</h1>
        <p class="page-desc">Search all ${episodes.length} Fun Facts Daily episodes by topic or keyword, listen right inside any card, and tap ❤️ to save favorites.</p>
      </div>
      <div class="cat-badge" style="background:var(--sun-soft);" id="archive-count-pill">${episodes.length} episodes</div>
    </div>

    <div class="card card--warm" style="padding:18px 20px;margin-bottom:18px;">
      <div class="archive-search-bar">
        <input
          type="search"
          class="text-input archive-search-input"
          id="archive-search-input"
          placeholder="Search any topic (e.g. sharks, chocolate, space, Egypt, clocks, sleep)..."
          autocomplete="off"
        />
        <select class="select-input archive-sort-select" id="archive-sort-select" aria-label="Sort episodes">
          <option value="newest">Newest First</option>
          <option value="popular">Most Liked ❤️</option>
          <option value="shortest">Shortest First</option>
          <option value="az">Topic A–Z</option>
        </select>
        <button type="button" class="btn btn--ghost" id="btn-archive-clear">Clear</button>
      </div>
    </div>

    <div class="region-pills" id="archive-cat-pills"></div>

    <div class="archive-grid" id="archive-grid"></div>
    <div id="archive-load-more-wrap"></div>
  `;

  container.querySelector('#archive-search-input')?.addEventListener('input', (e) => {
    query = e.target.value;
    visibleCount = PAGE_SIZE;
    renderResults();
  });

  container.querySelector('#archive-sort-select')?.addEventListener('change', (e) => {
    sortBy = e.target.value;
    visibleCount = PAGE_SIZE;
    renderResults();
  });

  container.querySelector('#btn-archive-clear')?.addEventListener('click', () => {
    query = '';
    activeCategory = 'ALL';
    sortBy = 'newest';
    visibleCount = PAGE_SIZE;
    const inp = container.querySelector('#archive-search-input');
    const sel = container.querySelector('#archive-sort-select');
    if (inp) inp.value = '';
    if (sel) sel.value = 'newest';
    renderPills();
    renderResults();
  });

  renderPills();
  renderResults();
}
