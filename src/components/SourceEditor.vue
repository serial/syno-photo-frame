<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AdminSourceConfig, ConnectionTestResult, SourceStatus } from '../../shared/types';
import { api } from '../api';

/** Edits one album. The source object belongs to the parent's draft and is changed directly. */
const props = defineProps<{
  source: AdminSourceConfig;
  status: SourceStatus | null;
  localAddress: string;
  /** Saved state differs (new or changed album): sync only after saving. */
  unsaved: boolean;
  canRemove: boolean;
}>();

const password = defineModel<string>('password', { default: '' });
const removePassword = defineModel<boolean>('removePassword', { default: false });
const emit = defineEmits<{ remove: []; synced: [message: string] }>();

const showPassword = ref(false);
const testing = ref(false);
const syncing = ref(false);
const testResult = ref<ConnectionTestResult | null>(null);
let skipResetOnce = false;

watch(
  () => [props.source.shareUrl, props.localAddress],
  () => {
    if (skipResetOnce) skipResetOnce = false;
    else testResult.value = null;
  },
);

const linkHasHostname = computed(() => {
  const url = props.source.shareUrl;
  if (!url) return false;
  try {
    return !/^(\d{1,3}\.){3}\d{1,3}$|^\[.*\]$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
});

async function test() {
  testing.value = true;
  testResult.value = null;
  try {
    const result = await api.testSource(props.source.shareUrl, password.value || undefined, props.source.id, props.localAddress);
    // Host name was replaced with the NAS IP: take the local link straight into the field
    if (result.rewritten && result.shareUrl) {
      skipResetOnce = true;
      props.source.shareUrl = result.shareUrl;
    }
    // Take over the album name from Synology if the field is still empty
    if (result.ok && result.albumName && (!props.source.name || props.source.name === 'Neues Album')) {
      props.source.name = result.albumName;
    }
    testResult.value = result;
  } catch (err) {
    testResult.value = { ok: false, error: (err as Error).message };
  } finally {
    testing.value = false;
  }
}

async function sync() {
  syncing.value = true;
  try {
    await api.refresh(props.source.id);
    emit('synced', `„${props.source.name}“ synchronisiert.`);
  } catch (err) {
    emit('synced', `Synchronisierung fehlgeschlagen: ${(err as Error).message}`);
  } finally {
    syncing.value = false;
  }
}

const dateTime = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
function formatTime(iso?: string) {
  if (!iso) return 'noch nie';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  return dateTime.format(new Date(iso));
}

const uid = props.source.id;
</script>

<template>
  <article class="source" :class="{ disabled: !source.enabled }">
    <header class="source-head">
      <label class="field source-name">
        <span class="sr-only">Name</span>
        <input v-model="source.name" type="text" maxlength="100" aria-label="Name des Albums" autocomplete="off" data-1p-ignore data-lpignore="true" />
      </label>
      <label class="switch">
        <input v-model="source.enabled" type="checkbox" />
        <span>{{ source.enabled ? 'Wird gezeigt' : 'Pausiert' }}</span>
      </label>
    </header>

    <label class="field">
      <span>Freigabelink</span>
      <input
        v-model.trim="source.shareUrl"
        type="url"
        inputmode="url"
        :placeholder="`http://${localAddress || '192.168.1.20'}:5500/mo/sharing/…`"
        spellcheck="false"
        autocomplete="off"
      />
      <small v-if="linkHasHostname" class="hint">
        <template v-if="localAddress">Der Hostname wird beim Testen und Speichern durch {{ localAddress }} ersetzt.</template>
        <template v-else>Bitte oben die NAS-Adresse eintragen, Hostnamen sind von hier aus nicht erreichbar.</template>
      </small>
    </label>

    <label class="field">
      <span>Freigabepasswort <em>falls der Link geschützt ist (noch nicht getestet)</em></span>
      <div class="inline">
        <input
          v-model="password"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="new-password"
          :placeholder="source.hasPassword && !removePassword ? 'Gespeichert, leer lassen zum Beibehalten' : ''"
          :disabled="removePassword"
        />
        <button type="button" class="link" @click="showPassword = !showPassword">
          {{ showPassword ? 'Verbergen' : 'Zeigen' }}
        </button>
      </div>
    </label>
    <label v-if="source.hasPassword" class="check">
      <input v-model="removePassword" type="checkbox" />
      <span>Gespeichertes Passwort entfernen</span>
    </label>

    <div class="actions">
      <button type="button" class="btn" :disabled="testing || !source.shareUrl" @click="test">
        {{ testing ? 'Prüfe …' : 'Verbindung testen' }}
      </button>
      <button
        type="button"
        class="btn"
        :disabled="syncing || unsaved || !source.enabled"
        :title="unsaved ? 'Erst speichern' : !source.enabled ? 'Album ist pausiert' : ''"
        @click="sync"
      >
        {{ syncing ? 'Synchronisiere …' : 'Jetzt synchronisieren' }}
      </button>
      <button v-if="canRemove" type="button" class="link danger" @click="emit('remove')">Album entfernen</button>
    </div>

    <p v-if="testResult?.ok" class="result ok" role="status">
      <template v-if="testResult.rewritten">Link auf die lokale Adresse umgestellt. </template>
      Verbunden mit „{{ testResult.albumName }}“: {{ testResult.photoCount }} Fotos, {{ testResult.videoCount }} Videos.
      <template v-if="testResult.passwordProtected"> Der Link ist passwortgeschützt.</template>
    </p>
    <p v-else-if="testResult" class="result bad" role="alert">{{ testResult.error }}</p>

    <dl v-if="status && !unsaved" class="facts compact">
      <div>
        <dt>In Synology</dt>
        <dd>{{ status.albumName ?? 'nicht verbunden' }}</dd>
      </div>
      <div>
        <dt>Fotos</dt>
        <dd>{{ status.photoCount }}</dd>
      </div>
      <div>
        <dt>Videos</dt>
        <dd>{{ status.videoCount }}</dd>
      </div>
      <div>
        <dt>Synchronisiert</dt>
        <dd>{{ formatTime(status.lastSyncAt) }}</dd>
      </div>
    </dl>
    <p v-if="status?.lastSyncError && !unsaved" :id="`src-${uid}`" class="result bad">
      Letzte Synchronisierung fehlgeschlagen: {{ status.lastSyncError }}
    </p>
    <p v-else-if="unsaved" class="muted">Speichern, damit das Album synchronisiert wird.</p>
  </article>
</template>
