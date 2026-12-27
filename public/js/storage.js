import { ALL_BADGES, SHOW_CONFIG } from './config.js';

const STORAGE_KEY = 'ffd_hub_state_v1';

function defaultState() {
  return {
    version: 1,
    profile: {
      name: 'Curious Listener',
      avatarId: 'fox'
    },
    totalPoints: 0,
    pointsBySource: {
      trivia: 0,
      twoTruths: 0,
      fiveClues: 0,
      playlistQuests: 0,
      listening: 0,
      friends: 0
    },
    triviaAnsweredGuids: [],
    triviaCorrect: 0,
    triviaTotal: 0,
    twoTruthsPlayedIds: [],
    twoTruthsCorrect: 0,
    twoTruthsTotal: 0,
    fiveCluesSolvedGuids: [],
    fiveCluesSolved: 0,
    fiveCluesPlayed: 0,
    likedGuids: [],
    likedMeta: {},
    playlistScorecards: [],
    listenedGuids: [],
    categoryListenCounts: {},
    globeExploredGuids: [],
    tipsFlippedIds: [],
    cardsSharedCount: 0,
    groupGamePlayed: false,
    topicSuggested: false,
    unlockedBadges: [],
    customPlaylists: [],
    favoritePlaylistIds: [],
    playlistOverrides: {}
  };
}

let state = loadState();
const listeners = new Set();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      profile: { ...defaultState().profile, ...(parsed.profile || {}) },
      pointsBySource: { ...defaultState().pointsBySource, ...(parsed.pointsBySource || {}) }
    };
  } catch {
    return defaultState();
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted browsers
  }
  listeners.forEach((fn) => {
    try {
      fn(state);
    } catch {
      // Ignore subscriber error
    }
  });
}

export function getState() {
  return state;
}

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function checkAndUnlockBadges() {
  const newlyUnlocked = [];
  for (const badge of ALL_BADGES) {
    if (!state.unlockedBadges.includes(badge.id) && badge.check(state)) {
      state.unlockedBadges.push(badge.id);
      newlyUnlocked.push(badge);
    }
  }
  if (newlyUnlocked.length > 0) {
    persist();
    window.dispatchEvent(new CustomEvent('ffd:badges-unlocked', { detail: newlyUnlocked }));
  }
  return newlyUnlocked;
}

export function awardPoints(amount, source = 'trivia') {
  const pts = Math.max(0, Math.round(Number(amount) || 0));
  if (!pts) return;
  state.totalPoints += pts;
  state.pointsBySource[source] = (state.pointsBySource[source] || 0) + pts;
  persist();
  checkAndUnlockBadges();
}

export function updateProfile({ name, avatarId }) {
  if (name !== undefined) {
    state.profile.name = String(name).trim().slice(0, 24) || 'Curious Listener';
  }
  if (avatarId) {
    state.profile.avatarId = avatarId;
  }
  persist();
}

export function recordTriviaAnswer(guid, correct) {
  if (!state.triviaAnsweredGuids.includes(guid)) {
    state.triviaAnsweredGuids.push(guid);
  }
  state.triviaTotal += 1;
  if (correct) {
    state.triviaCorrect += 1;
    awardPoints(SHOW_CONFIG.points.triviaCorrect, 'trivia');
  } else {
    persist();
    checkAndUnlockBadges();
  }
}

export function recordTwoTruthsResult(setId, spottedLie) {
  if (!state.twoTruthsPlayedIds.includes(setId)) {
    state.twoTruthsPlayedIds.push(setId);
  }
  state.twoTruthsTotal += 1;
  if (spottedLie) {
    state.twoTruthsCorrect += 1;
    awardPoints(SHOW_CONFIG.points.twoTruthsCorrect, 'twoTruths');
  } else {
    awardPoints(SHOW_CONFIG.points.twoTruthsAttempt, 'twoTruths');
  }
}

export function recordPlaylistScorecard(card) {
  // card: { id, playlistTitle, results: [true, false, ...], points, totalQuestions, correctCount, completedAt }
  state.playlistScorecards.unshift(card);
  state.playlistScorecards = state.playlistScorecards.slice(0, 30);
  awardPoints(card.points, 'playlistQuests');
}

export function recordEpisodeListen(ep) {
  if (!ep || !ep.guid) return false;
  if (state.listenedGuids.includes(ep.guid)) return false;
  state.listenedGuids.push(ep.guid);
  const cats = Array.isArray(ep.categories) && ep.categories.length ? ep.categories : [ep.primaryCategory || 'Science'];
  for (const cat of cats) {
    state.categoryListenCounts[cat] = (state.categoryListenCounts[cat] || 0) + 1;
  }
  awardPoints(SHOW_CONFIG.points.episodeListenBonus, 'listening');
  return true;
}

export function recordGlobeExplore(guid) {
  if (!guid || state.globeExploredGuids.includes(guid)) return;
  state.globeExploredGuids.push(guid);
  persist();
  checkAndUnlockBadges();
}

export function recordTipFlipped(tipId) {
  if (!tipId || state.tipsFlippedIds.includes(tipId)) return;
  state.tipsFlippedIds.push(tipId);
  persist();
  checkAndUnlockBadges();
}

export function recordCardShared() {
  state.cardsSharedCount += 1;
  persist();
  checkAndUnlockBadges();
}

export function recordGroupGamePlayed(pointsEarned = 0) {
  state.groupGamePlayed = true;
  if (pointsEarned > 0) {
    awardPoints(pointsEarned, 'friends');
  } else {
    persist();
    checkAndUnlockBadges();
  }
}

export function recordTopicSuggested() {
  state.topicSuggested = true;
  persist();
  checkAndUnlockBadges();
}

export function recordFiveCluesResult(guid, solved, pointsEarned = 0) {
  state.fiveCluesPlayed = (state.fiveCluesPlayed || 0) + 1;
  if (solved) {
    state.fiveCluesSolved = (state.fiveCluesSolved || 0) + 1;
    if (guid && !state.fiveCluesSolvedGuids.includes(guid)) {
      state.fiveCluesSolvedGuids.push(guid);
    }
    if (pointsEarned > 0) {
      awardPoints(pointsEarned, 'fiveClues');
      return;
    }
  }
  persist();
  checkAndUnlockBadges();
}

export function toggleLocalLike(guid, kind = 'episode') {
  if (!guid) return false;
  state.likedGuids = Array.isArray(state.likedGuids) ? state.likedGuids : [];
  state.likedMeta = state.likedMeta || {};
  const idx = state.likedGuids.indexOf(guid);
  let likedNow = false;
  if (idx >= 0) {
    state.likedGuids.splice(idx, 1);
    delete state.likedMeta[guid];
    likedNow = false;
  } else {
    state.likedGuids.unshift(guid);
    state.likedMeta[guid] = { kind, likedAt: Date.now() };
    likedNow = true;
  }
  persist();
  checkAndUnlockBadges();
  return likedNow;
}

export function isLocallyLiked(guid) {
  return Array.isArray(state.likedGuids) && state.likedGuids.includes(guid);
}

export function saveCustomPlaylist(playlist) {
  const idx = state.customPlaylists.findIndex((p) => p.id === playlist.id);
  if (idx >= 0) {
    state.customPlaylists[idx] = playlist;
  } else {
    state.customPlaylists.unshift(playlist);
  }
  persist();
}

export function deleteCustomPlaylist(id) {
  state.customPlaylists = state.customPlaylists.filter((p) => p.id !== id);
  state.favoritePlaylistIds = (state.favoritePlaylistIds || []).filter((fid) => fid !== id);
  persist();
}

export function toggleFavoritePlaylist(id) {
  if (!id) return false;
  state.favoritePlaylistIds = Array.isArray(state.favoritePlaylistIds) ? state.favoritePlaylistIds : [];
  const idx = state.favoritePlaylistIds.indexOf(id);
  let favNow = false;
  if (idx >= 0) {
    state.favoritePlaylistIds.splice(idx, 1);
    favNow = false;
  } else {
    state.favoritePlaylistIds.unshift(id);
    favNow = true;
  }
  persist();
  return favNow;
}

export function isFavoritePlaylist(id) {
  return Array.isArray(state.favoritePlaylistIds) && state.favoritePlaylistIds.includes(id);
}

export function savePlaylistOverride(id, orderGuids, uncheckedGuids) {
  state.playlistOverrides[id] = { orderGuids, uncheckedGuids };
  persist();
}

export function getPlaylistOverride(id) {
  return state.playlistOverrides[id] || null;
}

export function exportSyncCode() {
  const compact = {
    v: 1,
    p: state.profile,
    tp: state.totalPoints,
    pbs: state.pointsBySource,
    tc: state.triviaCorrect,
    tt: state.triviaTotal,
    ttc: state.twoTruthsCorrect,
    ttt: state.twoTruthsTotal,
    lg: state.listenedGuids.slice(0, 120),
    clc: state.categoryListenCounts,
    ub: state.unlockedBadges,
    ps: state.playlistScorecards.slice(0, 10)
  };
  const json = JSON.stringify(compact);
  return 'FFD-' + btoa(unescape(encodeURIComponent(json)));
}

export function importSyncCode(rawCode) {
  const clean = String(rawCode || '').trim().replace(/^FFD-/, '');
  if (!clean) throw new Error('Please paste a valid Sync Code.');
  const parsed = JSON.parse(decodeURIComponent(escape(atob(clean))));
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid Sync Code.');
  state.profile = { ...state.profile, ...(parsed.p || {}) };
  state.totalPoints = Math.max(state.totalPoints, Number(parsed.tp) || 0);
  if (parsed.pbs) {
    for (const [k, v] of Object.entries(parsed.pbs)) {
      state.pointsBySource[k] = Math.max(state.pointsBySource[k] || 0, Number(v) || 0);
    }
  }
  state.triviaCorrect = Math.max(state.triviaCorrect, Number(parsed.tc) || 0);
  state.triviaTotal = Math.max(state.triviaTotal, Number(parsed.tt) || 0);
  state.twoTruthsCorrect = Math.max(state.twoTruthsCorrect, Number(parsed.ttc) || 0);
  state.twoTruthsTotal = Math.max(state.twoTruthsTotal, Number(parsed.ttt) || 0);
  if (Array.isArray(parsed.lg)) {
    state.listenedGuids = Array.from(new Set([...state.listenedGuids, ...parsed.lg]));
  }
  if (parsed.clc) {
    for (const [k, v] of Object.entries(parsed.clc)) {
      state.categoryListenCounts[k] = Math.max(state.categoryListenCounts[k] || 0, Number(v) || 0);
    }
  }
  if (Array.isArray(parsed.ub)) {
    state.unlockedBadges = Array.from(new Set([...state.unlockedBadges, ...parsed.ub]));
  }
  if (Array.isArray(parsed.ps) && !state.playlistScorecards.length) {
    state.playlistScorecards = parsed.ps;
  }
  persist();
  checkAndUnlockBadges();
  return state;
}
