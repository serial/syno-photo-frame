<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { MediaItem, PlayerSettings } from '../../shared/types';
import { useServerClock } from '../composables/useServerClock';
import InfoIcon from './InfoIcon.vue';

const props = defineProps<{
  overlay: PlayerSettings['overlay'];
  item: MediaItem | null;
  albums: Record<string, string>;
  compact?: boolean;
}>();

const { currentTime, timeFormat, dateFormat } = useServerClock();
const now = ref(currentTime());
const tick = setInterval(() => (now.value = currentTime()), 10_000);
onBeforeUnmount(() => clearInterval(tick));

const photoDateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

const showClock = computed(() => props.overlay.clock || props.overlay.date);

const caption = computed(() => {
  const it = props.item;
  if (!it) return [];
  const lines: { icon: 'date' | 'location' | 'album' | 'file'; text: string }[] = [];
  if (props.overlay.photoDate && it.takenAt) {
    const d = new Date(it.takenAt);
    if (!Number.isNaN(d.getTime())) lines.push({ icon: 'date', text: photoDateFmt.format(d) });
  }
  if (props.overlay.photoLocation && it.location) lines.push({ icon: 'location', text: it.location });
  if (props.overlay.albumName && props.albums[it.sourceId]) lines.push({ icon: 'album', text: props.albums[it.sourceId] });
  if (props.overlay.filename) lines.push({ icon: 'file', text: it.filename });
  return lines;
});
</script>

<template>
  <div
    class="overlay"
    :class="[`layout-${overlay.layout}`, `size-${overlay.size}`, { compact, filled: showClock || caption.length }]"
    aria-hidden="true"
  >
    <div v-if="showClock" class="clock">
      <div v-if="overlay.clock" class="time">{{ timeFormat.format(now) }}</div>
      <div v-if="overlay.date" class="date">{{ dateFormat.format(now) }}</div>
    </div>
    <Transition name="caption" mode="out-in">
      <div v-if="caption.length" :key="item?.id" class="caption">
        <div v-for="(line, i) in caption" :key="line.icon" class="line" :class="i === 0 ? 'primary' : 'secondary'">
          <InfoIcon v-if="overlay.layout !== 'classic'" :name="line.icon" />
          <span>{{ line.text }}</span>
        </div>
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
  --scale: 1;
  /* Base sizes, multiplied by the chosen size */
  --time: clamp(28px, 7vmin, 88px);
  --date: clamp(13px, 2.3vmin, 26px);
  --info: clamp(12px, 1.9vmin, 22px);
}
.size-small {
  --scale: 0.75;
}
.size-large {
  --scale: 1.35;
}
.time {
  font-size: calc(var(--time) * var(--scale));
  font-weight: 300;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.date {
  font-size: calc(var(--date) * var(--scale));
}
.line {
  font-size: calc(var(--info) * var(--scale));
  overflow-wrap: anywhere;
}

/* Classic: clock top right, photo details bottom left */
.layout-classic .clock {
  position: absolute;
  top: var(--pad);
  right: calc(var(--pad) * 1.3);
  text-align: right;
}
.layout-classic .date {
  margin-top: 0.35em;
  opacity: 0.9;
}
.layout-classic .caption {
  position: absolute;
  left: calc(var(--pad) * 1.3);
  bottom: var(--pad);
  max-width: 60%;
}
.layout-classic .primary {
  font-size: calc(clamp(14px, 2.6vmin, 30px) * var(--scale));
  font-weight: 500;
}
.layout-classic .secondary {
  opacity: 0.85;
  margin-top: 0.15em;
}

/* All other layouts sit at the bottom, on a soft gradient for contrast */
.layout-big,
.layout-center,
.layout-bar {
  display: flex;
  --date: clamp(15px, 3.2vmin, 40px);
  --info: clamp(13px, 2.3vmin, 28px);
}
.layout-big::before,
.layout-center::before {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 45%;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0));
  z-index: -1;
  opacity: 0;
}
.layout-big.filled::before,
.layout-center.filled::before {
  opacity: 1;
}
.layout-big .line,
.layout-center .line,
.layout-bar .line {
  display: flex;
  align-items: center;
  gap: 0.5em;
}

/* Big: strong clock bottom left, photo details bottom right */
.layout-big {
  align-items: flex-end;
  justify-content: space-between;
  gap: calc(var(--pad) * 2);
  padding: calc(var(--pad) * 1.6) calc(var(--pad) * 1.8);
  --time: clamp(56px, 19vmin, 260px);
}
.layout-big .clock {
  display: flex;
  flex-direction: column-reverse;
  flex: none;
}
.layout-big .time {
  font-weight: 700;
  line-height: 0.8;
  letter-spacing: -0.045em;
  margin-left: -0.04em;
  padding-bottom: 0.03em;
}
.layout-big .date {
  margin-bottom: 0.65em;
}
.layout-big .caption {
  min-width: 0;
  margin-left: auto;
}
.layout-big .line {
  /* Reversed row: start is the right edge */
  flex-direction: row-reverse;
  text-align: right;
}
.layout-big .line + .line {
  margin-top: 0.4em;
}
.layout-big .primary {
  font-weight: 600;
}

/* Center: airy clock in the middle, details in one row below */
.layout-center {
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  padding: calc(var(--pad) * 1.8);
  text-align: center;
  --time: clamp(48px, 16vmin, 220px);
}
.layout-center .time {
  font-weight: 200;
  line-height: 0.95;
}
.layout-center .date {
  margin-top: 0.3em;
}
.layout-center .caption {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.3em 1.6em;
  margin-top: calc(var(--pad) * 0.9);
  opacity: 0.9;
}

/* Bar: everything in one translucent strip */
.layout-bar {
  inset: auto 0 0;
  align-items: center;
  justify-content: space-between;
  gap: calc(var(--pad) * 2);
  padding: calc(var(--pad) * 0.8) calc(var(--pad) * 1.5);
  text-shadow: none;
  --time: clamp(30px, 8vmin, 110px);
  --date: clamp(13px, 2.3vmin, 28px);
  --info: clamp(12px, 2vmin, 24px);
}
.layout-bar.filled {
  background: rgba(12, 14, 16, 0.62);
}
.layout-bar .clock {
  display: flex;
  align-items: center;
  flex: none;
  gap: calc(var(--pad) * 0.9);
}
.layout-bar .time {
  font-weight: 600;
}
.layout-bar .date {
  max-width: 9em;
  line-height: 1.25;
}
.layout-bar .caption {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.2em 1.4em;
  min-width: 0;
  margin-left: auto;
}

/* Preview in the administration: fixed sizes, vmin refers to the whole window */
.compact {
  --pad: 10px;
  --time: 30px;
  --date: 11px;
  --info: 11px;
}
.compact.layout-classic .primary {
  font-size: calc(13px * var(--scale));
}
.compact.layout-big {
  --time: 58px;
}
.compact.layout-center {
  --time: 48px;
}
.compact.layout-bar {
  --time: 26px;
  --date: 9px;
  --info: 9px;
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
