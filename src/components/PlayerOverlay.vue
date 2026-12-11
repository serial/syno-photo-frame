<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { MediaItem, PlayerSettings } from '../../shared/types';

const props = defineProps<{
  overlay: PlayerSettings['overlay'];
  item: MediaItem | null;
  albums: Record<string, string>;
  compact?: boolean;
}>();

const now = ref(new Date());
const tick = setInterval(() => (now.value = new Date()), 10_000);
onBeforeUnmount(() => clearInterval(tick));

const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const photoDateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

const showClock = computed(() => props.overlay.clock || props.overlay.date);

const caption = computed(() => {
  const it = props.item;
  if (!it) return [];
  const lines: string[] = [];
  if (props.overlay.photoDate && it.takenAt) {
    const d = new Date(it.takenAt);
    if (!Number.isNaN(d.getTime())) lines.push(photoDateFmt.format(d));
  }
  if (props.overlay.photoLocation && it.location) lines.push(it.location);
  if (props.overlay.albumName && props.albums[it.sourceId]) lines.push(props.albums[it.sourceId]);
  if (props.overlay.filename) lines.push(it.filename);
  return lines;
});
</script>

<template>
  <div class="overlay" :class="{ compact }" aria-hidden="true">
    <div v-if="showClock" class="clock">
      <div v-if="overlay.clock" class="time">{{ timeFmt.format(now) }}</div>
      <div v-if="overlay.date" class="date">{{ dateFmt.format(now) }}</div>
    </div>
    <Transition name="caption" mode="out-in">
      <div v-if="caption.length" :key="item?.id" class="caption">
        <div v-for="(line, i) in caption" :key="i" :class="i === 0 ? 'primary' : 'secondary'">{{ line }}</div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  color: #fff;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  text-shadow:
    0 1px 2px rgba(0, 0, 0, 0.55),
    0 0 18px rgba(0, 0, 0, 0.35);
  --pad: max(2.2vmin, 14px);
}
.clock {
  position: absolute;
  top: var(--pad);
  right: calc(var(--pad) * 1.3);
  text-align: right;
}
.time {
  font-size: clamp(28px, 7vmin, 88px);
  font-weight: 300;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.date {
  margin-top: 0.35em;
  font-size: clamp(13px, 2.3vmin, 26px);
  opacity: 0.9;
}
.caption {
  position: absolute;
  left: calc(var(--pad) * 1.3);
  bottom: var(--pad);
  max-width: 60%;
}
.primary {
  font-size: clamp(14px, 2.6vmin, 30px);
  font-weight: 500;
}
.secondary {
  font-size: clamp(12px, 1.9vmin, 22px);
  opacity: 0.85;
  margin-top: 0.15em;
}
.compact {
  --pad: 10px;
}
.compact .time {
  font-size: 30px;
}
.compact .date,
.compact .secondary {
  font-size: 11px;
}
.compact .primary {
  font-size: 13px;
}
.caption-enter-active,
.caption-leave-active {
  transition: opacity 0.8s ease;
}
.caption-enter-from,
.caption-leave-to {
  opacity: 0;
}
</style>
