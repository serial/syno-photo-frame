<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ now: Date; clock: boolean }>();

const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const time = computed(() => timeFmt.format(props.now));

// Move the clock a little every minute, against burn-in
const position = computed(() => {
  const m = props.now.getHours() * 60 + props.now.getMinutes();
  return { left: `${50 + Math.sin(m * 0.7) * 12}%`, top: `${50 + Math.cos(m * 0.45) * 18}%` };
});
</script>

<template>
  <div class="night" aria-hidden="true">
    <div v-if="clock" class="night-clock" :style="position">{{ time }}</div>
  </div>
</template>

<style scoped>
.night {
  position: absolute;
  inset: 0;
  z-index: 10;
  background: #000;
}
.night-clock {
  position: absolute;
  transform: translate(-50%, -50%);
  color: rgba(255, 255, 255, 0.22);
  font: 300 clamp(36px, 12vmin, 140px) / 1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
</style>
