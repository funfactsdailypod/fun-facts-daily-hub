import { CATEGORIES, SHOW_CONFIG, escapeHtml, formatDuration } from './config.js';
import { renderInlinePlayerHtml } from './player.js';
import { renderLikeBtnHtml } from './likes.js';
import { GroupRoomClient, generateRandomCode, normalizeCode } from './multiplayer.js';
import { renderQrSvg } from './qr.js';
import { getState, recordGroupGamePlayed, recordTriviaAnswer } from './storage.js';

export function mountTriviaView(container, { episodes, initialRoomCode = '', onShareCard, onToast, onConfetti }) {
  const triviaEpisodes = episodes.filter((e) => e.trivia && e.trivia.question && Array.isArray(e.trivia.options));
  const epByGuid = new Map(triviaEpisodes.map((e) => [e.guid, e]));
  const roomClient = new GroupRoomClient();
  roomClient.init();

  let tab = initialRoomCode ? 'friends' : 'solo';

  // Solo Mode state
  let selectedCat = 'ALL';
  let currentSoloEp = null;
  let soloAnswered = false;
  let soloChosen = null;

  // Play with Friends state
  let friendsSub = initialRoomCode ? 'join' : 'hub'; // hub | create | join | room
  let builderSelectionMode = 'random'; // random | category | specific
  let builderCategory = 'ALL';
  let builderCount = 10;
  let builderTimer = 25;
  let builderQuizName = 'Fun Facts Trivia Night';
  let builderSearch = '';
  let builderPickedGuids = [];

  let activeRoom = null;
  let myPlayerId = `p_${Math.random().toString(36).slice(2, 9)}`;
  let myRole = 'player'; // host | player
  let pollInterval = null;
  let timerInterval = null;
  let joinCodeInput = initialRoomCode || '';
  let joinNameInput = getState().profile?.name || '';
  let friendsBonusCredited = false;

  function pickNextSolo() {
    const state = getState();
    const pool = selectedCat === 'ALL'
      ? triviaEpisodes
      : triviaEpisodes.filter((e) => (e.categories || []).includes(selectedCat));
    const unseen = pool.filter((e) => !state.triviaAnsweredGuids.includes(e.guid));
    const source = unseen.length ? unseen : pool;
    const filtered = source.length > 1 && currentSoloEp
      ? source.filter((e) => e.guid !== currentSoloEp.guid)
      : source;
    currentSoloEp = filtered[Math.floor(Math.random() * filtered.length)] || triviaEpisodes[0];
    soloAnswered = false;
    soloChosen = null;
  }

  pickNextSolo();

  function stopRoomLoops() {
    if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  }

  function startRoomLoops() {
    stopRoomLoops();
    pollInterval = setInterval(async () => {
      if (!activeRoom) return;
      const latest = await roomClient.getRoom(activeRoom.code);
      if (latest) {
        const changed = JSON.stringify(latest) !== JSON.stringify(activeRoom);
        activeRoom = latest;
        if (activeRoom.phase === 'final' && !friendsBonusCredited) {
          friendsBonusCredited = true;
          const me = activeRoom.players?.[myPlayerId];
          recordGroupGamePlayed(me?.score || 0);
          onConfetti();
        }
        if (changed) render();
      }
    }, 1500);

    timerInterval = setInterval(() => {
      if (!activeRoom || activeRoom.phase !== 'question') return;
      const rem = Math.max(0, Math.ceil((activeRoom.questionDeadlineAt - Date.now()) / 1000));
      const badge = container.querySelector('#room-countdown');
      if (badge) badge.textContent = `${rem}s`;
      if (rem <= 0 && myRole === 'host') {
        advanceRoomPhase('reveal');
      }
    }, 350);
  }

  async function createHostedRoom() {
    let guids = [];
    if (builderSelectionMode === 'specific') {
      guids = [...builderPickedGuids];
      if (guids.length < 1) {
        onToast('Pick at least 1 specific episode for your custom quiz!');
        return;
      }
    } else {
      const pool = builderSelectionMode === 'category' && builderCategory !== 'ALL'
        ? triviaEpisodes.filter((e) => (e.categories || []).includes(builderCategory))
        : [...triviaEpisodes];
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      guids = shuffled.slice(0, Math.min(builderCount, shuffled.length)).map((e) => e.guid);
    }

    const code = generateRandomCode();
    const hostName = (getState().profile?.name || 'Host').trim();
    myRole = 'host';
    friendsBonusCredited = false;

    const room = {
      code,
      title: builderQuizName.trim() || 'Fun Facts Trivia Night',
      hostId: myPlayerId,
      phase: 'lobby', // lobby | question | reveal | final
      currentIndex: 0,
      timePerQuestionSec: builderTimer,
      questionDeadlineAt: 0,
      questionGuids: guids,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      players: {
        [myPlayerId]: { id: myPlayerId, name: hostName, isHost: true, score: 0, correctCount: 0, answers: {} }
      }
    };

    activeRoom = await roomClient.saveRoom(room);
    recordGroupGamePlayed(0);
    friendsSub = 'room';
    startRoomLoops();
    render();
    onToast(`🎉 Room ${code} created! Share the code or QR with friends.`);
  }

  async function joinExistingRoom() {
    const code = normalizeCode(joinCodeInput);
    const name = joinNameInput.trim() || 'Player';
    if (!code) {
      onToast('Enter a 6-character room code to join.');
      return;
    }
    const existing = await roomClient.getRoom(code);
    if (!existing) {
      onToast(`Room "${code}" not found — check the code with your host!`);
      return;
    }
    myRole = existing.hostId === myPlayerId ? 'host' : 'player';
    friendsBonusCredited = false;
    existing.players = existing.players || {};
    existing.players[myPlayerId] = existing.players[myPlayerId] || {
      id: myPlayerId,
      name,
      isHost: false,
      score: 0,
      correctCount: 0,
      answers: {}
    };
    existing._lastUpdateRole = 'player';
    activeRoom = await roomClient.saveRoom(existing);
    recordGroupGamePlayed(0);
    friendsSub = 'room';
    startRoomLoops();
    render();
    onToast(`Joined "${activeRoom.title}"!`);
  }

  async function advanceRoomPhase(nextPhase) {
    if (!activeRoom || myRole !== 'host') return;
    activeRoom._lastUpdateRole = 'host';
    if (nextPhase === 'question') {
      activeRoom.phase = 'question';
      activeRoom.questionDeadlineAt = Date.now() + (activeRoom.timePerQuestionSec || 25) * 1000;
    } else if (nextPhase === 'reveal') {
      activeRoom.phase = 'reveal';
    } else if (nextPhase === 'next') {
      if (activeRoom.currentIndex + 1 >= activeRoom.questionGuids.length) {
        activeRoom.phase = 'final';
      } else {
        activeRoom.currentIndex += 1;
        activeRoom.phase = 'question';
        activeRoom.questionDeadlineAt = Date.now() + (activeRoom.timePerQuestionSec || 25) * 1000;
      }
    }
    activeRoom = await roomClient.saveRoom(activeRoom);
    render();
  }

  async function submitFriendsAnswer(optIdx) {
    if (!activeRoom || activeRoom.phase !== 'question') return;
    const qIdx = activeRoom.currentIndex;
    const me = activeRoom.players?.[myPlayerId];
    if (!me || me.answers?.[String(qIdx)]) return;
    const ep = epByGuid.get(activeRoom.questionGuids[qIdx]);
    if (!ep) return;
    const correct = optIdx === ep.trivia.correctIndex;
    me.answers[String(qIdx)] = {
      optionIndex: optIdx,
      correct,
      answeredAt: Date.now()
    };
    activeRoom._lastUpdateRole = 'player';
    activeRoom = await roomClient.saveRoom(activeRoom);
    render();
  }

  function renderSolo() {
    const state = getState();
    const ep = currentSoloEp;
    const t = ep.trivia;
    const letters = ['A', 'B', 'C', 'D'];
    const pool = selectedCat === 'ALL' ? triviaEpisodes : triviaEpisodes.filter((e) => (e.categories || []).includes(selectedCat));
    const unseenCount = pool.filter((e) => !state.triviaAnsweredGuids.includes(e.guid)).length;

    return `
      <div class="region-pills" id="trivia-cat-pills">
        ${CATEGORIES.map((c) => `
          <button type="button" class="region-pill ${selectedCat === c.id ? 'is-active' : ''}" data-trivia-cat="${escapeHtml(c.id)}">
            ${c.icon} ${escapeHtml(c.label)}
          </button>
        `).join('')}
      </div>

      <div class="card card--warm">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="cat-badge" style="background:var(--sun-soft);">${escapeHtml(ep.primaryCategory)}</span>
            <span style="font-size:0.82rem;color:var(--ink-muted);font-weight:700;">${unseenCount} unseen in this topic</span>
          </div>
          <span class="mono-time" style="color:var(--orange);font-weight:700;">+100 pts per right answer</span>
        </div>

        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" style="width:58px;height:58px;border-radius:12px;object-fit:cover;flex-shrink:0;" />
          <div>
            <div style="font-size:0.76rem;font-weight:800;text-transform:uppercase;color:var(--teal);">Episode Archive Question</div>
            <div style="font-weight:700;font-size:0.95rem;">${escapeHtml(ep.title)}</div>
          </div>
        </div>

        <h2 style="font-size:clamp(1.25rem, 2.2vw, 1.55rem);line-height:1.32;">${escapeHtml(t.question)}</h2>

        <div class="trivia-options">
          ${t.options.map((opt, idx) => {
            let cls = 'option-btn';
            if (soloAnswered) {
              if (idx === t.correctIndex) cls += ' is-correct';
              else if (idx === soloChosen) cls += ' is-wrong';
            }
            return `
              <button type="button" class="${cls}" data-solo-opt="${idx}" ${soloAnswered ? 'disabled' : ''}>
                <span class="option-letter">${letters[idx]}</span>
                <span>${escapeHtml(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${soloAnswered ? `
          <div class="reveal-panel">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
              <strong style="font-size:1.05rem;">
                ${soloChosen === t.correctIndex ? '🎉 Spot on! +100 Universal Points' : '💡 Nice try! Here’s the real fun fact:'}
              </strong>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${renderLikeBtnHtml(ep.guid, 'fact')}
                <button type="button" class="btn btn--share" id="btn-share-solo-trivia">📣 Share Fact</button>
              </div>
            </div>
            <p style="margin:0;color:var(--ink-soft);font-size:0.94rem;">${escapeHtml(t.explanation)}</p>
            ${renderInlinePlayerHtml(ep, { compact: true, cueSeconds: t.cueSeconds, label: 'Hear it in the episode' })}
            <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:4px;">
              <button type="button" class="btn btn--primary" id="btn-next-solo-trivia">⚡ Next Random Question →</button>
            </div>
          </div>
        ` : `
          <div style="margin-top:16px;display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn--ghost btn--sm" id="btn-skip-solo-trivia">Skip to Another Question →</button>
          </div>
        `}
      </div>
    `;
  }

  function renderFriends() {
    if (friendsSub === 'hub') {
      return `
        <div class="playlist-tools-row">
          <div class="card card--warm">
            <div class="page-eyebrow">👑 Moderator / Host</div>
            <h3 style="font-size:1.35rem;margin-bottom:6px;">Host a Live Trivia Match</h3>
            <p style="color:var(--ink-soft);font-size:0.9rem;margin:0 0 16px;">
              Pick specific episodes, choose a category, or roll a random mix. Share a 6-character code or QR code so friends &amp; family can join on their phones!
            </p>
            <button type="button" class="btn btn--primary" id="btn-friends-go-create">✨ Create Game Room</button>
          </div>

          <div class="card">
            <div class="page-eyebrow" style="background:var(--teal-soft);color:#006d60;">🎟️ Join Match</div>
            <h3 style="font-size:1.35rem;margin-bottom:6px;">Join with a Room Code</h3>
            <p style="color:var(--ink-soft);font-size:0.9rem;margin:0 0 14px;">
              Got a 6-letter code from your moderator? Hop in and compete for speed bonuses!
            </p>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <input type="text" class="text-input" id="join-name-input" value="${escapeHtml(joinNameInput)}" placeholder="Your display name" />
              <div class="input-row">
                <input type="text" class="text-input" id="join-code-input" value="${escapeHtml(joinCodeInput)}" placeholder="Room code (e.g. X7K9P2)" style="text-transform:uppercase;font-family:var(--font-mono);" />
                <button type="button" class="btn btn--teal" id="btn-friends-join">Join</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (friendsSub === 'create') {
      const q = builderSearch.trim().toLowerCase();
      const searchList = q
        ? triviaEpisodes.filter((e) => `${e.title || ''} ${e.topic || ''} ${(e.categories || []).join(' ')}`.toLowerCase().includes(q)).slice(0, 35)
        : triviaEpisodes.slice(0, 25);

      return `
        <div class="card card--warm">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
            <h3 style="font-size:1.35rem;">🛠️ Moderator Setup</h3>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-friends-back">← Back</button>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;">
            <div class="form-field" style="margin:0;">
              <label class="form-label">Game Title</label>
              <input type="text" class="text-input" id="fr-title" value="${escapeHtml(builderQuizName)}" />
            </div>
            <div class="form-field" style="margin:0;">
              <label class="form-label">Seconds per Question</label>
              <select class="select-input" id="fr-timer">
                ${[15, 20, 25, 30, 45, 60].map((s) => `<option value="${s}" ${builderTimer === s ? 'selected' : ''}>${s} seconds</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="form-field">
            <label class="form-label">How should questions be selected?</label>
            <div class="region-pills" style="margin:0;">
              <button type="button" class="region-pill ${builderSelectionMode === 'random' ? 'is-active' : ''}" data-sel-mode="random">🎲 Random Mix</button>
              <button type="button" class="region-pill ${builderSelectionMode === 'category' ? 'is-active' : ''}" data-sel-mode="category">📚 By Category</button>
              <button type="button" class="region-pill ${builderSelectionMode === 'specific' ? 'is-active' : ''}" data-sel-mode="specific">🎯 Pick Specific Questions</button>
            </div>
          </div>

          ${builderSelectionMode !== 'specific' ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;">
              ${builderSelectionMode === 'category' ? `
                <div class="form-field" style="margin:0;">
                  <label class="form-label">Category</label>
                  <select class="select-input" id="fr-cat">
                    ${CATEGORIES.map((c) => `<option value="${escapeHtml(c.id)}" ${builderCategory === c.id ? 'selected' : ''}>${c.icon} ${escapeHtml(c.label)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              <div class="form-field" style="margin:0;">
                <label class="form-label">Number of Questions</label>
                <select class="select-input" id="fr-count">
                  ${[5, 10, 15, 20].map((n) => `<option value="${n}" ${builderCount === n ? 'selected' : ''}>${n} questions</option>`).join('')}
                </select>
              </div>
            </div>
          ` : `
            <div style="margin-bottom:16px;">
              <input type="text" class="text-input" id="fr-search" value="${escapeHtml(builderSearch)}" placeholder="Search episodes to hand-pick specific questions..." />
              <div style="font-size:0.82rem;font-weight:700;color:var(--teal);margin-top:8px;">Selected questions: ${builderPickedGuids.length}</div>
              <div class="picker-scroll">
                ${searchList.map((ep) => {
                  const picked = builderPickedGuids.includes(ep.guid);
                  return `
                    <div class="queue-row" style="padding:8px 10px;">
                      <div class="queue-info">
                        <div class="queue-title" style="font-size:0.85rem;">${escapeHtml(ep.title)}</div>
                        <div class="queue-sub">${escapeHtml(ep.trivia.question)}</div>
                      </div>
                      <button type="button" class="btn btn--sm ${picked ? 'btn--teal' : 'btn--ghost'}" data-fr-pick="${escapeHtml(ep.guid)}">
                        ${picked ? '✓ Picked' : '＋ Pick'}
                      </button>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `}

          <button type="button" class="btn btn--primary" id="btn-launch-room">🚀 Open Live Lobby &amp; Get Invite Code</button>
        </div>
      `;
    }

    if (friendsSub === 'join') {
      return `
        <div class="card card--warm" style="max-width:520px;margin:0 auto;">
          <h3 style="font-size:1.35rem;margin-bottom:10px;">🎟️ Join Play with Friends</h3>
          <div class="form-field">
            <label class="form-label">Your Display Name</label>
            <input type="text" class="text-input" id="join-name-input" value="${escapeHtml(joinNameInput)}" placeholder="e.g. Trivia Star" />
          </div>
          <div class="form-field">
            <label class="form-label">Room Code</label>
            <input type="text" class="text-input" id="join-code-input" value="${escapeHtml(joinCodeInput)}" style="text-transform:uppercase;font-family:var(--font-mono);font-size:1.1rem;" />
          </div>
          <div style="display:flex;gap:10px;">
            <button type="button" class="btn btn--teal" id="btn-friends-join">Join Match →</button>
            <button type="button" class="btn btn--ghost" id="btn-friends-back">Back</button>
          </div>
        </div>
      `;
    }

    // Active Live Room
    const room = activeRoom;
    const players = Object.values(room.players || {}).sort((a, b) => (b.score || 0) - (a.score || 0));
    const shareUrl = `${roomClient.getShareBaseUrl()}?room=${room.code}`;
    let qrSvg = '';
    try { qrSvg = renderQrSvg(shareUrl); } catch { qrSvg = ''; }

    if (room.phase === 'lobby') {
      return `
        <div class="card card--warm" style="text-align:center;">
          <div class="page-eyebrow">🤝 Live Lobby • ${room.questionGuids.length} Questions</div>
          <h2 style="font-size:1.7rem;">${escapeHtml(room.title)}</h2>
          <div style="font-family:var(--font-mono);font-size:2rem;font-weight:700;letter-spacing:0.15em;color:var(--orange);margin:10px 0;">
            ${escapeHtml(room.code)}
          </div>
          ${qrSvg ? `<div class="qr-frame">${qrSvg}</div>` : ''}
          <div style="margin:12px 0;">
            <button type="button" class="btn btn--ghost btn--sm" id="btn-copy-room-link">📋 Copy Invite Link</button>
          </div>
          <div style="max-width:420px;margin:18px auto;text-align:left;">
            <h4 style="margin-bottom:8px;">Players Joined (${players.length})</h4>
            ${players.map((p) => `
              <div class="leaderboard-row">
                <span>${p.isHost ? '👑' : '🎮'} <strong>${escapeHtml(p.name)}</strong></span>
                <span class="cat-badge">Ready</span>
              </div>
            `).join('')}
          </div>
          <div style="display:flex;justify-content:center;gap:10px;margin-top:16px;">
            ${myRole === 'host'
              ? `<button type="button" class="btn btn--primary" id="btn-room-start">▶ Start Question 1</button>`
              : `<span class="cat-badge" style="padding:10px 16px;">⏳ Waiting for host to start...</span>`}
            <button type="button" class="btn btn--ghost" id="btn-leave-room">Leave</button>
          </div>
        </div>
      `;
    }

    if (room.phase === 'final') {
      return `
        <div class="card card--warm" style="text-align:center;">
          <div class="page-eyebrow">🏆 Final Standings</div>
          <h2 style="font-size:1.75rem;margin-bottom:16px;">${escapeHtml(room.title)}</h2>
          <div style="max-width:480px;margin:0 auto 18px;text-align:left;">
            ${players.map((p, idx) => `
              <div class="leaderboard-row ${idx === 0 ? 'leaderboard-row--top' : ''}">
                <span><strong>#${idx + 1}</strong> ${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '⭐'} ${escapeHtml(p.name)}</span>
                <span class="mono-time" style="color:var(--ink);font-size:0.95rem;">${p.score} pts (${p.correctCount}/${room.questionGuids.length})</span>
              </div>
            `).join('')}
          </div>
          <button type="button" class="btn btn--primary" id="btn-leave-room">Done &amp; Return</button>
        </div>
      `;
    }

    // Question or Reveal phase
    const qIdx = room.currentIndex;
    const ep = epByGuid.get(room.questionGuids[qIdx]) || triviaEpisodes[0];
    const t = ep.trivia;
    const me = room.players?.[myPlayerId];
    const myAns = me?.answers?.[String(qIdx)];
    const letters = ['A', 'B', 'C', 'D'];
    const rem = Math.max(0, Math.ceil((room.questionDeadlineAt - Date.now()) / 1000));

    return `
      <div class="card card--warm">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
          <span class="cat-badge">Question ${qIdx + 1} of ${room.questionGuids.length} • Room ${escapeHtml(room.code)}</span>
          ${room.phase === 'question'
            ? `<span class="cat-badge" style="background:var(--ink);color:var(--sun);" id="room-countdown">⏱ ${rem}s</span>`
            : `<span class="cat-badge" style="background:var(--teal-soft);color:#006d60;">Answer Revealed</span>`}
        </div>
        <h2 style="font-size:1.35rem;">${escapeHtml(t.question)}</h2>
        <div class="trivia-options">
          ${t.options.map((opt, idx) => {
            let cls = 'option-btn';
            if (room.phase === 'reveal') {
              if (idx === t.correctIndex) cls += ' is-correct';
              else if (myAns && myAns.optionIndex === idx) cls += ' is-wrong';
            } else if (myAns && myAns.optionIndex === idx) {
              cls += ' is-correct';
            }
            return `
              <button type="button" class="${cls}" data-room-opt="${idx}" ${room.phase !== 'question' || myAns ? 'disabled' : ''}>
                <span class="option-letter">${letters[idx]}</span>
                <span>${escapeHtml(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${myAns && room.phase === 'question' ? `<p style="margin:14px 0 0;font-weight:700;color:var(--teal);">✓ Answer locked in! Waiting for timer or host...</p>` : ''}

        ${room.phase === 'reveal' ? `
          <div class="reveal-panel">
            <strong>💡 Explanation</strong>
            <p style="margin:0;color:var(--ink-soft);">${escapeHtml(t.explanation)}</p>
            <h4 style="margin-top:6px;">Live Standings</h4>
            ${players.slice(0, 5).map((p, idx) => `
              <div class="leaderboard-row ${idx === 0 ? 'leaderboard-row--top' : ''}">
                <span>#${idx + 1} ${escapeHtml(p.name)}</span>
                <span class="mono-time" style="color:var(--ink);">${p.score} pts</span>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${myRole === 'host' ? `
          <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;">
            ${room.phase === 'question'
              ? `<button type="button" class="btn btn--ink" id="btn-room-reveal">Reveal Answer Now</button>`
              : `<button type="button" class="btn btn--primary" id="btn-room-next">${qIdx + 1 >= room.questionGuids.length ? '🏆 Show Final Standings' : 'Next Question →'}</button>`}
            <button type="button" class="btn btn--ghost btn--sm" id="btn-leave-room">End Match</button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function render() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">⚡ Curated Archive Edition</div>
          <h1 class="page-title">Trivia Challenge</h1>
          <p class="page-desc">Test your curiosity with ${triviaEpisodes.length} hand-curated archive questions in Solo Mode, or host a live Play with Friends match choosing specific episodes, categories, or random picks.</p>
        </div>
        <div class="mode-switcher">
          <button type="button" class="mode-tab ${tab === 'solo' ? 'is-active' : ''}" data-trivia-tab="solo">☀️ Solo Archive</button>
          <button type="button" class="mode-tab ${tab === 'friends' ? 'is-active' : ''}" data-trivia-tab="friends">🤝 Play with Friends</button>
        </div>
      </div>
      <div id="trivia-body">${tab === 'solo' ? renderSolo() : renderFriends()}</div>
    `;

    bindEvents();
  }

  function bindEvents() {
    container.querySelectorAll('[data-trivia-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tab = btn.getAttribute('data-trivia-tab');
        if (tab === 'solo') stopRoomLoops();
        render();
      });
    });

    if (tab === 'solo') {
      container.querySelectorAll('[data-trivia-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedCat = btn.getAttribute('data-trivia-cat');
          pickNextSolo();
          render();
        });
      });

      container.querySelectorAll('[data-solo-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (soloAnswered) return;
          const idx = Number(btn.getAttribute('data-solo-opt'));
          soloAnswered = true;
          soloChosen = idx;
          const ok = idx === currentSoloEp.trivia.correctIndex;
          recordTriviaAnswer(currentSoloEp.guid, ok);
          if (ok) onConfetti();
          render();
        });
      });

      container.querySelector('#btn-next-solo-trivia')?.addEventListener('click', () => {
        pickNextSolo();
        render();
      });
      container.querySelector('#btn-skip-solo-trivia')?.addEventListener('click', () => {
        pickNextSolo();
        render();
      });
      container.querySelector('#btn-share-solo-trivia')?.addEventListener('click', () => {
        const ep = currentSoloEp;
        onShareCard({
          kind: 'fact',
          episodeGuid: ep.guid,
          badge: `⚡ TRIVIA • ${ep.primaryCategory.toUpperCase()}`,
          title: ep.trivia.question,
          body: ep.trivia.explanation,
          footer: `From: ${ep.title}`,
          shareText: `⚡ Fun Facts Daily Trivia!\n\nQ: ${ep.trivia.question}\n💡 ${ep.trivia.explanation}\n\n🎧 ${ep.title}`
        });
      });
    } else {
      container.querySelector('#btn-friends-go-create')?.addEventListener('click', () => {
        friendsSub = 'create';
        render();
      });
      container.querySelector('#btn-friends-back')?.addEventListener('click', () => {
        friendsSub = 'hub';
        render();
      });
      container.querySelector('#join-name-input')?.addEventListener('input', (e) => { joinNameInput = e.target.value; });
      container.querySelector('#join-code-input')?.addEventListener('input', (e) => { joinCodeInput = e.target.value; });
      container.querySelector('#btn-friends-join')?.addEventListener('click', joinExistingRoom);

      container.querySelector('#fr-title')?.addEventListener('input', (e) => { builderQuizName = e.target.value; });
      container.querySelector('#fr-timer')?.addEventListener('change', (e) => { builderTimer = Number(e.target.value); });
      container.querySelector('#fr-cat')?.addEventListener('change', (e) => { builderCategory = e.target.value; });
      container.querySelector('#fr-count')?.addEventListener('change', (e) => { builderCount = Number(e.target.value); });
      container.querySelector('#fr-search')?.addEventListener('input', (e) => {
        builderSearch = e.target.value;
        render();
        const inp = container.querySelector('#fr-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      });

      container.querySelectorAll('[data-sel-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          builderSelectionMode = btn.getAttribute('data-sel-mode');
          render();
        });
      });

      container.querySelectorAll('[data-fr-pick]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const g = btn.getAttribute('data-fr-pick');
          if (builderPickedGuids.includes(g)) builderPickedGuids = builderPickedGuids.filter((x) => x !== g);
          else builderPickedGuids.push(g);
          render();
        });
      });

      container.querySelector('#btn-launch-room')?.addEventListener('click', createHostedRoom);
      container.querySelector('#btn-copy-room-link')?.addEventListener('click', async () => {
        const shareUrl = `${roomClient.getShareBaseUrl()}?room=${activeRoom.code}`;
        try {
          await navigator.clipboard.writeText(shareUrl);
          onToast('📋 Invite link copied to clipboard!');
        } catch {
          onToast(`Room Code: ${activeRoom.code}`);
        }
      });
      container.querySelector('#btn-room-start')?.addEventListener('click', () => advanceRoomPhase('question'));
      container.querySelector('#btn-room-reveal')?.addEventListener('click', () => advanceRoomPhase('reveal'));
      container.querySelector('#btn-room-next')?.addEventListener('click', () => advanceRoomPhase('next'));
      container.querySelector('#btn-leave-room')?.addEventListener('click', () => {
        stopRoomLoops();
        activeRoom = null;
        friendsSub = 'hub';
        render();
      });
      container.querySelectorAll('[data-room-opt]').forEach((btn) => {
        btn.addEventListener('click', () => submitFriendsAnswer(Number(btn.getAttribute('data-room-opt'))));
      });
    }
  }

  render();

  return () => {
    stopRoomLoops();
  };
}
