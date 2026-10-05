<script setup lang="ts">
import { computed, ref } from 'vue'
import Panel from 'primevue/panel'
import ColorPicker from 'primevue/colorpicker'
import Checkbox from 'primevue/checkbox'
import Slider from 'primevue/slider'
import SelectButton from 'primevue/selectbutton'
import Dropdown from 'primevue/dropdown'
import { TEXT_FONT_OPTIONS } from '../core/text/fonts'
import type { TextAlign } from '../core/scene/types'
import Button from 'primevue/button'
import Divider from 'primevue/divider'
import { useEditorStore } from '../editor/store'
import { isText } from '../core/scene/types'
import ExportImageDialog from './ExportImageDialog.vue'

const store = useEditorStore()
const exportOpen = ref(false)

const hasSelection = computed(() => store.selectedIds.length > 0)
const selectedIsText = computed(() => {
  const els = store.selectedElements
  return els.length === 1 && isText(els[0])
})

function toPicker(hex: string): string {
  return hex.replace(/^#/, '')
}

function fromPicker(value: string): string {
  return value.startsWith('#') ? value : `#${value}`
}

const strokeColor = computed({
  get: () => toPicker(store.defaults.strokeColor),
  set: (v: string) => store.setDefaults({ strokeColor: fromPicker(v) }),
})

const fillEnabled = computed({
  get: () => store.defaults.fillColor !== null,
  set: (v: boolean) =>
    store.setDefaults({
      fillColor: v ? store.defaults.fillColor || '#c8d6c0' : null,
    }),
})

const fillColor = computed({
  get: () => toPicker(store.defaults.fillColor || '#c8d6c0'),
  set: (v: string) => store.setDefaults({ fillColor: fromPicker(v) }),
})

const strokeWidth = computed({
  get: () => store.defaults.strokeWidth,
  set: (v: number | number[]) =>
    store.setDefaults({ strokeWidth: Array.isArray(v) ? v[0] : v }),
})

const alignmentOptions = [
  { label: 'Left', value: 'start' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'end' },
]
const textAlign = computed({
  get: () => store.defaults.textAlign ?? 'start',
  set: (value: TextAlign) => store.setDefaults({ textAlign: value }),
})

const fontFamily = computed({
  get: () => store.defaults.fontFamily,
  set: (value: string) => store.setDefaults({ fontFamily: value }),
})

const fontSize = computed({
  get: () => store.defaults.fontSize,
  set: (v: number | number[]) =>
    store.setDefaults({ fontSize: Array.isArray(v) ? v[0] : v }),
})
</script>

<template>
  <aside class="panel-shell">
    <Panel header="Style" :toggleable="false" class="style-panel">
      <div class="field">
        <div class="field-label">
          <span>Stroke</span>
          <span class="swatch" :style="{ background: store.defaults.strokeColor }" />
        </div>
        <ColorPicker v-model="strokeColor" format="hex" :base-z-index="1300" append-to="body" />
      </div>

      <div v-if="!selectedIsText && store.activeTool !== 'text'" class="field">
        <div class="field-row">
          <div class="checkbox-row">
            <Checkbox v-model="fillEnabled" binary input-id="fill-enabled" />
            <label for="fill-enabled">Fill</label>
          </div>
          <span
            class="swatch"
            :class="{ muted: !fillEnabled }"
            :style="{ background: fillEnabled ? fromPicker(fillColor) : 'transparent' }"
          />
        </div>
        <ColorPicker
          v-model="fillColor"
          format="hex"
          :disabled="!fillEnabled"
          :base-z-index="1300"
          append-to="body"
        />
      </div>

      <div v-if="!selectedIsText && store.activeTool !== 'text'" class="field">
        <div class="field-label">
          <span>Stroke width</span>
          <span class="value">{{ strokeWidth }}px</span>
        </div>
        <Slider v-model="strokeWidth" :min="1" :max="16" :step="1" />
      </div>

      <div v-if="selectedIsText || store.activeTool === 'text'" class="field">
        <label for="text-font" class="field-label">Font</label>
        <Dropdown v-model="fontFamily" input-id="text-font" :options="TEXT_FONT_OPTIONS"
          option-label="label" option-value="value" aria-label="Text font" />
      </div>

      <div v-if="selectedIsText || store.activeTool === 'text'" class="field">
        <div class="field-label">
          <span>Font size</span>
          <span class="value">{{ fontSize }}px</span>
        </div>
        <Slider v-model="fontSize" :min="12" :max="64" :step="1" />
      </div>

      <div v-if="selectedIsText || store.activeTool === 'text'" class="field">
        <div class="field-label"><span>Text alignment</span></div>
        <SelectButton v-model="textAlign" class="text-alignment" :options="alignmentOptions" option-label="label"
          option-value="value" :allow-empty="false" aria-label="Text alignment" />
        <Button v-if="selectedIsText" label="Auto width" text
          @click="store.autoSizeSelectedText()" />
      </div>

      <Divider />

      <Button
        v-if="hasSelection"
        label="Export Image"
        icon="pi pi-download"
        outlined
        class="w-full"
        @click="exportOpen = true"
      />

      <Button
        v-if="hasSelection"
        label="Delete"
        icon="pi pi-trash"
        severity="danger"
        outlined
        class="w-full"
        @click="store.deleteSelected()"
      />

    <p class="hint">
      <i class="pi pi-info-circle" />
      Shortcuts 1–6 tools · H hand · Space pan · Del delete · Esc clear
    </p>
    </Panel>

    <ExportImageDialog v-model:visible="exportOpen" />
  </aside>
</template>

<style scoped>
.panel-shell {
  position: fixed;
  top: 5.5rem;
  right: 1rem;
  bottom: 1rem;
  width: 240px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: color-mix(in srgb, var(--surface-card, #fff) 94%, transparent);
  border: 1px solid var(--surface-border, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  box-shadow:
    0 1px 0 color-mix(in srgb, var(--text-color, #000) 4%, transparent),
    0 8px 24px color-mix(in srgb, #000 18%, transparent);
  backdrop-filter: blur(10px);
  overflow: auto;
}

.style-panel {
  border: none;
  border-radius: 12px;
  background: transparent;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.style-panel :deep(.p-panel-header) {
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--surface-border);
  padding: 0.9rem 1rem;
  font-size: 0.75rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-color-secondary);
}

.style-panel :deep(.p-toggleable-content) {
  min-height: 0;
  overflow-y: auto;
}

.text-alignment {
  display: flex;
}

.text-alignment :deep(.p-button) {
  flex: 1;
  padding: 0.5rem 0.3rem;
  font-size: 0.8rem;
}

.style-panel :deep(.p-panel-content) {
  background: transparent;
  border: none;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  flex: 1;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.field-label,
.field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.82rem;
  color: var(--text-color);
}

.checkbox-row {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
}

.checkbox-row label {
  cursor: pointer;
  font-size: 0.82rem;
}

.value {
  color: var(--text-color-secondary);
  font-variant-numeric: tabular-nums;
}

.swatch {
  width: 1rem;
  height: 1rem;
  border-radius: 4px;
  border: 1px solid var(--surface-border);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
}

.swatch.muted {
  background-image: linear-gradient(
    45deg,
    #ddd 25%,
    transparent 25%,
    transparent 75%,
    #ddd 75%
  );
  background-size: 8px 8px;
}

.w-full {
  width: 100%;
}

.hint {
  margin: auto 0 0;
  display: flex;
  gap: 0.45rem;
  align-items: flex-start;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-color-secondary);
}

.hint i {
  margin-top: 0.1rem;
}
</style>
