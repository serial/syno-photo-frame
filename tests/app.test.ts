import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import type { AppContext } from '../server/context';
import { createAdminAuth } from '../server/middleware/auth';
import { CacheService } from '../server/services/cache-service';
import { PlaylistService } from '../server/services/playlist-service';
import { SettingsService, validateSettings, ValidationError } from '../server/services/settings-service';
import { DEFAULT_SETTINGS } from '../server/config/defaults';
import { JPEG, PASSPHRASE, startFakeSynology, VIDEO_BYTES, type FakeSynology } from './fake-synology';

const ADMIN_PW = 'test-admin-pw';

async function setup(dataDir: string, clientNetworks: string[] = []) {
  const settings = new SettingsService(dataDir);
  const cache = new CacheService(dataDir);
  const playlist = new PlaylistService(settings, cache);
  const auth = createAdminAuth(ADMIN_PW, settings.getSessionSecret(''));
  const ctx: AppContext = { version: 'test', startedAt: new Date(), settings, cache, playlist, auth };
  const app = createApp(ctx, { allowedClientNetworks: clientNetworks, trustProxy: '' });
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { ctx, server, base };
}

describe('validateSettings', () => {
  it('ergänzt fehlende Werte mit Standardwerten', () => {
    expect(validateSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings({ playback: { imageDurationSeconds: 120 } }).playback.imageDurationSeconds).toBe(120);
  });

  it('prüft Countdown-Stil und Debug-Schalter', () => {
    const ok = validateSettings({ overlay: { countdown: 'ring', debug: true } });
    expect(ok.overlay.countdown).toBe('ring');
    expect(ok.overlay.debug).toBe(true);
    expect(validateSettings({}).overlay).toMatchObject({ countdown: 'off', debug: false });
    expect(() => validateSettings({ overlay: { countdown: 'blink' } })).toThrow(ValidationError);
    expect(() => validateSettings({ overlay: { debug: 'ja' } })).toThrow(ValidationError);
  });

  it('prüft Layout und Größe der Einblendungen', () => {
    expect(validateSettings({}).overlay).toMatchObject({ layout: 'classic', size: 'medium' });
    expect(validateSettings({ overlay: { layout: 'big', size: 'large' } }).overlay).toMatchObject({ layout: 'big', size: 'large' });
    expect(() => validateSettings({ overlay: { layout: 'huge' } })).toThrow(ValidationError);
    expect(() => validateSettings({ overlay: { size: 'xxl' } })).toThrow(ValidationError);
  });

  it('prüft die Nachtruhe, standardmäßig aus', () => {
    expect(validateSettings({}).night).toEqual({ enabled: false, start: '22:00', end: '07:00', clock: false });
    expect(validateSettings({ night: { enabled: true, start: '23:30' } }).night).toMatchObject({ enabled: true, start: '23:30' });
    for (const start of ['', '24:00', '7:00', 7]) {
      expect(() => validateSettings({ night: { start } })).toThrow(ValidationError);
    }
    expect(() => validateSettings({ night: { enabled: true, start: '07:00' } })).toThrow(/verschieden/);
  });

  it('meldet alle Fehler auf einmal', () => {
    try {
      validateSettings({
        playback: { imageDurationSeconds: 1, order: 'chaos' },
        transition: { durationMs: 20000, randomEffects: ['wobble'] },
        display: { backgroundColor: 'red' },
        sources: [{ id: 'a', shareUrl: 'http://example.com/nope' }],
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).errors).toHaveLength(6);
    }
  });
});

describe('App', () => {
  let fake: FakeSynology;
  let dataDir: string;
  let env: Awaited<ReturnType<typeof setup>>;
  let cookie = '';

  beforeAll(async () => {
    fake = await startFakeSynology();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'photoframe-test-'));
    env = await setup(dataDir);
    env.ctx.playlist.start();
  });
  afterAll(async () => {
    env.ctx.playlist.stop();
    env.server.closeAllConnections();
    await new Promise((r) => env.server.close(r));
    await fake.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const req = (p: string, init: RequestInit = {}) =>
    fetch(env.base + p, {
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...init.headers },
    });

  it('Healthcheck ohne Login, Admin nur mit Login', async () => {
    expect((await req('/api/health')).status).toBe(200);
    expect((await req('/api/status')).status).toBe(401);
    expect((await req('/api/admin/settings')).status).toBe(401);
    expect((await req('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: 'falsch' }) })).status).toBe(401);

    const res = await req('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: ADMIN_PW }) });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    cookie = setCookie.split(';')[0];
    expect((await req('/api/status')).status).toBe(200);
  });

  it('weist manipulierte Session-Cookies ab', async () => {
    const forged = cookie.replace(/\.[^.]+$/, '.abc');
    const res = await fetch(`${env.base}/api/status`, { headers: { Cookie: forged } });
    expect(res.status).toBe(401);
  });

  it('speichert Quelle und Passwort; öffentliche APIs enthalten keine Secrets', async () => {
    const current = await (await req('/api/admin/settings')).json();
    current.sources[0].shareUrl = fake.shareUrl;
    current.sources[0].password = 'geheim123';
    const put = await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(current) });
    expect(put.status).toBe(200);
    const saved = await put.json();
    expect(saved.sources[0].hasPassword).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('geheim123');

    // Password stays when unchanged
    delete current.sources[0].password;
    const again = await (await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(current) })).json();
    expect(again.sources[0].hasPassword).toBe(true);

    const secrets = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf8'));
    expect(secrets.sources.default.password).toBe('geheim123');
    expect(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')).not.toContain('geheim123');

    // Remove the password again (the fake share does not need one)
    current.sources[0].password = '';
    await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(current) });

    for (const p of ['/api/settings', '/api/playlist', '/api/sources']) {
      const body = await (await fetch(env.base + p)).text();
      expect(body, p).not.toContain(PASSPHRASE);
      expect(body, p).not.toContain('geheim123');
    }
  });

  it('lehnt ungültige Einstellungen mit Details ab', async () => {
    const res = await req('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ playback: { imageDurationSeconds: 3 } }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).details[0]).toContain('imageDurationSeconds');
  });

  it('synchronisiert das Album und liefert die Playlist', async () => {
    const r = await req('/api/admin/sources/refresh', { method: 'POST', body: '{}' });
    expect(r.status).toBe(200);
    const playlist = await (await fetch(`${env.base}/api/playlist`)).json();
    expect(playlist.items.map((i: any) => i.id)).toEqual(['default-101', 'default-102', 'default-103']);
    expect(playlist.items[2]).toMatchObject({ type: 'video', durationSeconds: 12.5 });
    expect(playlist.items[1]).toMatchObject({ location: 'Wuppertal, Deutschland', width: 3000, height: 4000 });

    const etag = (await fetch(`${env.base}/api/playlist`)).headers.get('etag')!;
    expect((await fetch(`${env.base}/api/playlist`, { headers: { 'If-None-Match': etag } })).status).toBe(304);
  });

  it('liefert Bilder über den Proxy, mit ETag', async () => {
    const res = await fetch(`${env.base}/api/media/default-101`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(JPEG);
    const etag = res.headers.get('etag')!;
    expect((await fetch(`${env.base}/api/media/default-101`, { headers: { 'If-None-Match': etag } })).status).toBe(304);
    expect((await fetch(`${env.base}/api/media/default-101/thumbnail`)).status).toBe(200);
  });

  it('streamt Videos mit Range-Requests über den Proxy', async () => {
    const res = await fetch(`${env.base}/api/media/default-103`, { headers: { Range: 'bytes=1000-1999' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-range')).toBe(`bytes 1000-1999/${VIDEO_BYTES.length}`);
    expect((await res.arrayBuffer()).byteLength).toBe(1000);

    const full = await fetch(`${env.base}/api/media/default-103`);
    expect(full.status).toBe(200);
    expect((await full.arrayBuffer()).byteLength).toBe(VIDEO_BYTES.length);
  });

  it('öffnet keine beliebigen Medien oder URLs', async () => {
    expect((await fetch(`${env.base}/api/media/default-999`)).status).toBe(404);
    expect((await fetch(`${env.base}/api/media/${encodeURIComponent('http://evil')}`)).status).toBe(400);
    expect((await fetch(`${env.base}/api/media/default-104`)).status).toBe(404); // no thumbnail → not in the list
  });

  it('testet Links ohne zu speichern und blockt externe Ziele (SSRF)', async () => {
    const ok = await (await req('/api/admin/sources/test', { method: 'POST', body: JSON.stringify({ shareUrl: fake.shareUrl }) })).json();
    expect(ok).toMatchObject({ ok: true, albumName: 'Testalbum', photoCount: 2, videoCount: 1 });

    const ext = await (
      await req('/api/admin/sources/test', { method: 'POST', body: JSON.stringify({ shareUrl: 'http://1.1.1.1/mo/sharing/abcdef' }) })
    ).json();
    expect(ext.ok).toBe(false);
    expect(ext.error).toContain('nicht im lokalen Netz');
  });

  it('ersetzt Hostnamen im Freigabelink durch die NAS-Adresse im LAN', async () => {
    const external = `http://beispiel.synology.example:5500/mo/sharing/${PASSPHRASE}`;
    const local = fake.url.replace('http://', ''); // 127.0.0.1:<port>

    // Without a NAS address: clear error, no DNS lookup
    const noAddr = await (await req('/api/admin/sources/test', { method: 'POST', body: JSON.stringify({ shareUrl: external }) })).json();
    expect(noAddr.ok).toBe(false);
    expect(noAddr.error).toContain('NAS-Adresse');

    // Test with an unsaved NAS address: the link is rewritten and works
    const tested = await (
      await req('/api/admin/sources/test', { method: 'POST', body: JSON.stringify({ shareUrl: external, localAddress: local }) })
    ).json();
    expect(tested).toMatchObject({ ok: true, rewritten: true, shareUrl: fake.shareUrl, albumName: 'Testalbum' });

    // Saving stores only the IP variant
    const current = await (await req('/api/admin/settings')).json();
    current.synology.localAddress = local;
    current.sources[0].shareUrl = external;
    const saved = await (await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(current) })).json();
    expect(saved.sources[0].shareUrl).toBe(fake.shareUrl);
    expect(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')).not.toContain('synology.example');

    // Host names or public IPs are not allowed as the NAS address
    for (const bad of ['nas.local', '8.8.8.8', '192.168.1.20:99999']) {
      const res = await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ ...current, synology: { localAddress: bad } }) });
      expect(res.status, bad).toBe(400);
    }
  });

  it('mischt mehrere Alben, zeigt doppelte Fotos einmal und verwaltet Passwörter pro Album', async () => {
    const current = await (await req('/api/admin/settings')).json();
    current.sources = [
      { ...current.sources[0], shareUrl: fake.shareUrl },
      { id: 'album-ordner', type: 'synology-share', name: 'Ordner', shareUrl: fake.shareUrl2, enabled: true, password: 'pw2' },
    ];
    const saved = await (await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(current) })).json();
    expect(saved.sources.map((s: any) => [s.id, s.hasPassword])).toEqual([
      ['default', false],
      ['album-ordner', true],
    ]);
    // Album 2 needs no password in the fake, but the login would fail → remove it again
    delete saved.sources[0].hasPassword;
    saved.sources[1] = { ...saved.sources[1], password: '' };
    delete saved.sources[1].hasPassword;
    await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(saved) });
    await req('/api/admin/sources/refresh', { method: 'POST', body: '{}' });

    const playlist = await (await fetch(`${env.base}/api/playlist`)).json();
    // 101 only once (from album 1), plus 201 from album 2
    expect(playlist.items.map((i: any) => i.id)).toEqual(['default-101', 'default-102', 'default-103', 'album-ordner-201']);
    expect(playlist.albums).toEqual({ default: 'Testalbum', 'album-ordner': 'Ordneralbum' });
    expect((await fetch(`${env.base}/api/media/album-ordner-201`)).status).toBe(200);

    // Pause album 1 → 101 now comes from album 2
    saved.sources[0].enabled = false;
    delete saved.sources[1].password;
    await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(saved) });
    const paused = await (await fetch(`${env.base}/api/playlist`)).json();
    expect(paused.items.map((i: any) => i.id)).toEqual(['album-ordner-101', 'album-ordner-201']);

    // Remove album 2 again, re-enable album 1
    saved.sources = [{ ...saved.sources[0], enabled: true }];
    await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(saved) });
    const secrets = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf8'));
    expect(secrets.sources['album-ordner']).toBeUndefined();
    expect(fs.existsSync(path.join(dataDir, 'cache', 'metadata', 'album-ordner.json'))).toBe(false);
    const back = await (await fetch(`${env.base}/api/playlist`)).json();
    expect(back.items).toHaveLength(3);
  });

  it('arbeitet bei NAS-Ausfall mit der letzten Liste weiter', async () => {
    fake.down = true;
    await req('/api/admin/sources/refresh', { method: 'POST', body: '{}' });
    const status = await (await req('/api/status')).json();
    expect(status.sources[0].connected).toBe(false);
    expect(status.sources[0].lastSyncError).toBeTruthy();
    const playlist = await (await fetch(`${env.base}/api/playlist`)).json();
    expect(playlist.items).toHaveLength(3);
    fake.down = false;
  });

  it('nutzt den Metadaten-Cache nach einem Neustart', async () => {
    fake.down = true;
    const second = await setup(dataDir);
    second.ctx.playlist.start();
    const playlist = await (await fetch(`${second.base}/api/playlist`)).json();
    expect(playlist.items).toHaveLength(3);
    second.ctx.playlist.stop();
    second.server.closeAllConnections();
    await new Promise((r) => second.server.close(r));
    fake.down = false;
  });

  it('speichert Bilder im Medien-Cache, wenn aktiviert', async () => {
    const current = await (await req('/api/admin/settings')).json();
    current.cache.mediaEnabled = true;
    await req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(current) });
    await (await fetch(`${env.base}/api/media/default-102`)).arrayBuffer();
    const status = await (await req('/api/status')).json();
    expect(status.cache.files).toBe(1);
    const cleared = await (await req('/api/admin/cache/clear', { method: 'POST', body: '{}' })).json();
    expect(cleared.removed).toBe(1);
  });

  it('reicht andere Bildformate durch, statt sie als JPEG zu speichern', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    fake.thumbnail = { type: 'image/png', data: png };
    try {
      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${env.base}/api/media/default-102`);
        expect(res.headers.get('content-type')).toContain('image/png');
        expect(Buffer.from(await res.arrayBuffer())).toEqual(png);
      }
      const status = await (await req('/api/status')).json();
      expect(status.cache.files).toBe(0);
    } finally {
      fake.thumbnail = undefined;
    }
  });

  it('weist Clients außerhalb der erlaubten Netze ab', async () => {
    const restricted = await setup(fs.mkdtempSync(path.join(os.tmpdir(), 'photoframe-net-')), ['10.99.0.0/16']);
    expect((await fetch(`${restricted.base}/api/health`)).status).toBe(403);
    restricted.server.closeAllConnections();
    await new Promise((r) => restricted.server.close(r));
  });
});
