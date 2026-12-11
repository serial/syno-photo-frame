<script setup lang="ts">
import { defineAsyncComponent } from 'vue';

// Two separate pages without a router: the player stays lean, the admin loads separately.
const isAdmin = window.location.pathname.startsWith('/admin');
const View = isAdmin
  ? defineAsyncComponent(() => import('./views/Admin.vue'))
  : defineAsyncComponent(() => import('./views/Player.vue'));
document.documentElement.classList.add(isAdmin ? 'page-admin' : 'page-player');
</script>

<template>
  <component :is="View" />
</template>
