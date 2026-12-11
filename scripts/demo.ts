/**
 * Demo mode without a NAS and without real photos, e.g. for screenshots.
 *
 *   npm run demo        → http://localhost:3090/player and /admin (password: demo)
 *
 * Starts a small replica of a Synology Photos share that delivers generated
 * landscape graphics (SVG) instead of photos, and runs the photo frame against it
 * with its own data directory. Real settings in data/ stay untouched.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

const PORT = Number(process.env.DEMO_PORT ?? 3090);
const PASSWORD = 'demo';
const SHARES = { DemoAlbum1: 'Landschaften', DemoAlbum2: 'Urlaub' } as const;

// ---- Generated pictures ----
const PALETTES = [
  { sky: ['#f6d365', '#fda085'], sun: '#fff4d6', hills: ['#c0605a', '#8c3f4a', '#5a2a3c'] },
  { sky: ['#a1c4fd', '#c2e9fb'], sun: '#ffffff', hills: ['#7fb5a5', '#4f8a7b', '#2f5d55'] },
  { sky: ['#30cfd0', '#330867'], sun: '#ffe9a8', hills: ['#3b3f7a', '#272a5c', '#16183a'] },
  { sky: ['#fbc2eb', '#a6c1ee'], sun: '#fff8f0', hills: ['#9d8ac7', '#6f5f9e', '#4a3f73'] },
  { sky: ['#ffecd2', '#fcb69f'], sun: '#fffaf0', hills: ['#d39a6a', '#a8714a', '#6e4a33'] },
  { sky: ['#84fab0', '#8fd3f4'], sun: '#ffffff', hills: ['#5aa36f', '#3d7a52', '#255238'] },
  { sky: ['#0f2027', '#2c5364'], sun: '#f5f1d0', hills: ['#22414d', '#16303a', '#0b1c23'] },
  { sky: ['#ff9a9e', '#fecfef'], sun: '#fff5f7', hills: ['#c97b8e', '#9b566c', '#6a3549'] },
];

function hillPath(w: number, h: number, base: number, amp: number, phase: number): string {
  const pts: string[] = [];
  for (let k = 0; k <= 24; k++) {
    const x = (w * k) / 24;
    const y = base + Math.sin(x / w * Math.PI * 2 + phase) * amp + Math.sin(x / w * Math.PI * 5 + phase * 2) * amp * 0.35;
    pts.push(`${x.toFixed(0)},${y.toFixed(0)}`);
  }
  return `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
}

function picture(i: number, portrait: boolean): string {
  const p = PALETTES[i % PALETTES.length];
  const [w, h] = portrait ? [1200, 1600] : [1600, 1067];
  const hills = p.hills
    .map((c, k) => `<path d="${hillPath(w, h, h * (0.58 + k * 0.12), h * (0.06 - k * 0.012), i + k * 1.7)}" fill="${c}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.sky[0]}"/><stop offset="1" stop-color="${p.sky[1]}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#s)"/>
<circle cx="${w * (0.25 + (i % 3) * 0.25)}" cy="${h * 0.38}" r="${Math.min(w, h) * 0.09}" fill="${p.sun}" opacity="0.9"/>
${hills}</svg>`;
}

const CITIES = ['Bergen', 'Lissabon', 'Innsbruck', 'Kopenhagen', 'Lyon', 'Rügen', 'Edinburgh', 'Bozen'];
function items(offset: number, count: number) {
  return Array.from({ length: count }, (_, k) => {
    const id = offset + k;
    const portrait = k % 3 === 2;
    return {
      id,
      filename: `Bild_${id}.jpg`,
      filesize: 1000,
      time: 1767225600 + id * 86400 * 9,
      type: 'photo',
      additional: {
        resolution: portrait ? { width: 1200, height: 1600 } : { width: 1600, height: 1067 },
        thumbnail: { sm: 'ready', m: 'ready', xl: 'ready', cache_key: `${id}_1`, unit_id: id },
        address: { city: CITIES[id % CITIES.length], country: '' },
      },
    };
  });
}
const ALBUM_ITEMS: Record<string, ReturnType<typeof items>> = { DemoAlbum1: items(11, 8), DemoAlbum2: items(111, 5) };

// ---- Synology replica ----
const json = (res: http.ServerResponse, body: unknown) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const fake = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const share = url.pathname.match(/^\/mo\/sharing\/(\w+)$/)?.[1];
  if (req.method === 'GET' && share && share in SHARES) {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'sharing_sid=demo; path=/' });
    res.end('<html></html>');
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
  const pass = params.get('passphrase') ?? '';
  if (!(pass in SHARES)) return json(res, { success: false, error: { code: 101 } });
  const list = ALBUM_ITEMS[pass];
  switch (params.get('api')) {
    case 'SYNO.Foto.Browse.Album':
      return json(res, {
        success: true,
        data: { list: [{ id: 1, name: SHARES[pass as keyof typeof SHARES], item_count: list.length, additional: { sharing_info: { enable_password: false } } }] },
      });
    case 'SYNO.Foto.Browse.Item': {
      const offset = Number(params.get('offset'));
      return json(res, { success: true, data: { list: list.slice(offset, offset + Number(params.get('limit'))) } });
    }
    case 'SYNO.Foto.Thumbnail': {
      const id = Number(params.get('id'));
      const item = list.find((x) => x.id === id);
      const svg = picture(id, item?.additional.resolution.height === 1600);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(svg);
      return;
    }
    default:
      return json(res, { success: false, error: { code: 102 } });
  }
});

await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
const fakePort = (fake.address() as AddressInfo).port;

// ---- Photo frame with its own data directory ----
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'photoframe-demo-'));
const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    ADMIN_PASSWORD: PASSWORD,
    SYNOLOGY_SHARE_URL: '',
    SYNOLOGY_LOCAL_ADDRESS: '',
    LOG_LEVEL: 'warn',
  },
});
const stop = () => {
  child.kill();
  fake.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', stop);

// Wait for the server, then pre-fill the settings via the admin API
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 50; i++) {
  if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 200));
}
const login = await fetch(`${base}/api/admin/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: PASSWORD }),
});
const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
const headers = { 'Content-Type': 'application/json', Cookie: cookie };
const settings = await fetch(`${base}/api/admin/settings`, { headers }).then((r) => r.json());
settings.synology.localAddress = `127.0.0.1:${fakePort}`;
settings.sources = Object.entries(SHARES).map(([pass, name], i) => ({
  id: i === 0 ? 'default' : `album-${pass.toLowerCase()}`,
  type: 'synology-share',
  name,
  shareUrl: `http://127.0.0.1:${fakePort}/mo/sharing/${pass}`,
  enabled: true,
}));
settings.playback.imageDurationSeconds = 8;
settings.transition.kenBurnsEnabled = true;
settings.overlay = { ...settings.overlay, clock: true, date: true, photoLocation: true };
const saved = await fetch(`${base}/api/admin/settings`, { method: 'PUT', headers, body: JSON.stringify(settings) });
if (!saved.ok) console.error('Demo-Einstellungen konnten nicht gespeichert werden:', await saved.text());
await fetch(`${base}/api/admin/sources/refresh`, { method: 'POST', headers, body: '{}' });

console.log(`\nDemo läuft: ${base}/player  ·  ${base}/admin  (Passwort: ${PASSWORD})\nBeenden mit Strg+C.\n`);
