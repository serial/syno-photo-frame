import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { AppContext } from './context.js';
import { clientFilter } from './middleware/client-filter.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { healthRoutes } from './routes/health.js';
import { mediaRoutes } from './routes/media.js';
import { playlistRoutes } from './routes/playlist.js';
import { settingsRoutes } from './routes/settings.js';
import { sourceRoutes } from './routes/sources.js';

function findClientDir(): string | null {
  const candidates = [
    fileURLToPath(new URL('../client/', import.meta.url)), // dist/server -> dist/client
    path.resolve('dist/client'), // tsx in development
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? null;
}

export interface AppOptions {
  allowedClientNetworks: string[];
  trustProxy: string;
}

export function createApp(ctx: AppContext, options: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy) {
    const tp = options.trustProxy;
    app.set('trust proxy', tp === 'true' ? true : /^\d+$/.test(tp) ? Number(tp) : tp);
  }

  app.use(clientFilter(options.allowedClientNetworks));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'",
    );
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  app.use(healthRoutes(ctx));
  app.use(settingsRoutes(ctx));
  app.use(sourceRoutes(ctx));
  app.use(playlistRoutes(ctx));
  app.use(mediaRoutes(ctx));
  app.use('/api', notFound);

  // ---- Frontend ----
  app.get('/', (_req, res) => res.redirect(302, '/player'));

  const clientDir = findClientDir();
  if (clientDir) {
    const indexHtml = path.join(clientDir, 'index.html');
    // Vite assets have a hash in their name and may be cached forever.
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '1y', index: false }));
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    for (const route of ['/player', '/admin']) {
      app.get(route, (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      });
    }
  } else {
    app.get(['/player', '/admin'], (_req, res) => {
      res
        .status(503)
        .type('text/plain')
        .send('Frontend nicht gebaut. "npm run build" ausführen oder im Entwicklungsmodus http://localhost:5173 nutzen.');
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
