import { SHOW_CONFIG, escapeHtml, formatDuration } from './config.js';
import { playEpisode } from './player.js';
import { renderLikeBtnHtml } from './likes.js';
import {
  fetchCommunityPlaylists,
  getCachedCommunityPlaylists,
  likeCommunityPlaylist,
  publishCommunityPlaylist
} from './community-playlists.js';
import {
  deleteCustomPlaylist,
  getPlaylistOverride,
  getState,
  isFavoritePlaylist,
  recordPlaylistScorecard,
  saveCustomPlaylist,
  savePlaylistOverride,
  toggleFavoritePlaylist
} from './storage.js';

const BUILDER_ICONS = ['⭐', '🎧', '🚗', '🍕', '🐾', '🚀', '🧠', '🌍', '🎵', '🏛️'];
const SHELF_LIMIT = 10;

export function mountPlaylistsView(
  container,
  { episodes, playlistsData, initialPlaylistId = '', initialKeyword = '', initialMix = null, onShareCard, onToast, onConfetti }
) {
  const epByGuid = new Map(episodes.map((e) => [e.guid, e]));

  let communityPlaylists = getCachedCommunityPlaylists();
  let activePlaylist = playlistsData.vibes[0] || playlistsData.categories[0];
  let queueGuids = [];
  let uncheckedSet = new Set();
  let dragFromIndex = null;

  // Stable random order for non-favorited shelf discovery
  let randomSeedOrder = [];

  // Browse All Playlists panel state
  let browseAllOpen = false;
  let browseQuery = '';
  let browseFilter = 'all'; // all | favorites | vibe | category | community | mine

  // Custom Playlist Builder / Copy & Customize state
  let builderOpen = false;
  let builderTitle = '';
  let builderTagline = '';
  let builderIcon = '⭐';
  let builderVisibility = 'private'; // private | public
  let builderCreatorName = getState().profile?.name || 'Curious Listener';
  let builderRemixedFrom = null;
  let builderQuery = '';
  let builderSelectedGuids = [];
  let builderSaving = false;

  // Playlist Trivia Quest state
  let questState = null;

  function getAllDiscoverablePlaylists() {
    const state = getState();
    const customMine = (state.customPlaylists || []).map((p) => ({
      ...p,
      type: 'custom',
      visibility: p.visibility || 'private'
    }));
    const customIds = new Set(customMine.map((p) => p.id));

    // Include community playlists (avoiding duplicates if user also has it in customMine)
    const commList = (communityPlaylists || [])
      .filter((p) => !customIds.has(p.id))
      .map((p) => ({ ...p, type: 'community', visibility: 'public' }));

    const vibes = (playlistsData.vibes || []).map((p) => ({ ...p, type: 'vibe' }));
    const cats = (playlistsData.categories || []).map((p) => ({ ...p, type: 'category' }));

    return [...customMine, ...commList, ...vibes, ...cats];
  }

  function ensureRandomSeed(allList) {
    const existing = new Set(randomSeedOrder);
    const missing = allList.map((p) => p.id).filter((id) => !existing.has(id));
    if (missing.length) {
      missing.sort(() => Math.random() - 0.5);
      randomSeedOrder = [...randomSeedOrder, ...missing];
    }
  }

  function reshuffleShelf() {
    const allList = getAllDiscoverablePlaylists();
    randomSeedOrder = allList.map((p) => p.id).sort(() => Math.random() - 0.5);
    render();
    onToast('🎲 Shuffled your playlist discovery shelf!');
  }

  function getDefaultShelfPlaylists() {
    const allList = getAllDiscoverablePlaylists();
    ensureRandomSeed(allList);
    const byId = new Map(allList.map((p) => [p.id, p]));
    const favIds = (getState().favoritePlaylistIds || []).filter((id) => byId.has(id));
    const favSet = new Set(favIds);

    // 1. User's favorited playlists ALWAYS come first!
    const result = favIds.map((id) => byId.get(id)).filter(Boolean);

    // 2. Fill remaining slots up to 10 with random playlists
    for (const id of randomSeedOrder) {
      if (result.length >= SHELF_LIMIT) break;
      if (favSet.has(id)) continue;
      const pl = byId.get(id);
      if (pl) result.push(pl);
    }
    return result.slice(0, SHELF_LIMIT);
  }

  function findPlaylistById(id) {
    if (id === 'liked-favorites') {
      const likedGuids = (getState().likedGuids || []).filter((g) => epByGuid.has(g));
      return {
        id: 'liked-favorites',
        title: 'My Liked Episodes',
        icon: '❤️',
        color: '#FF4D6D',
        type: 'liked',
        tagline: 'Every fact, tip, and episode you’ve hearted across the site.',
        episodeGuids: likedGuids
      };
    }
    return getAllDiscoverablePlaylists().find((p) => p.id === id) || null;
  }

  function loadPlaylist(pl, { scroll = true } = {}) {
    if (!pl) return;
    activePlaylist = pl;
    if (pl.type === 'liked') {
      queueGuids = (pl.episodeGuids || []).filter((g) => epByGuid.has(g));
      uncheckedSet = new Set();
    } else {
      const override = getPlaylistOverride(pl.id);
      if (override && Array.isArray(override.orderGuids) && override.orderGuids.length) {
        queueGuids = override.orderGuids.filter((g) => epByGuid.has(g));
        uncheckedSet = new Set(override.uncheckedGuids || []);
      } else {
        queueGuids = (pl.episodeGuids || []).filter((g) => epByGuid.has(g));
        uncheckedSet = new Set();
      }
    }
    questState = null;
    render();
    if (scroll) {
      container.querySelector('#active-playlist-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function persistQueueEdits() {
    if (!activePlaylist) return;
    if (activePlaylist.type === 'custom') {
      saveCustomPlaylist({ ...activePlaylist, episodeGuids: [...queueGuids] });
    }
    savePlaylistOverride(activePlaylist.id, [...queueGuids], Array.from(uncheckedSet));
  }

  function getCheckedEpisodes() {
    return queueGuids.filter((g) => !uncheckedSet.has(g)).map((g) => epByGuid.get(g)).filter(Boolean);
  }

  function getFullPoolGuids(pl) {
    if (!pl) return [];
    if (pl.type === 'category') {
      return episodes
        .filter((ep) => (ep.categories || [ep.primaryCategory]).includes(pl.title))
        .map((ep) => ep.guid);
    }
    if (pl.type === 'keyword' && Array.isArray(pl.allMatchingGuids)) {
      return pl.allMatchingGuids.filter((g) => epByGuid.has(g));
    }
    return (pl.episodeGuids || []).filter((g) => epByGuid.has(g));
  }

  function handleTogglePlaylistFav(plId) {
    const pl = findPlaylistById(plId);
    const favNow = toggleFavoritePlaylist(plId);
    if (pl && (pl.type === 'community' || pl.visibility === 'public')) {
      likeCommunityPlaylist(plId, favNow ? 1 : -1);
    }
    onToast(favNow ? `❤️ Favorited "${pl?.title || 'playlist'}" — pinned to your top 10!` : `Removed "${pl?.title || 'playlist'}" from Favorites.`);
    render();
  }

  function openCopyAndCustomize(pl) {
    const sourceGuids = (activePlaylist?.id === pl.id && queueGuids.length ? getCheckedEpisodes().map((e) => e.guid) : pl.episodeGuids) || [];
    builderOpen = true;
    builderTitle = `${pl.title} (My Remix)`;
    builderTagline = pl.creatorName
      ? `Remixed from ${pl.creatorName}'s "${pl.title}"`
      : `My custom version of "${pl.title}"`;
    builderIcon = pl.icon || '⭐';
    builderVisibility = 'private';
    builderCreatorName = getState().profile?.name || 'Curious Listener';
    builderRemixedFrom = pl.creatorName ? `${pl.title} by ${pl.creatorName}` : pl.title;
    builderQuery = '';
    builderSelectedGuids = [...new Set(sourceGuids.filter((g) => epByGuid.has(g)))];
    render();
    container.querySelector('#custom-builder-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    onToast(`📋 Copied ${builderSelectedGuids.length} episodes into the builder — customize & save!`);
  }

  function getPlaylistShareLinkSpec(pl) {
    if (!pl) return { hashRoute: 'playlists' };
    if (pl.type === 'keyword' && pl.keyword) {
      return { playlistKeyword: pl.keyword };
    }
    if (pl.type === 'vibe' || pl.type === 'category' || pl.type === 'community' || pl.visibility === 'public') {
      return { playlistId: pl.id };
    }
    // Private custom playlists, shared mixes, or My Liked Episodes -> encode exact episode lineup
    const guids = (activePlaylist?.id === pl.id && queueGuids.length ? getCheckedEpisodes().map((e) => e.guid) : pl.episodeGuids) || [];
    const prefixes = guids.slice(0, 20).map((g) => String(g).slice(0, 8));
    if (prefixes.length) {
      return { playlistMix: { title: pl.title, prefixes } };
    }
    return { hashRoute: 'playlists' };
  }

  function openSharePlaylistCard(pl) {
    if (!pl) return;
    const isCurrent = activePlaylist?.id === pl.id;
    const eps = (isCurrent ? getCheckedEpisodes() : (pl.episodeGuids || []).map((g) => epByGuid.get(g)).filter(Boolean));
    const linkSpec = getPlaylistShareLinkSpec(pl);
    const trackPreview = eps.slice(0, 4).map((e, i) => `${i + 1}. ${e.title}`);
    if (eps.length > 4) {
      trackPreview.push(`+ ${eps.length - 4} more episodes in this playlist`);
    }
    onShareCard({
      kind: 'playlist',
      ...linkSpec,
      badge: `${pl.icon || '🎧'} PLAYLIST • ${eps.length} EPISODE${eps.length === 1 ? '' : 'S'}`,
      title: pl.title,
      body: pl.tagline || `Listen to ${eps.length} curated Fun Facts Daily episodes & take the Trivia Quest!`,
      trackPreview,
      footer: pl.creatorName ? `Curated by ${pl.creatorName} • Fun Facts Daily` : 'Fun Facts Daily — Official Podcast Hub',
      shareText: `🎧 Check out the "${pl.title}" playlist on Fun Facts Daily (${eps.length} episodes)!\n${pl.tagline || ''}`
    });
  }

  function buildSharedMixPlaylist(mix) {
    if (!mix || !Array.isArray(mix.prefixes) || !mix.prefixes.length) return null;
    const matched = [];
    for (const pref of mix.prefixes) {
      const clean = String(pref || '').trim().toLowerCase();
      if (!clean) continue;
      const found = episodes.find((e) => String(e.guid || '').toLowerCase().startsWith(clean));
      if (found && !matched.some((m) => m.guid === found.guid)) {
        matched.push(found);
      }
    }
    if (!matched.length) return null;
    return {
      id: `mix-${mix.prefixes.slice(0, 3).join('-')}`,
      title: mix.title || 'Shared Custom Playlist',
      icon: '🎁',
      color: '#3A86FF',
      type: 'shared-mix',
      tagline: `Shared Fun Facts Daily lineup with ${matched.length} hand-picked episode${matched.length === 1 ? '' : 's'}.`,
      episodeGuids: matched.map((e) => e.guid)
    };
  }

  function buildKeywordPlaylist(keyword) {
    const q = String(keyword || '').trim().toLowerCase();
    if (!q) {
      onToast('Type any keyword like "sharks", "space", or "chocolate"!');
      return;
    }
    const matches = episodes.filter((ep) => {
      const hay = `${ep.title || ''} ${ep.topic || ''} ${(ep.categories || []).join(' ')} ${(ep.keywords || []).join(' ')} ${ep.factoid || ''}`.toLowerCase();
      return hay.includes(q);
    });

    if (!matches.length) {
      onToast(`No episodes matched "${keyword}" — try a broader word!`);
      return;
    }

    const dynamicPl = {
      id: `kw-${q.replace(/[^a-z0-9]+/g, '-')}`,
      title: `Instant Mix: "${keyword.trim()}"`,
      keyword: keyword.trim(),
      icon: '🔍',
      color: '#3A86FF',
      type: 'keyword',
      tagline: `Auto-generated playlist with ${matches.length} matching Fun Facts Daily episodes.`,
      episodeGuids: matches.slice(0, 15).map((e) => e.guid),
      allMatchingGuids: matches.map((e) => e.guid)
    };
    activePlaylist = dynamicPl;
    queueGuids = [...dynamicPl.episodeGuids];
    uncheckedSet = new Set();
    questState = null;
    render();
    onToast(`✨ Built playlist with ${queueGuids.length} episodes for "${keyword.trim()}"!`);
    container.querySelector('#active-playlist-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ==========================================================================
  // Playlist Trivia Quest
  // ==========================================================================
  function startQuest() {
    const checked = getCheckedEpisodes().filter((ep) => ep.trivia && ep.trivia.question);
    if (!checked.length) {
      onToast('Check at least one episode in the playlist to launch its Trivia Quest!');
      return;
    }
    const selected = checked.slice(0, 10);
    questState = {
      playlistTitle: activePlaylist.title,
      episodes: selected,
      index: 0,
      results: [],
      answeredCurrent: false,
      chosenIndex: null,
      completed: false,
      totalPoints: 0
    };
    renderQuestSection();
  }

  function answerQuestOption(optIdx) {
    if (!questState || questState.answeredCurrent || questState.completed) return;
    const ep = questState.episodes[questState.index];
    const correct = optIdx === ep.trivia.correctIndex;
    questState.answeredCurrent = true;
    questState.chosenIndex = optIdx;
    questState.results.push(correct);
    if (correct) {
      questState.totalPoints += SHOW_CONFIG.points.playlistQuestionCorrect;
    }
    renderQuestSection();
  }

  function nextQuestQuestion() {
    if (!questState) return;
    if (questState.index + 1 >= questState.episodes.length) {
      questState.completed = true;
      const correctCount = questState.results.filter(Boolean).length;
      if (correctCount === questState.episodes.length && questState.episodes.length >= 3) {
        questState.totalPoints += SHOW_CONFIG.points.playlistQuestBonus;
      }
      recordPlaylistScorecard({
        id: `sc-${Date.now()}`,
        playlistTitle: questState.playlistTitle,
        results: [...questState.results],
        points: questState.totalPoints,
        totalQuestions: questState.episodes.length,
        correctCount,
        completedAt: Date.now()
      });
      if (correctCount > 0) onConfetti();
      renderQuestSection();
    } else {
      questState.index += 1;
      questState.answeredCurrent = false;
      questState.chosenIndex = null;
      renderQuestSection();
    }
  }

  function renderQuestSection() {
    const host = container.querySelector('#playlist-quest-host');
    if (!host) return;
    const checked = getCheckedEpisodes();

    if (!questState) {
      host.innerHTML = `
        <div class="quest-card">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
            <div>
              <div class="page-eyebrow" style="background:var(--teal-soft);color:#006d60;">🏁 Playlist Trivia Quest</div>
              <h3 style="font-size:1.35rem;">Test Your Knowledge of "${escapeHtml(activePlaylist.title)}"</h3>
              <p style="margin:6px 0 0;color:var(--ink-soft);font-size:0.92rem;">
                Answer trivia questions pulled directly from your ${Math.min(checked.length, 10)} checked episodes and earn a shareable Green/Red Scorecard!
              </p>
            </div>
            <button type="button" class="btn btn--teal" id="btn-start-quest">🚀 Start Playlist Trivia Quest</button>
          </div>
        </div>
      `;
      host.querySelector('#btn-start-quest')?.addEventListener('click', startQuest);
      return;
    }

    if (questState.completed) {
      const correctCount = questState.results.filter(Boolean).length;
      const total = questState.results.length;
      const emojiGrid = questState.results.map((r) => (r ? '🟩' : '🟥')).join('');
      host.innerHTML = `
        <div class="quest-card">
          <div class="page-eyebrow" style="background:var(--sun-soft);color:var(--ink);">🏆 Playlist Quest Complete!</div>
          <h3 style="font-size:1.45rem;margin-top:4px;">${escapeHtml(questState.playlistTitle)}</h3>
          <div class="scorecard-boxes" aria-label="Question results">
            ${questState.results
              .map(
                (ok, i) => `
              <span class="score-box ${ok ? 'score-box--correct' : 'score-box--wrong'}" title="Question ${i + 1}: ${ok ? 'Correct' : 'Incorrect'}">
                ${ok ? '✓' : '✕'}
              </span>`
              )
              .join('')}
          </div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:16px;margin:12px 0 18px;">
            <div>
              <div style="font-family:var(--font-display);font-size:1.8rem;font-weight:700;color:var(--teal);">${questState.totalPoints} pts</div>
              <div style="font-size:0.82rem;color:var(--ink-muted);">${correctCount} of ${total} correct (${Math.round((correctCount / total) * 100)}%)</div>
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:10px;">
            <button type="button" class="btn btn--primary" id="btn-share-quest-card">📣 Save / Share Scorecard</button>
            <button type="button" class="btn btn--ghost" id="btn-replay-quest">↻ Play Quest Again</button>
          </div>
        </div>
      `;
      host.querySelector('#btn-share-quest-card')?.addEventListener('click', () => {
        onShareCard({
          kind: 'playlist-scorecard',
          ...getPlaylistShareLinkSpec(activePlaylist),
          badge: '🏁 PLAYLIST TRIVIA QUEST',
          title: questState.playlistTitle,
          results: [...questState.results],
          points: questState.totalPoints,
          body: `${correctCount}/${total} Correct • ${questState.totalPoints} Points Earned!`,
          footer: 'Fun Facts Daily — Official Podcast Hub',
          shareText: `🎧 Fun Facts Daily — Playlist Trivia Quest\n📋 ${questState.playlistTitle}\n${emojiGrid}\n⭐ ${questState.totalPoints} pts (${correctCount}/${total} correct)!`
        });
      });
      host.querySelector('#btn-replay-quest')?.addEventListener('click', startQuest);
      return;
    }

    const ep = questState.episodes[questState.index];
    const t = ep.trivia;
    const letters = ['A', 'B', 'C', 'D'];
    const boxesHtml = questState.episodes
      .map((_, i) => {
        if (i < questState.results.length) {
          const ok = questState.results[i];
          return `<span class="score-box ${ok ? 'score-box--correct' : 'score-box--wrong'}">${ok ? '✓' : '✕'}</span>`;
        }
        return `<span class="score-box score-box--pending">${i + 1}</span>`;
      })
      .join('');

    host.innerHTML = `
      <div class="quest-card">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <span class="cat-badge" style="background:var(--teal-soft);color:#006d60;">Question ${questState.index + 1} of ${questState.episodes.length}</span>
          <span class="mono-time" style="font-weight:700;color:var(--ink);">⭐ ${questState.totalPoints} pts</span>
        </div>
        <div class="scorecard-boxes">${boxesHtml}</div>
        <div style="font-size:0.82rem;font-weight:700;color:var(--orange);margin-bottom:4px;">From: ${escapeHtml(ep.title)}</div>
        <h3 style="font-size:1.2rem;line-height:1.35;">${escapeHtml(t.question)}</h3>
        <div class="trivia-options">
          ${t.options
            .map((opt, idx) => {
              let cls = 'option-btn';
              if (questState.answeredCurrent) {
                if (idx === t.correctIndex) cls += ' is-correct';
                else if (idx === questState.chosenIndex) cls += ' is-wrong';
              }
              return `
                <button type="button" class="${cls}" data-quest-opt="${idx}" ${questState.answeredCurrent ? 'disabled' : ''}>
                  <span class="option-letter">${letters[idx]}</span>
                  <span>${escapeHtml(opt)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
        ${
          questState.answeredCurrent
            ? `
          <div class="reveal-panel">
            <strong>${questState.chosenIndex === t.correctIndex ? '🎉 Correct! +100 pts' : '💡 Good guess! Here’s the fun fact:'}</strong>
            <p style="margin:0;font-size:0.92rem;color:var(--ink-soft);">${escapeHtml(t.explanation)}</p>
            <div>
              <button type="button" class="btn btn--ink" id="btn-quest-next">
                ${questState.index + 1 >= questState.episodes.length ? '🏆 View Final Scorecard →' : 'Next Question →'}
              </button>
            </div>
          </div>
        `
            : ''
        }
      </div>
    `;

    host.querySelectorAll('[data-quest-opt]').forEach((btn) => {
      btn.addEventListener('click', () => answerQuestOption(Number(btn.getAttribute('data-quest-opt'))));
    });
    host.querySelector('#btn-quest-next')?.addEventListener('click', nextQuestQuestion);
  }

  // ==========================================================================
  // Reusable Playlist Card Renderer (with ❤️ Favorite & Type Pill)
  // ==========================================================================
  function renderPlaylistCardHtml(pl) {
    const isActive = activePlaylist?.id === pl.id;
    const isFav = isFavoritePlaylist(pl.id);
    const typeBadge =
      pl.type === 'community'
        ? `🌐 ${escapeHtml(pl.creatorName || 'Community')}`
        : pl.type === 'custom'
        ? pl.visibility === 'public'
          ? '🌐 My Public'
          : '🔒 My Private'
        : pl.type === 'vibe'
        ? '✨ Vibe'
        : '📚 Topic';
    const epCountLabel =
      pl.type === 'category'
        ? `${pl.totalMatching || pl.episodeGuids?.length || 0} episodes`
        : `${pl.episodeGuids?.length || 0} episode${(pl.episodeGuids?.length || 0) === 1 ? '' : 's'}`;

    return `
      <div class="playlist-tile ${isActive ? 'is-active' : ''}" style="--tile-color:${pl.color || '#FF7A00'}" data-open-pl-id="${escapeHtml(pl.id)}" role="button" tabindex="0">
        <div class="playlist-tile__top">
          <span class="playlist-tile__icon">${pl.icon || '🎧'}</span>
          <div class="playlist-tile__top-actions">
            <button
              type="button"
              class="pl-fav-btn ${isFav ? 'is-fav' : ''}"
              data-fav-pl="${escapeHtml(pl.id)}"
              title="${isFav ? 'Remove from Favorite Playlists' : 'Favorite this playlist'}"
              aria-pressed="${isFav ? 'true' : 'false'}"
            >
              ${isFav ? '❤️' : '🤍'}${pl.type === 'community' && pl.likesCount > 0 ? ` <span>${pl.likesCount}</span>` : ''}
            </button>
            ${pl.type === 'custom' ? `<button type="button" class="pl-del-btn" data-del-custom="${escapeHtml(pl.id)}" title="Delete my playlist">🗑</button>` : ''}
          </div>
        </div>
        <div class="playlist-tile__title">${escapeHtml(pl.title)}</div>
        <div class="playlist-tile__badge-row">
          <span class="pl-kind-pill">${typeBadge}</span>
          <span class="playlist-tile__count">${epCountLabel}</span>
        </div>
        <div class="playlist-tile__meta">${escapeHtml(pl.tagline || '')}</div>
      </div>
    `;
  }

  function renderBrowseGrid() {
    const gridEl = container.querySelector('#browse-all-grid');
    const countEl = container.querySelector('#browse-all-count');
    if (!gridEl) return;

    const all = getAllDiscoverablePlaylists();
    const favSet = new Set(getState().favoritePlaylistIds || []);
    const q = browseQuery.trim().toLowerCase();

    const filtered = all.filter((pl) => {
      if (browseFilter === 'favorites' && !favSet.has(pl.id)) return false;
      if (browseFilter === 'vibe' && pl.type !== 'vibe') return false;
      if (browseFilter === 'category' && pl.type !== 'category') return false;
      if (browseFilter === 'community' && pl.type !== 'community' && pl.visibility !== 'public') return false;
      if (browseFilter === 'mine' && pl.type !== 'custom') return false;

      if (q) {
        const epTitles = (pl.episodeGuids || [])
          .slice(0, 15)
          .map((g) => epByGuid.get(g)?.title || '')
          .join(' ');
        const hay = `${pl.title} ${pl.tagline || ''} ${pl.creatorName || ''} ${pl.type} ${epTitles}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    if (countEl) countEl.textContent = `${filtered.length} playlist${filtered.length === 1 ? '' : 's'}`;

    if (!filtered.length) {
      gridEl.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:28px 16px;color:var(--ink-muted);">
          ${browseFilter === 'favorites'
            ? 'Tap the ❤️ heart on any playlist card to build your Favorite Playlists collection!'
            : browseFilter === 'community'
            ? 'No public community playlists yet — create a custom playlist and set it to 🌐 Public to be the first!'
            : `No playlists matched "${escapeHtml(browseQuery)}".`}
        </div>
      `;
      return;
    }

    gridEl.innerHTML = filtered.map(renderPlaylistCardHtml).join('');
    bindPlaylistCardClicks(gridEl);
  }

  function bindPlaylistCardClicks(scopeEl) {
    scopeEl.querySelectorAll('[data-fav-pl]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleTogglePlaylistFav(btn.getAttribute('data-fav-pl'));
      });
    });

    scopeEl.querySelectorAll('[data-del-custom]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-del-custom');
        deleteCustomPlaylist(id);
        onToast('Custom playlist removed.');
        if (activePlaylist?.id === id) {
          loadPlaylist(playlistsData.vibes[0], { scroll: false });
        } else {
          render();
        }
      });
    });

    scopeEl.querySelectorAll('[data-open-pl-id]').forEach((card) => {
      const open = () => {
        const pl = findPlaylistById(card.getAttribute('data-open-pl-id'));
        if (pl) loadPlaylist(pl, { scroll: true });
      };
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  }

  // ==========================================================================
  // Main Render
  // ==========================================================================
  function render() {
    const state = getState();
    const allDiscoverable = getAllDiscoverablePlaylists();
    const shelfPlaylists = getDefaultShelfPlaylists();
    const favCount = (state.favoritePlaylistIds || []).filter((id) => allDiscoverable.some((p) => p.id === id)).length;
    const likedEpCount = (state.likedGuids || []).filter((g) => epByGuid.has(g)).length;

    const checkedCount = getCheckedEpisodes().length;
    const fullPoolGuids = getFullPoolGuids(activePlaylist);
    const hasArchivePool = fullPoolGuids.length > 15;
    const remainingToLoad = fullPoolGuids.filter((g) => !queueGuids.includes(g)).length;
    const activeIsFav = isFavoritePlaylist(activePlaylist?.id);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">🎧 Curated, Community &amp; Custom Queues</div>
          <h1 class="page-title">Podcast Playlists</h1>
          <p class="page-desc">Favorite playlists to pin them to the top, browse topic, vibe &amp; community collections, remix any playlist, or generate an instant keyword mix—then finish with a Playlist Trivia Quest!</p>
        </div>
        <button type="button" class="btn btn--share" id="btn-open-liked-eps-pl">
          ❤️ My Liked Episodes (${likedEpCount})
        </button>
      </div>

      <!-- Instant Keyword Playlist Generator + Custom Playlist Builder -->
      <div class="playlist-tools-row">
        <div class="card card--warm">
          <h3 style="font-size:1.12rem;margin-bottom:4px;">⚡ Instant Keyword Playlist</h3>
          <p style="margin:0 0 12px;font-size:0.86rem;color:var(--ink-soft);">Type any word (like <em>sharks</em>, <em>chocolate</em>, <em>Egypt</em>, or <em>space</em>) to auto-load every episode on that topic.</p>
          <form class="input-row" id="keyword-playlist-form">
            <input type="text" class="text-input" id="keyword-playlist-input" placeholder="Enter a topic keyword..." />
            <button type="submit" class="btn btn--primary">Generate</button>
          </form>
        </div>

        <div class="card">
          <h3 style="font-size:1.12rem;margin-bottom:4px;">🛠️ Build a Custom Playlist</h3>
          <p style="margin:0 0 12px;font-size:0.86rem;color:var(--ink-soft);">Curate your own lineup from ${episodes.length} episodes—keep it 🔒 Private or publish it 🌐 Public for other listeners to discover &amp; remix!</p>
          <button type="button" class="btn btn--ink" id="btn-toggle-builder">
            ${builderOpen ? '✕ Close Playlist Builder' : '＋ Create Custom Playlist'}
          </button>
        </div>
      </div>

      ${
        builderOpen
          ? `
        <div class="card card--accent-top" style="margin-bottom:24px;" id="custom-builder-card">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
            <h3 style="font-size:1.25rem;">${builderRemixedFrom ? `📋 Copy &amp; Customize Playlist` : `✨ New Custom Playlist`}</h3>
            ${builderRemixedFrom ? `<span class="cat-badge" style="background:var(--cobalt-soft);color:#1d4ed8;">Remixing: ${escapeHtml(builderRemixedFrom)}</span>` : ''}
          </div>

          <div class="builder-fields-grid">
            <div class="form-field" style="margin:0;">
              <label class="form-label">Playlist Name *</label>
              <input type="text" class="text-input" id="builder-title" value="${escapeHtml(builderTitle)}" placeholder="e.g. Road Trip Favorites" maxlength="80" />
            </div>
            <div class="form-field" style="margin:0;">
              <label class="form-label">Short Description</label>
              <input type="text" class="text-input" id="builder-tagline" value="${escapeHtml(builderTagline)}" placeholder="What's the vibe of this playlist?" maxlength="160" />
            </div>
          </div>

          <div class="builder-visibility-row">
            <div>
              <div class="form-label" style="margin-bottom:6px;">Visibility</div>
              <div class="mode-switcher">
                <button type="button" class="mode-tab ${builderVisibility === 'private' ? 'is-active' : ''}" data-builder-vis="private">🔒 Private (Just Me)</button>
                <button type="button" class="mode-tab ${builderVisibility === 'public' ? 'is-active' : ''}" data-builder-vis="public">🌐 Public (Community)</button>
              </div>
            </div>
            ${
              builderVisibility === 'public'
                ? `
              <div class="form-field" style="margin:0;flex:1 1 200px;">
                <label class="form-label">Curated By (Public Name)</label>
                <input type="text" class="text-input" id="builder-creator" value="${escapeHtml(builderCreatorName)}" maxlength="32" placeholder="Your display name" />
              </div>
            `
                : ''
            }
            <div>
              <div class="form-label" style="margin-bottom:6px;">Icon</div>
              <div class="avatar-picker">
                ${BUILDER_ICONS.map(
                  (ic) => `<button type="button" class="avatar-chip ${builderIcon === ic ? 'is-selected' : ''}" data-builder-icon="${ic}">${ic}</button>`
                ).join('')}
              </div>
            </div>
          </div>

          <div style="margin-top:14px;">
            <input type="text" class="text-input" id="builder-search" value="${escapeHtml(builderQuery)}" placeholder="Search ${episodes.length} episodes to add..." />
            <div style="font-size:0.82rem;font-weight:700;color:var(--teal);margin-top:8px;">
              Selected episodes: ${builderSelectedGuids.length}
            </div>
            <div class="picker-scroll" id="builder-results"></div>
          </div>

          <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="btn btn--primary" id="btn-save-custom-pl" ${builderSaving ? 'disabled' : ''}>
              ${builderSaving ? 'Saving...' : builderVisibility === 'public' ? '🌐 Publish & Open Playlist' : '💾 Save Private Playlist'}
            </button>
            <button type="button" class="btn btn--ghost" id="btn-cancel-custom-pl">Cancel</button>
          </div>
        </div>
      `
          : ''
      }

      <!-- Clean 10-Card Default Shelf (Favorites First + Random Mix) -->
      <div class="shelf-header-row">
        <div>
          <h2 class="section-heading" style="margin:0;">
            ${favCount > 0 ? `❤️ Your Favorites &amp; Recommended Playlists` : `✨ Featured Playlists`}
          </h2>
          <p style="margin:3px 0 0;font-size:0.84rem;color:var(--ink-muted);">
            Showing ${shelfPlaylists.length} of ${allDiscoverable.length} playlists${favCount > 0 ? ` (${favCount} favorited pinned first)` : ' • Tap ❤️ on any playlist to pin your favorites first!'}.
          </p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn--ghost btn--sm" id="btn-shuffle-shelf">🎲 Shuffle Mix</button>
        </div>
      </div>

      <div class="playlist-cards-grid" id="default-shelf-grid">
        ${shelfPlaylists.map(renderPlaylistCardHtml).join('')}
      </div>

      <!-- Browse All Playlists Expandable / Scrollable Library + Search -->
      <div class="browse-more-cta-wrap">
        <button type="button" class="btn ${browseAllOpen ? 'btn--ink' : 'btn--primary'}" id="btn-toggle-browse-all">
          ${browseAllOpen ? `▲ Hide Full Playlist Library` : `📚 Browse More Playlists (${allDiscoverable.length} Total)`}
        </button>
      </div>

      ${
        browseAllOpen
          ? `
        <section class="card browse-all-panel" id="browse-all-panel" aria-label="All Playlists Library">
          <div class="browse-all-header">
            <div>
              <h3 style="font-size:1.25rem;">📚 All Playlists Library</h3>
              <p style="margin:2px 0 0;font-size:0.84rem;color:var(--ink-soft);">Search every topic, vibe, personal, and community-curated playlist.</p>
            </div>
            <span class="cat-badge" style="background:var(--sun-soft);" id="browse-all-count">${allDiscoverable.length} playlists</span>
          </div>

          <div class="input-row" style="margin-bottom:12px;">
            <input type="search" class="text-input" id="browse-all-search" value="${escapeHtml(browseQuery)}" placeholder="Filter playlists by title, topic, creator, or episode..." />
            <button type="button" class="btn btn--ghost btn--sm" id="btn-browse-clear">Clear</button>
          </div>

          <div class="region-pills" style="margin-bottom:14px;">
            <button type="button" class="region-pill ${browseFilter === 'all' ? 'is-active' : ''}" data-browse-filter="all">✨ All (${allDiscoverable.length})</button>
            <button type="button" class="region-pill ${browseFilter === 'favorites' ? 'is-active' : ''}" data-browse-filter="favorites">❤️ Favorites (${favCount})</button>
            <button type="button" class="region-pill ${browseFilter === 'vibe' ? 'is-active' : ''}" data-browse-filter="vibe">🎭 Vibes</button>
            <button type="button" class="region-pill ${browseFilter === 'category' ? 'is-active' : ''}" data-browse-filter="category">📚 Topics</button>
            <button type="button" class="region-pill ${browseFilter === 'community' ? 'is-active' : ''}" data-browse-filter="community">🌐 Community (${allDiscoverable.filter((p) => p.type === 'community' || p.visibility === 'public').length})</button>
            <button type="button" class="region-pill ${browseFilter === 'mine' ? 'is-active' : ''}" data-browse-filter="mine">🔒 My Playlists (${(state.customPlaylists || []).length})</button>
          </div>

          <div class="browse-all-scroll">
            <div class="playlist-cards-grid" id="browse-all-grid"></div>
          </div>
        </section>
      `
          : ''
      }

      <!-- Active Playlist Queue -->
      <section class="playlist-detail" id="active-playlist-section">
        <div class="card card--warm">
          <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:16px;">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <span class="page-eyebrow" style="margin:0;">${activePlaylist.icon || '🎧'} Active Playlist</span>
                ${activePlaylist.creatorName ? `<span class="cat-badge" style="background:var(--cobalt-soft);color:#1d4ed8;">🌐 Curated by ${escapeHtml(activePlaylist.creatorName)}</span>` : ''}
                ${activePlaylist.remixedFrom ? `<span class="cat-badge" style="background:var(--bg-subtle);">📋 Remixed from ${escapeHtml(activePlaylist.remixedFrom)}</span>` : ''}
              </div>
              <h2 style="font-size:1.6rem;">${escapeHtml(activePlaylist.title)}</h2>
              <p style="margin:4px 0 0;color:var(--ink-soft);font-size:0.9rem;">
                ${escapeHtml(activePlaylist.tagline || '')} — Drag rows to reorder, uncheck any episode to skip it, or remove it from the queue.
              </p>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <button type="button" class="btn btn--primary" id="btn-play-queue">▶ Play Checked (${checkedCount})</button>
              <button type="button" class="btn btn--share" id="btn-share-active-pl">📣 Share Playlist</button>
              ${activePlaylist.type !== 'liked' && activePlaylist.type !== 'keyword' && activePlaylist.type !== 'shared-mix' ? `
                <button type="button" class="btn btn--share" id="btn-fav-active-pl">
                  ${activeIsFav ? '❤️ Favorited' : '🤍 Favorite'}
                </button>
              ` : ''}
              <button type="button" class="btn btn--ghost btn--sm" id="btn-copy-customize-pl" title="Make your own editable copy of this playlist">📋 Copy &amp; Customize</button>
              ${hasArchivePool && remainingToLoad > 0 ? `<button type="button" class="btn btn--teal btn--sm" id="btn-load-more-queue">➕ Load More (All ${fullPoolGuids.length})</button>` : ''}
              ${hasArchivePool ? `<button type="button" class="btn btn--ink btn--sm" id="btn-random-15-queue">🎲 Pull a New 15 at Random</button>` : ''}
              <button type="button" class="btn btn--ghost btn--sm" id="btn-reset-queue">↺ Reset Queue</button>
            </div>
          </div>

          <div class="playlist-queue-list" id="playlist-queue-list">
            ${
              queueGuids.length
                ? queueGuids
                    .map((guid, idx) => {
                      const ep = epByGuid.get(guid);
                      if (!ep) return '';
                      const isChecked = !uncheckedSet.has(guid);
                      return `
                        <div class="queue-row ${isChecked ? '' : 'is-unchecked'}" draggable="true" data-q-idx="${idx}" data-q-guid="${escapeHtml(guid)}">
                          <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                          <input type="checkbox" class="queue-check" data-toggle-guid="${escapeHtml(guid)}" ${isChecked ? 'checked' : ''} title="Check to include in playback" />
                          <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" class="queue-art" loading="lazy" />
                          <div class="queue-info">
                            <div class="queue-title">${idx + 1}. ${escapeHtml(ep.title)}</div>
                            <div class="queue-sub">${escapeHtml(ep.primaryCategory)} • ${formatDuration(ep.durationSec)}</div>
                          </div>
                          <div class="queue-actions">
                            ${renderLikeBtnHtml(ep.guid, 'episode', { compact: true })}
                            <button type="button" class="queue-icon-btn" data-play-from="${idx}" title="Play from here">▶</button>
                            <button type="button" class="queue-icon-btn" data-move-up="${idx}" title="Move up" ${idx === 0 ? 'disabled' : ''}>↑</button>
                            <button type="button" class="queue-icon-btn" data-move-down="${idx}" title="Move down" ${idx === queueGuids.length - 1 ? 'disabled' : ''}>↓</button>
                            <button type="button" class="queue-icon-btn queue-icon-btn--danger" data-remove-idx="${idx}" title="Remove from playlist">✕</button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : `<p style="color:var(--ink-muted);text-align:center;padding:24px;">All episodes removed! Click Reset Queue or pick another playlist.</p>`
            }
          </div>
        </div>

        <!-- Playlist Trivia Quest -->
        <div id="playlist-quest-host"></div>
      </section>
    `;

    bindEvents();
    renderQuestSection();
    if (builderOpen) renderBuilderResults();
    if (browseAllOpen) renderBrowseGrid();
  }

  function renderBuilderResults() {
    const resEl = container.querySelector('#builder-results');
    if (!resEl) return;
    const q = builderQuery.trim().toLowerCase();
    const list = q
      ? episodes
          .filter((e) =>
            `${e.title || ''} ${e.topic || ''} ${(e.categories || []).join(' ')} ${(e.keywords || []).join(' ')} ${e.factoid || ''}`
              .toLowerCase()
              .includes(q)
          )
          .slice(0, 40)
      : episodes.slice(0, 25);

    if (!list.length) {
      resEl.innerHTML = `<p style="color:var(--ink-muted);text-align:center;padding:14px;margin:0;">No episodes matched "${escapeHtml(builderQuery)}" — try a different keyword!</p>`;
      return;
    }

    resEl.innerHTML = list
      .map((ep) => {
        const picked = builderSelectedGuids.includes(ep.guid);
        return `
          <div class="queue-row" style="padding:8px 10px;">
            <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" style="width:38px;height:38px;border-radius:8px;object-fit:cover;" />
            <div class="queue-info">
              <div class="queue-title" style="font-size:0.86rem;">${escapeHtml(ep.title)}</div>
              <div class="queue-sub">${escapeHtml(ep.primaryCategory)} • ${formatDuration(ep.durationSec)}</div>
            </div>
            <button type="button" class="btn btn--sm ${picked ? 'btn--teal' : 'btn--ghost'}" data-pick-ep="${escapeHtml(ep.guid)}">
              ${picked ? '✓ Added' : '＋ Add'}
            </button>
          </div>
        `;
      })
      .join('');

    resEl.querySelectorAll('[data-pick-ep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.getAttribute('data-pick-ep');
        if (builderSelectedGuids.includes(g)) {
          builderSelectedGuids = builderSelectedGuids.filter((x) => x !== g);
        } else {
          builderSelectedGuids.push(g);
        }
        render();
      });
    });
  }

  function bindEvents() {
    container.querySelector('#btn-open-liked-eps-pl')?.addEventListener('click', () => {
      const likedPl = findPlaylistById('liked-favorites');
      if (!likedPl.episodeGuids.length) {
        onToast('Tap ❤️ on any episode, fact, or tip across the site to build My Liked Episodes!');
        return;
      }
      loadPlaylist(likedPl, { scroll: true });
    });

    container.querySelector('#keyword-playlist-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = container.querySelector('#keyword-playlist-input')?.value || '';
      buildKeywordPlaylist(val);
    });

    container.querySelector('#btn-toggle-builder')?.addEventListener('click', () => {
      builderOpen = !builderOpen;
      if (builderOpen && !builderSelectedGuids.length) {
        builderRemixedFrom = null;
        builderCreatorName = getState().profile?.name || 'Curious Listener';
      }
      render();
    });

    container.querySelector('#btn-shuffle-shelf')?.addEventListener('click', reshuffleShelf);

    container.querySelector('#btn-toggle-browse-all')?.addEventListener('click', () => {
      browseAllOpen = !browseAllOpen;
      render();
      if (browseAllOpen) {
        container.querySelector('#browse-all-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    const shelfGrid = container.querySelector('#default-shelf-grid');
    if (shelfGrid) bindPlaylistCardClicks(shelfGrid);

    if (browseAllOpen) {
      container.querySelector('#browse-all-search')?.addEventListener('input', (e) => {
        browseQuery = e.target.value;
        renderBrowseGrid();
      });
      container.querySelector('#btn-browse-clear')?.addEventListener('click', () => {
        browseQuery = '';
        browseFilter = 'all';
        render();
      });
      container.querySelectorAll('[data-browse-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          browseFilter = btn.getAttribute('data-browse-filter');
          render();
        });
      });
    }

    if (builderOpen) {
      container.querySelector('#builder-title')?.addEventListener('input', (e) => {
        builderTitle = e.target.value;
      });
      container.querySelector('#builder-tagline')?.addEventListener('input', (e) => {
        builderTagline = e.target.value;
      });
      container.querySelector('#builder-creator')?.addEventListener('input', (e) => {
        builderCreatorName = e.target.value;
      });
      container.querySelector('#builder-search')?.addEventListener('input', (e) => {
        builderQuery = e.target.value;
        renderBuilderResults();
      });
      container.querySelectorAll('[data-builder-vis]').forEach((btn) => {
        btn.addEventListener('click', () => {
          builderVisibility = btn.getAttribute('data-builder-vis');
          render();
        });
      });
      container.querySelectorAll('[data-builder-icon]').forEach((btn) => {
        btn.addEventListener('click', () => {
          builderIcon = btn.getAttribute('data-builder-icon');
          render();
        });
      });
      container.querySelector('#btn-cancel-custom-pl')?.addEventListener('click', () => {
        builderOpen = false;
        builderRemixedFrom = null;
        render();
      });
      container.querySelector('#btn-save-custom-pl')?.addEventListener('click', async () => {
        if (!builderSelectedGuids.length) {
          onToast('Add at least 1 episode to your custom playlist!');
          return;
        }
        const title = builderTitle.trim() || 'My Fun Facts Mix';
        const tagline = builderTagline.trim() || 'My custom handcrafted Fun Facts Daily playlist.';
        const creator = builderCreatorName.trim() || 'Curious Listener';
        const id = `${builderVisibility === 'public' ? 'pub' : 'custom'}-${Date.now()}`;

        const customPl = {
          id,
          title,
          icon: builderIcon || '⭐',
          color: builderVisibility === 'public' ? '#3A86FF' : '#FF7A00',
          type: 'custom',
          visibility: builderVisibility,
          creatorName: builderVisibility === 'public' ? creator : null,
          remixedFrom: builderRemixedFrom,
          tagline,
          episodeGuids: [...builderSelectedGuids]
        };

        if (builderVisibility === 'public') {
          builderSaving = true;
          render();
          try {
            const { playlist: pubPl } = await publishCommunityPlaylist(customPl);
            communityPlaylists = getCachedCommunityPlaylists();
            saveCustomPlaylist({ ...customPl, id: pubPl.id });
            if (!isFavoritePlaylist(pubPl.id)) toggleFavoritePlaylist(pubPl.id);
            onToast(`🌐 Published "${title}" to the Community Playlist Library!`);
          } catch (err) {
            builderSaving = false;
            render();
            onToast(err.message || 'Could not publish public playlist.');
            return;
          }
          builderSaving = false;
        } else {
          saveCustomPlaylist(customPl);
          if (!isFavoritePlaylist(customPl.id)) toggleFavoritePlaylist(customPl.id);
          onToast(`🔒 Saved private playlist "${title}" & pinned to your Favorites!`);
        }

        builderOpen = false;
        builderTitle = '';
        builderTagline = '';
        builderQuery = '';
        builderRemixedFrom = null;
        builderSelectedGuids = [];
        loadPlaylist(customPl, { scroll: true });
      });
    }

    // Active Playlist Controls
    container.querySelector('#btn-share-active-pl')?.addEventListener('click', () => {
      openSharePlaylistCard(activePlaylist);
    });

    container.querySelector('#btn-fav-active-pl')?.addEventListener('click', () => {
      handleTogglePlaylistFav(activePlaylist.id);
    });

    container.querySelector('#btn-copy-customize-pl')?.addEventListener('click', () => {
      openCopyAndCustomize(activePlaylist);
    });

    container.querySelector('#btn-play-queue')?.addEventListener('click', () => {
      const checked = getCheckedEpisodes();
      if (!checked.length) {
        onToast('Check at least one episode to start playback!');
        return;
      }
      playEpisode(checked[0], { queueEpisodes: checked, playlistName: activePlaylist.title });
      onToast(`🎧 Playing "${activePlaylist.title}" (${checked.length} episodes)`);
    });

    container.querySelector('#btn-load-more-queue')?.addEventListener('click', () => {
      const fullPool = getFullPoolGuids(activePlaylist);
      const existingSet = new Set(queueGuids);
      const extras = fullPool.filter((g) => !existingSet.has(g));
      if (!extras.length) {
        onToast(`All ${fullPool.length} matching episodes are already loaded!`);
        return;
      }
      queueGuids = [...queueGuids, ...extras];
      persistQueueEdits();
      questState = null;
      render();
      onToast(`➕ Loaded all ${queueGuids.length} "${activePlaylist.title}" episodes from the archive!`);
    });

    container.querySelector('#btn-random-15-queue')?.addEventListener('click', () => {
      const fullPool = getFullPoolGuids(activePlaylist);
      const shuffled = [...fullPool].sort(() => Math.random() - 0.5);
      queueGuids = shuffled.slice(0, 15);
      uncheckedSet = new Set();
      persistQueueEdits();
      questState = null;
      render();
      onToast(`🎲 Pulled a fresh random 15 from all ${fullPool.length} "${activePlaylist.title}" episodes!`);
    });

    container.querySelector('#btn-reset-queue')?.addEventListener('click', () => {
      queueGuids = (activePlaylist.episodeGuids || []).filter((g) => epByGuid.has(g));
      uncheckedSet = new Set();
      persistQueueEdits();
      questState = null;
      render();
      onToast('Playlist order & checkboxes reset.');
    });

    container.querySelectorAll('[data-toggle-guid]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const g = chk.getAttribute('data-toggle-guid');
        if (chk.checked) uncheckedSet.delete(g);
        else uncheckedSet.add(g);
        persistQueueEdits();
        questState = null;
        render();
      });
    });

    container.querySelectorAll('[data-play-from]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-play-from'));
        const guid = queueGuids[idx];
        uncheckedSet.delete(guid);
        const checked = getCheckedEpisodes();
        const target = epByGuid.get(guid);
        if (target) {
          playEpisode(target, { queueEpisodes: checked, playlistName: activePlaylist.title });
        }
      });
    });

    container.querySelectorAll('[data-move-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-move-up'));
        if (idx <= 0) return;
        [queueGuids[idx - 1], queueGuids[idx]] = [queueGuids[idx], queueGuids[idx - 1]];
        persistQueueEdits();
        render();
      });
    });

    container.querySelectorAll('[data-move-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-move-down'));
        if (idx >= queueGuids.length - 1) return;
        [queueGuids[idx + 1], queueGuids[idx]] = [queueGuids[idx], queueGuids[idx + 1]];
        persistQueueEdits();
        render();
      });
    });

    container.querySelectorAll('[data-remove-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-idx'));
        queueGuids.splice(idx, 1);
        persistQueueEdits();
        questState = null;
        render();
      });
    });

    container.querySelectorAll('.queue-row[draggable="true"]').forEach((row) => {
      row.addEventListener('dragstart', (e) => {
        dragFromIndex = Number(row.getAttribute('data-q-idx'));
        row.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        row.classList.add('is-drag-over');
      });
      row.addEventListener('dragleave', () => {
        row.classList.remove('is-drag-over');
      });
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('is-drag-over');
        const toIndex = Number(row.getAttribute('data-q-idx'));
        if (dragFromIndex === null || dragFromIndex === toIndex) return;
        const [moved] = queueGuids.splice(dragFromIndex, 1);
        queueGuids.splice(toIndex, 0, moved);
        dragFromIndex = null;
        persistQueueEdits();
        render();
      });
      row.addEventListener('dragend', () => {
        row.classList.remove('is-dragging');
        dragFromIndex = null;
      });
    });
  }

  // Initial load (supports deep links: #pl=<id>, #kw=<word>, #mix=<prefixes>) + community sync
  let pendingCommunityPlId = '';
  if (initialKeyword) {
    buildKeywordPlaylist(initialKeyword);
  } else if (initialMix) {
    const mixPl = buildSharedMixPlaylist(initialMix);
    loadPlaylist(mixPl || activePlaylist, { scroll: Boolean(mixPl) });
  } else if (initialPlaylistId) {
    const targetPl = findPlaylistById(initialPlaylistId);
    if (targetPl) {
      loadPlaylist(targetPl, { scroll: true });
    } else {
      pendingCommunityPlId = initialPlaylistId;
      loadPlaylist(activePlaylist, { scroll: false });
    }
  } else {
    loadPlaylist(activePlaylist, { scroll: false });
  }

  fetchCommunityPlaylists().then((list) => {
    communityPlaylists = list;
    if (pendingCommunityPlId) {
      const found = findPlaylistById(pendingCommunityPlId);
      pendingCommunityPlId = '';
      if (found) {
        loadPlaylist(found, { scroll: true });
        return;
      }
    }
    render();
  });
}
