<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';

const emit = defineEmits<{ ended: []; failed: [reason: string] }>();

const LOAD_TIMEOUT_MS = 20_000;
/** No playback progress for this long → skip. */
const STALL_TIMEOUT_MS = 20_000;

const el = ref<HTMLVideoElement>();
let watchdog: ReturnType<typeof setInterval> | null = null;
let lastTime = -1;
let lastProgressAt = 0;

function clearWatchdog() {
  if (watchdog) clearInterval(watchdog);
  watchdog = null;
}

/** Loads the video until it can be played. false = failed/unsupported. */
function load(url: string): Promise<boolean> {
  const v = el.value;
  if (!v) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      v.removeEventListener('canplay', onReady);
      v.removeEventListener('error', onError);
      resolve(ok);
    };
    const onReady = () => done(true);
    const onError = () => done(false);
    const timer = setTimeout(() => done(false), LOAD_TIMEOUT_MS);
    v.addEventListener('canplay', onReady);
    v.addEventListener('error', onError);
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    v.load();
  });
}

/** Starts playback. If autoplay with sound is blocked, plays muted instead. */
async function play(muted: boolean): Promise<boolean> {
  const v = el.value;
  if (!v) return false;
  v.muted = muted;
  try {
    await v.play();
  } catch {
    if (!muted) {
      v.muted = true;
      try {
        await v.play();
      } catch {
        return false;
      }
    } else {
      return false;
    }
  }
  lastTime = -1;
  lastProgressAt = Date.now();
  clearWatchdog();
  watchdog = setInterval(() => {
    if (!el.value) return;
    if (el.value.currentTime !== lastTime) {
      lastTime = el.value.currentTime;
      lastProgressAt = Date.now();
    } else if (Date.now() - lastProgressAt > STALL_TIMEOUT_MS) {
      clearWatchdog();
      emit('failed', 'stalled');
    }
  }, 2000);
  return true;
}

function unload() {
  clearWatchdog();
  const v = el.value;
  if (!v || !v.getAttribute('src')) return;
  v.pause();
  v.removeAttribute('src');
  v.load(); // releases the decoder and network connection
}

function onEnded() {
  clearWatchdog();
  emit('ended');
}

function onError() {
  if (!el.value?.getAttribute('src')) return;
  clearWatchdog();
  emit('failed', 'error');
}

onBeforeUnmount(unload);

defineExpose({
  load,
  play,
  unload,
  setMuted: (m: boolean) => {
    if (el.value) el.value.muted = m;
  },
});
</script>

<template>
  <video
    ref="el"
    muted
    playsinline
    webkit-playsinline
    disablepictureinpicture
    disableremoteplayback
    @ended="onEnded"
    @error="onError"
  />
</template>
