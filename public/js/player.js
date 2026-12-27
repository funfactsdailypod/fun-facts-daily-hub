import { SHOW_CONFIG, escapeHtml, formatDuration } from './config.js';
import { recordEpisodeListen } from './storage.js';

/**
 * Global Unified Audio Engine + Persistent Sticky Bottom Mini-Player.
 * Features:
 * - Seamless background audio across all pages
 * - Playback Speed control (1x, 1.25x, 1.5x, 2x)
 * - Sleep Timer (Off, 5m, 15m, 30m, End of Episode)
 * - Auto-advancing checked playlist queue
 * - Real-time inline player synchronization
 */

const audio = new Audio();
audio.preload = 'metadata';

const RESUME_KEY = 'ffd_hub_resume_v1';
let resumeMap = loadResumeMap();
let lastResumeSaveMs = 0;

function loadResumeMap() {
  try {
    return JSON.parse(localStorage.getItem(RESUME_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveResumePosition(guid, seconds, duration) {
  if (!guid || !Number.isFinite(seconds)) return;
  if (duration > 0 && seconds >= duration - 12) {
    delete resumeMap[guid];
  } else if (seconds >= 8) {
    resumeMap[guid] = Math.floor(seconds);
  }
  // Keep at most 60 recent episode timestamps
  const keys = Object.keys(resumeMap);
  if (keys.length > 60) delete resumeMap[keys[0]];
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify(resumeMap));
  } catch {
    // ignore
  }
}

function updateMediaSessionMetadata(ep) {
  if (!('mediaSession' in navigator) || !ep) return;
  try {
    const artSrc = ep.artworkUrl || SHOW_CONFIG.defaultArtwork;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ep.title || 'Fun Facts Daily',
      artist: 'Kyle Wood • Fun Facts Daily',
      album: ep.primaryCategory || 'Fun Facts Daily Podcast',
      artwork: [
        { src: artSrc, sizes: '512x512', type: 'image/png' },
        { src: './icons/logo-512.png', sizes: '512x512', type: 'image/png' }
      ]
    });
  } catch {
    // ignore unsupported browsers
  }
}

function syncMediaSessionPlayback() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = !audio.paused && !audio.ended && currentEpisode ? 'playing' : 'paused';
    if (typeof navigator.mediaSession.setPositionState === 'function' && Number.isFinite(audio.duration) && audio.duration > 0) {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1,
        position: Math.min(audio.duration, Math.max(0, audio.currentTime || 0))
      });
    }
  } catch {
    // ignore
  }
}

function initMediaSessionHandlers() {
  if (!('mediaSession' in navigator)) return;
  const bind = (action, fn) => {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch {
      // ignore unsupported action
    }
  };
  bind('play', () => { if (currentEpisode) { audio.play().catch(() => {}); emitPlayerChange(); } });
  bind('pause', () => { audio.pause(); emitPlayerChange(); });
  bind('seekbackward', (details) => seekBy(-(details?.seekOffset || 15)));
  bind('seekforward', (details) => seekBy(details?.seekOffset || 30));
  bind('seekto', (details) => {
    if (typeof details?.seekTime === 'number' && currentEpisode) {
      audio.currentTime = Math.max(0, details.seekTime);
      emitPlayerChange();
    }
  });
  bind('previoustrack', () => playPrevInQueue());
  bind('nexttrack', () => playNextInQueue());
}

initMediaSessionHandlers();

const SPEED_STEPS = [1, 1.25, 1.5, 2];
const SLEEP_STEPS = [
  { id: 'off', label: 'Off', mins: 0 },
  { id: '5m', label: '5m', mins: 5 },
  { id: '15m', label: '15m', mins: 15 },
  { id: '30m', label: '30m', mins: 30 },
  { id: 'end', label: 'End', mins: -1 }
];

let currentEpisode = null;
let queue = [];
let queueTitle = '';
let queueIndex = -1;
let listenSecondsAccum = 0;
let lastTimeUpdateMs = 0;
let episodeCountedGuid = null;

let speedIdx = 0;
let sleepIdx = 0;
let sleepEndsAtMs = 0;
let sleepIntervalId = null;

const playerListeners = new Set();

export function onPlayerChange(fn) {
  playerListeners.add(fn);
  return () => playerListeners.delete(fn);
}

function emitPlayerChange() {
  const snapshot = getPlayerState();
  syncAllInlinePlayers(snapshot);
  renderMiniPlayer(snapshot);
  playerListeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore
    }
  });
}

export function getPlayerState() {
  const sleepMode = SLEEP_STEPS[sleepIdx];
  let sleepRemainingSec = 0;
  if (sleepMode.mins > 0 && sleepEndsAtMs > 0) {
    sleepRemainingSec = Math.max(0, Math.ceil((sleepEndsAtMs - Date.now()) / 1000));
  }
  return {
    episode: currentEpisode,
    playing: !audio.paused && !audio.ended && Boolean(currentEpisode),
    currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
    duration: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (currentEpisode?.durationSec || 0),
    queue,
    queueTitle,
    queueIndex,
    playbackRate: SPEED_STEPS[speedIdx],
    sleepMode,
    sleepRemainingSec
  };
}

export function cyclePlaybackSpeed() {
  speedIdx = (speedIdx + 1) % SPEED_STEPS.length;
  audio.playbackRate = SPEED_STEPS[speedIdx];
  emitPlayerChange();
  return SPEED_STEPS[speedIdx];
}

function clearSleepInterval() {
  if (sleepIntervalId) {
    clearInterval(sleepIntervalId);
    sleepIntervalId = null;
  }
}

export function cycleSleepTimer() {
  sleepIdx = (sleepIdx + 1) % SLEEP_STEPS.length;
  const mode = SLEEP_STEPS[sleepIdx];
  clearSleepInterval();
  if (mode.mins > 0) {
    sleepEndsAtMs = Date.now() + mode.mins * 60 * 1000;
    sleepIntervalId = setInterval(() => {
      if (sleepEndsAtMs > 0 && Date.now() >= sleepEndsAtMs) {
        audio.pause();
        sleepIdx = 0;
        sleepEndsAtMs = 0;
        clearSleepInterval();
        window.dispatchEvent(new CustomEvent('ffd:sleep-timer-ended'));
        emitPlayerChange();
      } else {
        emitPlayerChange();
      }
    }, 1000);
  } else {
    sleepEndsAtMs = 0;
  }
  emitPlayerChange();
  return mode;
}

export function playEpisode(episode, { startSeconds = null, queueEpisodes = null, playlistName = '' } = {}) {
  if (!episode || !episode.audioUrl) return;

  if (Array.isArray(queueEpisodes) && queueEpisodes.length) {
    queue = queueEpisodes;
    queueTitle = playlistName || 'Up Next Queue';
    queueIndex = queue.findIndex((e) => e.guid === episode.guid);
    if (queueIndex < 0) queueIndex = 0;
  } else if (!queue.some((e) => e.guid === episode.guid)) {
    queue = [episode];
    queueTitle = '';
    queueIndex = 0;
  } else {
    queueIndex = queue.findIndex((e) => e.guid === episode.guid);
  }

  const isSame = currentEpisode && currentEpisode.guid === episode.guid;
  const savedResume = !isSame && startSeconds === null ? Number(resumeMap[episode.guid] || 0) : 0;
  const effectiveStart = typeof startSeconds === 'number' ? startSeconds : (savedResume >= 8 ? savedResume : null);

  if (!isSame) {
    currentEpisode = episode;
    listenSecondsAccum = 0;
    episodeCountedGuid = null;
    audio.src = episode.audioUrl;
    audio.load();
    updateMediaSessionMetadata(episode);
  }

  audio.playbackRate = SPEED_STEPS[speedIdx];

  const applyStartAndPlay = () => {
    if (typeof effectiveStart === 'number' && effectiveStart >= 0) {
      try {
        audio.currentTime = effectiveStart;
      } catch {
        // seek after loadedmetadata
      }
    }
    audio.playbackRate = SPEED_STEPS[speedIdx];
    const p = audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  };

  if (!isSame && typeof effectiveStart === 'number' && effectiveStart > 0) {
    const onMeta = () => {
      audio.removeEventListener('loadedmetadata', onMeta);
      try {
        audio.currentTime = Math.min(effectiveStart, Math.max(0, (audio.duration || effectiveStart + 5) - 5));
        audio.playbackRate = SPEED_STEPS[speedIdx];
      } catch {
        // ignore
      }
    };
    audio.addEventListener('loadedmetadata', onMeta);
  }

  applyStartAndPlay();
  emitPlayerChange();
}

export function pauseGlobalAudio() {
  if (!audio.paused) {
    audio.pause();
    emitPlayerChange();
  }
}

export function toggleEpisode(episode, opts = {}) {
  if (currentEpisode && currentEpisode.guid === episode.guid) {
    if (audio.paused) {
      audio.playbackRate = SPEED_STEPS[speedIdx];
      const p = audio.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      audio.pause();
    }
    emitPlayerChange();
  } else {
    playEpisode(episode, opts);
  }
}

export function seekBy(deltaSec) {
  if (!currentEpisode) return;
  const dur = Number.isFinite(audio.duration) ? audio.duration : (currentEpisode.durationSec || 0);
  audio.currentTime = Math.max(0, Math.min(dur || 99999, (audio.currentTime || 0) + deltaSec));
  emitPlayerChange();
}

export function seekToRatio(ratio) {
  if (!currentEpisode) return;
  const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (currentEpisode.durationSec || 0);
  if (!dur) return;
  audio.currentTime = Math.max(0, Math.min(dur, dur * ratio));
  emitPlayerChange();
}

export function playNextInQueue() {
  if (!queue.length || queueIndex < 0 || queueIndex >= queue.length - 1) return false;
  queueIndex += 1;
  playEpisode(queue[queueIndex], { queueEpisodes: queue, playlistName: queueTitle });
  return true;
}

export function playPrevInQueue() {
  if (!queue.length || queueIndex <= 0) return false;
  queueIndex -= 1;
  playEpisode(queue[queueIndex], { queueEpisodes: queue, playlistName: queueTitle });
  return true;
}

export function stopAndClosePlayer() {
  audio.pause();
  clearSleepInterval();
  sleepIdx = 0;
  sleepEndsAtMs = 0;
  currentEpisode = null;
  queue = [];
  queueTitle = '';
  queueIndex = -1;
  emitPlayerChange();
}

audio.addEventListener('play', () => { syncMediaSessionPlayback(); emitPlayerChange(); });
audio.addEventListener('pause', () => {
  if (currentEpisode) saveResumePosition(currentEpisode.guid, audio.currentTime, audio.duration);
  syncMediaSessionPlayback();
  emitPlayerChange();
});
audio.addEventListener('loadedmetadata', () => { syncMediaSessionPlayback(); emitPlayerChange(); });
audio.addEventListener('ended', () => {
  if (currentEpisode) saveResumePosition(currentEpisode.guid, audio.duration || 99999, audio.duration || 99999);
  if (currentEpisode && episodeCountedGuid !== currentEpisode.guid) {
    episodeCountedGuid = currentEpisode.guid;
    const isNew = recordEpisodeListen(currentEpisode);
    if (isNew) {
      window.dispatchEvent(new CustomEvent('ffd:listen-credited', { detail: currentEpisode }));
    }
  }
  // If sleep timer is set to "End of Episode", stop here instead of advancing queue
  if (SLEEP_STEPS[sleepIdx].id === 'end') {
    sleepIdx = 0;
    sleepEndsAtMs = 0;
    clearSleepInterval();
    window.dispatchEvent(new CustomEvent('ffd:sleep-timer-ended'));
    emitPlayerChange();
    return;
  }
  if (!playNextInQueue()) {
    emitPlayerChange();
  }
});

audio.addEventListener('timeupdate', () => {
  const now = Date.now();
  if (!audio.paused && currentEpisode) {
    if (lastTimeUpdateMs && now - lastTimeUpdateMs < 2000) {
      listenSecondsAccum += (now - lastTimeUpdateMs) / 1000;
    }
    lastTimeUpdateMs = now;
    if (listenSecondsAccum >= 20 && episodeCountedGuid !== currentEpisode.guid) {
      episodeCountedGuid = currentEpisode.guid;
      const isNew = recordEpisodeListen(currentEpisode);
      if (isNew) {
        window.dispatchEvent(new CustomEvent('ffd:listen-credited', { detail: currentEpisode }));
      }
    }
    if (now - lastResumeSaveMs >= 5000) {
      lastResumeSaveMs = now;
      saveResumePosition(currentEpisode.guid, audio.currentTime, audio.duration);
      syncMediaSessionPlayback();
    }
  } else {
    lastTimeUpdateMs = now;
  }
  emitPlayerChange();
});

export function renderInlinePlayerHtml(ep, { compact = false, cueSeconds = null, label = '' } = {}) {
  if (!ep) return '';
  const state = getPlayerState();
  const isCurrent = state.episode && state.episode.guid === ep.guid;
  const isPlaying = isCurrent && state.playing;
  const cur = isCurrent ? state.currentTime : 0;
  const dur = isCurrent && state.duration ? state.duration : (ep.durationSec || 0);
  const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
  const cueAttr = typeof cueSeconds === 'number' ? `data-cue="${cueSeconds}"` : '';

  return `
    <div class="inline-player ${compact ? 'inline-player--compact' : ''} ${isCurrent ? 'is-active' : ''}" data-inline-player="${escapeHtml(ep.guid)}" ${cueAttr}>
      <div class="inline-player__top">
        <button type="button" class="player-play-btn" data-action="player-toggle" data-guid="${escapeHtml(ep.guid)}" ${cueAttr} aria-label="${isPlaying ? 'Pause' : 'Play'} ${escapeHtml(ep.title)}">
          <span class="play-icon">${isPlaying ? '❚❚' : '▶'}</span>
        </button>
        <div class="inline-player__meta">
          ${label ? `<div class="inline-player__eyebrow">${escapeHtml(label)}</div>` : ''}
          <div class="inline-player__title">${escapeHtml(ep.title)}</div>
          <div class="inline-player__scrubber-row">
            <span class="mono-time" data-player-cur>${formatDuration(cur)}</span>
            <input
              type="range"
              min="0"
              max="1000"
              value="${Math.round(pct * 10)}"
              class="player-scrubber"
              data-action="player-seek"
              data-guid="${escapeHtml(ep.guid)}"
              aria-label="Seek audio position"
            />
            <span class="mono-time" data-player-dur>${formatDuration(dur)}</span>
          </div>
        </div>
      </div>
      <div class="inline-player__controls">
        <button type="button" class="player-chip-btn" data-action="player-skip" data-guid="${escapeHtml(ep.guid)}" data-delta="-15">-15s</button>
        <button type="button" class="player-chip-btn" data-action="player-skip" data-guid="${escapeHtml(ep.guid)}" data-delta="30">+30s</button>
        ${typeof cueSeconds === 'number' ? `<button type="button" class="player-chip-btn player-chip-btn--accent" data-action="player-cue" data-guid="${escapeHtml(ep.guid)}" data-cue="${cueSeconds}">🎯 Jump to ${formatDuration(cueSeconds)}</button>` : ''}
      </div>
    </div>
  `;
}

function syncAllInlinePlayers(snapshot) {
  document.querySelectorAll('[data-inline-player]').forEach((el) => {
    const guid = el.getAttribute('data-inline-player');
    const isCurrent = snapshot.episode && snapshot.episode.guid === guid;
    const isPlaying = isCurrent && snapshot.playing;
    el.classList.toggle('is-active', Boolean(isCurrent));
    const icon = el.querySelector('.play-icon');
    if (icon) icon.textContent = isPlaying ? '❚❚' : '▶';
    if (isCurrent) {
      const curEl = el.querySelector('[data-player-cur]');
      const durEl = el.querySelector('[data-player-dur]');
      const range = el.querySelector('[data-action="player-seek"]');
      if (curEl) curEl.textContent = formatDuration(snapshot.currentTime);
      if (durEl) durEl.textContent = formatDuration(snapshot.duration);
      if (range && document.activeElement !== range) {
        const pct = snapshot.duration > 0 ? Math.min(1000, Math.round((snapshot.currentTime / snapshot.duration) * 1000)) : 0;
        range.value = String(pct);
      }
    }
  });
}

export function bindGlobalInlinePlayerEvents(getEpisodeByGuid) {
  document.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-action="player-toggle"]');
    if (toggleBtn) {
      e.stopPropagation();
      const guid = toggleBtn.getAttribute('data-guid');
      const ep = getEpisodeByGuid(guid);
      if (!ep) return;
      const cueAttr = toggleBtn.getAttribute('data-cue');
      const startSeconds = cueAttr !== null ? Number(cueAttr) : null;
      toggleEpisode(ep, { startSeconds: currentEpisode?.guid === ep.guid ? null : startSeconds });
      return;
    }

    const cueBtn = e.target.closest('[data-action="player-cue"]');
    if (cueBtn) {
      e.stopPropagation();
      const guid = cueBtn.getAttribute('data-guid');
      const cue = Number(cueBtn.getAttribute('data-cue') || 0);
      const ep = getEpisodeByGuid(guid);
      if (ep) playEpisode(ep, { startSeconds: cue });
      return;
    }

    const skipBtn = e.target.closest('[data-action="player-skip"]');
    if (skipBtn) {
      e.stopPropagation();
      const guid = skipBtn.getAttribute('data-guid');
      const delta = Number(skipBtn.getAttribute('data-delta') || 0);
      if (currentEpisode && currentEpisode.guid === guid) {
        seekBy(delta);
      } else {
        const ep = getEpisodeByGuid(guid);
        if (ep) playEpisode(ep);
      }
    }
  });

  document.addEventListener('input', (e) => {
    const scrubber = e.target.closest('[data-action="player-seek"]');
    if (!scrubber) return;
    e.stopPropagation();
    const guid = scrubber.getAttribute('data-guid');
    const ratio = Number(scrubber.value) / 1000;
    if (currentEpisode && currentEpisode.guid === guid) {
      seekToRatio(ratio);
    } else {
      const ep = getEpisodeByGuid(guid);
      if (ep) {
        playEpisode(ep, { startSeconds: Math.floor((ep.durationSec || 800) * ratio) });
      }
    }
  });
}

function formatSleepLabel(snapshot) {
  if (snapshot.sleepMode.id === 'off') return '🌙';
  if (snapshot.sleepMode.id === 'end') return '🌙 End';
  return `🌙 ${formatDuration(snapshot.sleepRemainingSec)}`;
}

function renderMiniPlayer(snapshot) {
  const wrap = document.getElementById('mini-player');
  if (!wrap) return;
  if (!snapshot.episode) {
    wrap.hidden = true;
    document.body.classList.remove('has-mini-player');
    return;
  }
  wrap.hidden = false;
  document.body.classList.add('has-mini-player');

  const ep = snapshot.episode;
  const pct = snapshot.duration > 0 ? Math.min(1000, Math.round((snapshot.currentTime / snapshot.duration) * 1000)) : 0;
  const hasQueue = snapshot.queue.length > 1;
  const speedTxt = `${snapshot.playbackRate}×`;
  const sleepTxt = formatSleepLabel(snapshot);
  const sleepActive = snapshot.sleepMode.id !== 'off';

  if (wrap.dataset.guid === ep.guid && wrap.dataset.qlen === String(snapshot.queue.length)) {
    const playBtn = wrap.querySelector('#mp-play');
    if (playBtn) playBtn.textContent = snapshot.playing ? '❚❚' : '▶';
    const curEl = wrap.querySelector('#mp-cur');
    const durEl = wrap.querySelector('#mp-dur');
    const range = wrap.querySelector('#mp-range');
    const speedBtn = wrap.querySelector('#mp-speed');
    const sleepBtn = wrap.querySelector('#mp-sleep');
    if (curEl) curEl.textContent = formatDuration(snapshot.currentTime);
    if (durEl) durEl.textContent = formatDuration(snapshot.duration);
    if (range && document.activeElement !== range) range.value = String(pct);
    if (speedBtn) {
      speedBtn.textContent = speedTxt;
      speedBtn.classList.toggle('is-active', snapshot.playbackRate !== 1);
    }
    if (sleepBtn) {
      sleepBtn.textContent = sleepTxt;
      sleepBtn.classList.toggle('is-active', sleepActive);
    }
    const qInfo = wrap.querySelector('#mp-queue-info');
    if (qInfo && hasQueue) {
      qInfo.textContent = `${snapshot.queueTitle || 'Playlist'} • ${snapshot.queueIndex + 1}/${snapshot.queue.length}`;
    }
    return;
  }

  wrap.dataset.guid = ep.guid;
  wrap.dataset.qlen = String(snapshot.queue.length);

  wrap.innerHTML = `
    <div class="mini-player__inner">
      <div class="mini-player__progress-top">
        <input type="range" id="mp-range" min="0" max="1000" value="${pct}" class="mini-player__scrubber" aria-label="Mini player progress" />
      </div>
      <div class="mini-player__row">
        <img src="${escapeHtml(ep.artworkUrl || SHOW_CONFIG.defaultArtwork)}" alt="" class="mini-player__art" />
        <div class="mini-player__info">
          <div class="mini-player__title">${escapeHtml(ep.title)}</div>
          <div class="mini-player__sub">
            <span class="mono-time" id="mp-cur">${formatDuration(snapshot.currentTime)}</span> /
            <span class="mono-time" id="mp-dur">${formatDuration(snapshot.duration)}</span>
            ${hasQueue ? `<span class="mini-player__queue-badge" id="mp-queue-info">${escapeHtml(snapshot.queueTitle || 'Playlist')} • ${snapshot.queueIndex + 1}/${snapshot.queue.length}</span>` : ''}
          </div>
        </div>
        <div class="mini-player__controls">
          ${hasQueue ? `<button type="button" class="mp-btn" id="mp-prev" title="Previous episode" ${snapshot.queueIndex <= 0 ? 'disabled' : ''}>⏮</button>` : ''}
          <button type="button" class="mp-btn mp-btn--skip" id="mp-back15" title="Back 15 seconds">-15</button>
          <button type="button" class="mp-btn mp-btn--primary" id="mp-play" title="Play or Pause">${snapshot.playing ? '❚❚' : '▶'}</button>
          <button type="button" class="mp-btn mp-btn--skip" id="mp-fwd30" title="Forward 30 seconds">+30</button>
          ${hasQueue ? `<button type="button" class="mp-btn" id="mp-next" title="Next episode" ${snapshot.queueIndex >= snapshot.queue.length - 1 ? 'disabled' : ''}>⏭</button>` : ''}
          <button type="button" class="mp-btn mp-btn--util ${snapshot.playbackRate !== 1 ? 'is-active' : ''}" id="mp-speed" title="Playback speed (1×, 1.25×, 1.5×, 2×)">${speedTxt}</button>
          <button type="button" class="mp-btn mp-btn--util ${sleepActive ? 'is-active' : ''}" id="mp-sleep" title="Sleep timer (Off, 5m, 15m, 30m, End of Episode)">${sleepTxt}</button>
          <button type="button" class="mp-btn mp-btn--close" id="mp-close" title="Close player">✕</button>
        </div>
      </div>
    </div>
  `;

  wrap.querySelector('#mp-play')?.addEventListener('click', () => toggleEpisode(ep));
  wrap.querySelector('#mp-back15')?.addEventListener('click', () => seekBy(-15));
  wrap.querySelector('#mp-fwd30')?.addEventListener('click', () => seekBy(30));
  wrap.querySelector('#mp-prev')?.addEventListener('click', () => playPrevInQueue());
  wrap.querySelector('#mp-next')?.addEventListener('click', () => playNextInQueue());
  wrap.querySelector('#mp-speed')?.addEventListener('click', () => cyclePlaybackSpeed());
  wrap.querySelector('#mp-sleep')?.addEventListener('click', () => {
    const m = cycleSleepTimer();
    window.dispatchEvent(new CustomEvent('ffd:sleep-timer-changed', { detail: m }));
  });
  wrap.querySelector('#mp-close')?.addEventListener('click', () => stopAndClosePlayer());
  wrap.querySelector('#mp-range')?.addEventListener('input', (e) => {
    seekToRatio(Number(e.target.value) / 1000);
  });
}
