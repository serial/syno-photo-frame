import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseShareUrl, SynologyError, SynologyShareClient } from '../server/services/synology-client';
import { normalizeItem } from '../server/services/media-service';
import { startFakeSynology, VIDEO_BYTES, type FakeSynology } from './fake-synology';

describe('parseShareUrl', () => {
  it('erkennt Freigabelinks mit und ohne Unterpfad', () => {
    expect(parseShareUrl('http://192.168.1.20:5500/mo/sharing/AbCdEf123')).toMatchObject({
      origin: 'http://192.168.1.20:5500',
      sharingBase: '/mo/sharing',
      passphrase: 'AbCdEf123',
      apiUrl: 'http://192.168.1.20:5500/mo/sharing/webapi/entry.cgi',
    });
    expect(parseShareUrl('https://nas.local/photo/mo/sharing/AbC_-12/').apiUrl).toBe(
      'https://nas.local/photo/mo/sharing/webapi/entry.cgi',
    );
  });

  it('lehnt andere Links ab', () => {
    for (const bad of ['ftp://nas/mo/sharing/abcd', 'http://nas/photo/abcd', 'kein link', 'http://u:p@nas/mo/sharing/abcd', 'http://nas/mo/sharing/a%2fb']) {
      expect(() => parseShareUrl(bad), bad).toThrow(SynologyError);
    }
  });
});

describe('SynologyShareClient (gegen nachgebaute Freigabe)', () => {
  let fake: FakeSynology;
  beforeAll(async () => {
    fake = await startFakeSynology();
  });
  afterAll(() => fake.close());

  it('liest Album und alle Einträge paginiert', async () => {
    const client = new SynologyShareClient({ shareUrl: fake.shareUrl, pageSize: 3 });
    const album = await client.getAlbum();
    expect(album.name).toBe('Testalbum');
    const items = await client.listItems();
    expect(items.map((i) => i.id)).toEqual([101, 102, 103, 104]);
  });

  it('holt bei abgelaufener Session automatisch eine neue', async () => {
    const client = new SynologyShareClient({ shareUrl: fake.shareUrl });
    await client.getAlbum();
    const before = fake.stats.sessions;
    fake.expireSessions();
    await client.getAlbum();
    expect(fake.stats.sessions).toBe(before + 1);

    fake.expireSessions();
    const res = await client.fetchThumbnail({ id: 101, cacheKey: '101_1' }, 'xl');
    expect(res.headers.get('content-type')).toBe('image/jpeg');
  });

  it('streamt Videos mit Range und probiert Qualitäten durch', async () => {
    const client = new SynologyShareClient({ shareUrl: fake.shareUrl });
    // "high" fails (404), the client falls back to "medium" from video_convert
    const res = await client.fetchStream({ id: 103, qualities: ['medium'] }, 'bytes=100-199');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 100-199/${VIDEO_BYTES.length}`);
    expect((await res.arrayBuffer()).byteLength).toBe(100);
    const fallback = await client.fetchStream({ id: 103, qualities: [] }, 'bytes=0-9');
    expect(fallback.status).toBe(206);
    await fallback.arrayBuffer();
  });

  it('meldet ungültige Freigaben und Netzwerkfehler verständlich', async () => {
    const bad = new SynologyShareClient({ shareUrl: `${fake.url}/mo/sharing/Unbekannt1` });
    await expect(bad.getAlbum()).rejects.toMatchObject({ kind: 'invalid-share' });

    const offline = new SynologyShareClient({ shareUrl: 'http://127.0.0.1:1/mo/sharing/abcdef', retries: 0, timeoutMs: 2000 });
    await expect(offline.getAlbum()).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('normalizeItem', () => {
  it('normalisiert Fotos, Live Photos und Videos', () => {
    const live = normalizeItem('default', {
      id: 1,
      filename: 'a.HEIC',
      filesize: 1,
      time: 1795363827,
      type: 'live',
      additional: { resolution: { width: 3, height: 4 }, thumbnail: { xl: 'ready', cache_key: '1_1', unit_id: 1 } },
    });
    expect(live?.media).toMatchObject({
      id: 'default-1',
      type: 'image',
      mimeType: 'image/heic',
      width: 3,
      height: 4,
      takenAt: '2026-11-22T16:10:27',
      mediaUrl: '/api/media/default-1',
    });

    const rotated = normalizeItem('s', {
      id: 2,
      filename: 'b.jpg',
      filesize: 1,
      time: 0,
      type: 'photo',
      additional: { resolution: { width: 3000, height: 4000 }, orientation: 6, thumbnail: { m: 'ready', cache_key: 'k', unit_id: 2 } },
    });
    // resolution is already in display orientation: do not swap again
    expect(rotated?.media).toMatchObject({ width: 3000, height: 4000 });
    expect(rotated?.media.takenAt).toBeUndefined();

    const video = normalizeItem('s', {
      id: 3,
      filename: 'c.mp4',
      filesize: 1,
      time: 1,
      type: 'video',
      additional: { video_meta: { duration: 12500, resolution_x: 1920, resolution_y: 1080, orientation: 8 }, video_convert: [{ quality: 'medium' }] },
    });
    // Without resolution: raw values from video_meta, rotated by orientation
    expect(video?.media).toMatchObject({ type: 'video', durationSeconds: 12.5, width: 1080, height: 1920 });
    expect(video?.syno.qualities).toEqual(['medium']);

    expect(normalizeItem('s', { id: 4, filename: 'd.jpg', filesize: 1, time: 0, type: 'photo' })).toBeNull();
  });
});
