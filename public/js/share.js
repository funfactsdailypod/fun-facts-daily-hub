import { SHOW_CONFIG, escapeHtml } from './config.js';
import { recordCardShared } from './storage.js';

let cachedLogo = null;

function loadLogoImage() {
  if (cachedLogo) return Promise.resolve(cachedLogo);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      cachedLogo = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = './icons/logo-192.png';
  });
}

function wrapText(ctx, text, maxWidth, maxLines = 8) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

/**
 * Generates a high-res 1080x1080 PNG Data URL for ANY shareable card on the site:
 * - Random Factoid / Episode / Trivia / Two Truths / News You Can Use Tip
 * - Playlist Trivia Quest Scorecard (with Green & Red question boxes + point total!)
 * - Universal Listener Scorecard & Badges
 */
export async function generateShareCardDataUrl(spec) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');

  // Warm playful modern gradient background
  const bg = ctx.createLinearGradient(0, 0, 1080, 1080);
  bg.addColorStop(0, '#FFF8DC');
  bg.addColorStop(0.5, '#FFFDF7');
  bg.addColorStop(1, '#E6FAF7');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1080);

  // Subtle decorative circles
  ctx.fillStyle = 'rgba(255, 210, 63, 0.28)';
  ctx.beginPath();
  ctx.arc(960, 110, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 168, 150, 0.14)';
  ctx.beginPath();
  ctx.arc(110, 960, 230, 0, Math.PI * 2);
  ctx.fill();

  // Main elevated white card frame
  ctx.save();
  ctx.shadowColor = 'rgba(24, 24, 36, 0.12)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(64, 64, 952, 952, 42);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#181824';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(64, 64, 952, 952, 42);
  ctx.stroke();

  // Top Accent Bar inside card
  const accentColor =
    spec.kind === 'playlist-scorecard' ? '#00A896'
    : spec.kind === 'two-truths' ? '#FF4D6D'
    : spec.kind === 'tip' ? '#2EC4B6'
    : spec.kind === 'universal-scorecard' ? '#FF7A00'
    : '#FFD23F';
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.roundRect(64, 64, 952, 26, [42, 42, 0, 0]);
  ctx.fill();

  // Header: Logo + Show Name
  const logo = await loadLogoImage();
  if (logo) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(114, 126, 84, 84, 20);
    ctx.clip();
    ctx.drawImage(logo, 114, 126, 84, 84);
    ctx.restore();
  }

  ctx.fillStyle = '#181824';
  ctx.font = '700 38px "Fredoka", system-ui, sans-serif';
  ctx.fillText('Fun Facts Daily', 218, 166);
  ctx.fillStyle = '#FF7A00';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('WITH KYLE WOOD • OFFICIAL PODCAST HUB', 218, 200);

  // Category/Badge Pill
  const badgeText = String(spec.badge || '☀️ FUN FACT').slice(0, 44);
  ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const bw = Math.min(820, ctx.measureText(badgeText).width + 54);
  ctx.fillStyle = '#FFF2C2';
  ctx.beginPath();
  ctx.roundRect(114, 248, bw, 52, 999);
  ctx.fill();
  ctx.fillStyle = '#181824';
  ctx.fillText(badgeText, 141, 282);

  // Title
  ctx.fillStyle = '#181824';
  ctx.font = '700 48px "Fredoka", system-ui, sans-serif';
  const titleLines = wrapText(ctx, spec.title || '', 840, 3);
  let y = 364;
  for (const line of titleLines) {
    ctx.fillText(line, 114, y);
    y += 58;
  }

  // Special visual rendering for Playlist Trivia Scorecard (Green & Red boxes!)
  if (spec.kind === 'playlist-scorecard' && Array.isArray(spec.results)) {
    y += 20;
    const boxSize = 72;
    const gap = 14;
    const perRow = Math.min(spec.results.length, 10);
    let bx = 114;
    let by = y;
    spec.results.forEach((ok, idx) => {
      if (idx > 0 && idx % 10 === 0) {
        bx = 114;
        by += boxSize + gap;
      }
      ctx.fillStyle = ok ? '#16A34A' : '#DC2626';
      ctx.beginPath();
      ctx.roundRect(bx, by, boxSize, boxSize, 16);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 36px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ok ? '✓' : '✕', bx + boxSize / 2, by + 48);
      ctx.textAlign = 'left';
      bx += boxSize + gap;
    });
    y = by + boxSize + 58;

    // Big Point Total Callout
    ctx.fillStyle = '#181824';
    ctx.beginPath();
    ctx.roundRect(114, y, 852, 130, 26);
    ctx.fill();
    ctx.fillStyle = '#FFD23F';
    ctx.font = '700 64px "Fredoka", system-ui, sans-serif';
    ctx.fillText(`${spec.points || 0} POINTS`, 152, y + 84);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const rightTxt = `${spec.results.filter(Boolean).length}/${spec.results.length} Correct`;
    ctx.fillText(rightTxt, 650, y + 76);
  } else if (spec.kind === 'universal-scorecard' && spec.stats) {
    y += 14;
    // Draw 4 stat tiles
    const tiles = [
      { label: 'TOTAL POINTS', val: `${spec.stats.totalPoints}` },
      { label: 'BADGES', val: `${spec.stats.badgesUnlocked}/${spec.stats.badgesTotal}` },
      { label: 'EPISODES HEARD', val: `${spec.stats.listenedCount}` },
      { label: 'LIES SPOTTED', val: `${spec.stats.liesSpotted}` }
    ];
    tiles.forEach((t, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const tx = 114 + col * 436;
      const ty = y + row * 150;
      ctx.fillStyle = row === 0 && col === 0 ? '#FFD23F' : '#F6F3EB';
      ctx.beginPath();
      ctx.roundRect(tx, ty, 412, 128, 22);
      ctx.fill();
      ctx.fillStyle = '#181824';
      ctx.font = '700 54px "Fredoka", system-ui, sans-serif';
      ctx.fillText(t.val, tx + 28, ty + 68);
      ctx.fillStyle = '#4E5064';
      ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(t.label, tx + 28, ty + 104);
    });
    y += 326;
    if (spec.body) {
      ctx.fillStyle = '#4E5064';
      ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
      for (const line of wrapText(ctx, spec.body, 840, 3)) {
        ctx.fillText(line, 114, y);
        y += 40;
      }
    }
  } else {
    // Standard Fact / Tip / Two Truths / Episode Card Body
    y += 12;
    ctx.fillStyle = '#F9F7F1';
    ctx.beginPath();
    ctx.roundRect(114, y, 852, 360, 26);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(114, y, 12, 360, [26, 0, 0, 26]);
    ctx.fill();

    ctx.fillStyle = '#242436';
    ctx.font = '600 32px "Plus Jakarta Sans", system-ui, sans-serif';
    const bodyLines = wrapText(ctx, spec.body || '', 780, 7);
    let by = y + 58;
    for (const line of bodyLines) {
      ctx.fillText(line, 152, by);
      by += 44;
    }
  }

  // Footer
  ctx.strokeStyle = 'rgba(24, 24, 36, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(114, 916);
  ctx.lineTo(966, 916);
  ctx.stroke();

  ctx.fillStyle = '#55576D';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(String(spec.footer || 'Listen to Fun Facts Daily on Apple Podcasts & Spotify').slice(0, 66), 114, 962);

  return canvas.toDataURL('image/png');
}

export async function openShareModal(openModal, spec, onToast) {
  openModal(`
    <div style="text-align:center;padding:30px 10px;">
      <div class="loading-spinner"></div>
      <p>Generating your shareable Fun Facts Daily card...</p>
    </div>
  `);

  const dataUrl = await generateShareCardDataUrl(spec);
  const shareText = spec.shareText || `${spec.title}\n\n${spec.body || ''}\n\n🎧 ${SHOW_CONFIG.title}`;

  openModal(`
    <h2 style="font-size:1.4rem;margin-bottom:4px;">📣 Share This Card</h2>
    <p style="margin:0 0 12px;font-size:0.88rem;color:var(--ink-soft);">Send to family &amp; friends, post to group chats, or save the image to your camera roll!</p>
    <img src="${dataUrl}" alt="Shareable Fun Facts Daily Card" class="share-preview-img" />
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:16px;">
      <button type="button" class="btn btn--primary" id="btn-share-native">📲 Share Now</button>
      <a href="${dataUrl}" download="fun-facts-daily-card.png" class="btn btn--ink" id="btn-share-download">⬇️ Save Image</a>
      <button type="button" class="btn btn--ghost" id="btn-share-copy">📋 Copy Text</button>
    </div>
  `);

  document.getElementById('btn-share-download')?.addEventListener('click', () => {
    recordCardShared();
    onToast('⬇️ Card image saved!');
  });

  document.getElementById('btn-share-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      recordCardShared();
      onToast('📋 Copied share text to clipboard!');
    } catch {
      onToast('Select and copy the card image above!');
    }
  });

  document.getElementById('btn-share-native')?.addEventListener('click', async () => {
    recordCardShared();
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], 'fun-facts-daily-card.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: spec.title || 'Fun Facts Daily', text: shareText, files: [file] });
        onToast('📣 Shared!');
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: spec.title || 'Fun Facts Daily', text: shareText, url: window.location.href });
        onToast('📣 Shared!');
        return;
      }
    } catch {
      // Fall back to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareText);
      onToast('📋 Share text copied — paste it into Messages or social media!');
    } catch {
      onToast('Tap "Save Image" to share the PNG card!');
    }
  });
}
