<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import type { ConcreteEffect, MediaItem, PlayerSettings } from '../../shared/types';
import { PlaybackQueue } from '../../shared/queue';
import { pickEffect, runTransition } from '../composables/usePlayback';
import { useQueueStorage } from '../composables/usePlaylist';
import MediaLayer from './MediaLayer.vue';
import PlayerOverlay from './PlayerOverlay.vue';
import SlideCountdown from './SlideCountdown.vue';
import DebugPanel, { type PlayerDebugInfo } from './DebugPanel.vue';

const props = defineProps<{
  settings: PlayerSettings;
  items: MediaItem[];
  albums?: Record<string, string>;
  /** localStorage key for resuming; without it nothing is saved. */
  storageKey?: string;
  /** Preview: short display time, videos as still images. */
  preview?: boolean;
  imageDurationSeconds?: number;
  /** Night mode: stop playback and keep the position. */
  paused?: boolean;
}>();

const emit = defineEmits<{ change: [item: MediaItem | null] }>();

const RETRY_EMPTY_MS = 15_000;
const RETRY_ALL_FAILED_MS = 30_000;

const layerA = ref<InstanceType<typeof MediaLayer>>();
const layerB = ref<InstanceType<typeof MediaLayer>>();
const front = ref<0 | 1>(0);
const current = shallowRef<MediaItem | null>(null);
const empty = ref(false);

const storage = useQueueStorage(props.storageKey);
/** Current photo's display time, for the countdown (null for videos). */
const slide = shallowRef<{ startedAt: number; durationMs: number } | null>(null);
const debug = reactive<PlayerDebugInfo>({
  resume: '–',
  storage: !props.storageKey ? 'disabled' : storage.available ? 'available' : 'unavailable',
  lastSavedAt: null,
  position: 0,
  queueSize: 0,
  order: '',
  shown: 0,
  revision: '',
});
let queue: PlaybackQueue | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
let alive = true;
let lastEffect: ConcreteEffect | undefined;
let generation = 0;

const playable = computed(() =>
  props.items.filter((i) => i.type === 'image' || (props.settings.video.enabled && i.type === 'video')),
);

function queueOptions() {
  const p = props.settings.playback;
  return { order: p.order, repeat: p.repeat, avoidDuplicates: p.avoidDuplicates };
}

function layer(idx: 0 | 1) {
  return idx === 0 ? layerA.value : layerB.value;
}

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

function schedule(ms: number) {
  clearTimer();
  timer = setTimeout(() => void advance(), ms);
}

/** Show the current photo for ms, then advance (drives the countdown). */
function startSlide(ms: number) {
  slide.value = { startedAt: Date.now(), durationMs: ms };
  schedule(ms);
}

function imageDurationMs(): number {
  return (props.imageDurationSeconds ?? props.settings.playback.imageDurationSeconds) * 1000;
}

/** Show a video as a still image? (preview, or unplayable with skipUnsupported off) */
function asPoster(item: MediaItem, failedAsVideo: boolean): boolean {
  if (item.type !== 'video') return false;
  if (props.preview) return true;
  return failedAsVideo && !props.settings.video.skipUnsupported && Boolean(item.thumbnailUrl);
}

async function advance(): Promise<void> {
  if (busy || !alive || props.paused) return;
  busy = true;
  clearTimer();
  const gen = ++generation;
  try {
    if (!queue) return;
    let failures = 0;
    const maxFailures = Math.max(1, Math.min(queue.size, 10));
    while (alive && gen === generation) {
      const next = queue.next();
      if (!next) {
        // End of list (no repeat) or empty: check again later
        empty.value = !current.value;
        schedule(RETRY_EMPTY_MS);
        return;
      }
      const backIdx: 0 | 1 = front.value === 0 ? 1 : 0;
      const back = layer(backIdx);
      if (!back) return;

      let poster = asPoster(next, false);
      let ok = await back.load(next, { asPoster: poster });
      if (!ok && next.type === 'video' && asPoster(next, true)) {
        poster = true;
        ok = await back.load(next, { asPoster: true });
      }
      if (ok && !poster && next.type === 'video') {
        ok = await back.start();
        if (!ok && asPoster(next, true)) {
          poster = true;
          ok = await back.load(next, { asPoster: true });
        }
      }
      if (!alive || gen !== generation) {
        back.stop();
        return;
      }
      if (!ok) {
        failures++;
        if (failures >= maxFailures) {
          schedule(RETRY_ALL_FAILED_MS);
          return;
        }
        continue; // skip faulty medium
      }

      const frontLayer = current.value ? layer(front.value) : undefined;
      if (next.type === 'image' || poster) back.start();
      const effect = pickEffect(props.settings.transition, lastEffect);
      lastEffect = effect;
      await runTransition(effect, back.root!, frontLayer?.root ?? null, props.settings.transition.durationMs);
      frontLayer?.stop();
      front.value = backIdx;
      current.value = next;
      empty.value = false;
      emit('change', next);
      if (props.settings.playback.resumePlayback) {
        storage.save(queue.snapshot());
        if (storage.available) debug.lastSavedAt = Date.now();
      }
      debug.shown++;
      updateDebugPosition();

      if (props.paused) {
        // Paused during the transition
        slide.value = null;
        if (next.type === 'video') back.stop();
        return;
      }

      if (next.type === 'video' && !poster) {
        const max = props.settings.video.maxDurationSeconds;
        // ended/failed from the layer advance; this is the safety net
        const cap = max ? max * 1000 : (next.durationSeconds ? next.durationSeconds * 1000 + 15_000 : 30 * 60_000);
        slide.value = null;
        schedule(cap);
      } else {
        startSlide(imageDurationMs());
      }
      return;
    }
  } catch (err) {
    console.error('[PhotoPlayer]', err);
    schedule(5000);
  } finally {
    busy = false;
    // Paused and resumed while loading: continue
    if (alive && !props.paused && gen !== generation) schedule(0);
  }
}

function onLayerEnded(idx: 0 | 1) {
  if (idx === front.value && current.value?.type === 'video') void advance();
}

function onLayerFailed(idx: 0 | 1) {
  // Only relevant for the visible layer (stalled video)
  if (idx === front.value) void advance();
}

function updateDebugPosition() {
  if (!queue) return;
  debug.position = queue.currentIndex + 1;
  debug.queueSize = queue.size;
}

const ORDER_LABELS: Record<string, string> = {
  shuffle: 'Zufällig',
  album: 'Wie im Album',
  newest: 'Neueste zuerst',
  oldest: 'Älteste zuerst',
};

function init() {
  const resume = props.settings.playback.resumePlayback;
  const snapshot = resume ? storage.load() : null;
  queue = new PlaybackQueue(playable.value, queueOptions(), Math.random, snapshot);
  empty.value = queue.size === 0;

  if (!props.storageKey) debug.resume = 'Vorschau, ohne Fortsetzen';
  else if (!resume) debug.resume = 'Neu gestartet, Fortsetzen ist aus';
  else if (!storage.available) debug.resume = 'Neu gestartet, Browser speichert nichts';
  else if (!snapshot) debug.resume = 'Neu gestartet, kein gespeicherter Stand';
  else if (snapshot.order !== props.settings.playback.order) debug.resume = 'Neu gestartet, Reihenfolge wurde geändert';
  else if (queue.currentIndex < 0) debug.resume = 'Neu gestartet, gespeicherter Stand war leer';
  else debug.resume = `Fortgesetzt nach ${queue.currentIndex + 1} von ${queue.size}`;
  updateDebugPosition();

  void advance();
}

watch(
  () => [props.settings.playback.order, props.settings.revision] as const,
  ([order, revision]) => {
    debug.order = ORDER_LABELS[order] ?? order;
    debug.revision = revision;
  },
  { immediate: true },
);

watch(playable, (items) => {
  if (!queue) return;
  queue.update(items);
  updateDebugPosition();
  // Currently displayed medium was removed → continue right away
  if (current.value && !items.some((i) => i.id === current.value!.id)) {
    void advance();
  } else if (!current.value && items.length) {
    void advance();
  }
});

watch(
  () => [props.settings.playback.order, props.settings.playback.repeat, props.settings.playback.avoidDuplicates],
  () => {
    queue?.setOptions(queueOptions());
    updateDebugPosition();
  },
);

watch(
  () => props.settings.playback.resumePlayback,
  (on) => {
    if (!on) storage.clear();
  },
);

// In the preview: show changed display times right away
watch(
  () => props.imageDurationSeconds,
  () => {
    if (current.value?.type === 'image') startSlide(imageDurationMs());
  },
);

watch(
  () => props.settings.video.muted,
  (m) => layer(front.value)?.setMuted(m),
);

watch(
  () => props.paused,
  (paused) => {
    if (!paused) {
      void advance();
      return;
    }
    clearTimer();
    slide.value = null;
    generation++; // discards a medium that is still loading
    // Ends sound, decoding and the network connection
    if (!busy && current.value?.type === 'video') layer(front.value)?.stop();
  },
);

onMounted(init);
onBeforeUnmount(() => {
  alive = false;
  clearTimer();
});

/** Show the next medium right away (preview: "Next"). */
function skip() {
  void advance();
}
defineExpose({ skip });
</script>

<template>
  <div class="stage" :style="{ backgroundColor: settings.display.backgroundColor }">
    <MediaLayer
      ref="layerA"
      :fit="settings.display.fit"
      :ken-burns="settings.transition.kenBurnsEnabled"
      :ken-burns-seconds="settings.transition.kenBurnsDurationSeconds"
      :muted="settings.video.muted || !!preview"
      @ended="onLayerEnded(0)"
      @failed="onLayerFailed(0)"
    />
    <MediaLayer
      ref="layerB"
      :fit="settings.display.fit"
      :ken-burns="settings.transition.kenBurnsEnabled"
      :ken-burns-seconds="settings.transition.kenBurnsDurationSeconds"
      :muted="settings.video.muted || !!preview"
      @ended="onLayerEnded(1)"
      @failed="onLayerFailed(1)"
    />
    <PlayerOverlay :overlay="settings.overlay" :item="current" :albums="albums ?? {}" :compact="!!preview" />
    <SlideCountdown
      v-if="slide && settings.overlay.countdown !== 'off'"
      :style-name="settings.overlay.countdown"
      :started-at="slide.startedAt"
      :duration-ms="slide.durationMs"
      :top="settings.overlay.layout !== 'classic'"
      :compact="!!preview"
    />
    <DebugPanel v-if="settings.overlay.debug" :info="debug" :item="current" :compact="!!preview" />
    <slot v-if="empty" name="empty" />
  </div>
</template>

<style scoped>
.stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
</style>
