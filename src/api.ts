import type {
  AdminSettings,
  AdminSettingsUpdate,
  ConnectionTestResult,
  PlayerSettingsResponse,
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

const GET_TIMEOUT_MS = 15_000;

/** GET that gives up eventually, so a hanging connection cannot stop the player's polling. */
async function getWithTimeout<T>(url: string, init: RequestInit, read: (res: Response) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GET_TIMEOUT_MS);
  try {
    return await read(await fetch(url, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const init: RequestInit = {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
  };
  const read = async (res: Response) => {
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new ApiError(data.error || `HTTP ${res.status}`, res.status, data.details);
    }
    return (await res.json()) as T;
  };
  return method === 'GET' ? getWithTimeout(url, init, read) : read(await fetch(url, init));
}

export const api = {
  settings: () => request<PlayerSettingsResponse>('GET', '/api/settings'),

  /** Returns null if the list is unchanged (ETag). */
  playlist(version?: string): Promise<PlaylistResponse | null> {
    const headers: Record<string, string> = version ? { 'If-None-Match': `"${version}"` } : {};
    return getWithTimeout('/api/playlist', { headers, cache: 'no-store' }, async (res) => {
      if (res.status === 304) return null;
      if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
      return (await res.json()) as PlaylistResponse;
    });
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
