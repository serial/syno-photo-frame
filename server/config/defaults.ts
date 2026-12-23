import type { Settings } from '../../shared/types.js';

export const DEFAULT_SETTINGS: Settings = {
  server: { port: 3080, host: '0.0.0.0' },
  synology: { localAddress: '' },
  sources: [
    {
      id: 'default',
      type: 'synology-share',
      name: 'Familienalbum',
      shareUrl: '',
      enabled: true,
    },
  ],
  playback: {
    imageDurationSeconds: 60,
    order: 'shuffle',
    repeat: true,
    avoidDuplicates: true,
    resumePlayback: true,
    preloadNext: true,
  },
  transition: {
    effect: 'crossfade',
    durationMs: 2000,
    randomEffects: ['crossfade', 'fade-black', 'slide-left', 'slide-right', 'zoom'],
    kenBurnsEnabled: false,
    kenBurnsDurationSeconds: 20,
  },
  display: {
    fit: 'blur',
    backgroundColor: '#000000',
    thumbnailSize: 'xl',
  },
  video: {
    enabled: true,
    muted: true,
    maxDurationSeconds: null,
    skipUnsupported: true,
  },
  overlay: {
    layout: 'classic',
    size: 'medium',
    clock: false,
    date: false,
    photoDate: false,
    photoLocation: false,
    filename: false,
    albumName: false,
    countdown: 'off',
    debug: false,
  },
  night: { enabled: false, start: '22:00', end: '07:00', clock: false },
  sync: { intervalMinutes: 15 },
  cache: { metadataEnabled: true, mediaEnabled: false, maxSizeMb: 512 },
};

export const LIMITS = {
  imageDurationSeconds: { min: 5, max: 600 },
  transitionDurationMs: { min: 0, max: 10000 },
  kenBurnsDurationSeconds: { min: 5, max: 600 },
  videoMaxDurationSeconds: { min: 5, max: 3600 },
  syncIntervalMinutes: { min: 1, max: 1440 },
  cacheMaxSizeMb: { min: 16, max: 20480 },
  port: { min: 1, max: 65535 },
} as const;
