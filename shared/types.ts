// Gemeinsame Typen für Server und Frontend.

export type MediaType = 'image' | 'video';

/** Anwendungsinternes, Synology-unabhängiges Medienmodell (öffentlich). */
export interface MediaItem {
  id: string;
  sourceId: string;
  type: MediaType;
  filename: string;
  mimeType?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  takenAt?: string;
  location?: string;
  thumbnailUrl?: string;
  mediaUrl: string;
}

export type PlaybackOrder = 'shuffle' | 'album' | 'newest' | 'oldest';
export type TransitionEffect =
  | 'crossfade'
  | 'fade-black'
  | 'slide-left'
  | 'slide-right'
  | 'zoom'
  | 'random'
  | 'none';
export type ConcreteEffect = Exclude<TransitionEffect, 'random'>;
export type DisplayFit = 'contain' | 'cover' | 'blur';
export type ThumbnailSize = 'm' | 'xl';
/** Visual countdown until the next photo. */
export type CountdownStyle = 'off' | 'line' | 'ring' | 'number';

/** Arrangement of clock and photo details on the player. */
export type OverlayLayout = 'classic' | 'big' | 'center' | 'bar';
export type OverlaySize = 'small' | 'medium' | 'large';

export const OVERLAY_LAYOUTS: OverlayLayout[] = ['classic', 'big', 'center', 'bar'];
export const OVERLAY_SIZES: OverlaySize[] = ['small', 'medium', 'large'];
export const COUNTDOWN_STYLES: CountdownStyle[] = ['off', 'line', 'ring', 'number'];

export const TRANSITION_EFFECTS: TransitionEffect[] = [
  'crossfade',
  'fade-black',
  'slide-left',
  'slide-right',
  'zoom',
  'random',
  'none',
];
export const CONCRETE_EFFECTS: ConcreteEffect[] = [
  'crossfade',
  'fade-black',
  'slide-left',
  'slide-right',
  'zoom',
  'none',
];

export interface SourceConfig {
  id: string;
  type: 'synology-share';
  name: string;
  shareUrl: string;
  enabled: boolean;
}

/** Optional quiet hours: the player pauses and shows a black screen. */
export interface NightSettings {
  enabled: boolean;
  /** HH:MM, see ServerClock for the time zone. */
  start: string;
  end: string;
  /** Show a dimmed clock instead of a fully black screen. */
  clock: boolean;
}

export interface Settings {
  server: { port: number; host: string };
  synology: {
    /** Local IP of the NAS (optionally with port). Host names in share links are replaced with it. */
    localAddress: string;
  };
  sources: SourceConfig[];
  playback: {
    imageDurationSeconds: number;
    order: PlaybackOrder;
    repeat: boolean;
    avoidDuplicates: boolean;
    resumePlayback: boolean;
    preloadNext: boolean;
  };
  transition: {
    effect: TransitionEffect;
    durationMs: number;
    /** Effekte, aus denen "random" auswählt. */
    randomEffects: ConcreteEffect[];
    kenBurnsEnabled: boolean;
    kenBurnsDurationSeconds: number;
  };
  display: {
    fit: DisplayFit;
    backgroundColor: string;
    thumbnailSize: ThumbnailSize;
  };
  video: {
    enabled: boolean;
    muted: boolean;
    maxDurationSeconds: number | null;
    skipUnsupported: boolean;
  };
  overlay: {
    layout: OverlayLayout;
    size: OverlaySize;
    clock: boolean;
    date: boolean;
    photoDate: boolean;
    photoLocation: boolean;
    filename: boolean;
    albumName: boolean;
    /** Countdown until the next photo (not shown for videos). */
    countdown: CountdownStyle;
    /** Debug panel on the player: resume status, position, device. */
    debug: boolean;
  };
  night: NightSettings;
  sync: { intervalMinutes: number };
  cache: { metadataEnabled: boolean; mediaEnabled: boolean; maxSizeMb: number };
}

/** Was der Player ohne Login bekommt: keine Freigabelinks, keine Secrets. */
export interface PlayerSettings {
  playback: Settings['playback'];
  transition: Settings['transition'];
  display: Omit<Settings['display'], 'thumbnailSize'>;
  video: Settings['video'];
  overlay: Settings['overlay'];
  night: NightSettings;
  /** Ändert sich bei jeder gespeicherten Änderung. */
  revision: string;
}

/** Server clock, sent along so that the frame shows the same time as the server. */
export interface ServerClock {
  /** Epoch ms. */
  serverNow: number;
  /** IANA zone; null = server runs on UTC, use the zone of the display device. */
  timeZone: string | null;
}

export interface PlayerSettingsResponse extends PlayerSettings, ServerClock {
  /** App version; the player reloads itself when it changes. */
  version: string;
}

/** Quelle, wie sie die Administration sieht. */
export interface AdminSourceConfig extends SourceConfig {
  hasPassword: boolean;
}

export interface AdminSettings extends Omit<Settings, 'sources'> {
  sources: AdminSourceConfig[];
}

/**
 * Speichern aus der Administration. password: undefined = unverändert,
 * '' = entfernen, sonst neu setzen.
 */
export interface AdminSettingsUpdate extends Omit<Settings, 'sources'> {
  sources: (SourceConfig & { password?: string })[];
}

export interface SourceStatus {
  id: string;
  name: string;
  enabled: boolean;
  albumName?: string;
  photoCount: number;
  videoCount: number;
  lastSyncAt?: string;
  lastSyncError?: string;
  connected: boolean;
}

export interface PlaylistResponse {
  version: string;
  generatedAt: string;
  items: MediaItem[];
  albums: Record<string, string>;
}

export interface ErrorEntry {
  at: string;
  message: string;
}

export interface StatusResponse extends ServerClock {
  status: 'ok' | 'degraded';
  version: string;
  uptimeSeconds: number;
  startedAt: string;
  sources: SourceStatus[];
  mediaCount: number;
  cache: { mediaEnabled: boolean; sizeBytes: number; files: number; maxSizeMb: number };
  memoryRssMb: number;
  recentErrors: ErrorEntry[];
  adminConfigured: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  /** The link actually used (host name replaced with the local IP). */
  shareUrl?: string;
  rewritten?: boolean;
  albumName?: string;
  photoCount?: number;
  videoCount?: number;
  passwordProtected?: boolean;
  error?: string;
}
