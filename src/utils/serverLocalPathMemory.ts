// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

/**
 * Persistent per-server memory of the last visited local directory.
 *
 * Used whenever a server profile does NOT define an explicit `localInitialPath`
 * ("Local Chemin"). Survives app restarts via localStorage (contains only local
 * filesystem paths keyed by profile ID or non-secret connection tuple).
 */

export const SERVER_LOCAL_PATH_STORAGE_KEY = 'aeroftp-server-last-local-paths';
const MAX_REMEMBERED_SERVERS = 200;

export interface ServerLocalPathIdentity {
  savedServerId?: string | null;
  protocol?: string | null;
  server?: string | null;
  port?: number | null;
  username?: string | null;
}

export function serverLocalPathKey(identity: ServerLocalPathIdentity): string | null {
  const savedId = identity.savedServerId?.trim();
  if (savedId) return `id:${savedId}`;
  const server = identity.server?.trim().toLowerCase();
  if (!server) return null;
  const protocol = (identity.protocol || 'ftp').trim().toLowerCase();
  const port = identity.port ? String(identity.port) : '';
  const username = (identity.username || '').trim().toLowerCase();
  return `conn:${protocol}|${server}|${port}|${username}`;
}

function readMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SERVER_LOCAL_PATH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeMap(map: Record<string, string>): void {
  try {
    const entries = Object.entries(map);
    const trimmed = entries.length > MAX_REMEMBERED_SERVERS
      ? Object.fromEntries(entries.slice(entries.length - MAX_REMEMBERED_SERVERS))
      : map;
    localStorage.setItem(SERVER_LOCAL_PATH_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Best-effort persistence (quota / private mode / SSR)
  }
}

export function getRememberedServerLocalPath(identity: ServerLocalPathIdentity): string | null {
  const key = serverLocalPathKey(identity);
  if (!key) return null;
  const map = readMap();
  return map[key] || null;
}

export function rememberServerLocalPath(identity: ServerLocalPathIdentity, localPath: string): void {
  const key = serverLocalPathKey(identity);
  const normalized = localPath?.trim();
  if (!key || !normalized) return;
  const map = readMap();
  // Re-insert at the end so pruning keeps the most recently visited servers
  if (key in map) delete map[key];
  map[key] = normalized;
  writeMap(map);
}

/**
 * Format a port knocking sequence string (e.g. `"11111, 22222:tcp; 33333"`)
 * into clean space-separated port numbers (`"11111 22222 33333"`) for the
 * Activity Log.
 */
export function formatPortKnockingPorts(sequence: string | null | undefined): string {
  if (!sequence) return '';
  return sequence
    .split(/[\s,;]+/)
    .map(token => token.trim())
    .filter(Boolean)
    .map(token => {
      const colonIdx = token.indexOf(':');
      const rawPort = colonIdx >= 0 ? token.slice(0, colonIdx).trim() : token;
      const num = Number.parseInt(rawPort, 10);
      return Number.isFinite(num) && num > 0 && num <= 65535 ? String(num) : rawPort;
    })
    .filter(Boolean)
    .join(' ');
}
