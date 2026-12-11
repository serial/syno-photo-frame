import { Router } from 'express';
import type { AppContext } from '../context.js';

export function sourceRoutes(ctx: AppContext): Router {
  const router = Router();

  // Public: name and counts only, no share links.
  router.get('/api/sources', (_req, res) => {
    res.json(
      ctx.playlist.getStatus().map((s) => ({
        id: s.id,
        name: s.name,
        enabled: s.enabled,
        albumName: s.albumName,
        photoCount: s.photoCount,
        videoCount: s.videoCount,
        lastSyncAt: s.lastSyncAt,
        connected: s.connected,
      })),
    );
  });

  /**
   * Tests a link without saving it.
   * Body: { shareUrl, password?, sourceId?, localAddress? } – without a password, the
   * saved password of sourceId is used; without localAddress, the saved NAS address.
   */
  router.post('/api/admin/sources/test', ctx.auth.require, async (req, res) => {
    const { shareUrl, password, sourceId, localAddress } = req.body ?? {};
    if (typeof shareUrl !== 'string' || !shareUrl.trim() || shareUrl.length > 500) {
      res.status(400).json({ ok: false, error: 'Freigabelink fehlt' });
      return;
    }
    const pw =
      typeof password === 'string' && password
        ? password
        : typeof sourceId === 'string'
          ? ctx.settings.getSourcePassword(sourceId)
          : undefined;
    const local = typeof localAddress === 'string' && localAddress.length <= 60 ? localAddress : undefined;
    res.json(await ctx.playlist.testConnection(shareUrl, pw, local));
  });

  router.post('/api/admin/sources/refresh', ctx.auth.require, async (req, res) => {
    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId : undefined;
    if (sourceId) await ctx.playlist.syncSource(sourceId);
    else await ctx.playlist.syncAll();
    res.json({ ok: true, sources: ctx.playlist.getStatus() });
  });

  return router;
}
