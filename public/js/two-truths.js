import { SHOW_CONFIG, escapeHtml } from './config.js';
import { renderInlinePlayerHtml } from './player.js';
import { renderLikeBtnHtml } from './likes.js';
import { getState, recordTwoTruthsResult } from './storage.js';

export function mountTwoTruthsView(container, { twoTruthsSets, episodes, initialSetId = '', onShareCard, onConfetti }) {
  const epByGuid = new Map(episodes.map((e) => [e.guid, e]));

  let currentSet = null;
  let shuffledCards = [];
  let pickedCardId = null;
  let revealed = false;

  function loadSet(targetSet) {
    currentSet = targetSet || twoTruthsSets[0];
    shuffledCards = [...currentSet.cards].sort(() => Math.random() - 0.5);
    pickedCardId = null;
    revealed = false;
    render();
  }

  function loadNextSet() {
    const played = getState().twoTruthsPlayedIds || [];
    const unseen = twoTruthsSets.filter((s) => !played.includes(s.id));
    const pool = unseen.length ? unseen : twoTruthsSets;
    const filtered = pool.length > 1 && currentSet ? pool.filter((s) => s.id !== currentSet.id) : pool;
    const next = filtered[Math.floor(Math.random() * filtered.length)] || twoTruthsSets[0];
    loadSet(next);
  }

  function handlePickCard(cardId) {
    if (revealed) return;
    pickedCardId = cardId;
    revealed = true;
    const picked = shuffledCards.find((c) => c.id === cardId);
    const spottedLie = Boolean(picked && picked.isLie);
    recordTwoTruthsResult(currentSet.id, spottedLie);
    if (spottedLie) onConfetti();
    render();
  }

  function render() {
    const state = getState();
    const picked = shuffledCards.find((c) => c.id === pickedCardId);
    const spottedLie = Boolean(picked && picked.isLie);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">🎭 Fact or Fiction Challenge</div>
          <h1 class="page-title">Two Truths and a Lie</h1>
          <p class="page-desc">See how well you can tell fact from fiction. Earn points for each lie detected.</p>
        </div>
        <div class="cat-badge" style="background:var(--sun-soft);">
          🕵️ Lies Spotted: ${state.twoTruthsCorrect}/${state.twoTruthsTotal}
        </div>
      </div>

      ${revealed ? `
        <div class="card card--warm" style="margin-bottom:18px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <h3 style="font-size:1.3rem;color:${spottedLie ? 'var(--green)' : 'var(--coral)'};">
              ${spottedLie ? '🎉 Nailed it! You spotted the lie! (+100 pts)' : '😜 Fooled ya! That one was actually TRUE! (+25 curiosity pts)'}
            </h3>
            <p style="margin:4px 0 0;font-size:0.9rem;color:var(--ink-soft);">
              All three cards have flipped below—listen to any episode right inside its card to dive deeper!
            </p>
          </div>
          <button type="button" class="btn btn--primary" id="btn-tt-next-top">🎲 Next Set →</button>
        </div>
      ` : `
        <div class="cat-badge" style="background:var(--orange-soft);color:#b34c00;padding:7px 14px;font-size:0.86rem;">
          👇 Round Theme: ${escapeHtml(currentSet.title)} — Tap the card you think is the LIE!
        </div>
      `}

      <div class="two-truths-grid">
        ${shuffledCards.map((card, idx) => {
          const ep = epByGuid.get(card.guid) || {
            guid: card.guid,
            title: card.episodeTitle,
            artworkUrl: card.artworkUrl,
            audioUrl: card.audioUrl,
            appleUrl: card.appleUrl,
            durationSec: card.durationSec
          };
          const isPicked = pickedCardId === card.id;
          return `
            <div class="flip-scene">
              <div class="flip-card ${revealed ? 'is-flipped' : ''}" data-tt-card="${escapeHtml(card.id)}">
                <!-- FRONT -->
                <div class="flip-face flip-face--front" data-pick-card="${escapeHtml(card.id)}" role="button" tabindex="0">
                  <div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <span class="cat-badge">Card #${idx + 1}</span>
                      <span class="cat-badge" style="background:var(--bg-subtle);">${escapeHtml(card.category)}</span>
                    </div>
                    <p class="tt-statement">“${escapeHtml(card.statement)}”</p>
                  </div>
                  <div class="tt-pick-cta">🎭 Tap if you think this is the LIE</div>
                </div>

                <!-- BACK -->
                <div class="flip-face flip-face--back ${card.isLie ? 'flip-face--lie' : 'flip-face--truth'}">
                  <div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                      <span class="verdict-pill ${card.isLie ? 'verdict-pill--lie' : 'verdict-pill--truth'}">
                        ${card.isLie ? '✕ LIE' : '✓ TRUTH'}
                      </span>
                      ${isPicked ? `<span class="cat-badge" style="background:var(--ink);color:var(--sun);">Your Pick</span>` : ''}
                    </div>
                    <p style="margin:0 0 8px;font-size:0.84rem;font-weight:700;color:var(--ink);">“${escapeHtml(card.statement)}”</p>
                    <p style="margin:0 0 10px;font-size:0.84rem;color:var(--ink-soft);line-height:1.42;">${escapeHtml(card.revealNote)}</p>
                  </div>
                  <div>
                    ${renderInlinePlayerHtml(ep, { compact: true, cueSeconds: card.cueSeconds, label: 'Learn more in the episode' })}
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;">
                      ${renderLikeBtnHtml(card.guid, 'fact', { compact: true })}
                      <button type="button" class="btn btn--share" data-share-tt="${escapeHtml(card.id)}">📣 Share Card</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div style="display:flex;justify-content:center;gap:12px;margin-top:26px;flex-wrap:wrap;">
        <button type="button" class="btn btn--primary" id="btn-tt-next-bottom" style="padding:14px 26px;font-size:1rem;">
          🎲 Get Next Set of 3 Cards →
        </button>
        ${revealed ? `<button type="button" class="btn btn--ghost" id="btn-tt-share-round">📣 Share Round Result</button>` : ''}
      </div>
    `;

    container.querySelectorAll('[data-pick-card]').forEach((el) => {
      el.addEventListener('click', () => handlePickCard(el.getAttribute('data-pick-card')));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePickCard(el.getAttribute('data-pick-card'));
        }
      });
    });

    container.querySelector('#btn-tt-next-top')?.addEventListener('click', loadNextSet);
    container.querySelector('#btn-tt-next-bottom')?.addEventListener('click', loadNextSet);

    container.querySelectorAll('[data-share-tt]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-share-tt');
        const card = shuffledCards.find((c) => c.id === cid);
        if (!card) return;
        onShareCard({
          kind: 'two-truths',
          episodeGuid: card.guid,
          badge: card.isLie ? '🎭 FACT OR FICTION • LIE!' : '🎭 FACT OR FICTION • TRUTH!',
          title: card.statement,
          body: card.revealNote,
          footer: `From: ${card.episodeTitle}`,
          shareText: `🎭 Fun Facts Daily — Fact or Fiction!\n\n"${card.statement}"\n\nVerdict: ${card.isLie ? 'LIE!' : 'TRUTH!'}\n${card.revealNote}\n\n🎧 ${card.episodeTitle}`
        });
      });
    });

    container.querySelector('#btn-tt-share-round')?.addEventListener('click', () => {
      const lieCard = shuffledCards.find((c) => c.isLie);
      onShareCard({
        kind: 'two-truths',
        twoTruthsSetId: currentSet.id,
        badge: spottedLie ? '🕵️ SPOTTED THE LIE! (+100 PTS)' : '🎭 TWO TRUTHS & A LIE',
        title: `Theme: ${currentSet.title}`,
        body: `Can you tell fact from fiction in this 3-card round? Tap or scan to play "${currentSet.title}" without spoilers!`,
        footer: 'Fun Facts Daily — Two Truths & a Lie',
        shareText: `🎭 Fun Facts Daily — Two Truths & a Lie (${currentSet.title})\n${spottedLie ? '🕵️ I spotted the lie!' : '😜 That one tricked me!'}`
      });
    });
  }

  const deepLinkedSet = initialSetId ? twoTruthsSets.find((s) => s.id === initialSetId) : null;
  if (deepLinkedSet) loadSet(deepLinkedSet);
  else loadNextSet();
}
