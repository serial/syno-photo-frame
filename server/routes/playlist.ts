import { Router } from 'express';
import type { AppContext } from '../context.js';

export function playlistRoutes(ctx: AppContext): Router {
  const router = Router();

  router.get('/api/playlist', async (req, res) => {
    const playlist = ctx.playlist.getPlaylist();
    const etag = `"${playlist.version}"`;
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', etag);
    res.vary('Accept-Encoding');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    if (req.acceptsEncodings('gzip')) {
      const body = await ctx.playlist.getGzippedPlaylist();
      res.setHeader('Content-Encoding', 'gzip');
      res.type('json').send(body);
      return;
    }
    res.json(playlist);
  });

  return router;
}
