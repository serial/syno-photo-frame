import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type {
  ConnectionTestResult,
  PlaylistResponse,
  Settings,
  SourceConfig,
  SourceStatus,
} from '../../shared/types.js';
import { SynologyError, SynologyShareClient } from './synology-client.js';
import { normalizeItem, type SourceItem } from './media-service.js';
import type { CacheService } from './cache-service.js';
import type { SettingsService } from './settings-service.js';
import { assertAllowedSynologyHost, toLocalShareUrl } from './network.js';
import { log } from './logger.js';

interface SourceState {
  config: SourceConfig;
  client: SynologyShareClient | null;
  clientKey: string;
  items: SourceItem[];
  albumName?: string;
  lastSyncAt?: string;
  lastSyncError?: string;
  connected: boolean;
  failures: number;
  nextSyncAt: number;
  syncing: Promise<void> | null;
}

const TICK_MS = 30_000;
const gzipAsync = promisify(gzip);

function fingerprint(...parts: (string | undefined)[]): string {
  return crypto.createHash('sha256').update(parts.map((p) => p ?? '').join('\u0000')).digest('hex').slice(0, 16);
}

export class PlaylistService {
  private sources = new Map<string, SourceState>();
  private index = new Map<string, { state: SourceState; item: SourceItem }>();
  private version = '';
  private generatedAt = new Date().toISOString();
  /** Compressed list, built on first request and dropped when the index changes. */
  private gzipped: Promise<Buffer> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly settings: SettingsService,
    private readonly cache: CacheService,
  ) {
    settings.on('change', (next: Settings, prev: Settings) => this.onSettingsChange(next, prev));
  }

  start() {
    this.applySources(this.settings.get(), true);
    void this.syncAll();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ---- Source management ----

  private applySources(settings: Settings, initial = false) {
    const seen = new Set<string>();
    for (const config of settings.sources) {
      seen.add(config.id);
      const password = this.settings.getSourcePassword(config.id);
      const key = fingerprint(config.shareUrl, password);
      let state = this.sources.get(config.id);
      if (!state) {
        state = {
          config,
          client: null,
          clientKey: '',
          items: [],
          connected: false,
          failures: 0,
          nextSyncAt: 0,
          syncing: null,
        };
        this.sources.set(config.id, state);
      }
      state.config = config;
      if (state.clientKey !== key) {
        state.clientKey = key;
        state.client = null;
        state.connected = false;
        state.items = [];
        state.albumName = undefined;
        state.lastSyncAt = undefined;
        state.lastSyncError = undefined;
        state.failures = 0;
        state.nextSyncAt = 0;
        if (config.shareUrl) {
          try {
            state.client = new SynologyShareClient({ shareUrl: config.shareUrl, password });
          } catch (err) {
            state.lastSyncError = (err as Error).message;
          }
        }
        // Use the last known list from the cache (only if the link is unchanged)
        if (settings.cache.metadataEnabled && config.shareUrl) {
          const cached = this.cache.readMetadata(config.id);
          if (cached && cached.shareFingerprint === fingerprint(config.shareUrl)) {
            state.items = cached.items;
            state.albumName = cached.albumName;
            state.lastSyncAt = cached.syncedAt;
            if (initial) log.info(`Quelle ${config.id}: ${cached.items.length} Medien aus dem Cache geladen`);
          }
        }
      }
    }
    for (const id of [...this.sources.keys()]) {
      if (!seen.has(id)) {
        this.sources.delete(id);
        this.cache.removeMetadata(id);
      }
    }
    this.rebuildIndex();
  }

  private onSettingsChange(next: Settings, prev: Settings) {
    this.applySources(next);
    if (next.sync.intervalMinutes !== prev.sync.intervalMinutes) {
      for (const s of this.sources.values()) s.nextSyncAt = Math.min(s.nextSyncAt, Date.now() + next.sync.intervalMinutes * 60_000);
    }
    // Sync new/changed sources right away
    for (const s of this.sources.values()) {
      if (s.nextSyncAt === 0) void this.syncSource(s.config.id);
    }
  }

  private rebuildIndex() {
    this.index.clear();
    this.gzipped = null;
    const ids: string[] = [];
    // The same photo can be in several albums (Synology IDs are unique per NAS).
    // Show it only once: the first album in the list wins.
    const seen = new Set<string>();
    for (const state of this.sources.values()) {
      if (!state.config.enabled) continue;
      let origin = '';
      try {
        origin = new URL(state.config.shareUrl).origin;
      } catch {
        /* without a valid link the source has no items anyway */
      }
      for (const item of state.items) {
        const key = `${origin}#${item.syno.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        this.index.set(item.media.id, { state, item });
        ids.push(`${item.media.id}:${item.syno.cacheKey}`);
      }
    }
    // Joined, not spread: more than ~125,000 arguments overflow the call stack
    const version = fingerprint(ids.join('\u0000'));
    if (version !== this.version) {
      this.version = version;
      this.generatedAt = new Date().toISOString();
    }
  }

  // ---- Synchronization ----

  private tick() {
    const now = Date.now();
    for (const s of this.sources.values()) {
      if (s.config.enabled && s.client && !s.syncing && now >= s.nextSyncAt) void this.syncSource(s.config.id);
    }
  }

  async syncAll(): Promise<void> {
    await Promise.all([...this.sources.keys()].map((id) => this.syncSource(id)));
  }

  /** Syncs one source. Several calls at once share one run. */
  syncSource(id: string): Promise<void> {
    const state = this.sources.get(id);
    if (!state) return Promise.reject(new Error(`Unbekannte Quelle ${id}`));
    if (!state.syncing) {
      state.syncing = this.doSync(state).finally(() => {
        state.syncing = null;
      });
    }
    return state.syncing;
  }

  private async doSync(state: SourceState): Promise<void> {
    const { config } = state;
    const intervalMs = this.settings.get().sync.intervalMinutes * 60_000;
    if (!config.enabled) return;
    if (!state.client) {
      state.nextSyncAt = Date.now() + intervalMs;
      if (!config.shareUrl) state.lastSyncError = 'Kein Freigabelink eingetragen';
      return;
    }
    const clientKey = state.clientKey;
    const started = Date.now();
    try {
      assertAllowedSynologyHost(config.shareUrl);
      const album = await state.client.getAlbum();
      const raw = await state.client.listItems();
      if (state.clientKey !== clientKey) return; // link was changed during the sync

      const items = raw.map((r) => normalizeItem(config.id, r)).filter((x): x is SourceItem => x !== null);
      const skipped = raw.length - items.length;
      const changed = items.length !== state.items.length || items.some((it, i) => state.items[i]?.syno.cacheKey !== it.syno.cacheKey);

      state.items = items;
      state.albumName = album.name;
      state.connected = true;
      state.failures = 0;
      state.lastSyncAt = new Date().toISOString();
      state.lastSyncError = undefined;
      state.nextSyncAt = Date.now() + intervalMs;
      this.rebuildIndex();

      if (this.settings.get().cache.metadataEnabled) {
        this.cache.writeMetadata({
          sourceId: config.id,
          shareFingerprint: fingerprint(config.shareUrl),
          albumName: album.name,
          syncedAt: state.lastSyncAt,
          items,
        });
      }
      const level = changed ? 'info' : 'debug';
      log[level](
        `Quelle ${config.id} synchronisiert: "${album.name}", ${items.length} Medien${skipped ? ` (${skipped} übersprungen)` : ''}, ${Date.now() - started} ms`,
      );
    } catch (err) {
      if (state.clientKey !== clientKey) return;
      const e = err as Error;
      state.connected = false;
      state.failures++;
      state.lastSyncError = e.message;
      // Permanently invalid share: clear the list. Temporary errors: keep the last list.
      if (e instanceof SynologyError && e.kind === 'invalid-share') {
        state.items = [];
        this.rebuildIndex();
      }
      // Backoff: 1, 2, 4, 8 … minutes, at most the sync interval
      const backoff = Math.min(intervalMs, 60_000 * 2 ** Math.min(state.failures - 1, 6));
      state.nextSyncAt = Date.now() + backoff;
      log.warn(`Synchronisierung von ${config.id} fehlgeschlagen (Versuch ${state.failures}, nächster in ${Math.round(backoff / 1000)} s): ${e.message}`);
    }
  }

  // ---- Queries ----

  getPlaylist(): PlaylistResponse {
    const albums: Record<string, string> = {};
    for (const s of this.sources.values()) albums[s.config.id] = s.albumName ?? s.config.name;
    return {
      version: this.version,
      generatedAt: this.generatedAt,
      items: [...this.index.values()].map((e) => e.item.media),
      albums,
    };
  }

  /** The playlist as gzipped JSON. Frames asking at the same time share one compression. */
  getGzippedPlaylist(): Promise<Buffer> {
    this.gzipped ??= gzipAsync(JSON.stringify(this.getPlaylist()));
    return this.gzipped;
  }

  find(mediaId: string): { item: SourceItem; client: SynologyShareClient } | null {
    const entry = this.index.get(mediaId);
    if (!entry || !entry.state.client) return null;
    return { item: entry.item, client: entry.state.client };
  }

  getStatus(): SourceStatus[] {
    return [...this.sources.values()].map((s) => ({
      id: s.config.id,
      name: s.config.name,
      enabled: s.config.enabled,
      albumName: s.albumName,
      photoCount: s.items.filter((i) => i.media.type === 'image').length,
      videoCount: s.items.filter((i) => i.media.type === 'video').length,
      lastSyncAt: s.lastSyncAt,
      lastSyncError: s.lastSyncError,
      connected: s.connected,
    }));
  }

  get mediaCount(): number {
    return this.index.size;
  }

  /**
   * Tests a link without saving it. Host names are replaced with the local
   * NAS address (parameter, or the saved one).
   */
  async testConnection(shareUrl: string, password?: string, localAddress?: string): Promise<ConnectionTestResult> {
    let effective = shareUrl;
    let rewritten = false;
    try {
      ({ url: effective, rewritten } = toLocalShareUrl(shareUrl, localAddress ?? this.settings.get().synology.localAddress));
      const client = new SynologyShareClient({ shareUrl: effective, password, retries: 0 });
      effective = client.location.shareUrl;
      assertAllowedSynologyHost(effective);
      const album = await client.getAlbum();
      const items = await client.listItems();
      const normalized = items.map((r) => normalizeItem('test', r)).filter((x) => x !== null);
      return {
        ok: true,
        shareUrl: effective,
        rewritten,
        albumName: album.name,
        passwordProtected: album.passwordProtected,
        photoCount: normalized.filter((n) => n.media.type === 'image').length,
        videoCount: normalized.filter((n) => n.media.type === 'video').length,
      };
    } catch (err) {
      return { ok: false, shareUrl: rewritten ? effective : undefined, rewritten, error: (err as Error).message };
    }
  }
}
