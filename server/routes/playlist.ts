import { Router } from 'express';
import type { AppContext } from '../context.js';

export function playlistRoutes(ctx: AppContext): Router {
  const router = Router();

  router.get('/api/playlist', (req, res) => {
    const playlist = ctx.playlist.getPlaylist();
    const etag = `"${playlist.version}"`;
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.json(playlist);
  });

  return router;
}
