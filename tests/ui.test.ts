// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../server/config/defaults';
import type { AdminSettings, MediaItem, PlayerSettings, Settings, StatusResponse } from '../shared/types';
import { api } from '../src/api';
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

let wrapper: VueWrapper<any> | undefined;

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
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const shown = (w: VueWrapper<any>) => (w.emitted('change') ?? []).map(([i]) => (i as MediaItem).id);

describe('PhotoPlayer', () => {
  function mountPlayer(items: MediaItem[], paused = false) {
    wrapper = mount(PhotoPlayer, { props: { settings: playerSettings(), items, paused } });
    return wrapper;
  }

  it('zeigt die Fotos nacheinander', async () => {
    const w = mountPlayer(images);
    await flushPromises();
    expect(shown(w)).toEqual(['1']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shown(w)).toEqual(['1', '2']);
  });

  it('hält in der Pause an und macht danach mit dem nächsten Foto weiter', async () => {
    const w = mountPlayer(images);
    await flushPromises();
    await w.setProps({ paused: true });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(shown(w)).toEqual(['1']);
    await w.setProps({ paused: false });
    await flushPromises();
    expect(shown(w)).toEqual(['1', '2']);
  });

  it('beginnt in der Pause nicht, auch wenn neue Fotos kommen', async () => {
    const w = mountPlayer([], true);
    await w.setProps({ items: images });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(shown(w)).toEqual([]);
    await w.setProps({ paused: false });
    await flushPromises();
    expect(shown(w)).toEqual(['1']);
  });

  it('beendet ein laufendes Video in der Pause', async () => {
    const w = mountPlayer([video, image('1')]);
    await flushPromises();
    expect(shown(w)).toEqual(['v']);
    expect(w.findAll('video').some((v) => v.attributes('src'))).toBe(true);
    await w.setProps({ paused: true });
    expect(w.findAll('video').some((v) => v.attributes('src'))).toBe(false);
  });

  it('läuft weiter, wenn die Pause während des Ladens kommt und geht', async () => {
    const pending: (() => void)[] = [];
    HTMLImageElement.prototype.decode = () => new Promise<void>((r) => pending.push(r));
    const w = mountPlayer(images);
    await flushPromises();
    await w.setProps({ paused: true });
    await w.setProps({ paused: false });
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    pending.forEach((r) => r());
    await vi.advanceTimersByTimeAsync(10);
    expect(shown(w)).toHaveLength(1);
  });
});

describe('Player mit Nachtruhe', () => {
  async function mountView(night: Partial<Settings['night']>) {
    vi.spyOn(api, 'settings').mockResolvedValue(playerSettings(night));
    vi.spyOn(api, 'playlist').mockResolvedValue({ version: '1', generatedAt: '', items: images, albums: {} });
    wrapper = mount(Player);
    await flushPromises();
    return wrapper;
  }

  it('bleibt ohne Nachtruhe immer an', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 23, 0));
    const w = await mountView({ enabled: false });
    expect(w.find('.night').exists()).toBe(false);
  });

  it('wird zur eingestellten Zeit dunkel und morgens wieder hell', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 21, 59, 50));
    const w = await mountView({ enabled: true, clock: true });
    expect(w.find('.night').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(w.find('.night-clock').text()).toBe('22:00');
    expect(w.findComponent(PhotoPlayer).props('paused')).toBe(true);
    vi.setSystemTime(new Date(2026, 0, 16, 7, 0));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(w.findComponent(PhotoPlayer).props('paused')).toBe(false);
  });

  it('zeigt ohne Uhr nur Schwarz', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 23, 0));
    const w = await mountView({ enabled: true });
    expect(w.find('.night').exists()).toBe(true);
    expect(w.find('.night-clock').exists()).toBe(false);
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
  };

  it('zeigt ohne Anmeldung nur den Login', async () => {
    vi.spyOn(api, 'session').mockResolvedValue({ authenticated: false, configured: true });
    wrapper = mount(Admin);
    await flushPromises();
    expect(wrapper.find('input[type="password"]').exists()).toBe(true);
    expect(wrapper.find('#h-night').exists()).toBe(false);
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
    wrapper = mount(Admin);
    await flushPromises();

    const section = wrapper.find('section[aria-labelledby="h-night"]');
    expect(section.find('input[type="time"]').exists()).toBe(false);
    await section.find('input[type="checkbox"]').setValue(true);
    await section.find('input[type="time"]').setValue('21:30');
    await wrapper.find('.savebar .btn.primary').trigger('click');
    expect(save.mock.calls[0][0].night).toEqual({ enabled: true, start: '21:30', end: '07:00', clock: false });
  });
});
