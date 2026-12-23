import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { createAdminAuth } from '../server/middleware/auth';
import { CacheService } from '../server/services/cache-service';
import { PlaylistService } from '../server/services/playlist-service';
import { SettingsService } from '../server/services/settings-service';
import { startFakeSynology, type FakeSynology } from './fake-synology';

const photo = (id: number) => ({
  id,
  filename: `IMG_${id}.JPG`,
  filesize: 1000,
  time: 1795363000,
  type: 'photo',
  additional: { thumbnail: { xl: 'ready', cache_key: `${id}_1`, unit_id: id } },
});
const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(1000 + i));

describe('Fotoliste', () => {
  let fake: FakeSynology;
  let dataDir: string;
  let settings: SettingsService;
  let playlist: PlaylistService;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    fake = await startFakeSynology();
    fake.items = photos(500);
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'photoframe-list-'));
    settings = new SettingsService(dataDir);
    const cache = new CacheService(dataDir);
    playlist = new PlaylistService(settings, cache);
    const auth = createAdminAuth('pw', settings.getSessionSecret(''));
    const app = createApp({ version: 'test', startedAt: new Date(), settings, cache, playlist, auth }, { allowedClientNetworks: [], trustProxy: '' });
    server = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/playlist`;
    settings.update({ ...settings.getAdminSettings(), sources: [{ id: 'default', type: 'synology-share', name: 'Test', shareUrl: fake.shareUrl, enabled: true }] });
    await playlist.syncSource('default');
  });
  afterAll(async () => {
    playlist.stop();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await fake.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const get = (headers: Record<string, string>) => fetch(url, { headers });

  it('kommt komprimiert an, wenn der Browser gzip kann', async () => {
    const plain = await get({ 'Accept-Encoding': 'identity' });
    const zipped = await get({ 'Accept-Encoding': 'gzip' });
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(zipped.headers.get('content-encoding')).toBe('gzip');
    expect(zipped.headers.get('content-type')).toContain('application/json');
    expect(zipped.headers.get('vary')).toContain('Accept-Encoding');
    expect(Number(zipped.headers.get('content-length'))).toBeLessThan(Number(plain.headers.get('content-length')) / 5);

    const body = await zipped.json();
    expect(body.items).toHaveLength(500);
    expect(body).toEqual(await plain.json());
  });

  it('antwortet bei unveränderter Liste weiter mit 304', async () => {
    const etag = (await get({ 'Accept-Encoding': 'gzip' })).headers.get('etag')!;
    expect((await get({ 'Accept-Encoding': 'gzip', 'If-None-Match': etag })).status).toBe(304);
  });

  it('liefert nach einer Änderung keine veraltete komprimierte Liste', async () => {
    const before = await get({ 'Accept-Encoding': 'gzip' });
    fake.items = [...fake.items, photo(9999)];
    await playlist.syncSource('default');
    const after = await get({ 'Accept-Encoding': 'gzip', 'If-None-Match': before.headers.get('etag')! });
    expect(after.status).toBe(200);
    expect((await after.json()).items).toHaveLength(501);

    // Changed settings take effect right away, too
    const current = settings.getAdminSettings();
    settings.update({ ...current, sources: [{ ...current.sources[0], enabled: false }] });
    expect((await (await get({ 'Accept-Encoding': 'gzip' })).json()).items).toHaveLength(0);
    settings.update(current);
    expect((await (await get({ 'Accept-Encoding': 'gzip' })).json()).items).toHaveLength(501);
  });

  it('verkraftet 200.000 Fotos und erkennt Änderungen darin', { timeout: 60_000 }, async () => {
    fake.items = photos(200_000);
    await playlist.syncSource('default');
    expect(playlist.getStatus()[0]).toMatchObject({ connected: true, photoCount: 200_000 });
    expect(playlist.getStatus()[0].lastSyncError).toBeUndefined();

    const version = playlist.getPlaylist().version;
    fake.items = fake.items.slice(1);
    await playlist.syncSource('default');
    expect(playlist.getPlaylist().version).not.toBe(version);
  });
});
