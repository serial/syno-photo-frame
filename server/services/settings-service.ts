import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type {
  AdminSettings,
  AdminSettingsUpdate,
  ConcreteEffect,
  PlayerSettings,
  Settings,
  SourceConfig,
} from '../../shared/types.js';
import { CONCRETE_EFFECTS, COUNTDOWN_STYLES, OVERLAY_LAYOUTS, OVERLAY_SIZES, TRANSITION_EFFECTS } from '../../shared/types.js';
import { TIME_PATTERN } from '../../shared/night.js';
import { DEFAULT_SETTINGS, LIMITS } from '../config/defaults.js';
import { parseShareUrl } from './synology-client.js';
import { parseLocalAddress, toLocalShareUrl } from './network.js';
import { log } from './logger.js';

export class ValidationError extends Error {
  constructor(readonly errors: string[]) {
    super(`Ungültige Einstellungen: ${errors.join('; ')}`);
    this.name = 'ValidationError';
  }
}

interface Secrets {
  sessionSecret?: string;
  sources: Record<string, { password?: string }>;
}

// ---- Validation ----

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

class Validator {
  errors: string[] = [];

  section(input: unknown, name: string): Obj {
    if (input === undefined) return {};
    if (!isObj(input)) {
      this.errors.push(`${name}: muss ein Objekt sein`);
      return {};
    }
    return input;
  }

  bool(obj: Obj, key: string, fallback: boolean, name: string): boolean {
    const v = obj[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'boolean') {
      this.errors.push(`${name}.${key}: muss true/false sein`);
      return fallback;
    }
    return v;
  }

  int(obj: Obj, key: string, fallback: number, range: { min: number; max: number }, name: string): number {
    const v = obj[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.errors.push(`${name}.${key}: muss eine Zahl sein`);
      return fallback;
    }
    const n = Math.round(v);
    if (n < range.min || n > range.max) {
      this.errors.push(`${name}.${key}: muss zwischen ${range.min} und ${range.max} liegen`);
      return fallback;
    }
    return n;
  }

  oneOf<T extends string>(obj: Obj, key: string, fallback: T, allowed: readonly T[], name: string): T {
    const v = obj[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || !allowed.includes(v as T)) {
      this.errors.push(`${name}.${key}: erlaubt sind ${allowed.join(', ')}`);
      return fallback;
    }
    return v as T;
  }

  str(obj: Obj, key: string, fallback: string, name: string, maxLen = 200): string {
    const v = obj[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || v.length > maxLen) {
      this.errors.push(`${name}.${key}: muss ein Text (max. ${maxLen} Zeichen) sein`);
      return fallback;
    }
    return v.trim();
  }

  time(obj: Obj, key: string, fallback: string, name: string): string {
    const v = obj[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || !TIME_PATTERN.test(v)) {
      this.errors.push(`${name}.${key}: muss eine Uhrzeit im Format HH:MM sein`);
      return fallback;
    }
    return v;
  }
}

/** Validates and completes a (partial) settings object. Throws ValidationError. */
export function validateSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const v = new Validator();
  const root = v.section(input, 'settings');

  const server = v.section(root.server, 'server');
  const synology = v.section(root.synology, 'synology');
  const localAddress = v.str(synology, 'localAddress', base.synology.localAddress, 'synology', 60);
  if (localAddress) {
    try {
      parseLocalAddress(localAddress);
    } catch (err) {
      v.errors.push(`synology.localAddress: ${(err as Error).message}`);
    }
  }
  const playback = v.section(root.playback, 'playback');
  const transition = v.section(root.transition, 'transition');
  const display = v.section(root.display, 'display');
  const video = v.section(root.video, 'video');
  const overlay = v.section(root.overlay, 'overlay');
  const night = v.section(root.night, 'night');
  const sync = v.section(root.sync, 'sync');
  const cache = v.section(root.cache, 'cache');

  let sources: SourceConfig[] = base.sources;
  if (root.sources !== undefined) {
    if (!Array.isArray(root.sources) || root.sources.length > 20) {
      v.errors.push('sources: muss eine Liste (max. 20) sein');
    } else {
      const ids = new Set<string>();
      sources = root.sources.map((raw, i) => {
        const s = v.section(raw, `sources[${i}]`);
        const id = v.str(s, 'id', `source${i + 1}`, `sources[${i}]`, 40);
        if (!/^[a-z0-9_-]{1,40}$/i.test(id)) v.errors.push(`sources[${i}].id: nur Buchstaben, Ziffern, - und _`);
        if (ids.has(id)) v.errors.push(`sources[${i}].id: doppelt`);
        ids.add(id);
        let shareUrl = v.str(s, 'shareUrl', '', `sources[${i}]`, 500);
        if (shareUrl) {
          try {
            // Store only the local IP variant (host name → NAS address in the LAN)
            shareUrl = parseShareUrl(toLocalShareUrl(shareUrl, localAddress).url).shareUrl;
          } catch (err) {
            v.errors.push(`sources[${i}].shareUrl: ${(err as Error).message}`);
          }
        }
        return {
          id,
          type: 'synology-share' as const,
          name: v.str(s, 'name', 'Album', `sources[${i}]`, 100) || 'Album',
          shareUrl,
          enabled: v.bool(s, 'enabled', true, `sources[${i}]`),
        };
      });
    }
  }

  let randomEffects: ConcreteEffect[] = base.transition.randomEffects;
  if (transition.randomEffects !== undefined) {
    const list = transition.randomEffects;
    if (!Array.isArray(list) || list.some((e) => !CONCRETE_EFFECTS.includes(e as ConcreteEffect))) {
      v.errors.push(`transition.randomEffects: erlaubt sind ${CONCRETE_EFFECTS.join(', ')}`);
    } else {
      randomEffects = [...new Set(list as ConcreteEffect[])];
    }
  }

  let maxDuration = base.video.maxDurationSeconds;
  if (video.maxDurationSeconds !== undefined) {
    maxDuration =
      video.maxDurationSeconds === null
        ? null
        : v.int(video, 'maxDurationSeconds', 60, LIMITS.videoMaxDurationSeconds, 'video');
  }

  const nightSettings = {
    enabled: v.bool(night, 'enabled', base.night.enabled, 'night'),
    start: v.time(night, 'start', base.night.start, 'night'),
    end: v.time(night, 'end', base.night.end, 'night'),
    clock: v.bool(night, 'clock', base.night.clock, 'night'),
  };
  if (nightSettings.enabled && nightSettings.start === nightSettings.end) {
    v.errors.push('night: Beginn und Ende müssen verschieden sein');
  }

  const bg = v.str(display, 'backgroundColor', base.display.backgroundColor, 'display', 7);
  if (!/^#[0-9a-f]{6}$/i.test(bg)) v.errors.push('display.backgroundColor: Format #rrggbb');

  const host = v.str(server, 'host', base.server.host, 'server', 100);

  const result: Settings = {
    server: {
      port: v.int(server, 'port', base.server.port, LIMITS.port, 'server'),
      host,
    },
    synology: { localAddress },
    sources,
    playback: {
      imageDurationSeconds: v.int(
        playback,
        'imageDurationSeconds',
        base.playback.imageDurationSeconds,
        LIMITS.imageDurationSeconds,
        'playback',
      ),
      order: v.oneOf(playback, 'order', base.playback.order, ['shuffle', 'album', 'newest', 'oldest'] as const, 'playback'),
      repeat: v.bool(playback, 'repeat', base.playback.repeat, 'playback'),
      avoidDuplicates: v.bool(playback, 'avoidDuplicates', base.playback.avoidDuplicates, 'playback'),
      resumePlayback: v.bool(playback, 'resumePlayback', base.playback.resumePlayback, 'playback'),
      preloadNext: v.bool(playback, 'preloadNext', base.playback.preloadNext, 'playback'),
    },
    transition: {
      effect: v.oneOf(transition, 'effect', base.transition.effect, TRANSITION_EFFECTS, 'transition'),
      durationMs: v.int(transition, 'durationMs', base.transition.durationMs, LIMITS.transitionDurationMs, 'transition'),
      randomEffects,
      kenBurnsEnabled: v.bool(transition, 'kenBurnsEnabled', base.transition.kenBurnsEnabled, 'transition'),
      kenBurnsDurationSeconds: v.int(
        transition,
        'kenBurnsDurationSeconds',
        base.transition.kenBurnsDurationSeconds,
        LIMITS.kenBurnsDurationSeconds,
        'transition',
      ),
    },
    display: {
      fit: v.oneOf(display, 'fit', base.display.fit, ['contain', 'cover', 'blur'] as const, 'display'),
      backgroundColor: bg.toLowerCase(),
      thumbnailSize: v.oneOf(display, 'thumbnailSize', base.display.thumbnailSize, ['m', 'xl'] as const, 'display'),
    },
    video: {
      enabled: v.bool(video, 'enabled', base.video.enabled, 'video'),
      muted: v.bool(video, 'muted', base.video.muted, 'video'),
      maxDurationSeconds: maxDuration,
      skipUnsupported: v.bool(video, 'skipUnsupported', base.video.skipUnsupported, 'video'),
    },
    overlay: {
      layout: v.oneOf(overlay, 'layout', base.overlay.layout, OVERLAY_LAYOUTS, 'overlay'),
      size: v.oneOf(overlay, 'size', base.overlay.size, OVERLAY_SIZES, 'overlay'),
      clock: v.bool(overlay, 'clock', base.overlay.clock, 'overlay'),
      date: v.bool(overlay, 'date', base.overlay.date, 'overlay'),
      photoDate: v.bool(overlay, 'photoDate', base.overlay.photoDate, 'overlay'),
      photoLocation: v.bool(overlay, 'photoLocation', base.overlay.photoLocation, 'overlay'),
      filename: v.bool(overlay, 'filename', base.overlay.filename, 'overlay'),
      albumName: v.bool(overlay, 'albumName', base.overlay.albumName, 'overlay'),
      countdown: v.oneOf(overlay, 'countdown', base.overlay.countdown, COUNTDOWN_STYLES, 'overlay'),
      debug: v.bool(overlay, 'debug', base.overlay.debug, 'overlay'),
    },
    night: nightSettings,
    sync: {
      intervalMinutes: v.int(sync, 'intervalMinutes', base.sync.intervalMinutes, LIMITS.syncIntervalMinutes, 'sync'),
    },
    cache: {
      metadataEnabled: v.bool(cache, 'metadataEnabled', base.cache.metadataEnabled, 'cache'),
      mediaEnabled: v.bool(cache, 'mediaEnabled', base.cache.mediaEnabled, 'cache'),
      maxSizeMb: v.int(cache, 'maxSizeMb', base.cache.maxSizeMb, LIMITS.cacheMaxSizeMb, 'cache'),
    },
  };

  if (v.errors.length) throw new ValidationError(v.errors);
  return result;
}

// ---- Persistence ----

/** Writes atomically: temp file + rename, so a crash never leaves a half-written file. */
export function writeJsonAtomic(file: string, data: unknown, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode });
  fs.renameSync(tmp, file);
}

function readJson(file: string): unknown | undefined {
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export class SettingsService extends EventEmitter {
  private settings: Settings;
  private secrets: Secrets;
  private revision: string;
  readonly settingsFile: string;
  readonly secretsFile: string;

  constructor(dataDir: string) {
    super();
    this.settingsFile = path.join(dataDir, 'settings.json');
    this.secretsFile = path.join(dataDir, 'secrets.json');
    this.settings = this.loadSettings();
    this.secrets = this.loadSecrets();
    this.revision = this.computeRevision();
  }

  private loadSettings(): Settings {
    try {
      const raw = readJson(this.settingsFile);
      if (raw === undefined) {
        writeJsonAtomic(this.settingsFile, DEFAULT_SETTINGS);
        log.info('settings.json mit Standardwerten angelegt');
        return structuredClone(DEFAULT_SETTINGS);
      }
      return validateSettings(raw);
    } catch (err) {
      // Do not overwrite a broken configuration: keep a backup, start with defaults.
      const backup = `${this.settingsFile}.invalid-${Date.now()}`;
      try {
        fs.copyFileSync(this.settingsFile, backup);
      } catch {
        /* ignore */
      }
      log.error(`settings.json fehlerhaft, starte mit Standardwerten (Sicherung: ${path.basename(backup)}):`, err);
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  private loadSecrets(): Secrets {
    try {
      const raw = readJson(this.secretsFile) as Partial<Secrets> | undefined;
      return { sessionSecret: raw?.sessionSecret, sources: isObj(raw?.sources) ? (raw!.sources as Secrets['sources']) : {} };
    } catch (err) {
      log.error('secrets.json fehlerhaft:', err);
      return { sources: {} };
    }
  }

  private saveSecrets() {
    writeJsonAtomic(this.secretsFile, this.secrets, 0o600);
  }

  private computeRevision(): string {
    return crypto.createHash('sha1').update(JSON.stringify(this.settings)).digest('hex').slice(0, 12);
  }

  get(): Settings {
    return this.settings;
  }

  getSourcePassword(sourceId: string): string | undefined {
    return this.secrets.sources[sourceId]?.password || undefined;
  }

  /** Session secret for admin cookies: from the env or generated once and stored. */
  getSessionSecret(fromEnv: string): string {
    if (fromEnv) return fromEnv;
    if (!this.secrets.sessionSecret) {
      this.secrets.sessionSecret = crypto.randomBytes(32).toString('base64url');
      this.saveSecrets();
    }
    return this.secrets.sessionSecret;
  }

  getPlayerSettings(): PlayerSettings {
    const s = this.settings;
    return {
      playback: s.playback,
      transition: s.transition,
      display: { fit: s.display.fit, backgroundColor: s.display.backgroundColor },
      video: s.video,
      overlay: s.overlay,
      night: s.night,
      revision: this.revision,
    };
  }

  getAdminSettings(): AdminSettings {
    return {
      ...this.settings,
      sources: this.settings.sources.map((src) => ({ ...src, hasPassword: Boolean(this.getSourcePassword(src.id)) })),
    };
  }

  update(input: AdminSettingsUpdate | unknown): Settings {
    const next = validateSettings(input, this.settings);

    // Passwords: undefined = unchanged, '' = remove, otherwise set
    const rawSources = isObj(input) && Array.isArray(input.sources) ? (input.sources as Obj[]) : [];
    const secretSources: Secrets['sources'] = {};
    for (const src of next.sources) {
      const raw = rawSources.find((r) => isObj(r) && r.id === src.id);
      const pw = raw?.password;
      if (typeof pw === 'string') {
        if (pw.length > 200) throw new ValidationError([`sources.${src.id}.password: zu lang`]);
        if (pw) secretSources[src.id] = { password: pw };
      } else if (this.secrets.sources[src.id]?.password) {
        secretSources[src.id] = this.secrets.sources[src.id];
      }
    }

    const previous = this.settings;
    writeJsonAtomic(this.settingsFile, next);
    this.secrets.sources = secretSources;
    this.saveSecrets();
    this.settings = next;
    this.revision = this.computeRevision();
    log.info('Einstellungen gespeichert');
    this.emit('change', next, previous);
    return next;
  }
}
