import { Router } from 'express';
import type { StatusResponse } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { frameTimeZone } from '../services/time-zone.js';
import { log } from '../services/logger.js';

export function healthRoutes(ctx: AppContext): Router {
  const router = Router();

  router.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', version: ctx.version, uptimeSeconds: Math.round(process.uptime()) });
  });

  router.get('/api/status', ctx.auth.require, async (_req, res) => {
    const sources = ctx.playlist.getStatus();
    const cacheCfg = ctx.settings.get().cache;
    const stats = await ctx.cache.stats();
    const enabled = sources.filter((s) => s.enabled);
    const body: StatusResponse = {
      status: enabled.every((s) => s.connected) ? 'ok' : 'degraded',
      version: ctx.version,
      uptimeSeconds: Math.round(process.uptime()),
      startedAt: ctx.startedAt.toISOString(),
      sources,
      mediaCount: ctx.playlist.mediaCount,
      cache: { mediaEnabled: cacheCfg.mediaEnabled, maxSizeMb: cacheCfg.maxSizeMb, ...stats },
      memoryRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      recentErrors: log.recentErrors(),
      serverNow: Date.now(),
      timeZone: frameTimeZone(),
      adminConfigured: ctx.auth.configured,
    };
    res.json(body);
  });

  return router;
}
