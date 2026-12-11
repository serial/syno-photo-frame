import fs from 'node:fs';
import { env } from './config/env.js';
import { createApp } from './app.js';
import type { AppContext } from './context.js';
import { createAdminAuth } from './middleware/auth.js';
import { CacheService } from './services/cache-service.js';
import { log } from './services/logger.js';
import { PlaylistService } from './services/playlist-service.js';
import { SettingsService } from './services/settings-service.js';

function readVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return pkg.version;
  } catch {
    try {
      return JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
    } catch {
      return '0.0.0';
    }
  }
}

const version = readVersion();
fs.mkdirSync(env.dataDir, { recursive: true, mode: 0o700 });

const settings = new SettingsService(env.dataDir);
const cache = new CacheService(env.dataDir);
const playlist = new PlaylistService(settings, cache);
const auth = createAdminAuth(env.adminPassword, settings.getSessionSecret(env.sessionSecret));

const ctx: AppContext = { version, startedAt: new Date(), settings, cache, playlist, auth };
const app = createApp(ctx, { allowedClientNetworks: env.allowedClientNetworks, trustProxy: env.trustProxy });

const port = env.port ?? settings.get().server.port;
const host = env.host ?? settings.get().server.host;

const server = app.listen(port, host, (err?: Error) => {
  if (err) {
    log.error(`Server konnte nicht starten (${host}:${port}):`, err);
    process.exit(1);
  }
  log.info(`Syno Photo Frame ${version} läuft auf http://${host}:${port} (Daten: ${env.dataDir})`);
  if (!auth.configured) log.warn('ADMIN_PASSWORD ist nicht gesetzt – /admin ist gesperrt.');
  playlist.start();
});
server.on('error', (err) => {
  log.error('Serverfehler:', err);
  process.exit(1);
});
// Keep long video streams alive
server.requestTimeout = 0;

// Periodic media cache cleanup
setInterval(() => {
  const c = settings.get().cache;
  if (c.mediaEnabled) void cache.prune(c.maxSizeMb * 1024 * 1024);
}, 60 * 60_000).unref();

function shutdown(signal: string) {
  log.info(`${signal} empfangen, beende …`);
  playlist.stop();
  server.close(() => process.exit(0));
  server.closeAllConnections();
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => log.error('Unbehandelte Promise-Ablehnung:', reason));
