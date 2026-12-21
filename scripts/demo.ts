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

/** Height of a hill ridge at position x. */
function ridge(w: number, x: number, base: number, amp: number, phase: number): number {
  return base + Math.sin((x / w) * Math.PI * 2 + phase) * amp + Math.sin((x / w) * Math.PI * 5 + phase * 2) * amp * 0.35;
}

function hillPath(w: number, h: number, base: number, amp: number, phase: number): string {
  const pts: string[] = [];
  for (let k = 0; k <= 48; k++) {
    const x = (w * k) / 48;
    pts.push(`${x.toFixed(0)},${ridge(w, x, base, amp, phase).toFixed(0)}`);
  }
  return `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
}

function fir(x: number, y: number, size: number, color: string): string {
  const tiers = [0, 0.24, 0.48].map((t, k) => {
    const top = y - size * (1 - t);
    const half = size * (0.15 + k * 0.06);
    return `M${x},${top} L${x + half},${top + size * 0.42} L${x - half},${top + size * 0.42} Z`;
  });
  return `<path d="${tiers.join(' ')} M${x - size * 0.03},${y - size * 0.12} h${size * 0.06} v${size * 0.2} h${-size * 0.06} Z" fill="${color}"/>`;
}

function balloon(x: number, y: number, r: number, colors: [string, string]): string {
  const [c1, c2] = colors;
  const envelope = (rx: number) => `M${x},${y - r} C${x + rx * 1.35},${y - r} ${x + rx * 1.2},${y + r * 0.5} ${x + rx * 0.22},${y + r * 1.25} H${x - rx * 0.22} C${x - rx * 1.2},${y + r * 0.5} ${x - rx * 1.35},${y - r} ${x},${y - r} Z`;
  return `<path d="${envelope(r)}" fill="${c1}"/><path d="${envelope(r * 0.62)}" fill="${c2}"/><path d="${envelope(r * 0.24)}" fill="${c1}"/>
<path d="M${x - r * 0.2},${y + r * 1.25} L${x - r * 0.13},${y + r * 1.6} M${x + r * 0.2},${y + r * 1.25} L${x + r * 0.13},${y + r * 1.6}" stroke="#4a3426" stroke-width="${r * 0.025}"/>
<rect x="${x - r * 0.17}" y="${y + r * 1.58}" width="${r * 0.34}" height="${r * 0.25}" rx="${r * 0.04}" fill="#6b4a32"/>`;
}

function lighthouse(x: number, top: number, bottom: number, width: number): string {
  const span = bottom - top;
  const half = (t: number) => width * (0.32 + 0.18 * t);
  const bands = Array.from({ length: 5 }, (_, k) => {
    const [t1, t2] = [k / 5, (k + 1) / 5];
    return `<path d="M${x - half(t1)},${top + span * t1} H${x + half(t1)} L${x + half(t2)},${top + span * t2} H${x - half(t2)} Z" fill="${k % 2 ? '#f7f3ea' : '#c8423b'}"/>`;
  });
  return `<path d="M${x},${top - width * 0.62} L-${width},${top - width * 1.5} V${top + width * 0.5} Z" fill="#fff3b8" opacity="0.35"/>
${bands.join('')}
<rect x="${x - width * 0.42}" y="${top - width * 0.12}" width="${width * 0.84}" height="${width * 0.12}" fill="#2b2f3a"/>
<rect x="${x - width * 0.25}" y="${top - width * 0.62}" width="${width * 0.5}" height="${width * 0.5}" fill="#ffe9a0"/>
<path d="M${x - width * 0.34},${top - width * 0.62} L${x},${top - width} L${x + width * 0.34},${top - width * 0.62} Z" fill="#c8423b"/>`;
}

// ---- Albums ----
// The formats alternate on purpose: 16:9 fills a TV or tablet, portrait, square and
// panorama show the blurred border. The first picture is portrait, because the preview
// in the administration restarts with it when "Darstellung" is changed.
const FORMATS = {
  'Hochformat 3x4': [1200, 1600],
  'Hochformat 9x16': [1080, 1920],
  'Querformat 16x9': [1920, 1080],
  'Querformat 3x2': [1800, 1200],
  'Quadrat 1x1': [1400, 1400],
  'Panorama 21x9': [2240, 960],
} as const;
type Motif = 'balloons' | 'lighthouse' | 'firs' | 'hills';
interface DemoPicture {
  format: keyof typeof FORMATS;
  motif: Motif;
  palette: number;
  city: string;
}
const pic = (format: keyof typeof FORMATS, motif: Motif, palette: number, city: string): DemoPicture => ({ format, motif, palette, city });

const PICTURES: Record<keyof typeof SHARES, DemoPicture[]> = {
  DemoAlbum1: [
    pic('Hochformat 3x4', 'balloons', 1, 'Innsbruck'),
    pic('Querformat 16x9', 'firs', 0, 'Bergen'),
    pic('Hochformat 9x16', 'lighthouse', 2, 'Rügen'),
    pic('Querformat 16x9', 'balloons', 3, 'Lyon'),
    pic('Quadrat 1x1', 'firs', 5, 'Bozen'),
    pic('Querformat 3x2', 'hills', 4, 'Lissabon'),
    pic('Hochformat 3x4', 'firs', 6, 'Bergen'),
    pic('Panorama 21x9', 'firs', 7, 'Edinburgh'),
  ],
  DemoAlbum2: [
    pic('Hochformat 3x4', 'lighthouse', 0, 'Kopenhagen'),
    pic('Querformat 16x9', 'lighthouse', 1, 'Rügen'),
    pic('Hochformat 9x16', 'balloons', 7, 'Lyon'),
    pic('Querformat 16x9', 'hills', 2, 'Lissabon'),
    pic('Hochformat 3x4', 'firs', 3, 'Innsbruck'),
  ],
};
const FIRST_ID: Record<keyof typeof SHARES, number> = { DemoAlbum1: 11, DemoAlbum2: 111 };

function picture(def: DemoPicture, i: number): string {
  const p = PALETTES[def.palette];
  const [w, h] = FORMATS[def.format];
  const unit = Math.min(w, h);
  const layers = p.hills.map((color, k) => ({ color, base: h * (0.62 + k * 0.12), amp: unit * (0.065 - k * 0.014), phase: i + k * 1.7 }));
  const hills = layers.map((l) => `<path d="${hillPath(w, h, l.base, l.amp, l.phase)}" fill="${l.color}"/>`);

  let behind = '';
  let front = '';
  if (def.motif === 'balloons') {
    behind = balloon(w * 0.4, h * 0.24, unit * 0.18, ['#e4572e', '#ffd166']) + balloon(w * 0.76, h * 0.45, unit * 0.075, ['#2e86ab', '#f7f3ea']);
  } else if (def.motif === 'lighthouse') {
    const x = w * 0.62;
    const l = layers[1];
    behind = lighthouse(x, h * 0.24, ridge(w, x, l.base, l.amp, l.phase) + unit * 0.05, unit * 0.17);
  } else if (def.motif === 'firs') {
    const l = layers[2];
    const count = Math.round((w / unit) * 7);
    front = Array.from({ length: count }, (_, k) => {
      const x = (w * (k + 0.5)) / count + Math.sin(k * 7 + i) * unit * 0.03;
      const size = unit * (0.24 + 0.16 * Math.abs(Math.sin(k * 2.3 + i)));
      return fir(Math.round(x), Math.round(ridge(w, x, l.base, l.amp, l.phase) + unit * 0.03), Math.round(size), l.color);
    }).join('');
  }
  const [sx, sy, sr] = [w * (def.motif === 'hills' ? 0.5 : 0.8), h * 0.2, unit * 0.075];
  const cloud = (x: number, y: number, s: number) =>
    `<g fill="#fff" opacity="0.4"><ellipse cx="${x}" cy="${y}" rx="${s}" ry="${s * 0.22}"/><ellipse cx="${x - s * 0.25}" cy="${y - s * 0.17}" rx="${s * 0.42}" ry="${s * 0.25}"/><ellipse cx="${x + s * 0.25}" cy="${y - s * 0.1}" rx="${s * 0.36}" ry="${s * 0.2}"/></g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.sky[0]}"/><stop offset="0.75" stop-color="${p.sky[1]}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#s)"/>
<circle cx="${sx}" cy="${sy}" r="${sr * 2}" fill="${p.sun}" opacity="0.2"/><circle cx="${sx}" cy="${sy}" r="${sr}" fill="${p.sun}" opacity="0.95"/>
${cloud(w * 0.18, h * 0.42, unit * 0.13)}${cloud(w * 0.88, h * 0.34, unit * 0.1)}
${hills[0]}${behind}${hills[1]}${hills[2]}${front}</svg>`;
}

function items(share: keyof typeof SHARES) {
  return PICTURES[share].map((def, k) => {
    const id = FIRST_ID[share] + k;
    const [width, height] = FORMATS[def.format];
    return {
      id,
      filename: `${def.format} ${def.city}.jpg`,
      filesize: 1000,
      time: 1767225600 + id * 86400 * 9,
      type: 'photo',
      additional: {
        resolution: { width, height },
        thumbnail: { sm: 'ready', m: 'ready', xl: 'ready', cache_key: `${id}_1`, unit_id: id },
        address: { city: def.city, country: '' },
      },
    };
  });
}
const ALBUM_ITEMS = { DemoAlbum1: items('DemoAlbum1'), DemoAlbum2: items('DemoAlbum2') };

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
  const album = pass as keyof typeof SHARES;
  const list = ALBUM_ITEMS[album];
  switch (params.get('api')) {
    case 'SYNO.Foto.Browse.Album':
      return json(res, {
        success: true,
        data: { list: [{ id: 1, name: SHARES[album], item_count: list.length, additional: { sharing_info: { enable_password: false } } }] },
      });
    case 'SYNO.Foto.Browse.Item': {
      const offset = Number(params.get('offset'));
      return json(res, { success: true, data: { list: list.slice(offset, offset + Number(params.get('limit'))) } });
    }
    case 'SYNO.Foto.Thumbnail': {
      const id = Number(params.get('id'));
      const def = PICTURES[album][id - FIRST_ID[album]];
      if (!def) {
        res.writeHead(404);
        res.end();
        return;
      }
      const svg = picture(def, id);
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
// Album order keeps the alternation of portrait and landscape
settings.playback.order = 'album';
settings.display.fit = 'blur';
settings.transition.kenBurnsEnabled = true;
settings.overlay = { ...settings.overlay, clock: true, date: true, photoLocation: true };
const saved = await fetch(`${base}/api/admin/settings`, { method: 'PUT', headers, body: JSON.stringify(settings) });
if (!saved.ok) console.error('Demo-Einstellungen konnten nicht gespeichert werden:', await saved.text());
await fetch(`${base}/api/admin/sources/refresh`, { method: 'POST', headers, body: '{}' });

console.log(`\nDemo läuft: ${base}/player  ·  ${base}/admin  (Passwort: ${PASSWORD})\nBeenden mit Strg+C.\n`);
