import { SHOW_CONFIG, escapeHtml, formatDuration } from './config.js';
import { playEpisode } from './player.js';
import { renderLikeBtnHtml } from './likes.js';
import {
  deleteCustomPlaylist,
  getPlaylistOverride,
  getState,
  recordPlaylistScorecard,
  saveCustomPlaylist,
  savePlaylistOverride
} from './storage.js';

export function mountPlaylistsView(container, { episodes, playlistsData, onShareCard, onToast, onConfetti }) {
  const epByGuid = new Map(episodes.map((e) => [e.guid, e]));

  let activePlaylist = playlistsData.vibes[0] || playlistsData.categories[0];
  let queueGuids = [];
  let uncheckedSet = new Set();
  let dragFromIndex = null;

  // Custom builder state
  let builderOpen = false;
  let builderTitle = '';
  let builderQuery = '';
  let builderSelectedGuids = [];

  // Playlist Trivia Quest state
  let questState = null;

  function loadPlaylist(pl) {
    activePlaylist = pl;
    const override = getPlaylistOverride(pl.id);
    if (override && Array.isArray(override.orderGuids) && override.orderGuids.length) {
      queueGuids = override.orderGuids.filter((g) => epByGuid.has(g));
      uncheckedSet = new Set(override.uncheckedGuids || []);
    } else {
      queueGuids = (pl.episodeGuids || []).filter((g) => epByGuid.has(g));
      uncheckedSet = new Set();
    }
    questState = null;
    render();
    const detail = container.querySelector('#active-playlist-section');
    if (detail) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      results: [], // array of booleans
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

  function render() {
    const state = getState();
    const customPlaylists = state.customPlaylists || [];
    const likedGuids = (state.likedGuids || []).filter((g) => epByGuid.has(g));
    const likedPlaylist = {
      id: 'liked-favorites',
      title: 'My Liked Favorites',
      icon: '❤️',
      color: '#FF4D6D',
      type: 'liked',
      tagline: 'Every fact, tip, and episode you’ve hearted across the site—ready to play & quiz!',
      episodeGuids: likedGuids
    };
    const checkedCount = getCheckedEpisodes().length;
    const fullPoolGuids = getFullPoolGuids(activePlaylist);
    const hasArchivePool = fullPoolGuids.length > 15;
    const remainingToLoad = fullPoolGuids.filter((g) => !queueGuids.includes(g)).length;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">🎧 Curated &amp; Custom Queues</div>
          <h1 class="page-title">Podcast Playlists</h1>
          <p class="page-desc">Pick an instant category or vibe playlist, spin up an instant keyword mix, or build your own reorderable custom queue—then finish with a Playlist Trivia Quest!</p>
        </div>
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
          <p style="margin:0 0 12px;font-size:0.86rem;color:var(--ink-soft);">Search all ${episodes.length} episodes, hand-pick favorites, reorder by dragging, and save to your device.</p>
          <button type="button" class="btn btn--ink" id="btn-toggle-builder">
            ${builderOpen ? '✕ Close Playlist Builder' : '＋ Create Custom Playlist'}
          </button>
        </div>
      </div>

      ${
        builderOpen
          ? `
        <div class="card card--accent-top" style="margin-bottom:24px;" id="custom-builder-card">
          <h3 style="font-size:1.2rem;margin-bottom:12px;">✨ New Custom Playlist</h3>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">
            <input type="text" class="text-input" id="builder-title" value="${escapeHtml(builderTitle)}" placeholder="Playlist name (e.g. Road Trip Favorites)" />
            <input type="text" class="text-input" id="builder-search" value="${escapeHtml(builderQuery)}" placeholder="Search ${episodes.length} episodes to add..." />
          </div>
          <div style="font-size:0.82rem;font-weight:700;color:var(--teal);margin-bottom:6px;">
            Selected episodes: ${builderSelectedGuids.length}
          </div>
          <div class="picker-scroll" id="builder-results"></div>
          <div style="display:flex;gap:10px;margin-top:14px;">
            <button type="button" class="btn btn--primary" id="btn-save-custom-pl">💾 Save &amp; Open Playlist</button>
            <button type="button" class="btn btn--ghost" id="btn-cancel-custom-pl">Cancel</button>
          </div>
        </div>
      `
          : ''
      }

      <h2 class="section-heading">❤️ Your Liked &amp; Saved Playlists</h2>
      <div class="playlist-cards-grid">
        <button type="button" class="playlist-tile ${activePlaylist?.id === 'liked-favorites' ? 'is-active' : ''}" style="--tile-color:#FF4D6D" data-open-pl="liked:liked-favorites">
          <span class="playlist-tile__icon">❤️</span>
          <div class="playlist-tile__title">My Liked Favorites</div>
          <div class="playlist-tile__meta">${likedGuids.length ? `${likedGuids.length} liked episode${likedGuids.length === 1 ? '' : 's'} ready to play!` : 'Tap ❤️ on any card across the site to build this playlist!'}</div>
        </button>
        ${customPlaylists
          .map(
            (pl) => `
          <button type="button" class="playlist-tile ${activePlaylist?.id === pl.id ? 'is-active' : ''}" style="--tile-color:${pl.color || '#FF7A00'}" data-open-pl="custom:${escapeHtml(pl.id)}">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="playlist-tile__icon">⭐</span>
              <span class="queue-icon-btn queue-icon-btn--danger" data-del-custom="${escapeHtml(pl.id)}" title="Delete playlist">🗑</span>
            </div>
            <div class="playlist-tile__title">${escapeHtml(pl.title)}</div>
            <div class="playlist-tile__meta">${pl.episodeGuids.length} episodes</div>
          </button>
        `
          )
          .join('')}
      </div>

      <h2 class="section-heading">✨ Offbeat &amp; Vibe Playlists</h2>
      <div class="playlist-cards-grid">
        ${playlistsData.vibes
          .map(
            (pl) => `
          <button type="button" class="playlist-tile ${activePlaylist?.id === pl.id ? 'is-active' : ''}" style="--tile-color:${pl.color}" data-open-pl="vibe:${escapeHtml(pl.id)}">
            <span class="playlist-tile__icon">${pl.icon}</span>
            <div class="playlist-tile__title">${escapeHtml(pl.title)}</div>
            <div class="playlist-tile__meta">${pl.episodeGuids.length} episodes • ${escapeHtml(pl.tagline)}</div>
          </button>
        `
          )
          .join('')}
      </div>

      <h2 class="section-heading">📚 Instant Category Playlists</h2>
      <div class="playlist-cards-grid">
        ${playlistsData.categories
          .map(
            (pl) => `
          <button type="button" class="playlist-tile ${activePlaylist?.id === pl.id ? 'is-active' : ''}" style="--tile-color:${pl.color}" data-open-pl="cat:${escapeHtml(pl.id)}">
            <span class="playlist-tile__icon">${pl.icon}</span>
            <div class="playlist-tile__title">${escapeHtml(pl.title)}</div>
            <div class="playlist-tile__meta">${pl.episodeGuids.length} queued (${pl.totalMatching} in archive)</div>
          </button>
        `
          )
          .join('')}
      </div>

      <!-- Active Playlist Queue -->
      <section class="playlist-detail" id="active-playlist-section">
        <div class="card card--warm">
          <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:16px;">
            <div>
              <div class="page-eyebrow">${activePlaylist.icon || '🎧'} Active Playlist</div>
              <h2 style="font-size:1.6rem;">${escapeHtml(activePlaylist.title)}</h2>
              <p style="margin:4px 0 0;color:var(--ink-soft);font-size:0.9rem;">
                ${escapeHtml(activePlaylist.tagline || '')} — Drag rows to reorder, uncheck any episode to skip it, or remove it from the queue.
              </p>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <button type="button" class="btn btn--primary" id="btn-play-queue">▶ Play Checked (${checkedCount})</button>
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
    container.querySelector('#keyword-playlist-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = container.querySelector('#keyword-playlist-input')?.value || '';
      buildKeywordPlaylist(val);
    });

    container.querySelector('#btn-toggle-builder')?.addEventListener('click', () => {
      builderOpen = !builderOpen;
      render();
    });

    if (builderOpen) {
      container.querySelector('#builder-title')?.addEventListener('input', (e) => {
        builderTitle = e.target.value;
      });
      container.querySelector('#builder-search')?.addEventListener('input', (e) => {
        builderQuery = e.target.value;
        renderBuilderResults();
      });
      container.querySelector('#btn-cancel-custom-pl')?.addEventListener('click', () => {
        builderOpen = false;
        render();
      });
      container.querySelector('#btn-save-custom-pl')?.addEventListener('click', () => {
        if (!builderSelectedGuids.length) {
          onToast('Add at least 1 episode to your custom playlist!');
          return;
        }
        const customPl = {
          id: `custom-${Date.now()}`,
          title: builderTitle.trim() || 'My Fun Facts Mix',
          icon: '⭐',
          color: '#FF7A00',
          type: 'custom',
          tagline: 'Your custom handcrafted episode playlist.',
          episodeGuids: [...builderSelectedGuids]
        };
        saveCustomPlaylist(customPl);
        builderOpen = false;
        builderTitle = '';
        builderQuery = '';
        builderSelectedGuids = [];
        onToast(`Saved "${customPl.title}"!`);
        loadPlaylist(customPl);
      });
    }

    container.querySelectorAll('[data-del-custom]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = el.getAttribute('data-del-custom');
        deleteCustomPlaylist(id);
        onToast('Custom playlist removed.');
        if (activePlaylist?.id === id) {
          loadPlaylist(playlistsData.vibes[0]);
        } else {
          render();
        }
      });
    });

    container.querySelectorAll('[data-open-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [kind, id] = btn.getAttribute('data-open-pl').split(':');
        let pl = null;
        if (kind === 'liked') {
          const likedGuids = (getState().likedGuids || []).filter((g) => epByGuid.has(g));
          if (!likedGuids.length) {
            onToast('Tap the ❤️ button on any fact, tip, or episode to add it to your Liked Favorites!');
            return;
          }
          activePlaylist = {
            id: 'liked-favorites',
            title: 'My Liked Favorites',
            icon: '❤️',
            color: '#FF4D6D',
            type: 'liked',
            tagline: 'Every fact, tip, and episode you’ve hearted across the site.',
            episodeGuids: likedGuids
          };
          queueGuids = [...likedGuids];
          uncheckedSet = new Set();
          questState = null;
          render();
          container.querySelector('#active-playlist-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        if (kind === 'vibe') pl = playlistsData.vibes.find((p) => p.id === id);
        else if (kind === 'cat') pl = playlistsData.categories.find((p) => p.id === id);
        else if (kind === 'custom') pl = (getState().customPlaylists || []).find((p) => p.id === id);
        if (pl) loadPlaylist(pl);
      });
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

    // Checkboxes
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

    // Play from row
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

    // Move up / down / remove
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

    // Drag and Drop reordering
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

  // Initial load
  loadPlaylist(activePlaylist);
}
