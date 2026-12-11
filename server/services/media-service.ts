import type { MediaItem } from '../../shared/types.js';
import type { SynoItem } from './synology-client.js';

/** Server-internal entry: public media model plus what is needed to fetch from Synology. */
export interface SourceItem {
  media: MediaItem;
  syno: {
    id: number;
    kind: 'photo' | 'live' | 'video';
    cacheKey: string;
    /** Available thumbnail sizes (status "ready"). */
    thumbnails: string[];
    /** Video qualities from video_convert. */
    qualities: string[];
  };
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
  mts: 'video/mp2t',
  m2ts: 'video/mp2t',
};

export function mediaId(sourceId: string, synoId: number): string {
  return `${sourceId}-${synoId}`;
}

/**
 * Converts a Synology entry into the internal model.
 * Returns null for entries we cannot display (no thumbnail, unknown type).
 */
export function normalizeItem(sourceId: string, item: SynoItem): SourceItem | null {
  const kind = item.type === 'video' ? 'video' : item.type === 'live' ? 'live' : item.type === 'photo' ? 'photo' : null;
  if (!kind) return null;

  const add = item.additional ?? {};
  const thumb = add.thumbnail;
  const readySizes = thumb
    ? (['sm', 'm', 'xl', 'preview'] as const).filter((s) => thumb[s] === 'ready')
    : [];

  // Photos are displayed via the Synology thumbnails (JPEG, HEIC already converted).
  // Without a thumbnail a photo cannot be shown.
  if (kind !== 'video' && (!thumb?.cache_key || readySizes.length === 0)) return null;

  const id = mediaId(sourceId, item.id);
  const ext = item.filename.split('.').pop()?.toLowerCase() ?? '';
  const type = kind === 'video' ? 'video' : 'image';

  // additional.resolution is already in display orientation (observed: iPhone portrait
  // video with orientation 8 → resolution 1080x1920). Only the raw values from
  // video_meta have to be swapped for orientation 5–8 (rotated by 90°).
  let width = add.resolution?.width;
  let height = add.resolution?.height;
  if (!width || !height) {
    width = add.video_meta?.resolution_x;
    height = add.video_meta?.resolution_y;
    const orientation = add.video_meta?.orientation;
    if (orientation && orientation >= 5 && width && height) [width, height] = [height, width];
  }

  const media: MediaItem = {
    id,
    sourceId,
    type,
    filename: item.filename,
    mediaUrl: `/api/media/${id}`,
  };
  const mime = MIME_BY_EXT[ext];
  if (mime) media.mimeType = mime;
  if (width) media.width = width;
  if (height) media.height = height;
  if (kind === 'video' && add.video_meta?.duration) {
    // Synology returns the duration in milliseconds
    media.durationSeconds = Math.round(add.video_meta.duration / 100) / 10;
  }
  // Synology stores capture time as local wall-clock time in Unix seconds. Emit it
  // without a time zone ("2026-11-22T16:10:27") so the browser shows it unchanged.
  if (item.time) media.takenAt = new Date(item.time * 1000).toISOString().slice(0, 19);
  const location = formatLocation(add.address);
  if (location) media.location = location;
  if (thumb?.cache_key && readySizes.length) media.thumbnailUrl = `/api/media/${id}/thumbnail`;

  return {
    media,
    syno: {
      id: item.id,
      kind,
      cacheKey: thumb?.cache_key ?? '',
      thumbnails: readySizes,
      qualities: (add.video_convert ?? []).map((c) => c.quality).filter(Boolean),
    },
  };
}

function formatLocation(address: NonNullable<SynoItem['additional']>['address']): string | undefined {
  if (!address) return undefined;
  const place = address.city || address.town || address.village || address.district;
  const parts = [place, address.country].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
}

/** Picks the best available thumbnail size. */
export function pickThumbnailSize(item: SourceItem, wanted: 'sm' | 'm' | 'xl'): 'sm' | 'm' | 'xl' {
  const order: ('sm' | 'm' | 'xl')[] = wanted === 'xl' ? ['xl', 'm', 'sm'] : wanted === 'm' ? ['m', 'xl', 'sm'] : ['sm', 'm', 'xl'];
  return order.find((s) => item.syno.thumbnails.includes(s)) ?? wanted;
}
