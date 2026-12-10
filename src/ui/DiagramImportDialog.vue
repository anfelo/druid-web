<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import ProgressSpinner from 'primevue/progressspinner'
import { useEditorStore } from '../editor/store'
import { useThemeStore } from '../editor/themeStore'
import { canvasToBlob, renderSelectionToCanvas } from '../export/selectionExport'
import { CANVAS_CLEAR_DARK_HEX, CANVAS_CLEAR_LIGHT_HEX, canvasStrokeColor } from '../shared/colors'
import { textToDiagram, type DiagramResult } from '../core/diagram'
import { createDomMeasure } from '../core/diagram/measureDom'

const visible = defineModel<boolean>('visible', { default: false })

const store = useEditorStore()
const theme = useThemeStore()
const darkMode = computed(() => theme.resolved === 'dark')
const previewBackground = computed(() => (darkMode.value ? CANVAS_CLEAR_DARK_HEX : CANVAS_CLEAR_LIGHT_HEX))

const EXAMPLES = {
  mermaid: `flowchart TD
  A[Christmas] -->|Get money| B(Go shopping)
  B --> C{Let me think}
  C -->|One| D[Laptop]
  C -->|Two| E[iPhone]
  C -->|Three| F[Car]`,
  ascii: `+--------+      +--------+
| Client | ---> | Server |
+--------+      +---+----+
                    |
                    v
                +--------+
                |   DB   |
                +--------+`,
}
type ExampleKind = keyof typeof EXAMPLES

const exampleOptions = [
  { label: 'Mermaid', value: 'mermaid' },
  { label: 'ASCII', value: 'ascii' },
]
const exampleKind = ref<ExampleKind>('mermaid')
const source = ref(EXAMPLES.mermaid)

const result = ref<DiagramResult | null>(null)
const previewUrl = ref<string | null>(null)
const previewLoading = ref(false)
let previewRequest = 0
let debounce: ReturnType<typeof setTimeout> | undefined

const textarea = ref<HTMLTextAreaElement | null>(null)
const gutter = ref<HTMLDivElement | null>(null)
const lineCount = computed(() => source.value.split('\n').length)

const errorMessage = computed(() => {
  const r = result.value
  if (!r || !('error' in r)) return null
  return r.line ? `Line ${r.line}: ${r.error}` : r.error
})
const formatLabel = computed(() => {
  const f = result.value?.format
  return f === 'mermaid' ? 'Mermaid flowchart' : f === 'ascii' ? 'ASCII diagram' : f === 'shorthand' ? 'Arrow shorthand' : ''
})
const canInsert = computed(() => !!result.value && 'elements' in result.value && result.value.elements.length > 0)

function convert(): DiagramResult {
  const style = {
    strokeColor: store.defaults.strokeColor,
    fillColor: store.defaults.fillColor,
    strokeWidth: store.defaults.strokeWidth,
    fontFamily: store.defaults.fontFamily,
  }
  try {
    return textToDiagram(source.value, createDomMeasure(style.fontFamily), style)
  } catch (err) {
    console.error('Diagram conversion failed', err)
    return { format: null, error: 'Could not convert this diagram' }
  }
}

async function refreshPreview() {
  const request = ++previewRequest
  const r = convert()
  result.value = r
  // On errors keep the last good preview on screen.
  if (!('elements' in r) || !r.elements.length) return
  previewLoading.value = !previewUrl.value
  try {
    // Draw the preview the way the canvas shows it in the current theme.
    const dark = darkMode.value
    const themed = r.elements.map((el) => ({ ...el, strokeColor: canvasStrokeColor(el.strokeColor, dark) }))
    const canvas = renderSelectionToCanvas(themed, { scale: 2, background: false })
    const blob = await canvasToBlob(canvas)
    if (request !== previewRequest || !visible.value) return
    revokePreview()
    previewUrl.value = URL.createObjectURL(blob)
  } catch (err) {
    console.error('Failed to render diagram preview', err)
  } finally {
    if (request === previewRequest) previewLoading.value = false
  }
}

function revokePreview() {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = null
  }
}

watch(darkMode, () => {
  if (visible.value) void refreshPreview()
})

watch(source, () => {
  clearTimeout(debounce)
  debounce = setTimeout(() => void refreshPreview(), 200)
})

watch(visible, async (open) => {
  clearTimeout(debounce)
  if (!open) {
    previewRequest++
    revokePreview()
    return
  }
  void refreshPreview()
  await nextTick()
  textarea.value?.focus()
})

watch(exampleKind, (kind) => {
  source.value = EXAMPLES[kind]
})

function onInsert() {
  clearTimeout(debounce)
  const r = convert()
  result.value = r
  if (!('elements' in r) || !r.elements.length) return
  store.insertElements(r.elements)
  visible.value = false
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    onInsert()
    return
  }
  if (e.key === 'Tab' && !e.shiftKey) {
    // Indent instead of leaving the editor.
    e.preventDefault()
    const el = e.target as HTMLTextAreaElement
    el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end')
    source.value = el.value
  }
}

function syncScroll() {
  if (gutter.value && textarea.value) gutter.value.scrollTop = textarea.value.scrollTop
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    dismissable-mask
    :draggable="false"
    :style="{ width: 'min(1080px, 94vw)' }"
    :content-style="{ padding: 0 }"
    class="diagram-dialog"
    :show-header="false"
  >
    <div class="diagram-header">
      <h2 class="title">Text to diagram</h2>
      <p class="hint">
        Paste a <strong>Mermaid flowchart</strong> or an <strong>ASCII box diagram</strong>. Shapes, labels and
        arrows become editable canvas elements.
      </p>
    </div>

    <div class="diagram-layout">
      <div class="editor-pane">
        <div class="editor-toolbar">
          <span class="editor-label">Example</span>
          <SelectButton
            v-model="exampleKind"
            :options="exampleOptions"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            class="example-toggle"
          />
        </div>
        <div class="editor">
          <div ref="gutter" class="gutter" aria-hidden="true">
            <div v-for="n in lineCount" :key="n">{{ n }}</div>
          </div>
          <textarea
            ref="textarea"
            v-model="source"
            class="code"
            spellcheck="false"
            autocapitalize="off"
            autocomplete="off"
            wrap="off"
            aria-label="Diagram source"
            @keydown="onKeydown"
            @scroll="syncScroll"
          />
        </div>
      </div>

      <div class="preview-pane">
        <div
          class="preview-frame"
          :class="{ stale: !!errorMessage && !!previewUrl }"
          :style="{ '--preview-bg': previewBackground }"
        >
          <ProgressSpinner v-if="previewLoading" class="preview-spinner" aria-label="Rendering preview" />
          <img v-else-if="previewUrl" :src="previewUrl" alt="Diagram preview" class="preview-img" />
          <span v-else class="preview-empty">Preview appears here</span>
        </div>
        <div class="status-row">
          <span v-if="errorMessage" class="status error" role="alert">
            <i class="pi pi-exclamation-triangle" aria-hidden="true" /> {{ errorMessage }}
          </span>
          <span v-else-if="formatLabel" class="status">
            <i class="pi pi-check-circle" aria-hidden="true" /> Detected: {{ formatLabel }}
          </span>
        </div>
        <div class="actions">
          <Button label="Insert" icon="pi pi-arrow-right" icon-pos="right" :disabled="!canInsert" @click="onInsert" />
          <span class="kbd-hint"><kbd>{{ isMac ? 'Cmd' : 'Ctrl' }}</kbd> <kbd>Enter</kbd></span>
        </div>
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
.diagram-header {
  padding: 1.35rem 1.5rem 0.9rem;
  border-bottom: 1px solid var(--surface-border);
}

.title {
  margin: 0 0 0.35rem;
  font-size: 1.15rem;
  font-weight: 600;
  color: var(--text-color);
}

.hint {
  margin: 0;
  font-size: 0.85rem;
  color: var(--text-color-secondary);
}

.diagram-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1.25rem;
  padding: 1.25rem 1.5rem 1.5rem;
  min-height: 440px;
}

.editor-pane,
.preview-pane {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
}

.editor-toolbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: 0.85rem;
  color: var(--text-color-secondary);
}

.example-toggle :deep(.p-button) {
  padding: 0.3rem 0.75rem;
  font-size: 0.8rem;
}

.editor {
  flex: 1;
  display: flex;
  min-height: 360px;
  border: 1px solid var(--surface-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface-ground, #f8f9fa);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
}

.gutter {
  flex: 0 0 auto;
  min-width: 2.5rem;
  padding: 0.75rem 0.5rem 0.75rem 0.25rem;
  text-align: right;
  color: var(--text-color-secondary);
  opacity: 0.6;
  overflow: hidden;
  user-select: none;
}

.code {
  flex: 1;
  min-width: 0;
  resize: none;
  border: 0;
  outline: none;
  padding: 0.75rem 0.75rem 0.75rem 0.5rem;
  background: transparent;
  color: var(--text-color);
  font: inherit;
  line-height: inherit;
  white-space: pre;
  tab-size: 2;
}

.preview-frame {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 360px;
  border: 1px solid var(--surface-border);
  border-radius: 8px;
  overflow: auto;
  background: var(--preview-bg);
  padding: 1rem;
  transition: opacity 0.15s;
}

.preview-frame.stale {
  opacity: 0.45;
}

.preview-img {
  max-width: 100%;
  max-height: 460px;
  object-fit: contain;
  display: block;
}

.preview-spinner {
  width: 32px;
  height: 32px;
}

.preview-empty {
  color: var(--text-color-secondary);
  font-size: 0.85rem;
}

.status-row {
  min-height: 1.25rem;
  font-size: 0.8rem;
}

.status {
  color: var(--text-color-secondary);
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.status.error {
  color: var(--red-500, #e24c4c);
}

.actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.kbd-hint {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
}

.kbd-hint kbd {
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  padding: 0.05rem 0.35rem;
  font-family: inherit;
}

@media (max-width: 760px) {
  .diagram-layout {
    grid-template-columns: 1fr;
  }

  .editor,
  .preview-frame {
    min-height: 220px;
  }
}
</style>

<style>
/* Dialog teleports to body — clip content to rounded corners */
.diagram-dialog.p-dialog {
  overflow: hidden;
}

.diagram-dialog.p-dialog .p-dialog-content {
  overflow: hidden;
  padding: 0;
}
</style>
