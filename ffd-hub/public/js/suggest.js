import { SHOW_CONFIG, escapeHtml } from './config.js';
import { getState, recordTopicSuggested } from './storage.js';

export function mountSuggestView(container, { onToast, onConfetti }) {
  const defaultName = getState().profile?.name === 'Curious Listener' ? '' : (getState().profile?.name || '');
  let submitted = false;
  let lastPayload = null;

  function render() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">📬 Listener Mailbag</div>
          <h1 class="page-title">Suggest a Topic</h1>
          <p class="page-desc">Have a weird historical mystery, fascinating animal, strange food origin, or everyday object you want Kyle to cover on <strong>Fun Facts Daily</strong>? Pitch it right here!</p>
        </div>
      </div>

      <div class="suggest-grid">
        <div class="card card--warm">
          ${submitted ? `
            <div style="text-align:center;padding:18px 8px;">
              <div style="font-size:3rem;margin-bottom:8px;">🎉</div>
              <h2 style="font-size:1.55rem;margin-bottom:8px;">Topic Idea Sent!</h2>
              <p style="color:var(--ink-soft);margin:0 0 16px;">
                Thank you, <strong>${escapeHtml(lastPayload.name)}</strong>! Your suggestion for <strong>“${escapeHtml(lastPayload.topic)}”</strong> has been delivered to <code>${SHOW_CONFIG.contactEmail}</code>.
              </p>
              <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
                <button type="button" class="btn btn--primary" id="btn-suggest-another">✨ Suggest Another Topic</button>
                <a href="${buildMailtoUrl(lastPayload)}" class="btn btn--ghost btn--sm">📧 Open Copy in Email App</a>
              </div>
            </div>
          ` : `
            <form id="suggest-topic-form">
              <div class="form-field">
                <label class="form-label" for="sg-name">Your Name *</label>
                <input type="text" id="sg-name" class="text-input" required placeholder="First name (or how you'd like a shoutout!)" value="${escapeHtml(defaultName)}" />
              </div>

              <div class="form-field">
                <label class="form-label" for="sg-topic">Topic You’d Like Covered *</label>
                <input type="text" id="sg-topic" class="text-input" required placeholder="e.g. Bioluminescent Mushrooms, The History of Bowling, Machu Picchu..." />
              </div>

              <div class="form-field">
                <label class="form-label" for="sg-email">Your Email Address <span style="font-weight:500;color:var(--ink-muted);">(Optional)</span></label>
                <input type="email" id="sg-email" class="text-input" placeholder="you@example.com" />
                <span class="form-hint">Include your email if you’d like Kyle to let you know when the episode will be published!</span>
              </div>

              <div class="form-field">
                <label class="form-label" for="sg-comments">Additional Comments <span style="font-weight:500;color:var(--ink-muted);">(Optional)</span></label>
                <textarea id="sg-comments" class="text-area" rows="4" placeholder="Any fun details, questions you're curious about, or why you love this topic..."></textarea>
              </div>

              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
                <button type="submit" class="btn btn--primary" id="sg-submit-btn">📬 Send Suggestion to Kyle</button>
                <span class="form-hint">Sent directly to <strong>${SHOW_CONFIG.contactEmail}</strong></span>
              </div>
            </form>
          `}
        </div>

        <div class="card">
          <h3 style="font-size:1.15rem;margin-bottom:10px;">💡 What Makes a Great Episode?</h3>
          <ul style="margin:0;padding-left:18px;color:var(--ink-soft);font-size:0.9rem;display:flex;flex-direction:column;gap:8px;">
            <li><strong>Surprising origins</strong> of everyday foods, games, or household inventions.</li>
            <li><strong>Weird nature</strong> — unusual animals, natural phenomena, or wild places on Earth.</li>
            <li><strong>Unsung people</strong> whose stories deserve the spotlight.</li>
            <li><strong>Family-friendly curiosity</strong> that sparks great dinner-table conversations!</li>
          </ul>
          <div style="margin-top:18px;padding-top:16px;border-top:1px dashed var(--line-strong);font-size:0.84rem;color:var(--ink-muted);">
            Prefer sending an email directly? Reach the show anytime at
            <a href="mailto:${SHOW_CONFIG.contactEmail}?subject=Fun%20Facts%20Daily%20Topic%20Suggestion" style="color:var(--orange);font-weight:700;">${SHOW_CONFIG.contactEmail}</a>.
          </div>
        </div>
      </div>
    `;

    container.querySelector('#btn-suggest-another')?.addEventListener('click', () => {
      submitted = false;
      render();
    });

    container.querySelector('#suggest-topic-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = container.querySelector('#sg-name').value.trim();
      const topic = container.querySelector('#sg-topic').value.trim();
      const email = container.querySelector('#sg-email').value.trim();
      const comments = container.querySelector('#sg-comments').value.trim();
      if (!name || !topic) {
        onToast('Please enter your name and topic suggestion!');
        return;
      }

      const btn = container.querySelector('#sg-submit-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Sending...';
      }

      lastPayload = { name, topic, email, comments };

      try {
        const res = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(SHOW_CONFIG.contactEmail)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            _subject: `Fun Facts Daily Topic Suggestion: ${topic}`,
            'Listener Name': name,
            'Suggested Topic': topic,
            'Notify Email': email || '(not provided)',
            'Additional Comments': comments || '(none)',
            _template: 'table'
          })
        });
        if (!res.ok) throw new Error('Direct email relay returned error');
        recordTopicSuggested();
        submitted = true;
        onConfetti();
        onToast('📬 Suggestion delivered to Fun Facts Daily!');
        render();
      } catch {
        // Offline or local-only graceful fallback: open mailto and still show confirmation
        recordTopicSuggested();
        submitted = true;
        onToast('Opening your email app as a backup to send your topic!');
        window.location.href = buildMailtoUrl(lastPayload);
        render();
      }
    });
  }

  function buildMailtoUrl({ name, topic, email, comments }) {
    const subject = encodeURIComponent(`Fun Facts Daily Topic Suggestion: ${topic}`);
    const body = encodeURIComponent(
      `Listener Name: ${name}\nSuggested Topic: ${topic}\nNotify Email: ${email || 'Not provided'}\n\nAdditional Comments:\n${comments || 'None'}`
    );
    return `mailto:${SHOW_CONFIG.contactEmail}?subject=${subject}&body=${body}`;
  }

  render();
}
