import { Router, type Request, type Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AppContext } from '../context.js';
import { pickThumbnailSize } from '../services/media-service.js';
import { SynologyError } from '../services/synology-client.js';

const ID_RE = /^[A-Za-z0-9_-]{1,40}-\d{1,12}$/;
const RANGE_RE = /^bytes=\d*-\d*$/;

/** Streams an upstream response to the client and aborts upstream if the client disconnects. */
async function pipeUpstream(upstream: Response | globalThis.Response, res: Response, controller: AbortController) {
  const body = (upstream as globalThis.Response).body;
  if (!body) {
    res.end();
    return;
  }
  const stream = Readable.fromWeb(body as import('node:stream/web').ReadableStream);
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  try {
    await pipeline(stream, res);
  } catch (err) {
    // Client disconnected (e.g. video skipped): not an error.
    if (controller.signal.aborted || (err as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    throw err;
  }
}

export function mediaRoutes(ctx: AppContext): Router {
  const router = Router();

  function lookup(req: Request, res: Response) {
    const id = String(req.params.id);
    if (!ID_RE.test(id)) {
      res.status(400).json({ error: 'Ungültige Medien-ID' });
      return null;
    }
    // Only IDs from the synced playlist: the proxy never opens arbitrary URLs.
    const found = ctx.playlist.find(id);
    if (!found) {
      res.status(404).json({ error: 'Medium nicht gefunden' });
      return null;
    }
    return found;
  }

  async function sendImage(req: Request, res: Response, wanted: 'm' | 'xl') {
    const found = lookup(req, res);
    if (!found) return;
    const { item, client } = found;
    const size = pickThumbnailSize(item, wanted);
    const etag = `"${item.syno.cacheKey}-${size}"`;

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=604800');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }

    const cacheCfg = ctx.settings.get().cache;
    const cacheKey = `${item.syno.cacheKey}_${size}.jpg`;
    if (cacheCfg.mediaEnabled) {
      const file = await ctx.cache.getMedia(cacheKey);
      if (file) {
        res.type('image/jpeg').sendFile(file, { cacheControl: false, etag: false, lastModified: false, dotfiles: 'allow' });
        return;
      }
    }

    const controller = new AbortController();
    const upstream = await client.fetchThumbnail({ id: item.syno.id, cacheKey: item.syno.cacheKey }, size, controller.signal);
    res.type(upstream.headers.get('content-type') ?? 'image/jpeg');

    if (cacheCfg.mediaEnabled) {
      // Images are small (≤ ~1 MB): buffer, cache, send.
      const buf = Buffer.from(await upstream.arrayBuffer());
      // Cache hits are always served as JPEG, so store nothing else.
      const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
      if (isJpeg) await ctx.cache.putMedia(cacheKey, buf, cacheCfg.maxSizeMb).catch(() => {});
      res.setHeader('Content-Length', buf.length);
      res.end(buf);
      return;
    }
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    await pipeUpstream(upstream, res, controller);
  }

  async function sendVideo(req: Request, res: Response) {
    const found = lookup(req, res);
    if (!found) return;
    const { item, client } = found;
    const range = typeof req.headers.range === 'string' && RANGE_RE.test(req.headers.range) ? req.headers.range : undefined;

    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    let upstream: globalThis.Response;
    try {
      upstream = await client.fetchStream({ id: item.syno.id, qualities: item.syno.qualities }, range, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof SynologyError && (err.kind === 'not-found' || err.kind === 'permission')) {
        res.status(415).json({ error: 'Video kann nicht gestreamt werden' });
        return;
      }
      throw err;
    }
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-transform');
    await pipeUpstream(upstream, res, controller);
  }

  router.get('/api/media/:id', async (req, res) => {
    const found = ctx.playlist.find(String(req.params.id));
    if (found?.item.media.type === 'video') return sendVideo(req, res);
    return sendImage(req, res, ctx.settings.get().display.thumbnailSize);
  });

  router.get('/api/media/:id/thumbnail', (req, res) => sendImage(req, res, 'm'));

  router.post('/api/admin/cache/clear', ctx.auth.require, async (_req, res) => {
    const removed = await ctx.cache.clearMedia();
    res.json({ ok: true, removed });
  });

  return router;
}
