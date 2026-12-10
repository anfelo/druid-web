<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Divider from 'primevue/divider'
import DiagramImportDialog from './DiagramImportDialog.vue'
import { useEditorStore } from '../editor/store'
import { isText, type ToolId } from '../core/scene/types'

const store = useEditorStore()

type ToolButton = {
  id: ToolId
  label: string
  shortcut: string
  icon: string
  section: 'nav' | 'draw'
}

const tools: ToolButton[] = [
  { id: 'hand', label: 'Hand (pan)', shortcut: 'H', icon: 'hand', section: 'nav' },
  { id: 'select', label: 'Selection', shortcut: '1', icon: 'pi pi-arrow-up-left', section: 'nav' },
  { id: 'rect', label: 'Rectangle', shortcut: '2', icon: 'pi pi-stop', section: 'draw' },
  { id: 'diamond', label: 'Diamond', shortcut: '3', icon: 'diamond', section: 'draw' },
  { id: 'ellipse', label: 'Ellipse', shortcut: '4', icon: 'pi pi-circle', section: 'draw' },
  { id: 'arrow', label: 'Arrow', shortcut: '5', icon: 'pi pi-arrow-up-right', section: 'draw' },
  { id: 'line', label: 'Line', shortcut: '6', icon: 'pi pi-minus', section: 'draw' },
  { id: 'text', label: 'Text', shortcut: '7', icon: 'pi pi-text', section: 'draw' },
  { id: 'pen', label: 'Pen', shortcut: '8', icon: 'pi pi-pencil', section: 'draw' },
]

const navTools = tools.filter((t) => t.section === 'nav')
const drawTools = tools.filter((t) => t.section === 'draw')

const canvasHint = computed(() => {
  if (store.editingTextId) return null
  if (store.activeTool === 'text') {
    return {
      kind: 'tip' as const,
      text: 'Tip: you can also add text by double-clicking anywhere with the selection tool.',
    }
  }
  if (store.selectedIds.length === 1) {
    const el = store.elements.find((e) => e.id === store.selectedIds[0])
    if (el && isText(el)) {
      return { kind: 'edit' as const }
    }
  }
  return { kind: 'pan' as const }
})

function selectTool(id: ToolId) {
  store.setActiveTool(id)
}

const diagramDialogVisible = ref(false)
</script>

<template>
  <div class="toolbar-layer">
    <div class="excal-toolbar" role="toolbar" aria-label="Drawing tools">
      <div class="tool-group">
        <Button
          v-for="tool in navTools"
          :key="tool.id"
          type="button"
          text
          :aria-label="`${tool.label} (${tool.shortcut})`"
          :aria-pressed="store.activeTool === tool.id"
          :class="['tool-btn', { 'is-active': store.activeTool === tool.id }]"
          v-tooltip.bottom="`${tool.label} — ${tool.shortcut}`"
          @click="selectTool(tool.id)"
        >
          <span class="tool-face">
            <!-- Slim stroke hand to match PrimeIcons weight; Mac open-hand pose -->
            <svg
              v-if="tool.id === 'hand'"
              class="tool-hand"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M8 13.2V8.4a1.1 1.1 0 0 1 2.2 0v4.2"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M10.2 12.2V6.3a1.1 1.1 0 0 1 2.2 0v5.6"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M12.4 11.9V7.1a1.1 1.1 0 0 1 2.2 0V13"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M14.6 12.6V9.4a1.1 1.1 0 0 1 2.2 0v4.3a4.9 4.9 0 0 1-4.9 4.9h-.35a5 5 0 0 1-3.85-1.8L5.6 14.4a1.25 1.25 0 0 1 1.9-1.65l1.4 1.35"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M8 11.4V9.6a1.1 1.1 0 1 0-2.2 0V14.2"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <i v-else :class="tool.icon" aria-hidden="true" />
            <span class="shortcut">{{ tool.shortcut }}</span>
          </span>
        </Button>
      </div>

      <Divider layout="vertical" class="tool-divider" />

      <div class="tool-group">
        <Button
          v-for="tool in drawTools"
          :key="tool.id"
          type="button"
          text
          :aria-label="`${tool.label} (${tool.shortcut})`"
          :aria-pressed="store.activeTool === tool.id"
          :class="['tool-btn', { 'is-active': store.activeTool === tool.id }]"
          v-tooltip.bottom="`${tool.label} — ${tool.shortcut}`"
          @click="selectTool(tool.id)"
        >
          <span class="tool-face">
            <svg
              v-if="tool.id === 'diamond'"
              class="tool-diamond"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M13.2 3.6
                   L20.4 10.8
                   Q21.6 12 20.4 13.2
                   L13.2 20.4
                   Q12 21.6 10.8 20.4
                   L3.6 13.2
                   Q2.4 12 3.6 10.8
                   L10.8 3.6
                   Q12 2.4 13.2 3.6
                   Z"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
            </svg>
            <i v-else :class="tool.icon" aria-hidden="true" />
            <span class="shortcut">{{ tool.shortcut }}</span>
          </span>
        </Button>
        <Button
          type="button"
          text
          aria-label="Text to Diagram"
          aria-haspopup="dialog"
          class="tool-btn"
          v-tooltip.bottom="'Text to Diagram'"
          @click="diagramDialogVisible = true"
        >
          <span class="tool-face">
            <i class="pi pi-sitemap" aria-hidden="true" />
          </span>
        </Button>
      </div>
    </div>

    <DiagramImportDialog v-model:visible="diagramDialogVisible" />

    <p v-if="canvasHint?.kind === 'tip'" class="canvas-hint">
      {{ canvasHint.text }}
    </p>
    <p v-else-if="canvasHint?.kind === 'edit'" class="canvas-hint">
      Double-click or press
      <kbd>Enter</kbd>
      to edit text.
    </p>
    <p v-else-if="canvasHint?.kind === 'pan'" class="canvas-hint">
      To move canvas, hold
      <kbd>Scroll wheel</kbd>
      or
      <kbd>Space</kbd>
      while dragging, or use the hand tool.
    </p>
  </div>
</template>

<style scoped>
.toolbar-layer {
  position: absolute;
  top: 1rem;
  left: 50%;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  pointer-events: none;
}

.excal-toolbar {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0.28rem 0.38rem;
  background: var(--surface-card, #ffffff);
  border: 1px solid var(--surface-border, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  box-shadow:
    0 1px 0 color-mix(in srgb, var(--text-color, #000) 4%, transparent),
    0 8px 24px color-mix(in srgb, #000 18%, transparent);
}

.tool-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.tool-divider {
  height: 1.55rem;
  margin: 0 4px;
}

.tool-divider :deep(.p-divider-content),
.tool-divider.p-divider-vertical::before {
  border-left-color: var(--surface-border, rgba(0, 0, 0, 0.12));
}

.tool-btn.p-button {
  position: relative;
  width: 2.4rem;
  height: 2.4rem;
  padding: 0;
  color: var(--text-color, #1b1b1f);
  border: none;
  border-radius: 8px;
}

.tool-btn :deep(.p-button-label) {
  display: none;
}

.tool-face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.tool-face > i {
  font-size: 1.05rem;
  line-height: 1;
}

.tool-hand {
  width: 1.35rem;
  height: 1.35rem;
  display: block;
}

.tool-diamond {
  width: 1.05rem;
  height: 1.05rem;
  display: block;
}

.tool-btn.is-active {
  background: var(--surface-100, #e8e8ec) !important;
  color: var(--text-color, #111) !important;
}

.tool-btn:not(.is-active):hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.05)) !important;
}

.shortcut {
  position: absolute;
  right: 4px;
  bottom: 3px;
  font-size: 0.56rem;
  line-height: 1;
  color: var(--text-color-secondary, rgba(0, 0, 0, 0.32));
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  user-select: none;
}

.canvas-hint {
  pointer-events: none;
  margin: 0;
  font-size: 0.78rem;
  color: var(--text-color-secondary, rgba(55, 55, 60, 0.52));
  text-align: center;
  max-width: 38rem;
  line-height: 1.45;
}

.canvas-hint kbd {
  display: inline-block;
  padding: 0.08rem 0.35rem;
  margin: 0 0.08rem;
  border: 1px solid var(--surface-border, rgba(0, 0, 0, 0.12));
  border-radius: 6px;
  background: color-mix(in srgb, var(--surface-card, #fff) 80%, transparent);
  font-family: inherit;
  font-size: 0.72rem;
  color: var(--text-color-secondary, rgba(40, 40, 45, 0.72));
}
</style>
