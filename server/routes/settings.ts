import { Router } from 'express';
import type { AdminSettingsUpdate, PlayerSettingsResponse } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { frameTimeZone } from '../services/time-zone.js';

export function settingsRoutes(ctx: AppContext): Router {
  const router = Router();

  // Public: what the player needs. No share links, no secrets.
  router.get('/api/settings', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body: PlayerSettingsResponse = {
      ...ctx.settings.getPlayerSettings(),
      version: ctx.version,
      serverNow: Date.now(),
      timeZone: frameTimeZone(),
    };
    res.json(body);
  });

  router.post('/api/admin/login', (req, res) => ctx.auth.login(req, res));
  router.post('/api/admin/logout', (req, res) => ctx.auth.logout(req, res));
  router.get('/api/admin/session', (req, res) => {
    res.json({ authenticated: ctx.auth.isAuthenticated(req), configured: ctx.auth.configured });
  });

  router.get('/api/admin/settings', ctx.auth.require, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(ctx.settings.getAdminSettings());
  });

  router.put('/api/admin/settings', ctx.auth.require, (req, res) => {
    ctx.settings.update(req.body as AdminSettingsUpdate);
    res.json(ctx.settings.getAdminSettings());
  });

  return router;
}
