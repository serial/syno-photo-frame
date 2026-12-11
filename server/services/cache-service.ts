import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { SourceItem } from './media-service.js';
import { writeJsonAtomic } from './settings-service.js';
import { log } from './logger.js';

export interface CachedSource {
  sourceId: string;
  /** Fingerprint of the share link, so a changed link does not reuse the old list. */
  shareFingerprint: string;
  albumName: string;
  syncedAt: string;
  items: SourceItem[];
}

const SAFE_KEY = /^[A-Za-z0-9_.-]+$/;

export class CacheService {
  readonly metaDir: string;
  readonly mediaDir: string;
  private pruning = false;

  constructor(dataDir: string) {
    this.metaDir = path.join(dataDir, 'cache', 'metadata');
    this.mediaDir = path.join(dataDir, 'cache', 'media');
    fs.mkdirSync(this.metaDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.mediaDir, { recursive: true, mode: 0o700 });
  }

  // ---- Metadata ----

  private metaFile(sourceId: string) {
    if (!SAFE_KEY.test(sourceId)) throw new Error('Ungültige Quellen-ID');
    return path.join(this.metaDir, `${sourceId}.json`);
  }

  readMetadata(sourceId: string): CachedSource | undefined {
    try {
      const file = this.metaFile(sourceId);
      if (!fs.existsSync(file)) return undefined;
      return JSON.parse(fs.readFileSync(file, 'utf8')) as CachedSource;
    } catch (err) {
      log.warn(`Metadaten-Cache für ${sourceId} unlesbar:`, err);
      return undefined;
    }
  }

  writeMetadata(data: CachedSource) {
    writeJsonAtomic(this.metaFile(data.sourceId), data);
  }

  removeMetadata(sourceId: string) {
    fs.rmSync(this.metaFile(sourceId), { force: true });
  }

  // ---- Media (images only) ----

  private mediaFile(key: string) {
    if (!SAFE_KEY.test(key)) throw new Error('Ungültiger Cache-Schlüssel');
    return path.join(this.mediaDir, key);
  }

  /** Path to the cached file, or null. Refreshes mtime for LRU cleanup. */
  async getMedia(key: string): Promise<string | null> {
    const file = this.mediaFile(key);
    try {
      const now = new Date();
      await fsp.utimes(file, now, now);
      return file;
    } catch {
      return null;
    }
  }

  async putMedia(key: string, data: Buffer, maxSizeMb: number) {
    const file = this.mediaFile(key);
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    await fsp.writeFile(tmp, data, { mode: 0o600 });
    await fsp.rename(tmp, file);
    void this.prune(maxSizeMb * 1024 * 1024);
  }

  async stats(): Promise<{ sizeBytes: number; files: number }> {
    let sizeBytes = 0;
    let files = 0;
    for (const name of await fsp.readdir(this.mediaDir).catch(() => [] as string[])) {
      try {
        const st = await fsp.stat(path.join(this.mediaDir, name));
        if (st.isFile()) {
          sizeBytes += st.size;
          files++;
        }
      } catch {
        /* deleted in the meantime */
      }
    }
    return { sizeBytes, files };
  }

  /** Deletes the least recently used files until the size limit is met. */
  async prune(maxBytes: number) {
    if (this.pruning) return;
    this.pruning = true;
    try {
      const entries: { file: string; size: number; mtime: number }[] = [];
      for (const name of await fsp.readdir(this.mediaDir)) {
        const file = path.join(this.mediaDir, name);
        try {
          const st = await fsp.stat(file);
          // Remove orphaned temp files older than one hour
          if (name.includes('.tmp-') && Date.now() - st.mtimeMs > 3600_000) {
            await fsp.rm(file, { force: true });
            continue;
          }
          if (st.isFile()) entries.push({ file, size: st.size, mtime: st.mtimeMs });
        } catch {
          /* ignore */
        }
      }
      let total = entries.reduce((s, e) => s + e.size, 0);
      if (total <= maxBytes) return;
      entries.sort((a, b) => a.mtime - b.mtime);
      let removed = 0;
      for (const e of entries) {
        if (total <= maxBytes * 0.9) break;
        await fsp.rm(e.file, { force: true });
        total -= e.size;
        removed++;
      }
      log.info(`Medien-Cache bereinigt: ${removed} Dateien entfernt`);
    } catch (err) {
      log.warn('Bereinigung des Medien-Caches fehlgeschlagen:', err);
    } finally {
      this.pruning = false;
    }
  }

  async clearMedia(): Promise<number> {
    let removed = 0;
    for (const name of await fsp.readdir(this.mediaDir).catch(() => [] as string[])) {
      await fsp.rm(path.join(this.mediaDir, name), { force: true });
      removed++;
    }
    log.info(`Medien-Cache geleert (${removed} Dateien)`);
    return removed;
  }
}
