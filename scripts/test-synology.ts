/**
 * Phase 1 – API-Machbarkeitsprüfung.
 *
 * Aufruf:
 *   npm run test:synology -- <freigabelink> [passwort]
 * oder SYNOLOGY_SHARE_URL / SYNOLOGY_SHARE_PASSWORD in .env setzen.
 *
 * Prüft: Session, Albuminfo, vollständige Medienliste, Fotos/Videos,
 * Vorschaubilder (sm/m/xl), Videostream inkl. Range-Request, Session-Erneuerung.
 */
import fs from 'node:fs';
import { SynologyShareClient, SynologyError } from '../server/services/synology-client.js';
import { normalizeItem } from '../server/services/media-service.js';
import { toLocalShareUrl } from '../server/services/network.js';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

const inputUrl = process.argv[2] || process.env.SYNOLOGY_SHARE_URL;
const password = process.argv[3] || process.env.SYNOLOGY_SHARE_PASSWORD || undefined;

if (!inputUrl) {
  console.error('Aufruf: npm run test:synology -- <freigabelink> [passwort]');
  process.exit(2);
}

// Like the app: replace host names with the NAS's local IP (SYNOLOGY_LOCAL_ADDRESS)
let shareUrl: string;
try {
  const local = toLocalShareUrl(inputUrl, process.env.SYNOLOGY_LOCAL_ADDRESS ?? '');
  shareUrl = local.url;
  if (local.rewritten) console.log(`Hostname durch NAS-Adresse ${process.env.SYNOLOGY_LOCAL_ADDRESS} ersetzt`);
} catch (err) {
  console.error((err as Error).message);
  process.exit(2);
}

let failures = 0;
const ok = (msg: string) => console.log(`  ✔ ${msg}`);
const fail = (msg: string) => {
  failures++;
  console.log(`  ✘ ${msg}`);
};
const info = (msg: string) => console.log(`    ${msg}`);

async function step<T>(title: string, fn: () => Promise<T>): Promise<T | undefined> {
  console.log(`\n▶ ${title}`);
  const t0 = performance.now();
  try {
    const result = await fn();
    info(`(${Math.round(performance.now() - t0)} ms)`);
    return result;
  } catch (err) {
    const e = err as Error;
    fail(e instanceof SynologyError ? `${e.message} [${e.kind}${e.code ? `, Code ${e.code}` : ''}]` : e.message);
    return undefined;
  }
}

async function readSize(res: Response): Promise<number> {
  const buf = await res.arrayBuffer();
  return buf.byteLength;
}

function jpegSize(buf: Uint8Array): { width: number; height: number } | null {
  // Search for the SOF0/SOF2 marker
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = (buf[i + 2] << 8) | buf[i + 3];
    if (marker === 0xc0 || marker === 0xc2) {
      return { height: (buf[i + 5] << 8) | buf[i + 6], width: (buf[i + 7] << 8) | buf[i + 8] };
    }
    i += 2 + len;
  }
  return null;
}

const client = new SynologyShareClient({ shareUrl, password });
console.log(`Synology-Freigabe: ${client.location.origin}${client.location.sharingBase}/***`);

await step('Session aufbauen (sharing_sid)', async () => {
  await client.connect();
  ok('Session-Cookie erhalten');
});

const album = await step('Albuminformationen', async () => {
  const a = await client.getAlbum();
  ok(`Album "${a.name}" (id ${a.id}), ${a.itemCount} Einträge, Passwortschutz: ${a.passwordProtected ? 'ja' : 'nein'}`);
  return a;
});

const items = await step('Vollständige Medienliste (paginiert)', async () => {
  const list = await client.listItems();
  ok(`${list.length} Einträge geladen`);
  if (album && list.length !== album.itemCount) fail(`Anzahl weicht von item_count (${album.itemCount}) ab`);
  const byType = list.reduce<Record<string, number>>((acc, it) => {
    acc[it.type] = (acc[it.type] ?? 0) + 1;
    return acc;
  }, {});
  info(`Typen: ${JSON.stringify(byType)}`);
  const ext = list.reduce<Record<string, number>>((acc, it) => {
    const e = it.filename.split('.').pop()?.toLowerCase() ?? '?';
    acc[e] = (acc[e] ?? 0) + 1;
    return acc;
  }, {});
  info(`Dateiendungen: ${JSON.stringify(ext)}`);
  return list;
});

if (items?.length) {
  const normalized = items.map((it) => normalizeItem('default', it)).filter((x) => x !== null);
  const photos = normalized.filter((n) => n.media.type === 'image');
  const videos = normalized.filter((n) => n.media.type === 'video');
  console.log(`\n▶ Normalisierung`);
  ok(`${photos.length} Fotos, ${videos.length} Videos, ${items.length - normalized.length} übersprungen`);
  info(`Beispiel: ${JSON.stringify(normalized[0]?.media)}`);

  const first = normalized.find((n) => n.syno.cacheKey);
  if (first) {
    for (const size of ['sm', 'm', 'xl'] as const) {
      await step(`Vorschaubild ${size} (${first.media.filename})`, async () => {
        const res = await client.fetchThumbnail({ id: first.syno.id, cacheKey: first.syno.cacheKey }, size);
        const buf = new Uint8Array(await res.arrayBuffer());
        const dim = jpegSize(buf);
        ok(`${res.headers.get('content-type')}, ${(buf.byteLength / 1024).toFixed(0)} KB${dim ? `, ${dim.width}x${dim.height}` : ''}`);
      });
    }
  }

  await step('Alle xl-Vorschaubilder abrufen (4 parallel)', async () => {
    const results = await Promise.allSettled(
      normalized.filter((n) => n.syno.cacheKey).map(async (n) => {
        const res = await client.fetchThumbnail({ id: n.syno.id, cacheKey: n.syno.cacheKey }, 'xl');
        return readSize(res);
      }),
    );
    const good = results.filter((r) => r.status === 'fulfilled').length;
    if (good === results.length) ok(`${good}/${results.length} erfolgreich`);
    else fail(`${good}/${results.length} erfolgreich`);
  });

  // Video: real videos first, otherwise the video part of a live photo
  const videoCandidate =
    videos[0] ?? normalized.find((n) => n.syno.kind === 'live');
  if (videoCandidate) {
    const label = videoCandidate.media.type === 'video' ? 'Video' : 'Live-Photo-Video';
    await step(`${label}: Stream mit Range-Request (${videoCandidate.media.filename})`, async () => {
      const res = await client.fetchStream(
        { id: videoCandidate.syno.id, qualities: videoCandidate.syno.qualities },
        'bytes=0-1023',
      );
      const size = await readSize(res);
      if (res.status === 206) ok(`HTTP 206, ${res.headers.get('content-type')}, ${res.headers.get('content-range')}, ${size} Bytes`);
      else fail(`HTTP ${res.status} statt 206 (Range wird nicht unterstützt)`);
      info(`Accept-Ranges: ${res.headers.get('accept-ranges') ?? '-'}`);
    });
    await step(`${label}: Range-Request mitten in der Datei`, async () => {
      const res = await client.fetchStream(
        { id: videoCandidate.syno.id, qualities: videoCandidate.syno.qualities },
        'bytes=100000-100999',
      );
      const size = await readSize(res);
      if (res.status === 206 && size === 1000) ok(`${res.headers.get('content-range')}`);
      else fail(`HTTP ${res.status}, ${size} Bytes`);
    });
  } else {
    console.log('\n▶ Video\n    Kein Video und kein Live Photo im Album – Videozugriff nicht getestet.');
  }

  await step('Session-Erneuerung (ungültige Session simulieren)', async () => {
    (client as any).sid = 'invalid-session-id';
    const a = await client.getAlbum();
    ok(`Neue Session automatisch geholt, Album "${a.name}" erneut gelesen`);
    if (first) {
      (client as any).sid = 'invalid-session-id';
      const res = await client.fetchThumbnail({ id: first.syno.id, cacheKey: first.syno.cacheKey }, 'sm');
      await readSize(res);
      ok('Auch Vorschaubild-Abruf erneuert die Session');
    }
  });
}

console.log(`\n${failures === 0 ? '✔ Alle Prüfungen bestanden' : `✘ ${failures} Prüfung(en) fehlgeschlagen`}`);
process.exit(failures === 0 ? 0 : 1);

