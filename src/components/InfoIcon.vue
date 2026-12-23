<script setup lang="ts">
defineProps<{ name: 'date' | 'location' | 'album' | 'file' }>();
</script>

<template>
  <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path v-if="name === 'date'" d="M4 6h16v14H4zM4 10.5h16M8 3.5V7M16 3.5V7" />
    <template v-else-if="name === 'location'">
      <path d="M12 21c-4.5-5-6.5-8-6.5-11a6.5 6.5 0 0 1 13 0c0 3-2 6-6.5 11z" />
      <circle cx="12" cy="10" r="2.2" />
    </template>
    <path v-else-if="name === 'album'" d="M3.5 7.5h13v12h-13zM7.5 4h13v12M4 17l4-4 3 3 2-2 3 3" />
    <path v-else d="M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5" />
  </svg>
</template>

<style scoped>
.icon {
  width: 1.05em;
  height: 1.05em;
  flex: none;
  opacity: 0.85;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));
}
</style>
