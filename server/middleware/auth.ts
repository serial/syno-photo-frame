import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const COOKIE = 'pf_admin';
const SESSION_HOURS = 12;
const MAX_FAILURES = 5;
const LOCK_MS = 60_000;

function sign(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export interface AdminAuth {
  configured: boolean;
  login(req: Request, res: Response): void;
  logout(req: Request, res: Response): void;
  isAuthenticated(req: Request): boolean;
  require(req: Request, res: Response, next: NextFunction): void;
}

export function createAdminAuth(password: string, sessionSecret: string): AdminAuth {
  // Signing key also depends on the password: after a password change (restart)
  // all existing admin sessions become invalid.
  const secret = `${sessionSecret}:${crypto.createHash('sha256').update(password).digest('base64url')}`;
  const failures = new Map<string, { count: number; until: number }>();

  function issue(res: Response, req: Request) {
    const expires = Date.now() + SESSION_HOURS * 3600_000;
    const payload = `v1.${expires}`;
    res.cookie(COOKIE, `${payload}.${sign(payload, secret)}`, {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.secure,
      path: '/',
      maxAge: SESSION_HOURS * 3600_000,
    });
  }

  function isAuthenticated(req: Request): boolean {
    if (!password) return false;
    const value = readCookie(req, COOKIE);
    if (!value) return false;
    const idx = value.lastIndexOf('.');
    if (idx < 0) return false;
    const payload = value.slice(0, idx);
    const sig = value.slice(idx + 1);
    if (!safeEqual(sig, sign(payload, secret))) return false;
    const expires = Number(payload.split('.')[1]);
    return Number.isFinite(expires) && expires > Date.now();
  }

  return {
    configured: Boolean(password),
    isAuthenticated,

    login(req, res) {
      if (!password) {
        res.status(503).json({ error: 'Administration ist gesperrt: ADMIN_PASSWORD ist nicht gesetzt.' });
        return;
      }
      const ip = req.ip ?? 'unknown';
      const entry = failures.get(ip);
      if (entry && entry.until > Date.now()) {
        res.status(429).json({ error: 'Zu viele Fehlversuche. Bitte eine Minute warten.' });
        return;
      }
      const given = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!safeEqual(given, password)) {
        const count = (entry?.count ?? 0) + 1;
        // After MAX_FAILURES failed attempts, lock for one minute, then count from zero again.
        failures.set(ip, count >= MAX_FAILURES ? { count: 0, until: Date.now() + LOCK_MS } : { count, until: 0 });
        res.status(401).json({ error: 'Passwort falsch' });
        return;
      }
      failures.delete(ip);
      issue(res, req);
      res.json({ ok: true });
    },

    logout(_req, res) {
      res.clearCookie(COOKIE, { path: '/' });
      res.json({ ok: true });
    },

    require(req, res, next) {
      if (isAuthenticated(req)) {
        next();
        return;
      }
      res.status(401).json({ error: 'Nicht angemeldet' });
    },
  };
}
