<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Menu from 'primevue/menu'
import SelectButton from 'primevue/selectbutton'
import type { MenuItem } from 'primevue/menuitem'
import { useScenesStore } from '../editor/scenesStore'
import { useThemeStore, type ThemePreference } from '../editor/themeStore'
import logoUrl from '../assets/logo.svg'

const STORAGE_KEY = 'druid.scenesSidebarOpen'

const scenes = useScenesStore()
const theme = useThemeStore()

const themeOptions: { value: ThemePreference; icon: string; label: string }[] = [
  { value: 'light', icon: 'pi pi-sun', label: 'Light' },
  { value: 'dark', icon: 'pi pi-moon', label: 'Dark' },
  { value: 'system', icon: 'pi pi-desktop', label: 'System' },
]

const themePreference = computed({
  get: () => theme.preference,
  set: (value: ThemePreference) => theme.setPreference(value),
})

const open = ref(localStorage.getItem(STORAGE_KEY) !== '0')
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
const renameInput = ref<{ $el: HTMLInputElement } | null>(null)
const menu = ref<{ toggle: (event: Event) => void } | null>(null)
const menuItems = ref<MenuItem[]>([])

const items = computed(() => scenes.sortedList)

watch(open, (value) => {
  localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
})

onMounted(() => {
  void scenes.init()
})

function toggle() {
  open.value = !open.value
}

async function onCreate() {
  await scenes.createScene('Untitled')
}

async function onOpen(id: string) {
  if (renamingId.value) return
  await scenes.openScene(id)
}

function startRename(id: string, name: string) {
  renamingId.value = id
  renameDraft.value = name
  void nextTick(() => {
    const el = renameInput.value?.$el as HTMLInputElement | undefined
    el?.focus()
    el?.select()
  })
}

async function commitRename() {
  const id = renamingId.value
  if (!id) return
  const name = renameDraft.value
  renamingId.value = null
  await scenes.renameScene(id, name)
}

function cancelRename() {
  renamingId.value = null
}

async function onDelete(id: string) {
  if (!confirm('Delete this scene?')) return
  await scenes.removeScene(id)
}

async function onDuplicate(id: string) {
  await scenes.duplicateScene(id)
}

function openSceneMenu(event: Event, scene: { id: string; name: string }) {
  event.stopPropagation()
  event.preventDefault()
  menuItems.value = [
    {
      label: 'Duplicate',
      icon: 'pi pi-copy',
      command: () => {
        void onDuplicate(scene.id)
      },
    },
    {
      label: 'Edit',
      icon: 'pi pi-pencil',
      command: () => {
        startRename(scene.id, scene.name)
      },
    },
    {
      label: 'Delete',
      icon: 'pi pi-trash',
      class: 'scene-menu-danger',
      command: () => {
        void onDelete(scene.id)
      },
    },
  ]
  menu.value?.toggle(event)
}

function formatTime(ts: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(ts)
}
</script>

<template>
  <div class="scenes-shell" :class="{ collapsed: !open }">
    <aside v-if="open" class="scenes-sidebar" aria-label="Scenes">
      <div class="sidebar-header">
        <div class="brand">
          <img class="brand-logo" :src="logoUrl" alt="" width="28" height="28" />
          <span>Druid</span>
        </div>
        <Button
          icon="pi pi-plus"
          text
          class="header-btn icon-btn"
          aria-label="New scene"
          v-tooltip.bottom="'New scene'"
          @click="onCreate"
        />
      </div>

      <div class="scene-list" role="list">
        <button
          v-for="scene in items"
          :key="scene.id"
          type="button"
          class="scene-item"
          :class="{ active: scene.id === scenes.activeId }"
          role="listitem"
          @click="onOpen(scene.id)"
          @dblclick="startRename(scene.id, scene.name)"
        >
          <div class="scene-main">
            <InputText
              v-if="renamingId === scene.id"
              ref="renameInput"
              v-model="renameDraft"
              class="rename-input"
              @click.stop
              @keydown.enter.prevent="commitRename"
              @keydown.escape.prevent="cancelRename"
              @blur="commitRename"
            />
            <span v-else class="scene-name">{{ scene.name }}</span>
            <span class="scene-time">{{ formatTime(scene.updatedAt) }}</span>
          </div>
          <Button
            icon="pi pi-ellipsis-v"
            text
            size="small"
            class="icon-btn menu-btn"
            aria-label="Scene actions"
            aria-haspopup="true"
            @click="openSceneMenu($event, scene)"
          />
        </button>
      </div>

      <Menu ref="menu" :model="menuItems" popup class="scene-context-menu" />

      <section class="preferences" aria-label="Preferences">
        <h2 class="preferences-title">Preferences</h2>
        <div class="theme-row">
          <span id="theme-label" class="theme-label">Theme</span>
          <SelectButton
            v-model="themePreference"
            :options="themeOptions"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            aria-labelledby="theme-label"
            class="theme-select"
          >
            <template #option="{ option }">
              <i :class="option.icon" aria-hidden="true" />
            </template>
          </SelectButton>
        </div>
      </section>

      <div class="sidebar-footer">
        <p class="sidebar-status">
          <span v-if="scenes.saving">Saving…</span>
          <span v-else-if="scenes.ready">Saved locally</span>
          <span v-else>Loading…</span>
        </p>
        <Button
          label="Hide"
          icon="pi pi-chevron-left"
          text
          size="small"
          class="collapse-btn"
          aria-label="Collapse scenes panel"
          @click="toggle"
        />
      </div>
    </aside>

    <Button
      v-else
      class="expand-btn"
      icon="pi pi-bars"
      label="Scenes"
      aria-label="Open scenes panel"
      aria-expanded="false"
      @click="toggle"
    />
  </div>
</template>

<style scoped>
.scenes-shell {
  flex-shrink: 0;
  height: 100%;
  position: relative;
  z-index: 15;
}

.scenes-shell.collapsed {
  width: 0;
  overflow: visible;
}

.scenes-sidebar {
  width: 220px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: color-mix(in srgb, var(--surface-card, #fff) 96%, transparent);
  border-right: 1px solid var(--surface-border, rgba(0, 0, 0, 0.08));
  color: var(--text-color, #1a1a1a);
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  padding: 0.85rem 0.5rem 0.55rem 0.75rem;
  border-bottom: 1px solid var(--surface-border, rgba(0, 0, 0, 0.06));
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
  font-family: Excalifont, 'Shantell Sans', cursive;
  font-weight: 400;
  font-size: 1.4rem;
  line-height: 1;
  color: var(--text-color, #1a1a1a);
}

.brand-logo {
  width: 1.75rem;
  height: 1.75rem;
  flex-shrink: 0;
  object-fit: contain;
  display: block;
}

:global(html[data-theme='dark'] .brand-logo) {
  filter: brightness(2.8) saturate(0.65);
}

.header-btn {
  flex-shrink: 0;
}

.icon-btn.p-button {
  width: 2rem;
  height: 2rem;
  padding: 0;
  border-radius: 6px;
}

.icon-btn.p-button.p-button-sm {
  width: 1.85rem;
  height: 1.85rem;
}

.scene-list {
  flex: 1;
  overflow: auto;
  padding: 0.4rem;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.scene-item {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  border-radius: 8px;
  padding: 0.45rem 0.45rem 0.45rem 0.55rem;
  cursor: pointer;
  color: inherit;
  font: inherit;
}

.scene-item:hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.04));
}

.scene-item.active {
  background: var(--surface-100, #e8e8ec);
}

.scene-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.scene-name {
  font-size: 0.85rem;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.scene-time {
  font-size: 0.68rem;
  color: var(--text-color-secondary, #888);
}

.menu-btn {
  flex-shrink: 0;
  opacity: 0.35;
  margin-right: 0.2rem;
}

.scene-item:hover .menu-btn,
.scene-item.active .menu-btn {
  opacity: 1;
}

.rename-input {
  width: 100%;
  font-size: 0.85rem;
  padding: 0.15rem 0.35rem;
}

.preferences {
  padding: 0.75rem 0.7rem 0.65rem;
  border-top: 1px solid var(--surface-border, rgba(0, 0, 0, 0.06));
}

.preferences-title {
  margin: 0 0 0.65rem;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-color-secondary, #888);
}

.theme-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.theme-label {
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--text-color, #1a1a1a);
}

.theme-select.p-selectbutton {
  display: inline-flex;
  padding: 2px;
  gap: 1px;
  border: 1px solid var(--surface-border, rgba(0, 0, 0, 0.12));
  border-radius: 8px;
  background: var(--surface-50, rgba(0, 0, 0, 0.03));
  overflow: hidden;
}

.theme-select :deep(.p-button) {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 2rem;
  height: 2rem;
  min-width: 2rem;
  padding: 0 !important;
  margin: 0;
  border: none !important;
  border-radius: 6px !important;
  background: transparent !important;
  color: var(--text-color-secondary, #888) !important;
  box-shadow: none !important;
}

.theme-select :deep(.p-button:first-of-type),
.theme-select :deep(.p-button:last-of-type) {
  border-radius: 6px !important;
}

.theme-select :deep(.p-button i) {
  display: block;
  font-size: 0.9rem;
  line-height: 1;
  width: 1em;
  height: 1em;
  margin: 0;
  text-align: center;
}

.theme-select :deep(.p-button.p-highlight) {
  background: var(--surface-200, #e2e8f0) !important;
  color: var(--text-color, #1a1a1a) !important;
}

.theme-select :deep(.p-button:not(.p-highlight):not(:disabled):hover) {
  background: var(--surface-hover, rgba(0, 0, 0, 0.06)) !important;
  color: var(--text-color, #1a1a1a) !important;
}

.sidebar-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  padding: 0.4rem 0.45rem 0.45rem 0.65rem;
  border-top: 1px solid var(--surface-border, rgba(0, 0, 0, 0.06));
}

.sidebar-status {
  margin: 0;
  font-size: 0.68rem;
  color: var(--text-color-secondary, #888);
}

.expand-btn {
  position: absolute;
  top: 1rem;
  left: 0.75rem;
  z-index: 25;
  border-radius: 8px !important;
  background: color-mix(in srgb, var(--surface-card, #fff) 96%, transparent) !important;
  border: 1px solid var(--surface-border, rgba(0, 0, 0, 0.1)) !important;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
  color: var(--text-color, #1a1a1a) !important;
}

.collapse-btn {
  flex-shrink: 0;
  color: var(--text-color, #1a1a1a) !important;
  border-radius: 6px !important;
}
</style>
