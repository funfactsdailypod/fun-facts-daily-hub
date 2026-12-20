import { SHOW_CONFIG, escapeHtml, formatDuration } from './config.js';
import { renderInlinePlayerHtml } from './player.js';
import { renderLikeBtnHtml } from './likes.js';
import { recordGlobeExplore } from './storage.js';

const REGIONS = [
  { id: 'ALL', label: '🌐 Whole World', lat: 20, lng: -20 },
  { id: 'North America', label: '🗽 North America', lat: 38, lng: -96 },
  { id: 'South America', label: '🦜 South America', lat: -15, lng: -65 },
  { id: 'Europe & Arctic', label: '🏰 Europe & Arctic', lat: 50, lng: 14 },
  { id: 'Africa', label: '🦁 Africa', lat: 4, lng: 24 },
  { id: 'Asia', label: '🏯 Asia', lat: 28, lng: 102 },
  { id: 'Oceania', label: '🦘 Oceania', lat: -26, lng: 138 },
  { id: 'Antarctica', label: '🐧 Antarctica', lat: -78, lng: 25 }
];

const DEG = Math.PI / 180;

export function mountGlobeView(container, { episodes, worldLand, spaceStops = [], onShareCard }) {
  const epByGuid = new Map(episodes.map((e) => [e.guid, e]));
  const geoEpisodes = episodes.filter((e) => e.location);
  const resolvedSpaceStops = spaceStops
    .map((s) => ({ ...s, ep: epByGuid.get(s.guid) }))
    .filter((s) => s.ep);

  let activeRegion = 'ALL';
  let selectedEp = geoEpisodes[0] || null;
  let selectedSpaceStop = null;

  // Globe camera state
  let rotLng = -25; // degrees
  let rotLat = 22;  // degrees
  let targetLng = null;
  let targetLat = null;
  let velLng = 0.08; // gentle idle spin
  let velLat = 0;
  let zoom = 1.0;
  let isDragging = false;
  let rafId = null;
  let activePointers = new Map();
  let lastPinchDist = null;
  let dragStartPos = null;
  let didDragMove = false;
  let screenPins = [];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">🌍 Interactive 3D Atlas</div>
        <h1 class="page-title">Global Explorer</h1>
        <p class="page-desc">Drag to spin the planet, pinch or scroll to zoom in, and tap any glowing pin to listen to Fun Facts Daily episodes from around the world.</p>
      </div>
      <div class="cat-badge">📍 ${geoEpisodes.length} Global Episodes</div>
    </div>

    <div class="region-pills" id="globe-region-pills"></div>

    <div class="globe-layout">
      <div class="globe-stage">
        <div class="globe-hint-bar">👆 Drag to spin • 🤏 Pinch or scroll to zoom • 📍 Tap pins</div>
        <div class="globe-canvas-wrap" id="globe-canvas-wrap">
          <canvas id="globe-canvas"></canvas>
        </div>
        <div class="globe-controls">
          <button type="button" class="globe-ctrl-btn" id="globe-zoom-in" title="Zoom in">+</button>
          <button type="button" class="globe-ctrl-btn" id="globe-zoom-out" title="Zoom out">−</button>
          <button type="button" class="globe-ctrl-btn" id="globe-reset" title="Reset view">↺</button>
        </div>
      </div>

      <div class="globe-side-panel">
        <div class="card card--warm" id="globe-selected-card"></div>
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <h3 style="font-size:1.05rem;" id="globe-list-heading">Pinned Episodes</h3>
            <span class="mono-time" id="globe-list-count"></span>
          </div>
          <div class="globe-ep-list" id="globe-ep-list"></div>
        </div>
      </div>
    </div>

    <!-- 🚀 The Final Frontier — Space Exploration Widget -->
    <section class="final-frontier-card" id="final-frontier-widget" aria-label="The Final Frontier Space Exploration">
      <div class="final-frontier__header">
        <div>
          <div class="final-frontier__eyebrow">🌌 Beyond Earth • ${resolvedSpaceStops.length} Space Episodes</div>
          <h2 class="final-frontier__title">🚀 The Final Frontier</h2>
          <p class="final-frontier__desc">Blast off past Earth's orbit—tap any planet, moon, satellite, or deep-space mission to listen!</p>
        </div>
        <span class="final-frontier__pill">☀️ Sun → 🪐 Planets → 🔭 Deep Space</span>
      </div>
      <div class="space-stops-strip" id="space-stops-strip"></div>
    </section>
  `;

  const pillsEl = container.querySelector('#globe-region-pills');
  const canvasWrap = container.querySelector('#globe-canvas-wrap');
  const canvas = container.querySelector('#globe-canvas');
  const ctx = canvas.getContext('2d');
  const selectedEl = container.querySelector('#globe-selected-card');
  const listEl = container.querySelector('#globe-ep-list');
  const listHeading = container.querySelector('#globe-list-heading');
  const listCount = container.querySelector('#globe-list-count');

  function getFilteredEpisodes() {
    if (activeRegion === 'ALL') return geoEpisodes;
    return geoEpisodes.filter((e) => e.location.region === activeRegion);
  }

  function flyTo(lat, lng) {
    targetLat = Math.max(-80, Math.min(80, lat));
    targetLng = lng;
    velLng = 0;
    velLat = 0;
  }

  function selectEpisode(ep, { spinTo = true, spaceStop = null } = {}) {
    if (!ep) return;
    selectedEp = ep;
    selectedSpaceStop = spaceStop;
    recordGlobeExplore(ep.guid);
    if (spinTo && ep.location && !spaceStop) {
      flyTo(ep.location.lat, ep.location.lng);
    }
    renderSelectedCard();
    renderEpisodeList();
    renderSpaceStrip();
  }

  function renderPills() {
    pillsEl.innerHTML = REGIONS.map((r) => {
      const count = r.id === 'ALL' ? geoEpisodes.length : geoEpisodes.filter((e) => e.location.region === r.id).length;
      return `
        <button type="button" class="region-pill ${activeRegion === r.id ? 'is-active' : ''}" data-region="${escapeHtml(r.id)}">
          ${r.label} <span style="opacity:0.65;">(${count})</span>
        </button>
      `;
    }).join('');

    pillsEl.querySelectorAll('[data-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const reg = btn.getAttribute('data-region');
        activeRegion = reg;
        const meta = REGIONS.find((r) => r.id === reg);
        if (meta) flyTo(meta.lat, meta.lng);
        const filtered = getFilteredEpisodes();
        if (filtered.length && (!selectedEp || (reg !== 'ALL' && selectedEp.location.region !== reg))) {
          selectedEp = filtered[0];
          renderSelectedCard();
        }
        renderPills();
        renderEpisodeList();
      });
    });
  }

  function renderSelectedCard() {
    if (!selectedEp) {
      selectedEl.innerHTML = `<p>Tap any pin on the globe or a planet in The Final Frontier to inspect an episode!</p>`;
      return;
    }
    const ep = selectedEp;
    const isSpace = Boolean(selectedSpaceStop);
    const badgeText = isSpace
      ? `${selectedSpaceStop.icon} ${selectedSpaceStop.label} • ${selectedSpaceStop.group}`
      : `📍 ${ep.location?.name || 'Planet Earth'}`;
    const subText = isSpace
      ? `The Final Frontier • ${formatDuration(ep.durationSec)}`
      : `${ep.location?.region || 'World'} • ${formatDuration(ep.durationSec)}`;

    selectedEl.innerHTML = `
      <div style="display:flex;gap:14px;align-items:flex-start;margin-bottom:14px;">
        <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" style="width:78px;height:78px;border-radius:14px;object-fit:cover;flex-shrink:0;box-shadow:var(--shadow-sm);" />
        <div style="min-width:0;flex:1;">
          <div class="cat-badge" style="background:${isSpace ? '#ede9fe' : 'var(--teal-soft)'};color:${isSpace ? '#5b21b6' : '#006d60'};margin-bottom:6px;">
            ${escapeHtml(badgeText)}
          </div>
          <h3 style="font-size:1.18rem;line-height:1.25;">${escapeHtml(ep.title)}</h3>
          <div style="font-size:0.78rem;color:var(--ink-muted);margin-top:3px;">
            ${escapeHtml(subText)}
          </div>
        </div>
      </div>
      <p style="margin:0 0 14px;font-size:0.9rem;color:var(--ink-soft);">${escapeHtml(ep.factoid)}</p>
      ${renderInlinePlayerHtml(ep, { compact: true, label: 'Listen to this episode' })}
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap;">
        ${renderLikeBtnHtml(ep.guid, 'episode')}
        <button type="button" class="btn btn--share" id="globe-share-btn">📣 Share Episode Card</button>
      </div>
    `;
    selectedEl.querySelector('#globe-share-btn')?.addEventListener('click', () => {
      onShareCard({
        kind: 'episode',
        badge: badgeText,
        title: ep.title,
        body: ep.factoid,
        footer: isSpace ? 'The Final Frontier • Fun Facts Daily' : `Global Explorer • ${ep.location?.region || 'World'}`,
        shareText: `${isSpace ? '🚀 Exploring The Final Frontier' : `🌍 Exploring ${ep.location?.name}`} on Fun Facts Daily!\n\n"${ep.factoid}"\n\n🎧 ${ep.title}`
      });
    });
  }

  function renderSpaceStrip() {
    const strip = container.querySelector('#space-stops-strip');
    if (!strip) return;
    strip.innerHTML = resolvedSpaceStops
      .map((s) => {
        const active = selectedSpaceStop && selectedSpaceStop.guid === s.guid;
        return `
          <button type="button" class="space-stop-btn ${active ? 'is-active' : ''}" style="--orb-color:${s.color}" data-space-guid="${escapeHtml(s.guid)}">
            <span class="space-stop__orb">${s.icon}</span>
            <span class="space-stop__label">${escapeHtml(s.label)}</span>
            <span class="space-stop__group">${escapeHtml(s.group)}</span>
          </button>
        `;
      })
      .join('');

    strip.querySelectorAll('[data-space-guid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.getAttribute('data-space-guid');
        const stop = resolvedSpaceStops.find((s) => s.guid === g);
        if (stop) {
          selectEpisode(stop.ep, { spinTo: false, spaceStop: stop });
          selectedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    });
  }

  function renderEpisodeList() {
    const list = getFilteredEpisodes();
    listHeading.textContent = activeRegion === 'ALL' ? 'All Global Episodes' : activeRegion;
    listCount.textContent = `${list.length} stops`;
    listEl.innerHTML = list.map((ep) => `
      <button type="button" class="globe-ep-item ${selectedEp?.guid === ep.guid ? 'is-selected' : ''}" data-ep-guid="${escapeHtml(ep.guid)}">
        <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" loading="lazy" />
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ep.topic)}</div>
          <div style="font-size:0.74rem;color:var(--ink-muted);">📍 ${escapeHtml(ep.location.name)}</div>
        </div>
      </button>
    `).join('');

    listEl.querySelectorAll('[data-ep-guid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.getAttribute('data-ep-guid');
        const ep = geoEpisodes.find((e) => e.guid === g);
        if (ep) selectEpisode(ep, { spinTo: true });
      });
    });
  }

  // 3D Orthographic projection helpers
  function project(latDeg, lngDeg, cx, cy, R) {
    const phi = latDeg * DEG;
    const lam = (lngDeg - rotLng) * DEG;
    const phi0 = rotLat * DEG;

    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);
    const cosLam = Math.cos(lam);
    const sinLam = Math.sin(lam);

    const z = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosLam;
    const x = cx + R * cosPhi * sinLam;
    const y = cy - R * (cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosLam);
    return { x, y, z, visible: z > -0.02 };
  }

  function resizeCanvas() {
    const rect = canvasWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(280, Math.round(rect.width * dpr));
    canvas.height = Math.max(280, Math.round(rect.height * dpr));
  }

  function drawGlobe() {
    const w = canvas.width;
    const h = canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.min(w, h) * 0.41;
    const R = baseR * zoom;

    ctx.clearRect(0, 0, w, h);

    // Subtle stars
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (let i = 0; i < 36; i++) {
      const sx = ((i * 197) % 100) / 100 * w;
      const sy = ((i * 313 + 41) % 100) / 100 * h;
      ctx.fillRect(sx, sy, 1.5 * dpr, 1.5 * dpr);
    }

    // Atmosphere outer glow
    const halo = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.18);
    halo.addColorStop(0, 'rgba(58, 174, 255, 0.34)');
    halo.addColorStop(1, 'rgba(58, 174, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Ocean Sphere
    const ocean = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
    ocean.addColorStop(0, '#2a8bd4');
    ocean.addColorStop(0.55, '#135796');
    ocean.addColorStop(1, '#092a4f');

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = ocean;
    ctx.fill();
    ctx.clip();

    // Graticule lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1 * dpr;
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath();
      let started = false;
      for (let lng = -180; lng <= 180; lng += 6) {
        const p = project(lat, lng, cx, cy, R);
        if (p.z > 0) {
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }
    for (let lng = -180; lng < 180; lng += 30) {
      ctx.beginPath();
      let started = false;
      for (let lat = -84; lat <= 84; lat += 6) {
        const p = project(lat, lng, cx, cy, R);
        if (p.z > 0) {
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }

    // Continents from offline world-land.json
    const polys = worldLand?.polygons || [];
    ctx.fillStyle = '#38b48b';
    ctx.strokeStyle = '#7ce2b8';
    ctx.lineWidth = 1.1 * dpr;
    for (const ring of polys) {
      ctx.beginPath();
      let hasVisible = false;
      let started = false;
      for (let i = 0; i < ring.length; i++) {
        const [lng, lat] = ring[i];
        const p = project(lat, lng, cx, cy, R);
        if (p.z > -0.15) {
          if (p.z > 0) hasVisible = true;
          // Clamp slightly back-facing vertices to horizon rim so polygons stay crisp
          let px = p.x;
          let py = p.y;
          if (p.z < 0) {
            const dx = px - cx;
            const dy = py - cy;
            const len = Math.hypot(dx, dy) || 1;
            px = cx + (dx / len) * R;
            py = cy + (dy / len) * R;
          }
          if (!started) { ctx.moveTo(px, py); started = true; }
          else ctx.lineTo(px, py);
        }
      }
      if (hasVisible) {
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Subtle specular highlight
    const spec = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.05, cx, cy, R);
    spec.addColorStop(0, 'rgba(255,255,255,0.18)');
    spec.addColorStop(0.5, 'rgba(255,255,255,0)');
    spec.addColorStop(1, 'rgba(0,0,0,0.32)');
    ctx.fillStyle = spec;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.restore();

    // Globe rim stroke
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();

    // Draw Episode Pins
    const visibleList = getFilteredEpisodes();
    screenPins = [];
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 320);

    for (const ep of visibleList) {
      const p = project(ep.location.lat, ep.location.lng, cx, cy, R);
      if (p.z <= 0.05) continue;
      const isSel = selectedEp && selectedEp.guid === ep.guid;
      const radius = (isSel ? 7.5 : 4.8) * dpr * Math.min(1.35, Math.max(0.85, zoom * 0.85));

      if (isSel) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * (1.7 + pulse * 0.7), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 210, 63, 0.32)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? '#FFD23F' : '#FF7A00';
      ctx.fill();
      ctx.lineWidth = 1.8 * dpr;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      screenPins.push({ ep, x: p.x, y: p.y, r: radius + 8 * dpr });
    }

    // Floating label for selected pin if front-facing
    if (selectedEp) {
      const sp = screenPins.find((item) => item.ep.guid === selectedEp.guid);
      if (sp) {
        const label = selectedEp.location.name;
        ctx.font = `700 ${12 * dpr}px "Plus Jakarta Sans", sans-serif`;
        const tw = ctx.measureText(label).width;
        const padX = 9 * dpr;
        const boxW = tw + padX * 2;
        const boxH = 24 * dpr;
        const bx = Math.max(8 * dpr, Math.min(w - boxW - 8 * dpr, sp.x - boxW / 2));
        const by = Math.max(8 * dpr, sp.y - boxH - 12 * dpr);

        ctx.fillStyle = 'rgba(24, 24, 36, 0.92)';
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 999);
        ctx.fill();
        ctx.strokeStyle = '#FFD23F';
        ctx.lineWidth = 1.4 * dpr;
        ctx.stroke();

        ctx.fillStyle = '#FFD23F';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + padX, by + boxH / 2);
      }
    }
  }

  function tick() {
    if (targetLng !== null && targetLat !== null) {
      // Shortest angular delta for longitude
      let dLng = ((targetLng - rotLng + 540) % 360) - 180;
      let dLat = targetLat - rotLat;
      rotLng += dLng * 0.12;
      rotLat += dLat * 0.12;
      if (Math.abs(dLng) < 0.25 && Math.abs(dLat) < 0.25) {
        rotLng = targetLng;
        rotLat = targetLat;
        targetLng = null;
        targetLat = null;
      }
    } else if (!isDragging) {
      rotLng += velLng;
      rotLat = Math.max(-80, Math.min(80, rotLat + velLat));
      velLng *= 0.94;
      velLat *= 0.92;
      if (Math.abs(velLng) < 0.05 && Math.abs(velLat) < 0.01) {
        velLng = 0.055; // slow ambient rotation
      }
    }
    rotLng = ((rotLng + 540) % 360) - 180;
    drawGlobe();
    rafId = requestAnimationFrame(tick);
  }

  // Pointer drag + two-finger pinch-to-zoom
  canvasWrap.addEventListener('pointerdown', (e) => {
    canvasWrap.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    targetLng = null;
    targetLat = null;
    if (activePointers.size === 1) {
      isDragging = true;
      didDragMove = false;
      dragStartPos = { x: e.clientX, y: e.clientY };
      velLng = 0;
      velLat = 0;
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  });

  canvasWrap.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const prev = activePointers.get(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist) {
        const scaleDelta = dist / lastPinchDist;
        zoom = Math.max(0.75, Math.min(2.6, zoom * scaleDelta));
      }
      lastPinchDist = dist;
      didDragMove = true;
      return;
    }

    if (isDragging && activePointers.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      if (dragStartPos && Math.hypot(e.clientX - dragStartPos.x, e.clientY - dragStartPos.y) > 5) {
        didDragMove = true;
      }
      const sensitivity = 0.35 / Math.sqrt(zoom);
      rotLng -= dx * sensitivity;
      rotLat = Math.max(-80, Math.min(80, rotLat + dy * sensitivity));
      velLng = -dx * sensitivity * 0.45;
      velLat = dy * sensitivity * 0.45;
    }
  });

  function handlePointerEnd(e) {
    const wasSingleTap = activePointers.size === 1 && !didDragMove;
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = null;
    if (activePointers.size === 0) isDragging = false;

    if (wasSingleTap) {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tx = (e.clientX - rect.left) * dpr;
      const ty = (e.clientY - rect.top) * dpr;
      let hit = null;
      let bestDist = Infinity;
      for (const pin of screenPins) {
        const d = Math.hypot(pin.x - tx, pin.y - ty);
        if (d <= Math.max(pin.r, 18 * dpr) && d < bestDist) {
          bestDist = d;
          hit = pin.ep;
        }
      }
      if (hit) {
        selectEpisode(hit, { spinTo: true });
      }
    }
  }

  canvasWrap.addEventListener('pointerup', handlePointerEnd);
  canvasWrap.addEventListener('pointercancel', handlePointerEnd);

  canvasWrap.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    zoom = Math.max(0.75, Math.min(2.6, zoom * factor));
  }, { passive: false });

  container.querySelector('#globe-zoom-in')?.addEventListener('click', () => {
    zoom = Math.min(2.6, zoom * 1.22);
  });
  container.querySelector('#globe-zoom-out')?.addEventListener('click', () => {
    zoom = Math.max(0.75, zoom / 1.22);
  });
  container.querySelector('#globe-reset')?.addEventListener('click', () => {
    zoom = 1.0;
    flyTo(22, -25);
  });

  const onResize = () => resizeCanvas();
  window.addEventListener('resize', onResize);

  renderPills();
  renderSelectedCard();
  renderEpisodeList();
  renderSpaceStrip();
  resizeCanvas();
  rafId = requestAnimationFrame(tick);

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
  };
}
