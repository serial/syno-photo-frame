import type { NextFunction, Request, Response } from 'express';
import { createClientFilter } from '../services/network.js';
import { log } from '../services/logger.js';

/** Only lets clients from the allowed networks (default: private LAN) through. */
export function clientFilter(cidrs: string[]) {
  const allowed = createClientFilter(cidrs);
  const warned = new Set<string>();
  return (req: Request, res: Response, next: NextFunction) => {
    if (allowed(req.ip)) {
      next();
      return;
    }
    const ip = req.ip ?? 'unknown';
    if (!warned.has(ip)) {
      warned.add(ip);
      log.warn(`Zugriff von ${ip} abgewiesen (nicht in ALLOWED_CLIENT_NETWORKS)`);
    }
    res.status(403).type('text/plain').send('Zugriff nur aus dem lokalen Netz');
  };
}
