import { SHOW_CONFIG, escapeHtml } from './config.js';
import { renderQrSvg } from './qr.js';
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

function svgToImage(svgMarkup) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  });
}

function getBaseUrl() {
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  return isLocal
    ? `${location.origin}${location.pathname.replace(/\/index\.html$/i, '/')}`.replace(/\/+$/, '')
    : String(SHOW_CONFIG.publicHubUrl || location.origin).replace(/\/+$/, '');
}

export function buildShareUrl(spec) {
  const base = getBaseUrl();

  if (spec.episodeGuid) {
    return `${base}/#ep=${encodeURIComponent(spec.episodeGuid)}`;
  }
  if (spec.playlistId) {
    return `${base}/#pl=${encodeURIComponent(spec.playlistId)}`;
  }
  if (spec.playlistKeyword) {
    return `${base}/#kw=${encodeURIComponent(spec.playlistKeyword)}`;
  }
  if (spec.playlistMix && Array.isArray(spec.playlistMix.prefixes) && spec.playlistMix.prefixes.length) {
    const ids = spec.playlistMix.prefixes.slice(0, 20).join(',');
    const titlePart = spec.playlistMix.title
      ? `&t=${encodeURIComponent(String(spec.playlistMix.title).slice(0, 42))}`
      : '';
    return `${base}/#mix=${ids}${titlePart}`;
  }
  if (spec.tipId) {
    return `${base}/#tip=${encodeURIComponent(spec.tipId)}`;
  }
  if (spec.twoTruthsSetId) {
    return `${base}/#two-truths=${encodeURIComponent(spec.twoTruthsSetId)}`;
  }
  if (spec.hashRoute && spec.hashRoute !== 'home') {
    return `${base}/#${encodeURIComponent(spec.hashRoute)}`;
  }
  return `${base}/`;
}

function getShareMeta(spec) {
  const base = getBaseUrl();

  if (spec.episodeGuid) {
    return {
      modalDesc: 'Includes a direct link & scannable QR code that takes friends straight to this episode!',
      qrHint: '🎧 Scan QR or tap link to listen to this episode →',
      linkPrefix: '🎧 Listen right here:',
      copyLinkToast: '🔗 Direct episode link copied!',
      copyTextToast: '📋 Copied card text + direct episode link!',
      fallbackQrUrl: `${base}/`
    };
  }
  if (spec.playlistId || spec.playlistKeyword || spec.playlistMix) {
    const compactMixQr =
      spec.playlistMix && Array.isArray(spec.playlistMix.prefixes) && spec.playlistMix.prefixes.length
        ? `${base}/#mix=${spec.playlistMix.prefixes.slice(0, 8).join(',')}`
        : `${base}/#playlists`;
    return {
      modalDesc: 'Includes a direct link & scannable QR code that opens this exact playlist in the app!',
      qrHint: '🎧 Scan QR or tap link to open this playlist →',
      linkPrefix: '🎧 Open this playlist:',
      copyLinkToast: '🔗 Direct playlist link copied!',
      copyTextToast: '📋 Copied card text + direct playlist link!',
      fallbackQrUrl: compactMixQr
    };
  }
  if (spec.tipId) {
    return {
      modalDesc: 'Includes a direct link & scannable QR code that takes friends straight to this tip & episode!',
      qrHint: '💡 Scan QR or tap link for this tip & episode →',
      linkPrefix: '💡 Read this tip & listen:',
      copyLinkToast: '🔗 Direct tip link copied!',
      copyTextToast: '📋 Copied tip + direct link!',
      fallbackQrUrl: `${base}/#tips`
    };
  }
  if (spec.twoTruthsSetId) {
    return {
      modalDesc: 'Includes a direct link & scannable QR code so friends can play this exact Two Truths & a Lie round!',
      qrHint: '🎭 Scan QR or tap link to spot the lie →',
      linkPrefix: '🎭 Can you spot the lie? Play this round:',
      copyLinkToast: '🔗 Direct round link copied!',
      copyTextToast: '📋 Copied round result + direct play link!',
      fallbackQrUrl: `${base}/#two-truths`
    };
  }
  return {
    modalDesc: 'Includes a direct link & scannable QR code to open the Fun Facts Daily Hub!',
    qrHint: '☀️ Scan QR or explore at app.funfactsdailypodcast.com →',
    linkPrefix: '☀️ Listen & play here:',
    copyLinkToast: '🔗 Direct link copied!',
    copyTextToast: '📋 Copied card text + link!',
    fallbackQrUrl: `${base}/`
  };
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
 * Generates a high-res 1080x1080 PNG Data URL for ANY shareable card on the site,
 * complete with a scannable QR code linking straight to that exact episode, playlist, tip, or game!
 */
export async function generateShareCardDataUrl(spec, shareUrl, meta) {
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

  const accentColor =
    spec.kind === 'playlist-scorecard' ? '#00A896'
    : spec.kind === 'playlist' ? '#3A86FF'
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
  ctx.roundRect(114, 244, bw, 50, 999);
  ctx.fill();
  ctx.fillStyle = '#181824';
  ctx.fillText(badgeText, 141, 278);

  // Title
  ctx.fillStyle = '#181824';
  ctx.font = '700 46px "Fredoka", system-ui, sans-serif';
  const titleLines = wrapText(ctx, spec.title || '', 840, 3);
  let y = 354;
  for (const line of titleLines) {
    ctx.fillText(line, 114, y);
    y += 54;
  }

  // Body
  if (spec.kind === 'playlist-scorecard' && Array.isArray(spec.results)) {
    y += 16;
    const boxSize = 70;
    const gap = 14;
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
      ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ok ? '✓' : '✕', bx + boxSize / 2, by + 47);
      ctx.textAlign = 'left';
      bx += boxSize + gap;
    });
    y = by + boxSize + 44;

    ctx.fillStyle = '#181824';
    ctx.beginPath();
    ctx.roundRect(114, y, 852, 122, 24);
    ctx.fill();
    ctx.fillStyle = '#FFD23F';
    ctx.font = '700 60px "Fredoka", system-ui, sans-serif';
    ctx.fillText(`${spec.points || 0} POINTS`, 150, y + 80);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const rightTxt = `${spec.results.filter(Boolean).length}/${spec.results.length} Correct`;
    ctx.fillText(rightTxt, 650, y + 72);
  } else if (spec.kind === 'playlist' && Array.isArray(spec.trackPreview)) {
    y += 10;
    const boxH = Math.min(360, Math.max(250, 845 - y));
    ctx.fillStyle = '#F5F9FF';
    ctx.beginPath();
    ctx.roundRect(114, y, 852, boxH, 26);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(114, y, 12, boxH, [26, 0, 0, 26]);
    ctx.fill();

    let by = y + 48;
    if (spec.body) {
      ctx.fillStyle = '#4E5064';
      ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
      const descLines = wrapText(ctx, spec.body, 780, 2);
      for (const line of descLines) {
        ctx.fillText(line, 152, by);
        by += 36;
      }
      by += 14;
    }

    ctx.fillStyle = '#181824';
    ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
    for (const track of spec.trackPreview.slice(0, 4)) {
      if (by > y + boxH - 24) break;
      const line = wrapText(ctx, track, 780, 1)[0] || '';
      ctx.fillText(line, 152, by);
      by += 42;
    }
  } else if (spec.kind === 'universal-scorecard' && spec.stats) {
    y += 10;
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
      const ty = y + row * 144;
      ctx.fillStyle = row === 0 && col === 0 ? '#FFD23F' : '#F6F3EB';
      ctx.beginPath();
      ctx.roundRect(tx, ty, 412, 122, 22);
      ctx.fill();
      ctx.fillStyle = '#181824';
      ctx.font = '700 52px "Fredoka", system-ui, sans-serif';
      ctx.fillText(t.val, tx + 28, ty + 66);
      ctx.fillStyle = '#4E5064';
      ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(t.label, tx + 28, ty + 100);
    });
    y += 308;
    if (spec.body) {
      ctx.fillStyle = '#4E5064';
      ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
      for (const line of wrapText(ctx, spec.body, 710, 2)) {
        ctx.fillText(line, 114, y);
        y += 36;
      }
    }
  } else {
    y += 10;
    const boxH = Math.min(340, Math.max(240, 840 - y));
    ctx.fillStyle = '#F9F7F1';
    ctx.beginPath();
    ctx.roundRect(114, y, 852, boxH, 26);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(114, y, 12, boxH, [26, 0, 0, 26]);
    ctx.fill();

    ctx.fillStyle = '#242436';
    ctx.font = '600 30px "Plus Jakarta Sans", system-ui, sans-serif';
    const bodyLines = wrapText(ctx, spec.body || '', 780, 6);
    let by = y + 54;
    for (const line of bodyLines) {
      ctx.fillText(line, 152, by);
      by += 42;
    }
  }

  // Footer divider + Scannable Direct Link QR Code
  ctx.strokeStyle = 'rgba(24, 24, 36, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(114, 868);
  ctx.lineTo(966, 868);
  ctx.stroke();

  let hasQr = false;
  if (shareUrl) {
    let qrSvg = null;
    try {
      qrSvg = renderQrSvg(shareUrl, { dark: '#181824', light: '#FFFFFF', margin: 2 });
    } catch {
      try {
        qrSvg = renderQrSvg(meta.fallbackQrUrl || getBaseUrl(), { dark: '#181824', light: '#FFFFFF', margin: 2 });
      } catch {
        qrSvg = null;
      }
    }
    if (qrSvg) {
      const qrImg = await svgToImage(qrSvg);
      if (qrImg) {
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#181824';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(850, 882, 116, 116, 14);
        ctx.fill();
        ctx.stroke();
        ctx.drawImage(qrImg, 856, 888, 104, 104);
        ctx.restore();
        hasQr = true;
      }
    }
  }

  const maxFooterW = hasQr ? 715 : 850;
  ctx.fillStyle = '#181824';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const footerLine = wrapText(ctx, spec.footer || 'Listen to Fun Facts Daily Official Hub', maxFooterW, 1)[0] || '';
  ctx.fillText(footerLine, 114, 924);

  ctx.fillStyle = '#FF7A00';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(meta.qrHint, 114, 964);

  return canvas.toDataURL('image/png');
}

export async function openShareModal(openModal, spec, onToast) {
  openModal(`
    <div style="text-align:center;padding:30px 10px;">
      <div class="loading-spinner"></div>
      <p>Generating your shareable Fun Facts Daily card...</p>
    </div>
  `);

  const shareUrl = buildShareUrl(spec);
  const meta = getShareMeta(spec);
  const dataUrl = await generateShareCardDataUrl(spec, shareUrl, meta);
  const baseText = spec.shareText || `${spec.title}\n\n${spec.body || ''}\n\n🎧 ${SHOW_CONFIG.title}`;
  const shareTextWithLink = baseText.includes(shareUrl) ? baseText : `${baseText}\n\n${meta.linkPrefix} ${shareUrl}`;

  openModal(`
    <h2 style="font-size:1.4rem;margin-bottom:4px;">📣 Share This Card</h2>
    <p style="margin:0 0 12px;font-size:0.88rem;color:var(--ink-soft);">
      ${escapeHtml(meta.modalDesc)}
    </p>
    <img src="${dataUrl}" alt="Shareable Fun Facts Daily Card" class="share-preview-img" />

    <div style="background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
      <span style="font-size:0.78rem;font-weight:800;color:var(--teal);white-space:nowrap;">🔗 Direct Link:</span>
      <input type="text" readonly value="${escapeHtml(shareUrl)}" id="share-direct-url-input" class="text-input" style="flex:1 1 180px;padding:6px 10px;font-size:0.8rem;font-family:var(--font-mono);" />
      <button type="button" class="btn btn--ghost btn--sm" id="btn-share-copy-link">Copy Link</button>
    </div>

    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:14px;">
      <button type="button" class="btn btn--primary" id="btn-share-native">📲 Share Now</button>
      <a href="${dataUrl}" download="fun-facts-daily-card.png" class="btn btn--ink" id="btn-share-download">⬇️ Save Image</a>
      <button type="button" class="btn btn--ghost" id="btn-share-copy">📋 Copy Text + Link</button>
    </div>
  `);

  document.getElementById('share-direct-url-input')?.addEventListener('click', (e) => e.target.select());

  document.getElementById('btn-share-copy-link')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      recordCardShared();
      onToast(meta.copyLinkToast);
    } catch {
      onToast('Select the link above to copy!');
    }
  });

  document.getElementById('btn-share-download')?.addEventListener('click', () => {
    recordCardShared();
    onToast('⬇️ Card image saved (with scannable QR code)!');
  });

  document.getElementById('btn-share-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareTextWithLink);
      recordCardShared();
      onToast(meta.copyTextToast);
    } catch {
      onToast('Select and copy the link above!');
    }
  });

  document.getElementById('btn-share-native')?.addEventListener('click', async () => {
    recordCardShared();
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], 'fun-facts-daily-card.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: spec.title || 'Fun Facts Daily', text: shareTextWithLink, url: shareUrl, files: [file] });
        onToast('📣 Shared!');
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: spec.title || 'Fun Facts Daily', text: shareTextWithLink, url: shareUrl });
        onToast('📣 Shared!');
        return;
      }
    } catch {
      // Fall back to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareTextWithLink);
      onToast(meta.copyTextToast);
    } catch {
      onToast('Tap "Save Image" or "Copy Link" above!');
    }
  });
}
