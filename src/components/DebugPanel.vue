<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { MediaItem } from '../../shared/types';

export interface PlayerDebugInfo {
  /** How the player started: resumed, fresh, discarded snapshot … */
  resume: string;
  storage: 'available' | 'unavailable' | 'disabled';
  lastSavedAt: number | null;
  /** 1-based position of the current item in the queue, 0 = none yet. */
  position: number;
  queueSize: number;
  order: string;
  shown: number;
  revision: string;
}

const props = defineProps<{
  info: PlayerDebugInfo;
  item: MediaItem | null;
  compact?: boolean;
}>();

const loadedAt = Date.now();
const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(tick));

const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d} T ${h} Std.`;
  if (h) return `${h} Std. ${m} Min.`;
  return `${m} Min. ${s % 60} Sek.`;
}

const storageLabel = { available: 'verfügbar', unavailable: 'nicht verfügbar', disabled: 'aus (Vorschau)' } as const;

const rows = computed(() => {
  const i = props.info;
  const it = props.item;
  return [
    ['Start', i.resume],
    ['Position', i.position ? `${i.position} von ${i.queueSize}` : `– von ${i.queueSize}`],
    ['Medium', it ? `${it.filename} (${it.type === 'video' ? 'Video' : 'Foto'})` : '–'],
    ['Reihenfolge', i.order],
    ['Gespeichert', i.lastSavedAt ? timeFmt.format(i.lastSavedAt) : '–'],
    ['Speicher', storageLabel[i.storage]],
    ['Seit Laden', `${duration(now.value - loadedAt)} · ${i.shown} gezeigt`],
    ['Bildschirm', `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`],
    ['Einstellungen', i.revision.slice(0, 8)],
  ];
});
</script>

<template>
  <div class="debug" :class="{ compact }" aria-hidden="true">
    <div v-for="[k, v] in rows" :key="k" class="row">
      <span class="k">{{ k }}</span>
      <span class="v">{{ v }}</span>
    </div>
  </div>
</template>

<style scoped>
.debug {
  position: absolute;
  top: max(2.2vmin, 14px);
  left: max(2.8vmin, 18px);
  z-index: 6;
  max-width: min(54ch, 60%);
  padding: 0.7em 0.9em;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.55);
  color: rgba(255, 255, 255, 0.88);
  font: 400 clamp(11px, 1.6vmin, 16px) / 1.45 ui-monospace, 'Cascadia Mono', Consolas, monospace;
  pointer-events: none;
}
.row {
  display: flex;
  gap: 0.8em;
}
.k {
  flex: 0 0 9.5em;
  opacity: 0.6;
}
.v {
  overflow-wrap: anywhere;
}
.compact {
  top: 8px;
  left: 8px;
  padding: 0.4em 0.6em;
  font-size: 9px;
}
.compact .k {
  flex-basis: 8.5em;
}
</style>
