<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import type {
  AdminSettings,
  AdminSettingsUpdate,
  ConcreteEffect,
  MediaItem,
  PlayerSettings,
  StatusResponse,
  TransitionEffect,
} from '../../shared/types';
import { api, ApiError } from '../api';
import { setServerClock, useServerClock } from '../composables/useServerClock';
import TransitionPreview from '../components/TransitionPreview.vue';
import SourceEditor from '../components/SourceEditor.vue';
import '../styles/admin.css';

// ---- Login ----
const session = ref<{ authenticated: boolean; configured: boolean } | null>(null);
const password = ref('');

// Clock on the login page, same style as on the frame
const now = ref(new Date());
const clockTimer = setInterval(() => (now.value = new Date()), 10_000);
const { currentTime, timeFormat } = useServerClock();
const serverTime = computed(() => (now.value, timeFormat.value.format(currentTime())));
onBeforeUnmount(() => clearInterval(clockTimer));
const loginTime = computed(() => now.value.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
const loginDate = computed(() =>
  now.value.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }),
);
const loginError = ref('');
const loggingIn = ref(false);

async function login() {
  loginError.value = '';
  loggingIn.value = true;
  try {
    await api.login(password.value);
    password.value = '';
    session.value = { authenticated: true, configured: true };
    await loadAll();
  } catch (err) {
    loginError.value = (err as Error).message;
  } finally {
    loggingIn.value = false;
  }
}

async function logout() {
  await api.logout().catch(() => {});
  session.value = { authenticated: false, configured: true };
}

// ---- Data ----
const draft = ref<AdminSettings | null>(null);
const savedJson = ref('');
const status = shallowRef<StatusResponse | null>(null);
const items = shallowRef<MediaItem[]>([]);
const albums = ref<Record<string, string>>({});
const loadError = ref('');

// Share passwords per album: value '' = leave unchanged
const passwords = reactive<Record<string, { value: string; remove: boolean }>>({});
function pw(id: string) {
  return (passwords[id] ??= { value: '', remove: false });
}
function resetPasswords() {
  for (const k of Object.keys(passwords)) delete passwords[k];
}

function statusOf(id: string) {
  return status.value?.sources.find((s) => s.id === id) ?? null;
}

/** Album not yet saved in this form (new, or link changed) */
const savedSources = computed(() => {
  try {
    return (JSON.parse(savedJson.value) as AdminSettings).sources;
  } catch {
    return [];
  }
});
function isUnsaved(id: string) {
  const saved = savedSources.value.find((s) => s.id === id);
  const current = draft.value?.sources.find((s) => s.id === id);
  return !saved || !current || saved.shareUrl !== current.shareUrl || saved.enabled !== current.enabled;
}

const allConnected = computed(() => {
  const enabled = status.value?.sources.filter((s) => s.enabled) ?? [];
  return enabled.length > 0 && enabled.every((s) => s.connected);
});

function snapshot(s: AdminSettings) {
  return JSON.stringify(s);
}

const dirty = computed(
  () =>
    !!draft.value &&
    (snapshot(draft.value) !== savedJson.value || Object.values(passwords).some((p) => p.value !== '' || p.remove)),
);

async function loadAll() {
  loadError.value = '';
  try {
    const [s, st, pl] = await Promise.all([api.adminSettings(), api.status(), api.playlist()]);
    draft.value = s;
    savedJson.value = snapshot(s);
    status.value = st;
    setServerClock(st.serverNow, st.timeZone);
    if (pl) {
      items.value = pl.items;
      albums.value = pl.albums;
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      session.value = { authenticated: false, configured: true };
      return;
    }
    loadError.value = (err as Error).message;
  }
}

async function refreshStatus() {
  if (!session.value?.authenticated) return;
  try {
    status.value = await api.status();
    setServerClock(status.value.serverNow, status.value.timeZone);
    const pl = await api.playlist();
    if (pl) {
      items.value = pl.items;
      albums.value = pl.albums;
    }
  } catch {
    /* next attempt in the next interval */
  }
}

let statusTimer: ReturnType<typeof setInterval> | null = null;
onMounted(async () => {
  try {
    session.value = await api.session();
    if (session.value.authenticated) await loadAll();
  } catch (err) {
    loadError.value = (err as Error).message;
    session.value = { authenticated: false, configured: true };
  }
  statusTimer = setInterval(refreshStatus, 15_000);
});
onBeforeUnmount(() => {
  if (statusTimer) clearInterval(statusTimer);
});

// Warn before leaving with unsaved changes
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}
window.addEventListener('beforeunload', beforeUnload);
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload));

// ---- Save ----
const saving = ref(false);
const saveErrors = ref<string[]>([]);
const notice = ref('');
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function flash(msg: string) {
  notice.value = msg;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (notice.value = ''), 3500);
}

async function save() {
  if (!draft.value) return;
  saving.value = true;
  saveErrors.value = [];
  const payload: AdminSettingsUpdate = {
    ...draft.value,
    sources: draft.value.sources.map(({ hasPassword: _h, ...src }) => {
      const p = passwords[src.id];
      if (p?.value) return { ...src, password: p.value };
      if (p?.remove) return { ...src, password: '' };
      return src;
    }),
  };
  try {
    const result = await api.saveSettings(payload);
    draft.value = result;
    savedJson.value = snapshot(result);
    resetPasswords();
    flash('Gespeichert. Der Bilderrahmen übernimmt die Änderungen nach wenigen Sekunden.');
    setTimeout(refreshStatus, 1500);
  } catch (err) {
    saveErrors.value = err instanceof ApiError && err.details?.length ? err.details : [(err as Error).message];
  } finally {
    saving.value = false;
  }
}

function discard() {
  if (!savedJson.value) return;
  draft.value = JSON.parse(savedJson.value);
  resetPasswords();
  saveErrors.value = [];
}

// ---- Albums ----
const MAX_SOURCES = 20;

function addSource() {
  if (!draft.value || draft.value.sources.length >= MAX_SOURCES) return;
  const id = `album-${Math.random().toString(36).slice(2, 8)}`;
  draft.value.sources.push({ id, type: 'synology-share', name: 'Neues Album', shareUrl: '', enabled: true, hasPassword: false });
}

function removeSource(id: string) {
  if (!draft.value) return;
  draft.value.sources = draft.value.sources.filter((s) => s.id !== id);
  delete passwords[id];
}

async function onSynced(message: string) {
  await refreshStatus();
  flash(message);
}

const clearingCache = ref(false);
async function clearCache() {
  clearingCache.value = true;
  try {
    const r = await api.clearCache();
    flash(`Bild-Cache geleert (${r.removed} Dateien).`);
    await refreshStatus();
  } finally {
    clearingCache.value = false;
  }
}

// ---- Preview ----
const previewSettings = computed<PlayerSettings | null>(() => {
  const d = draft.value;
  if (!d) return null;
  return {
    playback: { ...d.playback },
    transition: { ...d.transition, randomEffects: [...d.transition.randomEffects] },
    display: { fit: d.display.fit, backgroundColor: d.display.backgroundColor },
    video: { ...d.video },
    overlay: { ...d.overlay },
    night: { ...d.night },
    revision: 'preview',
  };
});

// ---- Options ----
const effectOptions: { value: TransitionEffect; label: string }[] = [
  { value: 'crossfade', label: 'Überblenden' },
  { value: 'fade-black', label: 'Über Schwarz' },
  { value: 'slide-left', label: 'Nach links schieben' },
  { value: 'slide-right', label: 'Nach rechts schieben' },
  { value: 'zoom', label: 'Zoom' },
  { value: 'random', label: 'Zufällig' },
  { value: 'none', label: 'Ohne' },
];
const randomPool = effectOptions.filter((e) => e.value !== 'random' && e.value !== 'none') as {
  value: ConcreteEffect;
  label: string;
}[];

const orderOptions = [
  { value: 'shuffle', label: 'Zufällig' },
  { value: 'album', label: 'Wie im Album' },
  { value: 'newest', label: 'Neueste zuerst' },
  { value: 'oldest', label: 'Älteste zuerst' },
] as const;

const fitOptions = [
  { value: 'blur', label: 'Unscharfer Rand', hint: 'Ganzes Foto, Ränder mit unscharfer Kopie gefüllt' },
  { value: 'contain', label: 'Ganzes Foto', hint: 'Ränder in Hintergrundfarbe' },
  { value: 'cover', label: 'Bildschirm füllen', hint: 'Foto wird ggf. beschnitten' },
] as const;

const overlayOptions = [
  { key: 'clock', label: 'Uhrzeit' },
  { key: 'date', label: 'Heutiges Datum' },
  { key: 'photoDate', label: 'Aufnahmedatum' },
  { key: 'photoLocation', label: 'Aufnahmeort, wenn vorhanden' },
  { key: 'albumName', label: 'Albumname' },
  { key: 'filename', label: 'Dateiname' },
] as const;

const layoutOptions = [
  { value: 'classic', label: 'Dezent', hint: 'Uhr oben rechts, Angaben zum Foto unten links' },
  { value: 'big', label: 'Große Uhr', hint: 'Kräftige Uhr unten links, Angaben unten rechts' },
  { value: 'center', label: 'Mittig', hint: 'Große, schlanke Uhr unten in der Mitte' },
  { value: 'bar', label: 'Infoleiste', hint: 'Alles in einer Leiste am unteren Rand' },
] as const;

const sizeOptions = [
  { value: 'small', label: 'Klein' },
  { value: 'medium', label: 'Mittel' },
  { value: 'large', label: 'Groß' },
] as const;

const overlayEmpty = computed(() => !!draft.value && overlayOptions.every((o) => !draft.value!.overlay[o.key]));

const countdownOptions = [
  { value: 'off', label: 'Aus' },
  { value: 'line', label: 'Linie' },
  { value: 'ring', label: 'Ring' },
  { value: 'number', label: 'Sekunden' },
] as const;

function toggleRandom(effect: ConcreteEffect, on: boolean) {
  if (!draft.value) return;
  const list = draft.value.transition.randomEffects.filter((e) => e !== effect);
  if (on) list.push(effect);
  draft.value.transition.randomEffects = list;
}

// Transition duration in seconds for the slider
const transitionSeconds = computed({
  get: () => (draft.value ? draft.value.transition.durationMs / 1000 : 0),
  set: (v: number) => {
    if (draft.value) draft.value.transition.durationMs = Math.round(v * 1000);
  },
});

// Max. video duration: empty = play to the end
const videoLimit = computed({
  get: () => draft.value?.video.maxDurationSeconds ?? null,
  set: (v: number | null | string) => {
    if (!draft.value) return;
    const n = typeof v === 'string' ? Number.parseInt(v, 10) : v;
    draft.value.video.maxDurationSeconds = n && Number.isFinite(n) ? n : null;
  },
});
const videoLimited = computed({
  get: () => draft.value?.video.maxDurationSeconds != null,
  set: (on: boolean) => {
    if (draft.value) draft.value.video.maxDurationSeconds = on ? 60 : null;
  },
});

// ---- Formatting ----
const dateTime = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
function formatUptime(s: number) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} T. ${h} Std.` : h ? `${h} Std. ${m} Min.` : `${m} Min.`;
}

</script>

<template>
  <div class="admin">
    <!-- Login -->
    <div v-if="session && !session.authenticated" class="login">
      <form class="login-card" @submit.prevent="login">
        <div class="login-clock" aria-hidden="true">
          <time>{{ loginTime }}</time>
          <span>{{ loginDate }}</span>
        </div>
        <h1>Bilderrahmen</h1>
        <template v-if="session.configured">
          <p>Melde dich an, um Album und Wiedergabe einzustellen.</p>
          <label class="field">
            <span>Passwort</span>
            <input v-model="password" type="password" autocomplete="current-password" required autofocus />
          </label>
          <p v-if="loginError" class="error" role="alert">{{ loginError }}</p>
          <button class="btn primary" type="submit" :disabled="loggingIn || !password">
            {{ loggingIn ? 'Anmelden …' : 'Anmelden' }}
          </button>
        </template>
        <template v-else>
          <p>
            Die Administration ist gesperrt, weil kein Passwort gesetzt ist. Trage <code>ADMIN_PASSWORD</code> in die
            Umgebungsdatei des Dienstes ein und starte ihn neu.
          </p>
        </template>
      </form>
    </div>

    <!-- Administration -->
    <template v-else-if="draft && previewSettings">
      <header class="topbar">
        <h1>Bilderrahmen</h1>
        <nav>
          <a href="/player" target="_blank" rel="noopener">Bilderrahmen öffnen</a>
          <button type="button" class="link" @click="logout">Abmelden</button>
        </nav>
      </header>

      <div class="layout">
        <aside class="stage-col">
          <div class="sticky">
            <TransitionPreview :settings="previewSettings" :items="items" :albums="albums" />
          </div>
        </aside>

        <main class="settings-col">
          <!-- Album -->
          <section class="group" aria-labelledby="h-album">
            <h2 id="h-album">Alben</h2>
            <p class="intro">
              In Synology Photos ein Album freigeben („Für alle mit dem Link“) und den Link hier einfügen. Bei mehreren
              Alben mischt der Bilderrahmen alle Fotos zu einer Diashow, doppelte Fotos zeigt er nur einmal.
            </p>
            <label class="field">
              <span>NAS-Adresse im LAN <em>IP-Adresse, optional mit Port</em></span>
              <input
                v-model.trim="draft.synology.localAddress"
                type="text"
                inputmode="decimal"
                placeholder="192.168.1.20"
                spellcheck="false"
                autocomplete="off"
              />
            </label>

            <div class="sources">
              <SourceEditor
                v-for="src in draft.sources"
                :key="src.id"
                v-model:password="pw(src.id).value"
                v-model:remove-password="pw(src.id).remove"
                :source="src"
                :status="statusOf(src.id)"
                :local-address="draft.synology.localAddress"
                :unsaved="isUnsaved(src.id)"
                :can-remove="draft.sources.length > 1"
                @remove="removeSource(src.id)"
                @synced="onSynced"
              />
            </div>
            <button
              type="button"
              class="btn add-source"
              :disabled="draft.sources.length >= MAX_SOURCES"
              @click="addSource"
            >
              Weiteres Album hinzufügen
            </button>
          </section>

          <!-- Playback -->
          <section class="group" aria-labelledby="h-playback">
            <h2 id="h-playback">Wiedergabe</h2>
            <div class="field">
              <span id="l-duration">Anzeigedauer pro Foto</span>
              <div class="slider">
                <input
                  v-model.number="draft.playback.imageDurationSeconds"
                  type="range"
                  min="5"
                  max="600"
                  step="5"
                  aria-labelledby="l-duration"
                />
                <label class="unit">
                  <input v-model.number="draft.playback.imageDurationSeconds" type="number" min="5" max="600" />
                  Sek.
                </label>
              </div>
            </div>
            <fieldset class="field">
              <legend>Reihenfolge</legend>
              <div class="segmented">
                <label v-for="o in orderOptions" :key="o.value">
                  <input v-model="draft.playback.order" type="radio" name="order" :value="o.value" />
                  <span>{{ o.label }}</span>
                </label>
              </div>
            </fieldset>
            <label class="check">
              <input v-model="draft.playback.repeat" type="checkbox" />
              <span>Am Ende von vorn beginnen</span>
            </label>
            <label v-if="draft.playback.order === 'shuffle'" class="check">
              <input v-model="draft.playback.avoidDuplicates" type="checkbox" />
              <span>Jedes Foto einmal zeigen, bevor sich eines wiederholt</span>
            </label>
            <label class="check">
              <input v-model="draft.playback.resumePlayback" type="checkbox" />
              <span>Beim nächsten Start dort weitermachen, wo der Bilderrahmen aufgehört hat</span>
            </label>
          </section>

          <!-- Transition -->
          <section class="group" aria-labelledby="h-transition">
            <h2 id="h-transition">Übergang</h2>
            <fieldset class="field">
              <legend>Effekt</legend>
              <div class="segmented wrap">
                <label v-for="o in effectOptions" :key="o.value">
                  <input v-model="draft.transition.effect" type="radio" name="effect" :value="o.value" />
                  <span>{{ o.label }}</span>
                </label>
              </div>
            </fieldset>
            <fieldset v-if="draft.transition.effect === 'random'" class="field">
              <legend>Zufällig wählen aus</legend>
              <div class="checks-row">
                <label v-for="o in randomPool" :key="o.value" class="check">
                  <input
                    type="checkbox"
                    :checked="draft.transition.randomEffects.includes(o.value)"
                    @change="toggleRandom(o.value, ($event.target as HTMLInputElement).checked)"
                  />
                  <span>{{ o.label }}</span>
                </label>
              </div>
            </fieldset>
            <div class="field">
              <span id="l-tdur">Dauer des Übergangs</span>
              <div class="slider">
                <input v-model.number="transitionSeconds" type="range" min="0" max="10" step="0.5" aria-labelledby="l-tdur" />
                <label class="unit">
                  <input v-model.number="transitionSeconds" type="number" min="0" max="10" step="0.5" />
                  Sek.
                </label>
              </div>
            </div>
            <label class="check">
              <input v-model="draft.transition.kenBurnsEnabled" type="checkbox" />
              <span>Ken-Burns-Effekt: Fotos langsam zoomen und schwenken</span>
            </label>
            <div v-if="draft.transition.kenBurnsEnabled" class="field nested">
              <span id="l-kb">Dauer einer Bewegung</span>
              <div class="slider">
                <input
                  v-model.number="draft.transition.kenBurnsDurationSeconds"
                  type="range"
                  min="5"
                  max="120"
                  step="5"
                  aria-labelledby="l-kb"
                />
                <label class="unit">
                  <input v-model.number="draft.transition.kenBurnsDurationSeconds" type="number" min="5" max="600" />
                  Sek.
                </label>
              </div>
            </div>
          </section>

          <!-- Display -->
          <section class="group" aria-labelledby="h-display">
            <h2 id="h-display">Darstellung</h2>
            <fieldset class="field">
              <legend>Fotos, die nicht zum Bildschirm passen</legend>
              <div class="fit-options">
                <label v-for="o in fitOptions" :key="o.value" class="fit-option" :class="`fit-${o.value}`">
                  <input v-model="draft.display.fit" type="radio" name="fit" :value="o.value" />
                  <span class="fit-sample" aria-hidden="true"><i /></span>
                  <span class="fit-text">
                    <strong>{{ o.label }}</strong>
                    <small>{{ o.hint }}</small>
                  </span>
                </label>
              </div>
            </fieldset>
            <div class="row">
              <label class="field">
                <span>Hintergrundfarbe</span>
                <span class="color">
                  <input v-model="draft.display.backgroundColor" type="color" />
                  <code>{{ draft.display.backgroundColor }}</code>
                </span>
              </label>
              <label class="field">
                <span>Bildgröße</span>
                <select v-model="draft.display.thumbnailSize">
                  <option value="xl">Groß, 1280 px (empfohlen)</option>
                  <option value="m">Klein, 320 px (spart Bandbreite)</option>
                </select>
              </label>
            </div>
          </section>

          <!-- Video -->
          <section class="group" aria-labelledby="h-video">
            <h2 id="h-video">Videos</h2>
            <label class="check">
              <input v-model="draft.video.enabled" type="checkbox" />
              <span>Videos aus dem Album abspielen</span>
            </label>
            <template v-if="draft.video.enabled">
              <label class="check">
                <input v-model="draft.video.muted" type="checkbox" />
                <span>Ton aus</span>
              </label>
              <label class="check">
                <input v-model="videoLimited" type="checkbox" />
                <span>Lange Videos nach einer festen Zeit beenden</span>
              </label>
              <label v-if="videoLimited" class="field nested">
                <span>Höchstens</span>
                <span class="unit">
                  <input v-model.number="videoLimit" type="number" min="5" max="3600" />
                  Sek.
                </span>
              </label>
              <fieldset class="field">
                <legend>Videos, die das Gerät nicht abspielen kann</legend>
                <div class="segmented">
                  <label>
                    <input v-model="draft.video.skipUnsupported" type="radio" name="unsupported" :value="true" />
                    <span>Überspringen</span>
                  </label>
                  <label>
                    <input v-model="draft.video.skipUnsupported" type="radio" name="unsupported" :value="false" />
                    <span>Standbild zeigen</span>
                  </label>
                </div>
              </fieldset>
            </template>
          </section>

          <!-- Overlay -->
          <section class="group" aria-labelledby="h-overlay">
            <h2 id="h-overlay">Einblendungen</h2>
            <p class="intro">Wähle, was eingeblendet wird und wie es angeordnet ist.</p>
            <div class="checks-grid">
              <label v-for="o in overlayOptions" :key="o.key" class="check">
                <input v-model="draft.overlay[o.key]" type="checkbox" />
                <span>{{ o.label }}</span>
              </label>
            </div>
            <fieldset class="field">
              <legend>Layout</legend>
              <div class="fit-options layouts">
                <label v-for="o in layoutOptions" :key="o.value" class="fit-option">
                  <input v-model="draft.overlay.layout" type="radio" name="layout" :value="o.value" />
                  <span class="layout-sample" :class="`sample-${o.value}`" aria-hidden="true"><b /><i /></span>
                  <span class="fit-text">
                    <strong>{{ o.label }}</strong>
                    <small>{{ o.hint }}</small>
                  </span>
                </label>
              </div>
            </fieldset>
            <p v-if="overlayEmpty" class="intro">Das Layout ist erst zu sehen, wenn oben mindestens eine Angabe eingeschaltet ist.</p>
            <fieldset class="field">
              <legend>Größe der Einblendungen</legend>
              <div class="segmented">
                <label v-for="o in sizeOptions" :key="o.value">
                  <input v-model="draft.overlay.size" type="radio" name="overlay-size" :value="o.value" />
                  <span>{{ o.label }}</span>
                </label>
              </div>
            </fieldset>
            <fieldset class="field">
              <legend>Countdown bis zum nächsten Foto</legend>
              <div class="segmented">
                <label v-for="o in countdownOptions" :key="o.value">
                  <input v-model="draft.overlay.countdown" type="radio" name="countdown" :value="o.value" />
                  <span>{{ o.label }}</span>
                </label>
              </div>
            </fieldset>
            <p class="intro">
              Die Linie läuft am unteren Rand, Ring und Sekunden stehen beim Layout „Dezent“ unten rechts, sonst oben
              rechts. Bei Videos ist der Countdown ausgeblendet.
            </p>
            <label class="check">
              <input v-model="draft.overlay.debug" type="checkbox" />
              <span>Debug-Infos auf dem Bilderrahmen anzeigen</span>
            </label>
            <p v-if="draft.overlay.debug" class="intro">
              Oben links erscheint ein Feld mit Infos zum Gerät: ob die Diashow nach einem Neustart fortgesetzt wurde,
              die aktuelle Position und wann sie zuletzt gespeichert wurde. Der Bilderrahmen übernimmt die Einstellung
              nach wenigen Sekunden.
            </p>
          </section>

          <!-- Night -->
          <section class="group" aria-labelledby="h-night">
            <h2 id="h-night">Nachtruhe</h2>
            <label class="check">
              <input v-model="draft.night.enabled" type="checkbox" />
              <span>Bilderrahmen nachts dunkel schalten</span>
            </label>
            <template v-if="draft.night.enabled">
              <div class="times nested">
                <label class="field">
                  <span>Von</span>
                  <input v-model="draft.night.start" type="time" required />
                </label>
                <label class="field">
                  <span>Bis</span>
                  <input v-model="draft.night.end" type="time" required />
                </label>
              </div>
              <label class="check">
                <input v-model="draft.night.clock" type="checkbox" />
                <span>Nachts eine gedimmte Uhr anzeigen</span>
              </label>
              <p class="intro">
                In dieser Zeit pausiert die Diashow, und der Bildschirm wird schwarz. Danach geht es mit dem nächsten Foto
                weiter. Die Hintergrundbeleuchtung bleibt an, sie lässt sich nur am Gerät selbst abschalten. Die Vorschau
                zeigt die Nachtruhe nicht.
              </p>
              <p v-if="status?.timeZone" class="intro">
                Es gilt die Uhrzeit des Servers, gerade <strong>{{ serverTime }} Uhr</strong> ({{ status.timeZone }}).
              </p>
              <p v-else-if="status" class="intro">
                Auf dem Server ist keine Zeitzone eingestellt (UTC). Deshalb gilt die Zeitzone des Anzeigegeräts. Wie du
                sie auf dem Server einstellst, steht in der README unter Konfiguration.
              </p>
            </template>
          </section>

          <!-- Sync & cache -->
          <section class="group" aria-labelledby="h-sync">
            <h2 id="h-sync">Aktualisierung und Speicher</h2>
            <label class="field">
              <span>Album prüfen alle</span>
              <span class="unit">
                <input v-model.number="draft.sync.intervalMinutes" type="number" min="1" max="1440" />
                Minuten
              </span>
            </label>
            <label class="check">
              <input v-model="draft.cache.metadataEnabled" type="checkbox" />
              <span>Fotoliste lokal merken, damit der Bilderrahmen auch läuft, wenn das NAS kurz weg ist</span>
            </label>
            <label class="check">
              <input v-model="draft.cache.mediaEnabled" type="checkbox" />
              <span>Fotos zusätzlich auf diesem Server zwischenspeichern</span>
            </label>
            <p class="intro nested">
              Das Album wird nicht im Voraus kopiert. Gespeichert wird nur eine verkleinerte Fassung der Fotos, die ein
              Bilderrahmen abruft, bis zur eingestellten Größe. Danach weichen die am längsten nicht gezeigten Fotos.
              Originale und Videos bleiben auf dem NAS. Das entlastet das NAS, und bereits gespeicherte Fotos laufen
              weiter, wenn es kurz weg ist.
            </p>
            <div v-if="draft.cache.mediaEnabled" class="field nested">
              <label class="unit">
                Höchstens
                <input v-model.number="draft.cache.maxSizeMb" type="number" min="16" max="20480" />
                MB
              </label>
            </div>
            <div v-if="status" class="actions">
              <button type="button" class="btn" :disabled="clearingCache || !status.cache.files" @click="clearCache">
                Bild-Cache leeren
              </button>
              <span class="muted">{{ status.cache.files }} Dateien, {{ formatBytes(status.cache.sizeBytes) }}</span>
            </div>
          </section>

          <!-- System -->
          <section v-if="status" class="group" aria-labelledby="h-system">
            <h2 id="h-system">System</h2>
            <dl class="facts">
              <div>
                <dt>Zustand</dt>
                <dd :class="status.status === 'ok' ? 'good' : 'warn'">
                  {{ status.status === 'ok' ? 'Läuft' : 'Eingeschränkt' }}
                </dd>
              </div>
              <div>
                <dt>Synology</dt>
                <dd :class="allConnected ? 'good' : 'warn'">
                  {{ allConnected ? 'Verbunden' : 'Nicht alle Alben erreichbar' }}
                </dd>
              </div>
              <div>
                <dt>Medien</dt>
                <dd>{{ status.mediaCount }}</dd>
              </div>
              <div>
                <dt>Läuft seit</dt>
                <dd>{{ formatUptime(status.uptimeSeconds) }}</dd>
              </div>
              <div>
                <dt>Speicher</dt>
                <dd>{{ status.memoryRssMb }} MB</dd>
              </div>
              <div>
                <dt>Version</dt>
                <dd>{{ status.version }}</dd>
              </div>
            </dl>
            <details class="errors">
              <summary>
                Letzte Fehler und Warnungen
                <span class="muted">({{ status.recentErrors.length }})</span>
              </summary>
              <p v-if="!status.recentErrors.length" class="muted">Keine seit dem letzten Start.</p>
              <ol v-else>
                <li v-for="(e, i) in status.recentErrors" :key="i">
                  <time>{{ dateTime.format(new Date(e.at)) }}</time>
                  <span>{{ e.message }}</span>
                </li>
              </ol>
            </details>
          </section>
        </main>
      </div>

      <!-- Save bar -->
      <Transition name="savebar">
        <div v-if="dirty || saveErrors.length" class="savebar" role="region" aria-label="Ungespeicherte Änderungen">
          <div class="savebar-inner">
            <div class="savebar-text">
              <template v-if="saveErrors.length">
                <strong>Nicht gespeichert:</strong>
                <ul>
                  <li v-for="e in saveErrors" :key="e">{{ e }}</li>
                </ul>
              </template>
              <template v-else>Du hast ungespeicherte Änderungen.</template>
            </div>
            <button type="button" class="btn ghost" :disabled="saving" @click="discard">Verwerfen</button>
            <button type="button" class="btn primary" :disabled="saving" @click="save">
              {{ saving ? 'Speichere …' : 'Änderungen speichern' }}
            </button>
          </div>
        </div>
      </Transition>

      <Transition name="toast">
        <p v-if="notice" class="toast" role="status">{{ notice }}</p>
      </Transition>
    </template>

    <p v-else-if="loadError" class="load-error">Die Einstellungen konnten nicht geladen werden: {{ loadError }}</p>
  </div>
</template>
