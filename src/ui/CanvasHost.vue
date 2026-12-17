<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import Message from 'primevue/message'
import { createRenderer, type Renderer } from '../gpu/renderer'
import { useEditorStore } from '../editor/store'
import { useThemeStore } from '../editor/themeStore'
import { worldToScreen } from '../core/camera/camera'
import { isText } from '../core/scene/types'
import {
  TEXT_LINE_HEIGHT, TEXT_PADDING, canvasFont, formatFontFamily, getTextLayout,
  invalidateTextLayout, textCaretAtPoint, textScale,
} from '../core/text/layout'
import { indentText } from '../core/text/indent'
import { canvasStrokeColor, CANVAS_CLEAR_DARK_HEX, CANVAS_CLEAR_LIGHT_HEX } from '../shared/colors'
import {
  onDoubleClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  handleCanvasWheel,
} from '../tools/pointer'

const store = useEditorStore()
const theme = useThemeStore()
const rootRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const textInputRef = ref<HTMLTextAreaElement | null>(null)

let renderer: Renderer | null = null
let raf = 0
let lastScreen = { x: 0, y: 0 }
let viewport = { width: 1, height: 1 }
const composingText = ref(false)
let disposed = false

const darkMode = computed(() => theme.resolved === 'dark')
const canvasHostBg = computed(() =>
  darkMode.value ? CANVAS_CLEAR_DARK_HEX : CANVAS_CLEAR_LIGHT_HEX,
)

const editingText = computed(() => {
  if (!store.editingTextId) return null
  const el = store.elements.find((e) => e.id === store.editingTextId)
  return el && isText(el) ? el : null
})

const textEditorStyle = computed(() => {
  const el = editingText.value
  if (!el || !renderer) return { display: 'none' }
  const zoom = store.camera.zoom * textScale(el)
  const fontPx = el.fontSize
  const screen = worldToScreen({ x: el.x, y: el.y }, store.camera, store.viewport)
  const { width, height } = getTextLayout(el)
  const family = formatFontFamily(el.fontFamily)
  const color = canvasStrokeColor(el.strokeColor, darkMode.value)
  return {
    display: 'block',
    left: `${screen.x}px`,
    top: `${screen.y}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `scale(${zoom})`,
    transformOrigin: 'top left',
    padding: `${TEXT_PADDING}px`,
    textAlign: el.textAlign ?? 'start',
    whiteSpace: el.autoSize === false ? 'pre-wrap' as const : 'pre' as const,
    // Layout stays in unscaled units, so zooming never changes line breaks.
    font: `400 ${fontPx}px ${family}`,
    fontFamily: family,
    fontSize: `${fontPx}px`,
    fontWeight: '400',
    fontStyle: 'normal',
    fontVariant: 'normal',
    letterSpacing: 'normal',
    color,
    caretColor: color,
    lineHeight: `${fontPx * TEXT_LINE_HEIGHT}px`,
  }
})

const textCreationStyle = computed(() => {
  const state = store.textCreation
  if (!state?.fixed) return null
  const height = store.defaults.fontSize * TEXT_LINE_HEIGHT + TEXT_PADDING * 2
  const point = worldToScreen({ x: Math.min(state.x, state.currentX), y: state.y - height / 2 }, store.camera, store.viewport)
  return { left: `${point.x}px`, top: `${point.y}px`,
    width: `${Math.max(16, Math.abs(state.currentX - state.x)) * store.camera.zoom}px`,
    height: `${height * store.camera.zoom}px` }
})

function localCoords(e: PointerEvent | WheelEvent | MouseEvent) {
  const rect = rootRef.value!.getBoundingClientRect()
  return {
    screenX: e.clientX - rect.left,
    screenY: e.clientY - rect.top,
  }
}

function isTextEditorTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && !!target.closest('.text-editor')
}

function syncSize() {
  if (!rootRef.value || !renderer) return
  const rect = rootRef.value.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  viewport = { width: rect.width, height: rect.height }
  store.setViewport(rect.width, rect.height)
  renderer.resize(rect.width, rect.height, dpr)
}

function frame() {
  if (renderer) {
    // The DOM editor supplies the fixed-width indicator while editing.
    const selectedIds = store.editingTextId
      ? store.selectedIds.filter((id) => id !== store.editingTextId)
      : store.selectedIds
    renderer.render({
      elements: store.elements,
      selectedIds,
      draft: store.draftElement,
      camera: store.camera,
      editingTextId: store.editingTextId,
      marquee: store.marquee,
      darkMode: darkMode.value,
    })
  }
  raf = requestAnimationFrame(frame)
}

function handlePointerDown(e: PointerEvent) {
  if (!rootRef.value) return
  if (isTextEditorTarget(e.target)) return

  // Clicking the canvas while editing commits first.
  if (store.editingTextId) {
    store.commitTextEdit()
  }

  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  const { screenX, screenY } = localCoords(e)
  lastScreen = { x: screenX, y: screenY }
  onPointerDown({
    screenX,
    screenY,
    viewport,
    shiftKey: e.shiftKey,
    button: e.button,
  })

  // Let the text editor receive focus/input after placement.
  if (store.editingTextId) {
    try {
      ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }
}

function handlePointerMove(e: PointerEvent) {
  if (isTextEditorTarget(e.target) && !store.interaction) return
  // Recover intermediate hardware samples for fast curves when supported.
  const coalesced = store.interaction === 'draw' && store.draftElement?.type === 'pen'
    ? e.getCoalescedEvents?.() ?? []
    : []
  for (const sample of coalesced.length ? coalesced : [e]) {
    const { screenX, screenY } = localCoords(sample)
    onPointerMove(
      {
        screenX,
        screenY,
        viewport,
        shiftKey: e.shiftKey,
        button: e.button,
      },
      lastScreen,
    )
    lastScreen = { x: screenX, y: screenY }
  }
}

function handlePointerUp(e: PointerEvent) {
  if (isTextEditorTarget(e.target) && !store.interaction) return
  const { screenX, screenY } = localCoords(e)
  onPointerUp({
    screenX,
    screenY,
    viewport,
    shiftKey: e.shiftKey,
    button: e.button,
  })
  if (rootRef.value?.hasPointerCapture(e.pointerId)) rootRef.value.releasePointerCapture(e.pointerId)
}

function handlePointerCancel(e: PointerEvent) {
  if (store.interaction === 'text-create') store.cancelTextCreation()
  else handlePointerUp(e)
}

function handleDblClick(e: MouseEvent) {
  if (isTextEditorTarget(e.target)) return
  const { screenX, screenY } = localCoords(e)
  onDoubleClick({
    screenX,
    screenY,
    viewport,
    shiftKey: e.shiftKey,
    button: 0,
  })
}

function handleWheel(e: WheelEvent) {
  const { screenX, screenY } = localCoords(e)
  handleCanvasWheel(e, screenX, screenY, viewport)
}

function onTextInput(e: Event) {
  const id = store.editingTextId
  if (!id) return
  store.updateTextContent(id, (e.target as HTMLTextAreaElement).value)
}

function onTextKeydown(e: KeyboardEvent) {
  e.stopPropagation()
  if (e.isComposing || composingText.value) return
  if (e.key === 'Tab') {
    e.preventDefault()
    const input = textInputRef.value!
    const edit = indentText(input.value, input.selectionStart, input.selectionEnd, e.shiftKey)
    input.value = edit.text
    store.updateTextContent(store.editingTextId!, edit.text)
    nextTick(() => input.setSelectionRange(edit.start, edit.end))
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    store.setActiveTool('select')
    return
  }
  // Ctrl/Cmd+Enter commits; plain Enter inserts a newline.
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    store.commitTextEdit()
  }
}

function onTextBlur() {
  composingText.value = false
  store.commitTextEdit()
}

function onKeyDown(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') return
  // Modal dialogs own the keyboard while open.
  if (document.querySelector('.p-dialog-mask')) return

  // Shift+P toggles present mode; Escape leaves it.
  const presentToggle = e.code === 'KeyP' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
  if (presentToggle) {
    e.preventDefault()
    store.setPresenting(!store.presenting)
    return
  }

  if (e.key === 'Escape') {
    e.preventDefault()
    if (store.presenting) store.setPresenting(false)
    store.setActiveTool('select')
    store.clearSelection()
    store.cancelDraft()
    store.endMove()
    store.endResize()
    store.endMarquee()
    store.isPanning = false
    store.interaction = null
    return
  }

  // Present mode is view-only: ignore editing shortcuts.
  if (store.presenting) return

  if (e.code === 'Space') {
    e.preventDefault()
    store.spaceDown = true
    return
  }

  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    if (e.shiftKey) store.redo()
    else store.undo()
    return
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault()
    store.redo()
    return
  }

  // Enter edits a single selected text element.
  if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
    if (store.selectedIds.length === 1) {
      const el = store.elements.find((x) => x.id === store.selectedIds[0])
      if (el && isText(el)) {
        e.preventDefault()
        store.beginTextEdit(el.id)
        return
      }
    }
  }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (store.selectedIds.length) {
      e.preventDefault()
      store.deleteSelected()
    }
    return
  }

  const key = e.key.toLowerCase()
  const map: Record<string, Parameters<typeof store.setActiveTool>[0]> = {
    h: 'hand',
    '1': 'select',
    v: 'select',
    '2': 'rect',
    r: 'rect',
    '3': 'diamond',
    d: 'diamond',
    '4': 'ellipse',
    o: 'ellipse',
    '5': 'arrow',
    a: 'arrow',
    '6': 'line',
    l: 'line',
    '7': 'text',
    t: 'text',
    '8': 'pen',
    p: 'pen',
  }
  if (map[key] && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault()
    store.setActiveTool(map[key])
  }
}

function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'Space') {
    store.spaceDown = false
  }
}

let resizeObserver: ResizeObserver | null = null

function onFontsLoaded() {
  if (disposed) return
  invalidateTextLayout()
  store.refreshTextLayouts()
}

onMounted(async () => {
  if (!canvasRef.value) return
  renderer = await createRenderer(canvasRef.value)
  store.setGpuSupported(!!renderer)
  if (!renderer) return

  syncSize()
  resizeObserver = new ResizeObserver(() => syncSize())
  if (rootRef.value) resizeObserver.observe(rootRef.value)

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  document.fonts?.addEventListener('loadingdone', onFontsLoaded)
  document.fonts?.ready.then(onFontsLoaded)
  raf = requestAnimationFrame(frame)
})

onUnmounted(() => {
  disposed = true
  document.fonts?.removeEventListener('loadingdone', onFontsLoaded)
  cancelAnimationFrame(raf)
  resizeObserver?.disconnect()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  renderer?.destroy()
  renderer = null
})

watch(
  () => store.editingTextId,
  async (id) => {
    if (!id) return
    composingText.value = false
    await nextTick()
    if (store.editingTextId !== id) return
    const el = editingText.value
    const input = textInputRef.value
    if (!el || !input) return
    // Focus immediately after mounting (don't wait for a network font request).
    input.focus({ preventScroll: true })
    if (store.textEditPoint) {
      const caret = textCaretAtPoint(el, store.textEditPoint)
      input.setSelectionRange(caret, caret)
    } else if (input.value.length > 0) {
      input.select()
    }
    document.fonts?.load(canvasFont(el.fontSize, el.fontFamily)).catch(() => {})
  },
)
</script>

<template>
  <div
    ref="rootRef"
    class="canvas-host"
    :class="{
      panning: store.presenting || store.spaceDown || store.isPanning || store.activeTool === 'hand',
    }"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointercancel="handlePointerCancel"
    @dblclick="handleDblClick"
    @wheel="handleWheel"
    @contextmenu.prevent
  >
    <canvas ref="canvasRef" />
    <div v-if="textCreationStyle" class="text-box-preview" :style="textCreationStyle" />
    <textarea
      v-if="editingText"
      ref="textInputRef"
      class="text-editor"
      :key="editingText.id"
      :wrap="editingText.autoSize === false ? 'soft' : 'off'"
      :data-fixed="editingText.autoSize === false"
      aria-label="Edit text"
      dir="ltr"
      spellcheck="false"
      autocomplete="off"
      autocorrect="off"
      autocapitalize="off"
      :style="textEditorStyle"
      :value="editingText.text"
      @pointerdown.stop
      @mousedown.stop
      @click.stop
      @input="onTextInput"
      @keydown="onTextKeydown"
      @compositionstart="composingText = true"
      @compositionend="composingText = false; onTextInput($event)"
      @blur="onTextBlur"
    />
    <div v-if="store.gpuSupported === false" class="unsupported">
      <Message severity="warn" :closable="false" class="unsupported-message">
        <template #messageicon>
          <i class="pi pi-exclamation-triangle" />
        </template>
        <div class="unsupported-copy">
          <strong>No GPU backend available</strong>
          <p>
            Druid needs WebGPU or WebGL2. Try Chrome or Edge, or enable GPU
            acceleration in your browser settings.
          </p>
        </div>
      </Message>
    </div>
  </div>
</template>

<style scoped>
.canvas-host {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  cursor: crosshair;
  touch-action: none;
  background: v-bind(canvasHostBg);
}

.canvas-host.panning {
  cursor: grab;
}

.canvas-host.panning:active {
  cursor: grabbing;
}

canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* Transparent WYSIWYG overlay — only the glyphs + caret are visible. */
.text-editor {
  position: absolute;
  display: inline-block;
  margin: 0;
  padding: 0;
  border: 0;
  outline: 0;
  resize: none;
  background: transparent;
  overflow: hidden;
  z-index: 3;
  box-sizing: border-box;
  white-space: pre;
  word-break: normal;
  overflow-wrap: break-word;
  pointer-events: auto;
  backface-visibility: hidden;
  box-shadow: none;
  border-radius: 0;
  /* Beat UA textarea styles so family matches the canvas atlas. */
  font-family: 'IBM Plex Sans', system-ui, sans-serif;
  font-weight: 400;
  font-style: normal;
  letter-spacing: normal;
  -webkit-font-smoothing: antialiased;
}

.text-editor[data-fixed='true'] {
  outline: 1px solid #4078f5;
}

.text-box-preview {
  position: absolute;
  outline: 1px solid #4078f5;
  pointer-events: none;
}

.unsupported {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  padding: 2rem;
  background: color-mix(in srgb, var(--surface-ground, #f5f2eb) 92%, transparent);
  z-index: 5;
}

.unsupported-message {
  max-width: 28rem;
}

.unsupported-copy {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.unsupported-copy strong {
  font-family: 'Fraunces', Georgia, serif;
  font-size: 1.05rem;
}

.unsupported-copy p {
  margin: 0;
  color: var(--text-color-secondary);
  line-height: 1.5;
}
</style>
