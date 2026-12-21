/**
 * Minimal replica of a Synology Photos share, modelled on what was observed in Phase 1
 * (see docs/phase1-synology-api.md). For integration tests without a NAS.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const PASSPHRASE = 'TestShare1';
/** Second album (e.g. folder-based): contains photo 101 again plus its own photo 201 */
export const PASSPHRASE2 = 'FolderShare2';
export const VIDEO_BYTES = Buffer.alloc(200_000, 7);
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);

export interface FakeSynology {
  url: string;
  shareUrl: string;
  close(): Promise<void>;
  /** Invalidates all sessions (like an expired sharing_sid). */
  expireSessions(): void;
  stats: { sessions: number; listCalls: number };
  items: any[];
  /** Items of the second album */
  items2: any[];
  shareUrl2: string;
  down: boolean;
  /** Replaces the default JPEG thumbnail. */
  thumbnail?: { type: string; data: Buffer };
}

const json = (res: http.ServerResponse, body: unknown) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset="UTF-8"' });
  res.end(JSON.stringify(body));
};

export async function startFakeSynology(): Promise<FakeSynology> {
  let validSids = new Set<string>();
  let counter = 0;
  const state: FakeSynology = {
    url: '',
    shareUrl: '',
    shareUrl2: '',
    items2: [],
    stats: { sessions: 0, listCalls: 0 },
    down: false,
    items: [
      {
        id: 101,
        filename: 'IMG_0001.HEIC',
        filesize: 1000,
        time: 1795363827,
        type: 'live',
        additional: {
          resolution: { width: 3000, height: 4000 },
          orientation: 1,
          thumbnail: { sm: 'ready', m: 'ready', xl: 'ready', preview: 'broken', cache_key: '101_1', unit_id: 101 },
        },
      },
      {
        id: 102,
        filename: 'IMG_0002.JPG',
        filesize: 1000,
        time: 1795363000,
        type: 'photo',
        additional: {
          resolution: { width: 3000, height: 4000 },
          orientation: 6,
          thumbnail: { sm: 'ready', m: 'ready', xl: 'ready', cache_key: '102_1', unit_id: 102 },
          address: { city: 'Wuppertal', country: 'Deutschland' },
        },
      },
      {
        id: 103,
        filename: 'MOV_0003.MP4',
        filesize: 200000,
        time: 1795364000,
        type: 'video',
        additional: {
          video_meta: { duration: 12500, resolution_x: 1920, resolution_y: 1080 },
          video_convert: [{ quality: 'medium' }],
          thumbnail: { sm: 'ready', m: 'ready', xl: 'ready', cache_key: '103_1', unit_id: 103 },
        },
      },
      // No thumbnail → must be skipped
      { id: 104, filename: 'broken.jpg', filesize: 1, time: 0, type: 'photo', additional: { thumbnail: { xl: 'broken', cache_key: '104_1', unit_id: 104 } } },
    ],
    expireSessions() {
      validSids = new Set();
    },
    async close() {},
  };

  const server = http.createServer(async (req, res) => {
    if (state.down) {
      req.socket.destroy();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'GET' && (url.pathname === `/mo/sharing/${PASSPHRASE}` || url.pathname === `/mo/sharing/${PASSPHRASE2}`)) {
      const sid = `sid${++counter}`;
      validSids.add(sid);
      state.stats.sessions++;
      res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': `sharing_sid=${sid}; path=/` });
      res.end('<html></html>');
      return;
    }
    if (url.pathname.startsWith('/mo/sharing/') && url.pathname !== '/mo/sharing/webapi/entry.cgi') {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('not found');
      return;
    }
    if (url.pathname !== '/mo/sharing/webapi/entry.cgi') {
      res.writeHead(404);
      res.end();
      return;
    }

    let params = url.searchParams;
    if (req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      params = new URLSearchParams(Buffer.concat(chunks).toString());
    }
    const sid = /sharing_sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!sid) return json(res, { success: false, error: { code: 119 } });
    if (!validSids.has(sid)) return json(res, { success: false, error: { code: 122 } });
    const share = params.get('passphrase');
    if (share !== PASSPHRASE && share !== PASSPHRASE2) return json(res, { success: false, error: { code: 101 } });
    const albumItems = share === PASSPHRASE2 ? state.items2 : state.items;
    const albumName = share === PASSPHRASE2 ? 'Ordneralbum' : 'Testalbum';

    const api = params.get('api');
    if (api === 'SYNO.Foto.Browse.Album') {
      return json(res, {
        success: true,
        data: { list: [{ id: share === PASSPHRASE2 ? 2 : 1, name: albumName, item_count: albumItems.length, additional: { sharing_info: { enable_password: false } } }] },
      });
    }
    if (api === 'SYNO.Foto.Browse.Item') {
      state.stats.listCalls++;
      const offset = Number(params.get('offset'));
      const limit = Number(params.get('limit'));
      return json(res, { success: true, data: { list: albumItems.slice(offset, offset + limit) } });
    }
    if (api === 'SYNO.Foto.Thumbnail') {
      const { type, data } = state.thumbnail ?? { type: 'image/jpeg', data: JPEG };
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length });
      res.end(data);
      return;
    }
    if (api === 'SYNO.Foto.Streaming') {
      if (params.get('type') !== 'item') return json(res, { success: false, error: { code: 120 } });
      if (params.get('quality') !== 'medium') {
        res.writeHead(404, { 'Content-Type': 'text/html' });
        res.end('nope');
        return;
      }
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
      if (range) {
        const start = Number(range[1] || 0);
        const end = range[2] ? Math.min(Number(range[2]), VIDEO_BYTES.length - 1) : VIDEO_BYTES.length - 1;
        res.writeHead(206, {
          'Content-Type': 'video/mp4',
          'Content-Length': end - start + 1,
          'Content-Range': `bytes ${start}-${end}/${VIDEO_BYTES.length}`,
        });
        res.end(VIDEO_BYTES.subarray(start, end + 1));
      } else {
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': VIDEO_BYTES.length });
        res.end(VIDEO_BYTES);
      }
      return;
    }
    json(res, { success: false, error: { code: 102 } });
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  state.url = `http://127.0.0.1:${port}`;
  state.shareUrl = `${state.url}/mo/sharing/${PASSPHRASE}`;
  state.shareUrl2 = `${state.url}/mo/sharing/${PASSPHRASE2}`;
  state.items2 = [
    state.items[0], // same photo as in album 1 (id 101)
    {
      id: 201,
      filename: 'ordner.jpg',
      filesize: 1,
      time: 1795365000,
      type: 'photo',
      additional: { thumbnail: { xl: 'ready', m: 'ready', cache_key: '201_1', unit_id: 201 } },
    },
  ];
  state.close = () =>
    new Promise((r) => {
      server.closeAllConnections();
      server.close(() => r());
    });
  return state;
}
