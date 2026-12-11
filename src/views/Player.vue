<script setup lang="ts">
import PhotoPlayer from '../components/PhotoPlayer.vue';
import { usePlayerData } from '../composables/useSettings';

const { settings, items, albums, loaded } = usePlayerData();

// Kiosk: no context menu, no text selection
document.addEventListener('contextmenu', (e) => e.preventDefault());
</script>

<template>
  <main class="player">
    <PhotoPlayer
      v-if="settings"
      :settings="settings"
      :items="items"
      :albums="albums"
      storage-key="funkyhome-photoframe.queue"
    >
      <template #empty>
        <p v-if="loaded" class="notice">
          Keine Fotos gefunden. Unter /admin ein Synology-Album verbinden.
        </p>
      </template>
    </PhotoPlayer>
  </main>
</template>

<style scoped>
.player {
  position: fixed;
  inset: 0;
  background: #000;
  cursor: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.notice {
  position: absolute;
  inset: auto 0 12vh;
  margin: 0;
  text-align: center;
  color: rgba(255, 255, 255, 0.55);
  font: 400 clamp(14px, 2.2vmin, 22px) / 1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
}
</style>
