import { describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import { createAdminAuth } from '../server/middleware/auth';

/** Login with the given auth; returns the issued cookie value */
function login(auth: ReturnType<typeof createAdminAuth>, password: string): string | undefined {
  let cookie: string | undefined;
  const req = { body: { password }, ip: '192.168.0.10', secure: false, headers: {} } as unknown as Request;
  const res = {
    cookie: (_n: string, v: string) => (cookie = v),
    status: () => res,
    json: () => res,
    set: () => res,
    end: () => res,
  } as unknown as Response;
  auth.login(req, res);
  return cookie;
}

const reqWith = (cookie: string) => ({ headers: { cookie: `pf_admin=${encodeURIComponent(cookie)}` } }) as unknown as Request;

describe('Admin-Anmeldung', () => {
  it('meldet nach einer Passwortänderung alle bestehenden Sitzungen ab', () => {
    const before = createAdminAuth('altes-passwort', 'geheim');
    const cookie = login(before, 'altes-passwort');
    expect(cookie).toBeTruthy();
    expect(before.isAuthenticated(reqWith(cookie!))).toBe(true);

    // Restart with a new password, same session secret
    const after = createAdminAuth('neues-passwort', 'geheim');
    expect(after.isAuthenticated(reqWith(cookie!))).toBe(false);
    // Restart with the same password: session stays valid
    expect(createAdminAuth('altes-passwort', 'geheim').isAuthenticated(reqWith(cookie!))).toBe(true);
  });
});
