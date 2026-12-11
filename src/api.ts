import type {
  AdminSettings,
  AdminSettingsUpdate,
  ConnectionTestResult,
  PlayerSettings,
  PlaylistResponse,
  SourceStatus,
  StatusResponse,
} from '../shared/types';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: string[],
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error || `HTTP ${res.status}`, res.status, data.details);
  }
  return res.json() as Promise<T>;
}

export const api = {
  settings: () => request<PlayerSettings>('GET', '/api/settings'),

  /** Returns null if the list is unchanged (ETag). */
  async playlist(version?: string): Promise<PlaylistResponse | null> {
    const res = await fetch('/api/playlist', {
      headers: version ? { 'If-None-Match': `"${version}"` } : {},
      cache: 'no-store',
    });
    if (res.status === 304) return null;
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
    return res.json();
  },

  session: () => request<{ authenticated: boolean; configured: boolean }>('GET', '/api/admin/session'),
  login: (password: string) => request<{ ok: true }>('POST', '/api/admin/login', { password }),
  logout: () => request<{ ok: true }>('POST', '/api/admin/logout', {}),
  adminSettings: () => request<AdminSettings>('GET', '/api/admin/settings'),
  saveSettings: (s: AdminSettingsUpdate) => request<AdminSettings>('PUT', '/api/admin/settings', s),
  status: () => request<StatusResponse>('GET', '/api/status'),
  testSource: (shareUrl: string, password?: string, sourceId?: string, localAddress?: string) =>
    request<ConnectionTestResult>('POST', '/api/admin/sources/test', { shareUrl, password, sourceId, localAddress }),
  refresh: (sourceId?: string) =>
    request<{ ok: true; sources: SourceStatus[] }>('POST', '/api/admin/sources/refresh', { sourceId }),
  clearCache: () => request<{ ok: true; removed: number }>('POST', '/api/admin/cache/clear', {}),
};
