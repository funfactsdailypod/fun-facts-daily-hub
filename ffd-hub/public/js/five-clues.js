import { SHOW_CONFIG, escapeHtml } from './config.js';
import { pauseGlobalAudio, renderInlinePlayerHtml } from './player.js';
import { renderLikeBtnHtml } from './likes.js';
import { getState, recordFiveCluesResult } from './storage.js';

const CLUE_POINTS = [500, 400, 300, 200, 100];

function normalizeGuess(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/^(the|a|an|your|fun facts about)\s+/gi, '')
    .replace(/[^a-z0-9]/g, '');
}

function isGuessCorrect(guess, puzzle) {
  const clean = normalizeGuess(guess);
  if (clean.length < 2) return false;
  const accepted = [puzzle.topic, ...(puzzle.aliases || [])].map(normalizeGuess).filter(Boolean);
  for (const ans of accepted) {
    if (clean === ans) return true;
    // Allow minor plural / substring closeness for longer multi-word topics
    if (ans.length >= 5 && (clean === ans + 's' || ans === clean + 's')) return true;
    if (ans.length >= 6 && clean.length >= ans.length - 1 && (clean.includes(ans) || ans.includes(clean))) {
      return true;
    }
  }
  return false;
}

export function mountFiveCluesView(container, { puzzles, episodes, onShareCard, onToast, onConfetti }) {
  const epByGuid = new Map(episodes.map((e) => [e.guid, e]));
  let currentPuzzle = null;
  let revealedClues = 1; // 1..5
  let guesses = [];
  let status = 'playing'; // playing | won | lost
  let earnedPoints = 0;

  // Dedicated 15-second teaser clip audio for Clue 4
  let teaserAudio = null;
  let teaserStopTimer = null;
  let teaserPlaying = false;

  function stopTeaser() {
    if (teaserStopTimer) {
      clearTimeout(teaserStopTimer);
      teaserStopTimer = null;
    }
    if (teaserAudio) {
      teaserAudio.pause();
      teaserAudio = null;
    }
    teaserPlaying = false;
  }

  function playTeaserClip() {
    if (!currentPuzzle?.audioUrl) return;
    if (teaserPlaying) {
      stopTeaser();
      render();
      return;
    }
    pauseGlobalAudio();
    stopTeaser();
    teaserAudio = new Audio(currentPuzzle.audioUrl);
    const startAt = Number(currentPuzzle.cueSeconds || 120);
    teaserPlaying = true;
    render();
    teaserAudio.addEventListener('loadedmetadata', () => {
      if (!teaserAudio) return;
      try {
        teaserAudio.currentTime = Math.min(startAt, Math.max(0, (teaserAudio.duration || startAt + 20) - 20));
      } catch {
        // ignore
      }
      teaserAudio.play().catch(() => {});
    });
    teaserAudio.play().catch(() => {});
    teaserStopTimer = setTimeout(() => {
      stopTeaser();
      render();
    }, 15000);
  }

  function pickNextPuzzle() {
    stopTeaser();
    const solved = new Set(getState().fiveCluesSolvedGuids || []);
    const featured = puzzles.filter((p) => p.featured && !solved.has(p.guid));
    const unseen = puzzles.filter((p) => !solved.has(p.guid));
    const pool = featured.length ? featured : (unseen.length ? unseen : puzzles);
    const filtered = pool.length > 1 && currentPuzzle ? pool.filter((p) => p.guid !== currentPuzzle.guid) : pool;
    currentPuzzle = filtered[Math.floor(Math.random() * filtered.length)] || puzzles[0];
    revealedClues = 1;
    guesses = [];
    status = 'playing';
    earnedPoints = 0;
    render();
  }

  function submitGuess(raw) {
    if (status !== 'playing') return;
    const text = String(raw || '').trim();
    if (!text) return;
    if (isGuessCorrect(text, currentPuzzle)) {
      status = 'won';
      earnedPoints = CLUE_POINTS[revealedClues - 1] || 100;
      guesses.push({ text, correct: true, clueNum: revealedClues });
      stopTeaser();
      recordFiveCluesResult(currentPuzzle.guid, true, earnedPoints);
      onConfetti();
      render();
    } else {
      guesses.push({ text, correct: false, clueNum: revealedClues });
      if (revealedClues >= 5) {
        status = 'lost';
        stopTeaser();
        recordFiveCluesResult(currentPuzzle.guid, false, 0);
      } else {
        revealedClues += 1;
      }
      render();
    }
  }

  function revealNextClue() {
    if (status !== 'playing') return;
    if (revealedClues >= 5) {
      status = 'lost';
      stopTeaser();
      recordFiveCluesResult(currentPuzzle.guid, false, 0);
    } else {
      revealedClues += 1;
    }
    render();
  }

  function render() {
    const p = currentPuzzle;
    const ep = epByGuid.get(p.guid) || {
      guid: p.guid,
      title: p.title,
      artworkUrl: p.artworkUrl,
      audioUrl: p.audioUrl,
      appleUrl: p.appleUrl,
      durationSec: p.durationSec
    };
    const state = getState();
    const possiblePts = CLUE_POINTS[revealedClues - 1] || 100;
    const showAll = status !== 'playing';
    const cluesToShow = showAll ? 5 : revealedClues;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">🔍 Escalating Deduction Game</div>
          <h1 class="page-title">5 Clues, 1 Topic</h1>
          <p class="page-desc">Guess the secret Fun Facts Daily episode topic in as few clues as possible! Clue 1 is worth <strong>500 pts</strong>—each new clue drops the reward by 100 pts.</p>
        </div>
        <div class="cat-badge" style="background:var(--sun-soft);">
          🔍 Solved: ${state.fiveCluesSolved || 0} • ${puzzles.length} Mysteries
        </div>
      </div>

      <div class="card card--warm">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:16px;">
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            ${CLUE_POINTS.map((pts, i) => {
              const step = i + 1;
              const isCur = status === 'playing' && step === revealedClues;
              const isUnlocked = step <= cluesToShow;
              return `
                <span class="cat-badge" style="background:${isCur ? 'var(--ink)' : isUnlocked ? 'var(--sun-soft)' : 'var(--bg-subtle)'};color:${isCur ? 'var(--sun)' : 'var(--ink)'};opacity:${isUnlocked ? 1 : 0.45};">
                  Clue ${step} (${pts})
                </span>
              `;
            }).join('')}
          </div>
          ${status === 'playing' ? `<span class="mono-time" style="color:var(--orange);font-weight:700;">Current value: ${possiblePts} pts</span>` : ''}
        </div>

        <!-- Escalating Clue List -->
        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:18px;">
          ${p.clues.slice(0, cluesToShow).map((clueText, idx) => {
            const num = idx + 1;
            let extraHtml = '';
            if (num === 3) {
              extraHtml = `<div style="margin-top:8px;"><span class="cat-badge" style="background:var(--teal-soft);color:#006d60;">📂 Category Unlocked: ${escapeHtml(p.category)}</span></div>`;
            } else if (num === 4 && status === 'playing') {
              extraHtml = `
                <div style="margin-top:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                  <button type="button" class="btn btn--teal btn--sm" id="btn-fc-teaser">
                    ${teaserPlaying ? '❚❚ Stop 15s Audio Teaser' : '🎧 Play 15s Audio Teaser Clue'}
                  </button>
                  <span style="font-size:0.78rem;color:var(--ink-muted);">Streams a 15-second hint straight from Kyle's episode!</span>
                </div>
              `;
            } else if (num === 5 && status === 'playing') {
              extraHtml = `
                <div style="margin-top:10px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
                  <img src="${escapeHtml(p.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="Blurred mystery cover" style="width:72px;height:72px;border-radius:12px;object-fit:cover;filter:blur(9px);border:2px solid var(--sun);" />
                  <div>
                    <div style="font-size:0.74rem;font-weight:800;color:var(--orange);text-transform:uppercase;">Topic Pattern Unlocked</div>
                    <div style="font-family:var(--font-mono);font-size:1.1rem;font-weight:700;letter-spacing:0.12em;">${escapeHtml(p.pattern || '')}</div>
                  </div>
                </div>
              `;
            }
            return `
              <div style="background:var(--surface);border:1.5px solid var(--line);border-left:4px solid ${num === cluesToShow ? 'var(--orange)' : 'var(--sun)'};border-radius:14px;padding:13px 16px;">
                <div style="font-size:0.74rem;font-weight:800;text-transform:uppercase;color:var(--ink-muted);margin-bottom:4px;">
                  Clue #${num} • ${CLUE_POINTS[idx]} pts
                </div>
                <div style="font-size:0.98rem;font-weight:600;color:var(--ink);">${escapeHtml(clueText)}</div>
                ${extraHtml}
              </div>
            `;
          }).join('')}
        </div>

        ${guesses.length ? `
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
            ${guesses.map((g) => `
              <span class="cat-badge" style="background:${g.correct ? 'var(--green-soft)' : 'var(--red-soft)'};color:${g.correct ? '#14532d' : '#7f1d1d'};">
                ${g.correct ? '✓' : '✕'} ${escapeHtml(g.text)}
              </span>
            `).join('')}
          </div>
        ` : ''}

        ${status === 'playing' ? `
          <form class="input-row" id="fc-guess-form" style="margin-bottom:10px;">
            <input type="text" class="text-input" id="fc-guess-input" placeholder="Guess the episode topic (e.g. Octopuses, Clocks, Machu Picchu)..." autocomplete="off" />
            <button type="submit" class="btn btn--primary">Guess</button>
          </form>
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <button type="button" class="btn btn--ghost btn--sm" id="btn-fc-next-clue">
              ${revealedClues < 5 ? `💡 Unlock Clue #${revealedClues + 1} (${CLUE_POINTS[revealedClues]} pts)` : '🏳️ Give Up & Reveal Topic'}
            </button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-fc-skip">🎲 Try a Different Mystery</button>
          </div>
        ` : `
          <div class="reveal-panel" style="background:${status === 'won' ? 'var(--green-soft)' : 'var(--bg)'};border-color:${status === 'won' ? 'var(--green)' : 'var(--line-strong)'};">
            <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;">
              <img src="${escapeHtml(p.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="${escapeHtml(p.title)}" style="width:82px;height:82px;border-radius:14px;object-fit:cover;box-shadow:var(--shadow-sm);" />
              <div style="flex:1;min-width:200px;">
                <div style="font-size:0.8rem;font-weight:800;color:${status === 'won' ? 'var(--green)' : 'var(--orange)'};text-transform:uppercase;">
                  ${status === 'won' ? `🎉 Solved on Clue #${revealedClues}! +${earnedPoints} Universal Points` : '💡 Mystery Revealed!'}
                </div>
                <h2 style="font-size:1.45rem;">${escapeHtml(p.topic)}</h2>
                <p style="margin:4px 0 0;font-size:0.9rem;color:var(--ink-soft);">${escapeHtml(p.funTakeaway || '')}</p>
              </div>
            </div>

            ${renderInlinePlayerHtml(ep, { compact: true, cueSeconds: p.cueSeconds, label: 'Listen to the full episode' })}

            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:4px;">
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                ${renderLikeBtnHtml(p.guid, 'episode')}
                <button type="button" class="btn btn--share" id="btn-fc-share">📣 Share Result</button>
              </div>
              <button type="button" class="btn btn--primary" id="btn-fc-next-mystery">🔍 Next Mystery →</button>
            </div>
          </div>
        `}
      </div>
    `;

    container.querySelector('#fc-guess-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = container.querySelector('#fc-guess-input')?.value || '';
      if (!val.trim()) {
        onToast('Type your guess for the secret topic!');
        return;
      }
      submitGuess(val);
    });

    container.querySelector('#btn-fc-teaser')?.addEventListener('click', playTeaserClip);
    container.querySelector('#btn-fc-next-clue')?.addEventListener('click', revealNextClue);
    container.querySelector('#btn-fc-skip')?.addEventListener('click', pickNextPuzzle);
    container.querySelector('#btn-fc-next-mystery')?.addEventListener('click', pickNextPuzzle);
    container.querySelector('#btn-fc-share')?.addEventListener('click', () => {
      const grid = CLUE_POINTS.map((_, i) => {
        const step = i + 1;
        if (status === 'won' && step === revealedClues) return '🟩';
        if (step < revealedClues) return '🟨';
        return status === 'lost' ? '🟥' : '⬜';
      }).join('');
      onShareCard({
        kind: 'fact',
        badge: status === 'won' ? `🔍 5 CLUES • SOLVED IN ${revealedClues}/5 (+${earnedPoints} PTS)` : '🔍 5 CLUES, 1 TOPIC',
        title: `Mystery Topic: ${p.topic}`,
        body: `${grid}\n\n${p.funTakeaway || p.clues[0]}`,
        footer: `From: ${p.title}`,
        shareText: `🔍 Fun Facts Daily — 5 Clues, 1 Topic\n${grid}\n${status === 'won' ? `Solved in ${revealedClues}/5 clues (+${earnedPoints} pts)!` : 'Stumped on this one!'}\n🎧 Play at Fun Facts Daily Hub!`
      });
    });
  }

  pickNextPuzzle();

  return () => {
    stopTeaser();
  };
}
