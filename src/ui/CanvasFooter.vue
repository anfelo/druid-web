<script setup lang="ts">
import Button from 'primevue/button'
import { useEditorStore } from '../editor/store'

const store = useEditorStore()

function zoomOut() {
  store.zoomBy(1 / 1.1)
}

function zoomIn() {
  store.zoomBy(1.1)
}

function resetZoom() {
  store.setZoomPercent(100)
}
</script>

<template>
  <div class="canvas-footer" aria-label="Canvas controls">
    <div class="footer-bar" role="group" aria-label="Zoom">
      <Button
        type="button"
        text
        class="footer-btn"
        aria-label="Zoom out"
        v-tooltip.top="'Zoom out'"
        @click="zoomOut"
      >
        <span class="btn-face">
          <i class="pi pi-minus" aria-hidden="true" />
        </span>
      </Button>
      <button
        type="button"
        class="zoom-label"
        :aria-label="`Zoom ${store.zoomPercent} percent. Click to reset`"
        v-tooltip.top="'Reset zoom'"
        @click="resetZoom"
      >
        {{ store.zoomPercent }}%
      </button>
      <Button
        type="button"
        text
        class="footer-btn"
        aria-label="Zoom in"
        v-tooltip.top="'Zoom in'"
        @click="zoomIn"
      >
        <span class="btn-face">
          <i class="pi pi-plus" aria-hidden="true" />
        </span>
      </Button>
    </div>

    <div class="footer-bar" role="group" aria-label="History">
      <Button
        type="button"
        text
        class="footer-btn"
        aria-label="Undo"
        :disabled="!store.canUndo"
        v-tooltip.top="'Undo (⌘Z)'"
        @click="store.undo()"
      >
        <span class="btn-face">
          <i class="pi pi-undo" aria-hidden="true" />
        </span>
      </Button>
      <Button
        type="button"
        text
        class="footer-btn"
        aria-label="Redo"
        :disabled="!store.canRedo"
        v-tooltip.top="'Redo (⌘⇧Z)'"
        @click="store.redo()"
      >
        <span class="btn-face redo-icon">
          <i class="pi pi-undo" aria-hidden="true" />
        </span>
      </Button>
    </div>
  </div>
</template>

<style scoped>
.canvas-footer {
  position: absolute;
  left: 1rem;
  bottom: 1rem;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  pointer-events: none;
}

.footer-bar {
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

.footer-btn.p-button {
  position: relative;
  width: 2.4rem;
  height: 2.4rem;
  padding: 0;
  color: var(--text-color, #1b1b1f);
  border: none;
  border-radius: 8px;
}

.footer-btn :deep(.p-button-label) {
  display: none;
}

.btn-face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.btn-face > i {
  font-size: 1.05rem;
  line-height: 1;
}

.redo-icon {
  transform: scaleX(-1);
}

.footer-btn:not(:disabled):hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.05)) !important;
}

.footer-btn:disabled {
  opacity: 0.35;
}

.zoom-label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.8rem;
  height: 2.4rem;
  margin: 0;
  padding: 0 0.2rem;
  border: none;
  background: transparent;
  color: var(--text-color, #1b1b1f);
  font: inherit;
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  border-radius: 8px;
}

.zoom-label:hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.05));
}
</style>
