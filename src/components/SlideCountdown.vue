<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { CountdownStyle } from '../../shared/types';

/**
 * Discreet countdown until the next photo. Line and ring run as a pure CSS
 * animation (no JS per frame); only the number ticks once per second.
 */
const props = defineProps<{
  styleName: CountdownStyle;
  /** Start of the current display time (ms, Date.now()) – a new value restarts the animation. */
  startedAt: number;
  durationMs: number;
  compact?: boolean;
  /** Ring and number in the top right corner, if the overlay uses the bottom. */
  top?: boolean;
}>();

const remaining = ref(0);
let ticker: ReturnType<typeof setInterval> | null = null;

function update() {
  const left = props.startedAt + props.durationMs - Date.now();
  remaining.value = Math.max(0, Math.ceil(left / 1000));
}

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}

watch(
  () => [props.styleName, props.startedAt, props.durationMs] as const,
  ([style]) => {
    stopTicker();
    if (style !== 'number') return;
    update();
    ticker = setInterval(update, 250);
  },
  { immediate: true },
);
onBeforeUnmount(stopTicker);

const animStyle = computed(() => {
  // If the countdown is (re)mounted mid-slide, start the animation at the right point
  const elapsed = Math.min(Math.max(Date.now() - props.startedAt, 0), props.durationMs);
  return { animationDuration: `${props.durationMs}ms`, animationDelay: `-${elapsed}ms` };
});

const R = 15.9155; // circumference 100
</script>

<template>
  <div class="countdown" :class="[`cd-${styleName}`, { compact, top }]" aria-hidden="true">
    <div v-if="styleName === 'line'" :key="startedAt" class="line" :style="animStyle" />
    <svg v-else-if="styleName === 'ring'" :key="startedAt" class="ring" viewBox="0 0 36 36">
      <circle class="track" cx="18" cy="18" :r="R" />
      <circle class="progress" cx="18" cy="18" :r="R" :style="animStyle" />
    </svg>
    <div v-else-if="styleName === 'number'" class="number">{{ remaining }}</div>
  </div>
</template>

<style scoped>
.countdown {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  --pad: max(2.2vmin, 14px);
}
.compact {
  --pad: 10px;
}

/* Line: thin bar along the bottom edge, shrinking towards the left */
.line {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: max(2px, 0.35vmin);
  background: rgba(255, 255, 255, 0.4);
  transform-origin: left center;
  animation-name: shrink;
  animation-timing-function: linear;
  animation-fill-mode: both;
}
.compact .line {
  height: 2px;
}
@keyframes shrink {
  from {
    transform: scaleX(1);
  }
  to {
    transform: scaleX(0);
  }
}

/* Ring: small circle in the bottom right corner */
.ring {
  position: absolute;
  right: calc(var(--pad) * 1.3);
  bottom: var(--pad);
  width: clamp(18px, 3.4vmin, 40px);
  height: clamp(18px, 3.4vmin, 40px);
  transform: rotate(-90deg);
  filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.45));
}
.compact .ring {
  width: 16px;
  height: 16px;
}
.ring circle {
  fill: none;
  stroke-width: 3;
}
.track {
  stroke: rgba(255, 255, 255, 0.18);
}
.progress {
  stroke: rgba(255, 255, 255, 0.6);
  stroke-linecap: round;
  stroke-dasharray: 100 100;
  animation-name: drain;
  animation-timing-function: linear;
  animation-fill-mode: both;
}
@keyframes drain {
  from {
    stroke-dashoffset: 0;
  }
  to {
    stroke-dashoffset: 100;
  }
}

/* Number: remaining seconds, small and translucent */
.number {
  position: absolute;
  right: calc(var(--pad) * 1.3);
  bottom: var(--pad);
  color: rgba(255, 255, 255, 0.6);
  font: 400 clamp(12px, 2vmin, 24px) / 1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.55);
}
.compact .number {
  font-size: 11px;
}

.top .ring,
.top .number {
  top: var(--pad);
  bottom: auto;
}

@media (prefers-reduced-motion: reduce) {
  .line,
  .progress {
    animation: none;
  }
}
</style>
