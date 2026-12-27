import { CLOUD_CONFIG, isFamilyFriendlyText } from './config.js';

/**
 * Community Public Playlists Client
 * - Syncs public listener-curated playlists with Supabase (`public_playlists` table)
 * - Falls back seamlessly to local server `/api/public-playlists` (for localhost testing)
 */

const CACHE_KEY = 'ffd_hub_community_playlists_cache_v1';
let communityPlaylists = loadCache();
let backendMode = 'none'; // 'supabase' | 'local-server' | 'none'

function loadCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(communityPlaylists));
  } catch {
    // ignore
  }
}

function getSupabaseEndpoint() {
  const raw = String(CLOUD_CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1\/?$/, '');
  return raw ? `${raw}/rest/v1` : '';
}

function normalizeRow(row) {
  return {
    id: row.id,
    title: row.title || 'Community Playlist',
    tagline: row.tagline || 'Curated by a Fun Facts Daily listener.',
    icon: row.icon || '🌐',
    color: row.color || '#3A86FF',
    creatorName: row.creator_name || row.creatorName || 'Curious Listener',
    episodeGuids: Array.isArray(row.episode_guids)
      ? row.episode_guids
      : Array.isArray(row.episodeGuids)
      ? row.episodeGuids
      : [],
    likesCount: Number(row.likes_count ?? row.likesCount ?? 0),
    remixedFrom: row.remixed_from || row.remixedFrom || null,
    visibility: 'public',
    type: 'community',
    createdAt: row.created_at || row.createdAt || new Date().toISOString()
  };
}

export function getCachedCommunityPlaylists() {
  return communityPlaylists;
}

export async function fetchCommunityPlaylists() {
  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();

  if (endpoint && key && !endpoint.includes('YOUR-PROJECT')) {
    try {
      const res = await fetch(
        `${endpoint}/public_playlists?select=*&order=likes_count.desc,created_at.desc&limit=100`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` } }
      );
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) {
          communityPlaylists = rows.map(normalizeRow);
          backendMode = 'supabase';
          saveCache();
          return communityPlaylists;
        }
      }
    } catch {
      // Fallback to local server
    }
  }

  try {
    const res = await fetch('/api/public-playlists');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.playlists)) {
        communityPlaylists = data.playlists.map(normalizeRow);
        backendMode = 'local-server';
        saveCache();
        return communityPlaylists;
      }
    }
  } catch {
    // Offline fallback
  }

  return communityPlaylists;
}

export async function publishCommunityPlaylist(pl) {
  const cleanTitle = String(pl.title || '').trim().slice(0, 80);
  const cleanTagline = String(pl.tagline || '').trim().slice(0, 180);
  const cleanCreator = String(pl.creatorName || 'Curious Listener').trim().slice(0, 32) || 'Curious Listener';

  if (!isFamilyFriendlyText(cleanTitle) || (cleanTagline && !isFamilyFriendlyText(cleanTagline)) || !isFamilyFriendlyText(cleanCreator)) {
    throw new Error('Please keep public playlist titles, descriptions, and creator names family-friendly!');
  }

  const record = {
    id: pl.id || `pub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    tagline: cleanTagline || `Curated by ${cleanCreator}`,
    icon: pl.icon || '🌐',
    color: pl.color || '#3A86FF',
    creator_name: cleanCreator,
    episode_guids: (pl.episodeGuids || []).slice(0, 100),
    likes_count: Number(pl.likesCount || 0),
    remixed_from: pl.remixedFrom || null
  };

  let publishedRemotely = false;
  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();

  if (endpoint && key && !endpoint.includes('YOUR-PROJECT')) {
    try {
      const res = await fetch(`${endpoint}/public_playlists`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation'
        },
        body: JSON.stringify(record)
      });
      if (res.ok) {
        backendMode = 'supabase';
        publishedRemotely = true;
      }
    } catch {
      // Fallback below
    }
  }

  if (!publishedRemotely) {
    try {
      const res = await fetch('/api/public-playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlist: record })
      });
      if (res.ok) {
        backendMode = 'local-server';
        publishedRemotely = true;
      }
    } catch {
      // Keep local cache
    }
  }

  const normalized = normalizeRow(record);
  const idx = communityPlaylists.findIndex((p) => p.id === normalized.id);
  if (idx >= 0) communityPlaylists[idx] = normalized;
  else communityPlaylists.unshift(normalized);
  saveCache();

  return { playlist: normalized, publishedRemotely, backendMode };
}

export async function likeCommunityPlaylist(id, delta = 1) {
  const target = communityPlaylists.find((p) => p.id === id);
  if (target) {
    target.likesCount = Math.max(0, (target.likesCount || 0) + (delta >= 0 ? 1 : -1));
    saveCache();
  }

  const endpoint = getSupabaseEndpoint();
  const key = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
  if (backendMode === 'supabase' && endpoint && key) {
    try {
      const res = await fetch(`${endpoint}/rpc/ffd_like_public_playlist`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ p_id: id, p_delta: delta >= 0 ? 1 : -1 })
      });
      if (res.ok) {
        const count = await res.json();
        if (target && typeof count === 'number') {
          target.likesCount = count;
          saveCache();
        }
      }
    } catch {
      // ignore
    }
    return;
  }

  try {
    const res = await fetch('/api/public-playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'like', id, delta: delta >= 0 ? 1 : -1 })
    });
    if (res.ok) {
      const data = await res.json();
      if (target && typeof data.likes_count === 'number') {
        target.likesCount = data.likes_count;
        saveCache();
      }
    }
  } catch {
    // ignore
  }
}
