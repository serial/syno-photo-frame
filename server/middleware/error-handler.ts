import type { NextFunction, Request, Response } from 'express';
import { ValidationError } from '../services/settings-service.js';
import { SynologyError } from '../services/synology-client.js';
import { log } from '../services/logger.js';

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ error: 'Nicht gefunden' });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) {
    // Error during streaming: just close the connection.
    res.destroy();
    return;
  }
  if (err instanceof ValidationError) {
    res.status(400).json({ error: 'Ungültige Eingaben', details: err.errors });
    return;
  }
  if (err instanceof SynologyError) {
    const status = err.kind === 'not-found' ? 404 : err.kind === 'permission' ? 403 : 502;
    if (status !== 404) log.warn(`Synology-Fehler bei ${req.method} ${req.path}: ${err.message}`);
    res.status(status).json({ error: err.message });
    return;
  }
  const status = (err as { status?: number })?.status;
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: (err as Error).message || 'Fehlerhafte Anfrage' });
    return;
  }
  log.error(`Fehler bei ${req.method} ${req.path}:`, err);
  res.status(500).json({ error: 'Interner Fehler' });
}
