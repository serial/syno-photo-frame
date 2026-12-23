// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type App, type Component, createApp, h, shallowReactive } from 'vue';
import { DEFAULT_SETTINGS } from '../server/config/defaults';
import type { AdminSettings, MediaItem, PlayerSettings, PlayerSettingsResponse, Settings, StatusResponse } from '../shared/types';
import { api } from '../src/api';
import { OVERLAY_LAYOUTS } from '../shared/types';
import PlayerOverlay from '../src/components/PlayerOverlay.vue';
import PhotoPlayer from '../src/components/PhotoPlayer.vue';
import Admin from '../src/views/Admin.vue';
import Player from '../src/views/Player.vue';

const image = (id: string): MediaItem => ({
  id,
  sourceId: 'a',
  type: 'image',
  filename: `${id}.jpg`,
  mediaUrl: `/media/${id}`,
});
const video: MediaItem = { ...image('v'), type: 'video', filename: 'v.mp4', durationSeconds: 100 };
const images = ['1', '2', '3'].map(image);

function playerSettings(night: Partial<Settings['night']> = {}): PlayerSettings {
  const s = structuredClone(DEFAULT_SETTINGS);
  return {
    playback: { ...s.playback, order: 'album', imageDurationSeconds: 10, resumePlayback: false },
    transition: { ...s.transition, effect: 'none' },
    display: { fit: 'contain', backgroundColor: '#000000' },
    video: s.video,
    overlay: s.overlay,
    night: { ...s.night, ...night },
    revision: 'r1',
  };
}

let app: App | undefined;

/** Runs pending promises and renders. */
async function flush() {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
}

/** Mounts a component; changes to the returned props are passed on to it. */
function mount<P extends object>(component: Component, initial: P) {
  const props = shallowReactive({ ...initial });
  const el = document.createElement('div');
  document.body.append(el);
  app = createApp({ render: () => h(component, { ...props }) });
  app.mount(el);
  return { el, props };
}

function input(el: Element | null, value: string | boolean) {
  const field = el as HTMLInputElement;
  if (typeof value === 'boolean') field.checked = value;
  else field.value = value;
  field.dispatchEvent(new Event(typeof value === 'boolean' ? 'change' : 'input'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 15, 12, 0));
  // The test DOM loads no media
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (this: HTMLMediaElement) {
    if (this.getAttribute('src')) queueMicrotask(() => this.dispatchEvent(new Event('canplay')));
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('PhotoPlayer', () => {
  function mountPlayer(items: MediaItem[], paused = false) {
    const shown: string[] = [];
    const onChange = (i: MediaItem) => shown.push(i.id);
    return { shown, ...mount(PhotoPlayer, { settings: playerSettings(), items, paused, onChange }) };
  }

  it('zeigt die Fotos nacheinander', async () => {
    const { shown } = mountPlayer(images);
    await flush();
    expect(shown).toEqual(['1']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shown).toEqual(['1', '2']);
  });

  it('hält in der Pause an und macht danach mit dem nächsten Foto weiter', async () => {
    const { shown, props } = mountPlayer(images);
    await flush();
    props.paused = true;
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(shown).toEqual(['1']);
    props.paused = false;
    await flush();
    expect(shown).toEqual(['1', '2']);
  });

  it('beginnt in der Pause nicht, auch wenn neue Fotos kommen', async () => {
    const { shown, props } = mountPlayer([], true);
    await flush();
    props.items = images;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(shown).toEqual([]);
    props.paused = false;
    await flush();
    expect(shown).toEqual(['1']);
  });

  it('beendet ein laufendes Video in der Pause', async () => {
    const { el, shown, props } = mountPlayer([video, image('1')]);
    await flush();
    expect(shown).toEqual(['v']);
    expect(el.querySelector('video[src]')).not.toBeNull();
    props.paused = true;
    await flush();
    expect(el.querySelector('video[src]')).toBeNull();
  });

  it('läuft weiter, wenn die Pause während des Ladens kommt und geht', async () => {
    const pending: (() => void)[] = [];
    HTMLImageElement.prototype.decode = () => new Promise<void>((r) => pending.push(r));
    const { shown, props } = mountPlayer(images);
    await flush();
    props.paused = true;
    await flush();
    props.paused = false;
    await flush();
    expect(shown).toEqual([]);
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    pending.forEach((r) => r());
    await vi.advanceTimersByTimeAsync(10);
    expect(shown).toHaveLength(1);
  });
});

describe('Einblendungen', () => {
  const item: MediaItem = { ...image('1'), takenAt: '2026-05-01T12:00:00Z', location: 'Innsbruck' };
  const base = { ...DEFAULT_SETTINGS.overlay, clock: true, date: true, photoDate: true, photoLocation: true, albumName: true };

  it.each(OVERLAY_LAYOUTS)('zeigt im Layout %s alle gewählten Angaben', (layout) => {
    const { el } = mount(PlayerOverlay, { overlay: { ...base, layout }, item, albums: { a: 'Urlaub' } });
    expect(el.querySelector(`.layout-${layout}`)).not.toBeNull();
    expect(el.querySelector('.time')?.textContent).toBe('12:00');
    expect([...el.querySelectorAll('.line')].map((l) => l.textContent)).toEqual(['1. Mai 2026', 'Innsbruck', 'Urlaub']);
    expect(el.querySelectorAll('svg')).toHaveLength(layout === 'classic' ? 0 : 3);
  });

  it('bleibt leer, wenn nichts eingeschaltet ist', () => {
    const { el } = mount(PlayerOverlay, { overlay: { ...DEFAULT_SETTINGS.overlay, layout: 'bar' }, item, albums: {} });
    expect(el.textContent).toBe('');
    expect(el.querySelector('.filled')).toBeNull();
  });
});

describe('Player mit Nachtruhe', () => {
  const response = (night: Partial<Settings['night']>, extra: Partial<PlayerSettingsResponse> = {}) => () =>
    Promise.resolve({ ...playerSettings(night), version: '1', serverNow: Date.now(), timeZone: null, ...extra });

  async function mountView(night: Partial<Settings['night']>, extra: Partial<PlayerSettingsResponse> = {}) {
    vi.spyOn(api, 'settings').mockImplementation(response(night, extra));
    vi.spyOn(api, 'playlist').mockResolvedValue({ version: '1', generatedAt: '', items: images, albums: {} });
    const { el } = mount(Player, {});
    await flush();
    return el;
  }
  const photo = (el: Element) => el.querySelector('img.media')?.getAttribute('src');

  it('bleibt ohne Nachtruhe immer an', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 23, 0));
    const el = await mountView({ enabled: false });
    expect(el.querySelector('.night')).toBeNull();
    expect(photo(el)).toBe('/media/1');
  });

  it('wird zur eingestellten Zeit dunkel und morgens wieder hell', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 21, 59, 56));
    const el = await mountView({ enabled: true, clock: true });
    expect(el.querySelector('.night')).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(el.querySelector('.night-clock')?.textContent).toBe('22:00');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(photo(el)).toBe('/media/1');
    vi.setSystemTime(new Date(2026, 0, 16, 7, 0));
    await vi.advanceTimersByTimeAsync(6_000);
    expect(el.querySelector('.night')).toBeNull();
    expect(photo(el)).toBe('/media/2');
  });

  it('übernimmt eine geänderte Einstellung ohne Neuladen', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 23, 0));
    const el = await mountView({ enabled: false });
    vi.mocked(api.settings).mockImplementation(response({ enabled: true, clock: true }, { revision: 'r2' }));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(el.querySelector('.night-clock')).not.toBeNull();
  });

  it('richtet sich nach Uhr und Zeitzone des Servers', async () => {
    const serverNow = Date.parse('2026-01-15T21:30:00Z');
    const el = await mountView({ enabled: true, clock: true }, { serverNow, timeZone: 'Europe/Berlin' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(el.querySelector('.night-clock')?.textContent).toBe('22:30');
  });

  it('lädt sich nach einem Update auf dem Server neu', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    await mountView({});
    await vi.advanceTimersByTimeAsync(15_000);
    expect(reload).not.toHaveBeenCalled();
    vi.mocked(api.settings).mockImplementation(response({}, { version: '2' }));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('zeigt ohne Uhr nur Schwarz', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 23, 0));
    const el = await mountView({ enabled: true });
    expect(el.querySelector('.night')).not.toBeNull();
    expect(el.querySelector('.night-clock')).toBeNull();
  });
});

describe('Administration', () => {
  const status: StatusResponse = {
    status: 'ok',
    version: 'test',
    uptimeSeconds: 1,
    startedAt: '',
    sources: [],
    mediaCount: 0,
    cache: { mediaEnabled: false, sizeBytes: 0, files: 0, maxSizeMb: 512 },
    memoryRssMb: 50,
    recentErrors: [],
    adminConfigured: true,
    serverNow: 0,
    timeZone: null,
  };

  it('zeigt ohne Anmeldung nur den Login', async () => {
    vi.spyOn(api, 'session').mockResolvedValue({ authenticated: false, configured: true });
    const { el } = mount(Admin, {});
    await flush();
    expect(el.querySelector('input[type="password"]')).not.toBeNull();
    expect(el.querySelector('#h-night')).toBeNull();
  });

  it('schaltet die Nachtruhe ein und speichert sie', async () => {
    const settings: AdminSettings = {
      ...structuredClone(DEFAULT_SETTINGS),
      sources: DEFAULT_SETTINGS.sources.map((s) => ({ ...s, hasPassword: false })),
    };
    vi.spyOn(api, 'session').mockResolvedValue({ authenticated: true, configured: true });
    vi.spyOn(api, 'adminSettings').mockResolvedValue(settings);
    vi.spyOn(api, 'status').mockResolvedValue(status);
    vi.spyOn(api, 'playlist').mockResolvedValue({ version: '1', generatedAt: '', items: [], albums: {} });
    const save = vi.spyOn(api, 'saveSettings').mockResolvedValue(settings);
    const { el } = mount(Admin, {});
    await flush();

    const section = el.querySelector('section[aria-labelledby="h-night"]')!;
    expect(section.querySelector('input[type="time"]')).toBeNull();
    input(section.querySelector('input[type="checkbox"]'), true);
    await flush();
    input(section.querySelector('input[type="time"]'), '21:30');
    await flush();
    el.querySelector<HTMLButtonElement>('.savebar .btn.primary')!.click();
    await flush();
    expect(save.mock.calls[0][0].night).toEqual({ enabled: true, start: '21:30', end: '07:00', clock: false });
  });
});
