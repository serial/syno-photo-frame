<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';
import type { DisplayFit, MediaItem } from '../../shared/types';
import VideoPlayer from './VideoPlayer.vue';

const props = defineProps<{
  fit: DisplayFit;
  kenBurns: boolean;
  kenBurnsSeconds: number;
  muted: boolean;
}>();

const emit = defineEmits<{ ended: []; failed: [reason: string] }>();

const LOAD_TIMEOUT_MS = 20_000;

const root = ref<HTMLElement>();
const motion = ref<HTMLElement>();
const video = ref<InstanceType<typeof VideoPlayer>>();
const imgEl = ref<HTMLImageElement>();
const backdropEl = ref<HTMLImageElement>();
const mode = ref<'empty' | 'image' | 'video'>('empty');
const src = ref('');
const backdrop = ref('');
let kenBurnsAnim: Animation | null = null;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function preloadImage(url: string): Promise<void> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  if (typeof img.decode === 'function') {
    await withTimeout(img.decode(), LOAD_TIMEOUT_MS);
  } else {
    await withTimeout(
      new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('load error'));
      }),
      LOAD_TIMEOUT_MS,
    );
  }
}

/**
 * Loads a medium into this (still hidden) layer.
 * asPoster: show a video as a still image (thumbnail).
 * Returns false if it could not be loaded.
 */
async function load(item: MediaItem, opts: { asPoster?: boolean } = {}): Promise<boolean> {
  stop();
  const backdropUrl = item.thumbnailUrl ?? '';
  try {
    if (item.type === 'video' && !opts.asPoster) {
      mode.value = 'video';
      backdrop.value = backdropUrl;
      await nextTick();
      return (await video.value?.load(item.mediaUrl)) ?? false;
    }
    const url = item.type === 'video' ? backdropUrl : item.mediaUrl;
    if (!url) return false;
    // Blur backdrop from the small preview: cheap on the tablet GPU and looks the same.
    const loads = [preloadImage(url)];
    if (props.fit === 'blur' && backdropUrl && backdropUrl !== url) loads.push(preloadImage(backdropUrl).catch(() => {}));
    await Promise.all(loads);
    mode.value = 'image';
    src.value = url;
    backdrop.value = backdropUrl || url;
    await nextTick();
    // Also decode the visible elements, otherwise the first frame of the transition stutters.
    await Promise.all(
      [imgEl.value, backdropEl.value].map((el) => (el && typeof el.decode === 'function' ? el.decode().catch(() => {}) : undefined)),
    );
    return true;
  } catch {
    mode.value = 'empty';
    return false;
  }
}

function startKenBurns() {
  kenBurnsAnim?.cancel();
  kenBurnsAnim = null;
  if (!props.kenBurns || !motion.value || typeof motion.value.animate !== 'function') return;
  // Random direction: pan slowly from one corner toward the opposite one.
  const dx = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3);
  const dy = (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5);
  const zoomIn = Math.random() < 0.6;
  const a = 'scale(1.02) translate(0%, 0%)';
  const b = `scale(1.16) translate(${dx}%, ${dy}%)`;
  kenBurnsAnim = motion.value.animate([{ transform: zoomIn ? a : b }, { transform: zoomIn ? b : a }], {
    duration: props.kenBurnsSeconds * 1000,
    iterations: Infinity,
    direction: 'alternate',
    easing: 'ease-in-out',
  });
}

/** Starts the display: videos play, images get Ken Burns. */
async function start(): Promise<boolean> {
  if (mode.value === 'video') return (await video.value?.play(props.muted)) ?? false;
  if (mode.value === 'image') startKenBurns();
  return true;
}

/** Stops and releases resources (important for long-running operation on the tablet). */
function stop() {
  kenBurnsAnim?.cancel();
  kenBurnsAnim = null;
  video.value?.unload();
  if (mode.value !== 'empty') {
    mode.value = 'empty';
    src.value = '';
    backdrop.value = '';
  }
}

onBeforeUnmount(stop);

defineExpose({ load, start, stop, root, setMuted: (m: boolean) => video.value?.setMuted(m) });
</script>

<template>
  <div ref="root" class="layer" :class="`fit-${fit}`">
    <img v-if="fit === 'blur' && backdrop && mode !== 'empty'" ref="backdropEl" class="backdrop" :src="backdrop" alt="" aria-hidden="true" />
    <div ref="motion" class="motion">
      <img v-if="mode === 'image'" ref="imgEl" class="media" :src="src" alt="" draggable="false" />
      <VideoPlayer
        v-show="mode === 'video'"
        ref="video"
        class="media"
        @ended="emit('ended')"
        @failed="(r: string) => emit('failed', r)"
      />
    </div>
  </div>
</template>

<style scoped>
.layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  visibility: hidden;
  contain: strict;
}
.motion {
  position: absolute;
  inset: 0;
  will-change: transform;
}
.media {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  user-select: none;
}
.fit-cover .media {
  object-fit: cover;
}
.backdrop {
  position: absolute;
  inset: -6%;
  width: 112%;
  height: 112%;
  object-fit: cover;
  filter: blur(32px) brightness(0.62) saturate(1.15);
  transform: translateZ(0);
}
</style>
