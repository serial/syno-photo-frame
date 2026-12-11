<script setup lang="ts">
import { computed, ref } from 'vue';
import type { MediaItem, PlayerSettings } from '../../shared/types';
import PhotoPlayer from './PhotoPlayer.vue';

const props = defineProps<{
  settings: PlayerSettings;
  items: MediaItem[];
  albums: Record<string, string>;
}>();

const portrait = ref(false);
const player = ref<InstanceType<typeof PhotoPlayer>>();

// Short display time so effects can be judged quickly
const previewDuration = computed(() => Math.max(3, Math.round(props.settings.transition.durationMs / 1000 + 2.5)));
// Remount the player when the display mode changes, so both layers adopt it cleanly
const playerKey = computed(() => `${props.settings.display.fit}-${props.settings.video.enabled}`);
</script>

<template>
  <figure class="preview">
    <div class="frame" :class="{ portrait }">
      <div class="mat">
        <div class="screen">
          <PhotoPlayer
            v-if="items.length"
            :key="playerKey"
            ref="player"
            :settings="settings"
            :items="items"
            :albums="albums"
            :image-duration-seconds="previewDuration"
            preview
          />
          <p v-else class="placeholder">Hier erscheinen deine Fotos, sobald ein Album verbunden ist.</p>
        </div>
      </div>
    </div>
    <figcaption class="label">
      <div class="label-text">
        <strong>Vorschau</strong>
        <span>Zeigt die Einstellungen sofort, auch ungespeichert. Fotos wechseln hier alle {{ previewDuration }} Sekunden.</span>
      </div>
      <div class="label-actions">
        <button type="button" class="link" @click="portrait = !portrait">
          {{ portrait ? 'Querformat' : 'Hochformat' }}
        </button>
        <button type="button" class="link" :disabled="!items.length" @click="player?.skip()">Nächstes Foto</button>
      </div>
    </figcaption>
  </figure>
</template>

<style scoped>
.preview {
  margin: 0;
}
.frame {
  /* Oak frame: grain from two layered gradients */
  padding: clamp(12px, 2.2vw, 22px);
  border-radius: 3px;
  background:
    repeating-linear-gradient(
      93deg,
      rgba(255, 255, 255, 0.05) 0 2px,
      rgba(0, 0, 0, 0.04) 2px 5px,
      rgba(255, 255, 255, 0.02) 5px 9px
    ),
    linear-gradient(160deg, #9a7856 0%, var(--oak) 45%, var(--oak-dark) 100%);
  box-shadow:
    inset 0 0 0 1px rgba(0, 0, 0, 0.25),
    inset 2px 2px 0 rgba(255, 255, 255, 0.18),
    inset -2px -2px 0 rgba(0, 0, 0, 0.18),
    0 18px 40px -18px rgba(30, 43, 47, 0.55),
    0 4px 10px -4px rgba(30, 43, 47, 0.35);
  max-width: 100%;
  margin-inline: auto;
  transition: max-width 0.4s ease;
}
.frame.portrait {
  max-width: min(100%, 360px);
}
.mat {
  padding: 7%;
  background: var(--mat);
  box-shadow:
    inset 1px 1px 3px rgba(0, 0, 0, 0.28),
    inset -1px -1px 0 rgba(255, 255, 255, 0.6);
}
.screen {
  position: relative;
  aspect-ratio: 16 / 10;
  background: #000;
  overflow: hidden;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.15),
    inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}
.portrait .screen {
  aspect-ratio: 10 / 16;
}
.placeholder {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  padding: 1.5em;
  text-align: center;
  color: rgba(255, 255, 255, 0.6);
  font-size: 0.875rem;
}
.label {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  justify-content: space-between;
  margin-top: 1.25rem;
  padding-inline: 0.25rem;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--ink-soft);
}
.label-text strong {
  display: block;
  font-family: var(--serif);
  font-size: 1rem;
  font-weight: 600;
  color: var(--ink);
}
.label-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.25rem;
  flex-shrink: 0;
}
</style>
