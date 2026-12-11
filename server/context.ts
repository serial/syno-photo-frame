import type { AdminAuth } from './middleware/auth.js';
import type { CacheService } from './services/cache-service.js';
import type { PlaylistService } from './services/playlist-service.js';
import type { SettingsService } from './services/settings-service.js';

export interface AppContext {
  version: string;
  startedAt: Date;
  settings: SettingsService;
  cache: CacheService;
  playlist: PlaylistService;
  auth: AdminAuth;
}
