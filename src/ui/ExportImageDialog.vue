<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import InputSwitch from 'primevue/inputswitch'
import ColorPicker from 'primevue/colorpicker'
import ProgressSpinner from 'primevue/progressspinner'
import SelectButton from 'primevue/selectbutton'
import Button from 'primevue/button'
import { useEditorStore } from '../editor/store'
import {
  EXPORT_BG_COLOR,
  canvasToBlob,
  downloadBlob,
  downloadText,
  renderSelectionToCanvas,
  renderSelectionToSvg,
  type ExportOptions,
} from '../export/selectionExport'

const visible = defineModel<boolean>('visible', { default: false })

const store = useEditorStore()

const background = ref(true)
const backgroundColor = ref(EXPORT_BG_COLOR)
const backgroundPickerColor = computed({
  get: () => backgroundColor.value.replace(/^#/, ''),
  set: (value: string) => {
    backgroundColor.value = value.startsWith('#') ? value : `#${value}`
  },
})
const scale = ref<1 | 2 | 3>(1)
const previewUrl = ref<string | null>(null)
const previewLoading = ref(false)
let previewRequest = 0
const copying = ref(false)

const scaleOptions = [
  { label: '1x', value: 1 },
  { label: '2x', value: 2 },
  { label: '3x', value: 3 },
]

const elements = computed(() => store.selectedElements)

const exportOptions = computed<ExportOptions>(() => ({
  scale: scale.value,
  background: background.value,
  backgroundColor: backgroundColor.value,
}))

function revokePreview() {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = null
  }
}

async function refreshPreview() {
  const request = ++previewRequest
  revokePreview()
  previewLoading.value = visible.value && elements.value.length > 0
  if (!previewLoading.value) return
  try {
    const canvas = renderSelectionToCanvas(elements.value, exportOptions.value)
    const blob = await canvasToBlob(canvas)
    if (request !== previewRequest || !visible.value) return
    previewUrl.value = URL.createObjectURL(blob)
  } catch (err) {
    console.error('Failed to create export preview', err)
  } finally {
    if (request === previewRequest) previewLoading.value = false
  }
}

watch(
  [visible, elements, background, backgroundColor, scale],
  () => {
    if (visible.value && elements.value.length === 0) {
      visible.value = false
      return
    }
    void refreshPreview()
  },
  { immediate: true },
)

watch(visible, (open) => {
  if (!open) revokePreview()
})

async function onPng() {
  if (!elements.value.length) return
  const canvas = renderSelectionToCanvas(elements.value, exportOptions.value)
  const blob = await canvasToBlob(canvas)
  downloadBlob(blob, 'druid-export.png')
}

function onSvg() {
  if (!elements.value.length) return
  const svg = renderSelectionToSvg(elements.value, exportOptions.value)
  downloadText(svg, 'druid-export.svg')
}

async function onCopy() {
  if (!elements.value.length || copying.value) return
  copying.value = true
  try {
    const canvas = renderSelectionToCanvas(elements.value, exportOptions.value)
    const blob = await canvasToBlob(canvas)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  } catch (err) {
    console.error('Failed to copy image', err)
  } finally {
    copying.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    dismissable-mask
    :draggable="false"
    :style="{ width: 'min(920px, 94vw)' }"
    :content-style="{ padding: 0 }"
    class="export-dialog"
    :show-header="false"
  >
    <div class="export-layout">
      <div class="preview-pane">
        <div class="preview-frame">
          <ProgressSpinner v-if="previewLoading" class="preview-spinner" aria-label="Creating export preview" />
          <img v-else-if="previewUrl" :src="previewUrl" alt="Export preview" class="preview-img" />
          <span v-else class="preview-empty">
            {{ elements.length ? 'Preview unavailable' : 'No selection' }}
          </span>
        </div>
      </div>

      <div class="options-pane">
        <h2 class="title">Export image</h2>

        <div class="option-row">
          <label for="export-bg">Background</label>
          <InputSwitch id="export-bg" v-model="background" />
        </div>

        <div v-if="background" class="option-row">
          <label for="export-bg-color">Background color</label>
          <ColorPicker
            v-model="backgroundPickerColor"
            input-id="export-bg-color"
            format="hex"
            :base-z-index="1300"
            append-to="body"
          />
        </div>

        <div class="option-row scale-row">
          <span class="scale-label">Scale</span>
          <SelectButton
            v-model="scale"
            :options="scaleOptions"
            option-label="label"
            option-value="value"
            :allow-empty="false"
          />
        </div>

        <div class="actions">
          <Button
            label="PNG"
            icon="pi pi-download"
            size="small"
            outlined
            @click="onPng"
          />
          <Button
            label="SVG"
            icon="pi pi-download"
            size="small"
            outlined
            @click="onSvg"
          />
          <Button
            label="Copy to clipboard"
            icon="pi pi-copy"
            size="small"
            outlined
            :loading="copying"
            @click="onCopy"
          />
        </div>
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
.export-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(240px, 0.75fr);
  min-height: 360px;
  overflow: hidden;
}

.preview-pane {
  padding: 1.25rem;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  background: var(--surface-ground, #f8f9fa);
  border-right: 1px solid var(--surface-border);
}

.preview-frame {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 280px;
  border: 1px solid var(--surface-border);
  border-radius: 8px;
  overflow: auto;
  background-color: #fff;
  background-image:
    linear-gradient(45deg, #e8e8ec 25%, transparent 25%),
    linear-gradient(-45deg, #e8e8ec 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e8e8ec 75%),
    linear-gradient(-45deg, transparent 75%, #e8e8ec 75%);
  background-size: 16px 16px;
  background-position:
    0 0,
    0 8px,
    8px -8px,
    -8px 0;
  padding: 1rem;
}

.preview-spinner {
  width: 32px;
  height: 32px;
}

.preview-spinner :deep(.p-progress-spinner-circle) {
  stroke: #000;
  animation: p-progress-spinner-dash 1.5s ease-in-out infinite;
}

.preview-img {
  max-width: 100%;
  max-height: 420px;
  object-fit: contain;
  display: block;
}

.preview-empty {
  color: var(--text-color-secondary);
  font-size: 0.85rem;
}

.options-pane {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.5rem 1.35rem 1.25rem;
}

.title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 600;
  color: var(--text-color);
}

.option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.9rem;
  color: var(--text-color);
}

.scale-row {
  flex-wrap: wrap;
}

.scale-label {
  flex: 0 0 auto;
}

.actions {
  margin-top: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding-top: 0.5rem;
}

@media (max-width: 640px) {
  .export-layout {
    grid-template-columns: 1fr;
  }

  .preview-pane {
    border-right: none;
    border-bottom: 1px solid var(--surface-border);
  }

  .preview-frame {
    min-height: 200px;
  }
}
</style>

<style>
/* Dialog teleports to body — clip content to rounded corners */
.export-dialog.p-dialog {
  overflow: hidden;
}

.export-dialog.p-dialog .p-dialog-content {
  overflow: hidden;
  padding: 0;
}
</style>
