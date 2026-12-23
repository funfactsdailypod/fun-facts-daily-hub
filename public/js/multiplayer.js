import { CLOUD_CONFIG, SHOW_CONFIG, isFamilyFriendlyText } from './config.js';

const LOCAL_ROOMS_KEY = 'ffd_hub_group_rooms_v1';
const SAFE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export function generateRandomCode() {
  for (let i = 0; i < 40; i++) {
    let code = '';
    for (let j = 0; j < 6; j++) code += SAFE_CHARS[Math.floor(Math.random() * SAFE_CHARS.length)];
    if (isFamilyFriendlyText(code)) return code;
  }
  return `FFD${Math.floor(100 + Math.random() * 899)}`;
}

function getSupabaseEndpoint() {
  const raw = String(CLOUD_CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1\/?$/, '');
  return raw ? `${raw}/rest/v1` : '';
}

export function recomputeRoomScores(room) {
  if (!room || !room.players || typeof room.players !== 'object') return room;
  const basePts = SHOW_CONFIG.points.friendsCorrectBase || 100;
  const firstBonus = SHOW_CONFIG.points.friendsFirstBonus || 50;
  const secondBonus = SHOW_CONFIG.points.friendsSecondBonus || 20;
  const qCount = Array.isArray(room.questionGuids) ? room.questionGuids.length : 0;

  for (const p of Object.values(room.players)) {
    p.score = 0;
    p.correctCount = 0;
    p.answers = p.answers || {};
  }

  for (let qIdx = 0; qIdx < qCount; qIdx++) {
    const qKey = String(qIdx);
    const correctEntries = [];
    for (const [pid, player] of Object.entries(room.players)) {
      const ans = player.answers[qKey] || player.answers[qIdx];
      if (!ans) continue;
      if (ans.correct) correctEntries.push({ pid, player, ans });
      else {
        ans.points = 0;
        ans.speedRank = null;
      }
    }
    correctEntries.sort((a, b) => (Number(a.ans.answeredAt) || 0) - (Number(b.ans.answeredAt) || 0) || a.pid.localeCompare(b.pid));
    correctEntries.forEach(({ ans }, rankIdx) => {
      const bonus = rankIdx === 0 ? firstBonus : rankIdx === 1 ? secondBonus : 0;
      ans.points = basePts + bonus;
      ans.speedRank = rankIdx + 1;
    });
  }

  for (const p of Object.values(room.players)) {
    for (const ans of Object.values(p.answers || {})) {
      if (!ans) continue;
      p.score += Number(ans.points) || 0;
      if (ans.correct) p.correctCount += 1;
    }
  }
  return room;
}

export class GroupRoomClient {
  constructor() {
    this.endpoint = getSupabaseEndpoint();
    this.apiKey = String(CLOUD_CONFIG.supabaseAnonKey || '').trim();
    this.useCloud = Boolean(this.endpoint && this.apiKey && !this.endpoint.includes('YOUR-PROJECT'));
    this.useLocalApi = false;
    this.lanBaseUrl = null;
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ffd_hub_rooms') : null;
  }

  async init() {
    if (this.useCloud) return;
    try {
      const res = await fetch('/api/network-info');
      if (res.ok) {
        const info = await res.json();
        this.useLocalApi = true;
        this.lanBaseUrl = info.lanUrl || window.location.origin;
      }
    } catch {
      this.useLocalApi = false;
    }
  }

  getShareBaseUrl() {
    if (this.useLocalApi && this.lanBaseUrl && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      return this.lanBaseUrl;
    }
    // Always route Play with Friends QR invites from Patreon to the public no-paywall hub
    if (location.hostname.toLowerCase().startsWith('patreon.') && SHOW_CONFIG.publicHubUrl) {
      return `${SHOW_CONFIG.publicHubUrl.replace(/\/+$/, '')}/`;
    }
    return `${location.origin}${location.pathname}`;
  }

  readLocalRooms() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_ROOMS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  writeLocalRooms(map) {
    try {
      localStorage.setItem(LOCAL_ROOMS_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  }

  async getRoom(code) {
    const clean = normalizeCode(code);
    if (!clean) return null;

    if (this.useCloud) {
      const res = await fetch(`${this.endpoint}/trivia_rooms?code=eq.${encodeURIComponent(clean)}&select=code,payload,expires_at`, {
        headers: { apikey: this.apiKey, Authorization: `Bearer ${this.apiKey}` }
      });
      if (!res.ok) return null;
      const rows = await res.json();
      if (!rows.length || !rows[0].payload) return null;
      return recomputeRoomScores(rows[0].payload);
    }

    if (this.useLocalApi) {
      const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}`);
      if (!res.ok) return null;
      const data = await res.json();
      return data ? recomputeRoomScores(data) : null;
    }

    const rooms = this.readLocalRooms();
    return rooms[clean] ? recomputeRoomScores(rooms[clean]) : null;
  }

  async saveRoom(room) {
    recomputeRoomScores(room);
    room.updatedAt = Date.now();

    if (this.useCloud) {
      const existing = await this.getRoom(room.code);
      const merged = existing ? this.mergeRooms(existing, room) : room;
      const body = {
        code: merged.code,
        expires_at: new Date(merged.expiresAt).toISOString(),
        payload: merged
      };
      await fetch(`${this.endpoint}/trivia_rooms`, {
        method: 'POST',
        headers: {
          apikey: this.apiKey,
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify(body)
      });
      return merged;
    }

    if (this.useLocalApi) {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(room)
      });
      if (res.ok) return await res.json();
    }

    const rooms = this.readLocalRooms();
    rooms[room.code] = rooms[room.code] ? this.mergeRooms(rooms[room.code], room) : room;
    this.writeLocalRooms(rooms);
    this.channel?.postMessage({ type: 'room-updated', code: room.code });
    return rooms[room.code];
  }

  mergeRooms(existing, incoming) {
    const merged = incoming._lastUpdateRole === 'player' ? { ...existing } : { ...existing, ...incoming };
    const mergedPlayers = {};
    const oldP = existing.players || {};
    const newP = incoming.players || {};
    for (const pid of new Set([...Object.keys(oldP), ...Object.keys(newP)])) {
      if (oldP[pid] && newP[pid]) {
        mergedPlayers[pid] = {
          ...oldP[pid],
          ...newP[pid],
          answers: { ...(oldP[pid].answers || {}), ...(newP[pid].answers || {}) }
        };
      } else {
        mergedPlayers[pid] = { ...(newP[pid] || oldP[pid]) };
      }
    }
    merged.players = mergedPlayers;
    return recomputeRoomScores(merged);
  }
}
