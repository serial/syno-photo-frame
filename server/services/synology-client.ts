/**
 * Synology Photos client for album share links ("/mo/sharing/<passphrase>").
 *
 * Built from the web API that the Synology Photos sharing page uses itself and
 * checked against DSM 7 / Synology Photos (see docs/phase1-synology-api.md).
 * No code was copied from the reference projects; they served as API
 * documentation only.
 *
 * Flow:
 *   1. GET <share-url>            -> sets the "sharing_sid" cookie (required)
 *   2. (password) SYNO.Core.Sharing.Login        -> unlocks the session  [not yet verified]
 *   3. POST webapi/entry.cgi      -> Browse.Album / Browse.Item
 *      Header X-SYNO-SHARING: <passphrase>, Cookie sharing_sid, Parameter passphrase
 *   4. GET  webapi/entry.cgi?api=SYNO.Foto.Thumbnail  -> JPEG (sm/m/xl)
 *   5. GET  webapi/entry.cgi?api=SYNO.Foto.Streaming  -> video/mp4 with range support
 */

export type SynologyErrorKind =
  | 'network'
  | 'invalid-share'
  | 'session'
  | 'password-required'
  | 'permission'
  | 'not-found'
  | 'api';

export class SynologyError extends Error {
  constructor(
    message: string,
    readonly kind: SynologyErrorKind,
    readonly code?: number,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'SynologyError';
  }

  /** Temporary errors are worth a retry later (NAS unreachable, timeout). */
  get temporary(): boolean {
    return this.kind === 'network' || this.kind === 'session';
  }
}

/** Synology error codes that mean: get a new session. */
const SESSION_ERROR_CODES = new Set([106, 107, 119, 122]);
const PERMISSION_ERROR_CODES = new Set([105, 804]);

export interface ShareLocation {
  origin: string;
  /** Path up to and including "/mo/sharing", e.g. "/mo/sharing" or "/photo/mo/sharing". */
  sharingBase: string;
  passphrase: string;
  shareUrl: string;
  apiUrl: string;
}

const PASSPHRASE_RE = /^[A-Za-z0-9_-]{4,64}$/;

/** Parses a Synology Photos share link. Throws SynologyError('invalid-share') if it is not one. */
export function parseShareUrl(input: string): ShareLocation {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new SynologyError('Kein gültiger Link', 'invalid-share');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SynologyError('Nur http- und https-Links werden unterstützt', 'invalid-share');
  }
  if (url.username || url.password) {
    throw new SynologyError('Zugangsdaten im Link sind nicht erlaubt', 'invalid-share');
  }
  const match = url.pathname.match(/^(.*\/mo\/sharing)\/([^/]+)\/?$/);
  if (!match || !PASSPHRASE_RE.test(match[2])) {
    throw new SynologyError(
      'Das ist kein Synology-Photos-Freigabelink (erwartet: …/mo/sharing/<Kennung>)',
      'invalid-share',
    );
  }
  const sharingBase = match[1];
  const passphrase = match[2];
  return {
    origin: url.origin,
    sharingBase,
    passphrase,
    shareUrl: `${url.origin}${sharingBase}/${passphrase}`,
    apiUrl: `${url.origin}${sharingBase}/webapi/entry.cgi`,
  };
}

// ---- Raw Synology structures (only the fields we use) ----

export interface SynoThumbnailInfo {
  sm?: string;
  m?: string;
  xl?: string;
  preview?: string;
  cache_key: string;
  unit_id: number;
}

export interface SynoItem {
  id: number;
  filename: string;
  filesize: number;
  /** Capture time as Unix seconds (Synology stores local time). */
  time: number;
  type: 'photo' | 'live' | 'video' | string;
  additional?: {
    resolution?: { width: number; height: number };
    orientation?: number;
    thumbnail?: SynoThumbnailInfo;
    video_meta?: {
      duration?: number;
      orientation?: number;
      video_codec?: string;
      container_type?: string;
      resolution_x?: number;
      resolution_y?: number;
    };
    video_convert?: { quality: string; [k: string]: unknown }[];
    address?: {
      city?: string;
      town?: string;
      village?: string;
      district?: string;
      state?: string;
      country?: string;
    };
  };
}

export interface SynoAlbum {
  id: number;
  name: string;
  itemCount: number;
  passwordProtected: boolean;
}

export interface SynologyClientOptions {
  shareUrl: string;
  password?: string;
  /** For tests. Default: global fetch. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Maximum parallel requests to the NAS. */
  maxConcurrent?: number;
  /** Retries on network errors (in addition to the first attempt). */
  retries?: number;
  pageSize?: number;
}

const ITEM_ADDITIONAL = [
  'thumbnail',
  'resolution',
  'orientation',
  'video_convert',
  'video_meta',
  'address',
];

/** Video qualities in order of preference (what the sharing page also requests). */
const STREAM_QUALITIES = ['high', 'medium', 'low'];

class Semaphore {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private readonly max: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SynologyShareClient {
  readonly location: ShareLocation;
  private readonly password?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly pageSize: number;
  private readonly limiter: Semaphore;
  private sid: string | null = null;
  private connecting: Promise<void> | null = null;
  private sessionStartedAt = 0;

  constructor(options: SynologyClientOptions) {
    this.location = parseShareUrl(options.shareUrl);
    this.password = options.password || undefined;
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.retries = options.retries ?? 2;
    this.pageSize = options.pageSize ?? 500;
    this.limiter = new Semaphore(options.maxConcurrent ?? 4);
  }

  get passphrase(): string {
    return this.location.passphrase;
  }

  /** Session age in seconds (0 = no session). */
  get sessionAgeSeconds(): number {
    return this.sid ? Math.round((Date.now() - this.sessionStartedAt) / 1000) : 0;
  }

  /** Opens a new session. Several callers at once share one request. */
  async connect(): Promise<void> {
    if (!this.connecting) {
      this.connecting = this.openSession().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  private async ensureSession(): Promise<void> {
    if (!this.sid) await this.connect();
  }

  private invalidateSession(sidUsed: string | null) {
    // Only discard the session if no other caller has already replaced it.
    if (this.sid === sidUsed) this.sid = null;
  }

  private async openSession(): Promise<void> {
    this.sid = null;
    const res = await this.rawFetch(this.location.shareUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'text/html' },
    });
    // Discard the body: we only need the cookie.
    await res.body?.cancel().catch(() => {});

    if (res.status === 404) {
      throw new SynologyError('Freigabe nicht gefunden (gelöscht oder abgelaufen)', 'invalid-share', undefined, 404);
    }
    if (res.status >= 300 && res.status < 400) {
      // Redirects are not followed on purpose (SSRF protection).
      throw new SynologyError(
        `Freigabelink leitet weiter (HTTP ${res.status}). Bitte den direkten Link (Ziel-URL) eintragen.`,
        'invalid-share',
        undefined,
        res.status,
      );
    }
    if (!res.ok) {
      throw new SynologyError(`Freigabeseite antwortet mit HTTP ${res.status}`, 'network', undefined, res.status);
    }
    const sid = extractCookie(res.headers, 'sharing_sid');
    if (!sid) {
      throw new SynologyError('Synology hat keine Freigabe-Session vergeben (Cookie sharing_sid fehlt)', 'invalid-share');
    }
    this.sid = sid;
    this.sessionStartedAt = Date.now();

    if (this.password) {
      await this.login(this.password);
    }
  }

  /**
   * Unlocks a password-protected share for the current session.
   * NOT YET VERIFIED against a real share (no test share available yet).
   */
  private async login(password: string): Promise<void> {
    try {
      await this.callOnce('SYNO.Core.Sharing.Login', 'login', 1, {
        sharing_id: this.passphrase,
        password,
      });
    } catch (err) {
      if (err instanceof SynologyError && err.kind === 'api') {
        throw new SynologyError('Freigabepasswort wurde abgelehnt', 'password-required', err.code);
      }
      throw err;
    }
  }

  // ---- Public API ----

  async getAlbum(): Promise<SynoAlbum> {
    const data = await this.call<{ list: any[] }>('SYNO.Foto.Browse.Album', 'get', 2, {
      additional: JSON.stringify(['sharing_info']),
    });
    const album = data.list?.[0];
    if (!album) throw new SynologyError('Freigabe enthält kein Album', 'not-found');
    return {
      id: album.id,
      name: album.name || 'Album',
      itemCount: album.item_count ?? 0,
      passwordProtected: Boolean(album.additional?.sharing_info?.enable_password),
    };
  }

  /** Fetches every item in the album, page by page. */
  async listItems(): Promise<SynoItem[]> {
    const all: SynoItem[] = [];
    for (let offset = 0; ; offset += this.pageSize) {
      const data = await this.call<{ list: SynoItem[] }>('SYNO.Foto.Browse.Item', 'list', 1, {
        offset,
        limit: this.pageSize,
        additional: JSON.stringify(ITEM_ADDITIONAL),
      });
      const page = data.list ?? [];
      all.push(...page);
      if (page.length < this.pageSize) break;
      if (offset > 1_000_000) throw new SynologyError('Unplausibel viele Einträge', 'api');
    }
    return all;
  }

  /**
   * Fetches a thumbnail (JPEG). Synology also converts HEIC here.
   * Returns the upstream Response; the caller streams the body onward.
   */
  async fetchThumbnail(
    item: { id: number; cacheKey: string },
    size: 'sm' | 'm' | 'xl' = 'xl',
    signal?: AbortSignal,
  ): Promise<Response> {
    const params = {
      api: 'SYNO.Foto.Thumbnail',
      method: 'get',
      version: '2',
      id: String(item.id),
      cache_key: item.cacheKey,
      type: 'unit',
      size,
    };
    return this.fetchBinary(params, {}, 'image/', signal);
  }

  /**
   * Fetches a video stream (Synology transcode/original as browser-compatible MP4).
   * Range headers are passed through, so the response can be 206.
   * qualities: from video_convert; fallback "high".
   */
  async fetchStream(
    item: { id: number; qualities?: string[] },
    range?: string,
    signal?: AbortSignal,
  ): Promise<Response> {
    const candidates = orderQualities(item.qualities);
    let lastError: unknown;
    for (const quality of candidates) {
      const params = {
        api: 'SYNO.Foto.Streaming',
        method: 'streaming',
        version: '2',
        id: String(item.id),
        type: 'item',
        quality,
      };
      try {
        return await this.fetchBinary(params, range ? { Range: range } : {}, 'video/', signal);
      } catch (err) {
        lastError = err;
        // Wrong quality -> Synology answers 404 or error 120; try the next one.
        if (err instanceof SynologyError && (err.kind === 'not-found' || err.code === 120)) continue;
        throw err;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new SynologyError('Kein abspielbarer Videostream gefunden', 'not-found');
  }

  // ---- Internals ----

  private async fetchBinary(
    params: Record<string, string>,
    headers: Record<string, string>,
    expectedType: string,
    signal?: AbortSignal,
    attempt = 0,
  ): Promise<Response> {
    await this.ensureSession();
    const sidUsed = this.sid;
    const query = new URLSearchParams({
      ...params,
      passphrase: this.passphrase,
      _sharing_id: this.passphrase,
    });
    const res = await this.limiter.run(() =>
      this.rawFetch(`${this.location.apiUrl}?${query}`, {
        method: 'GET',
        headers: { ...headers, Cookie: `sharing_sid=${sidUsed}` },
        signal,
        streaming: true,
      }),
    );
    const type = res.headers.get('content-type') ?? '';
    if ((res.status === 200 || res.status === 206) && type.startsWith(expectedType)) {
      return res;
    }
    if (res.status === 416) return res; // Range not satisfiable: pass through to the browser

    let code: number | undefined;
    if (type.includes('json')) {
      const body = (await res.json().catch(() => null)) as any;
      code = body?.error?.code;
    } else {
      await res.body?.cancel().catch(() => {});
    }
    if (code !== undefined && SESSION_ERROR_CODES.has(code) && attempt === 0) {
      this.invalidateSession(sidUsed);
      return this.fetchBinary(params, headers, expectedType, signal, attempt + 1);
    }
    if (res.status === 404) throw new SynologyError('Medium nicht gefunden', 'not-found', code, 404);
    throw classifyApiError(code, `${params.api} lieferte HTTP ${res.status}${code ? `, Fehler ${code}` : ''}`);
  }

  /** API call with session renewal and retries on temporary errors. */
  private async call<T>(api: string, method: string, version: number, params: Record<string, string | number>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        await this.ensureSession();
        return await this.callOnce<T>(api, method, version, params);
      } catch (err) {
        lastError = err;
        if (!(err instanceof SynologyError)) throw err;
        if (err.kind === 'session') {
          this.sid = null; // next attempt opens a new session
          if (attempt < this.retries) continue;
        } else if (err.kind === 'network' && attempt < this.retries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  private async callOnce<T>(api: string, method: string, version: number, params: Record<string, string | number>): Promise<T> {
    const body = new URLSearchParams({
      api,
      method,
      version: String(version),
      passphrase: this.passphrase,
      _sharing_id: this.passphrase,
    });
    for (const [k, v] of Object.entries(params)) body.set(k, String(v));

    const res = await this.limiter.run(() =>
      this.rawFetch(this.location.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-SYNO-SHARING': this.passphrase,
          Cookie: `sharing_sid=${this.sid ?? ''}`,
        },
        body: body.toString(),
      }),
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new SynologyError(`${api} antwortet mit HTTP ${res.status}`, 'network', undefined, res.status);
    }
    const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code?: number } } | null;
    if (!json) throw new SynologyError(`${api}: ungültige Antwort`, 'api');
    if (json.success) return json.data as T;
    throw classifyApiError(json.error?.code, `${api}.${method} fehlgeschlagen (Fehler ${json.error?.code ?? '?'})`);
  }

  private async rawFetch(
    url: string,
    init: RequestInit & { streaming?: boolean },
  ): Promise<Response> {
    const { streaming, signal, ...rest } = init;
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    // Without streaming the timeout also covers reading the body; with streaming
    // only until the headers arrive, because videos may run for a long time.
    const timer = setTimeout(onAbort, this.timeoutMs);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await this.fetchImpl(url, { ...rest, redirect: rest.redirect ?? 'manual', signal: controller.signal });
      if (streaming) clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (signal?.aborted) throw err;
      throw new SynologyError(
        `NAS nicht erreichbar (${(err as Error).name === 'AbortError' ? 'Zeitüberschreitung' : (err as Error).message})`,
        'network',
      );
    }
  }
}

function classifyApiError(code: number | undefined, message: string): SynologyError {
  if (code !== undefined && SESSION_ERROR_CODES.has(code)) return new SynologyError(message, 'session', code);
  if (code !== undefined && PERMISSION_ERROR_CODES.has(code)) return new SynologyError(message, 'permission', code);
  if (code === 101) return new SynologyError(message, 'invalid-share', code);
  return new SynologyError(message, 'api', code);
}

function orderQualities(available?: string[]): string[] {
  const set = new Set(available ?? []);
  const preferred = STREAM_QUALITIES.filter((q) => set.has(q));
  const rest = [...set].filter((q) => !STREAM_QUALITIES.includes(q) && q !== 'raw' && q !== 'original');
  const ordered = [...preferred, ...rest];
  // If Synology names nothing (e.g. live photos), "high" has proven to work.
  for (const q of STREAM_QUALITIES) if (!ordered.includes(q)) ordered.push(q);
  return ordered;
}

export function extractCookie(headers: Headers, name: string): string | null {
  const values = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? ''];
  for (const line of values) {
    const m = line.match(new RegExp(`(?:^|[;,]\\s*)${name}=([^;]+)`));
    if (m) return m[1];
  }
  return null;
}
