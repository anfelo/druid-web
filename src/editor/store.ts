import { defineStore } from 'pinia'
import { DEFAULT_TEXT_FONT } from '../core/text/fonts'
import { toRaw } from 'vue'
import { createId } from '../shared/ids'
import type {
  CameraState,
  SceneElement,
  TextElement,
  TextAlign,
  ToolId,
  LineElement,
  PenElement,
} from '../core/scene/types'
import {
  isLineLike,
  isPen,
  isText,
  MIN_SHAPE_SIZE,
  normalizeBox,
  boundsFromPoints,
  pathLength,
  PEN_SAMPLE_DIST,
} from '../core/scene/types'
import { getTextLayout, normalizeText, reflowText, resizeText } from '../core/text/layout'
import { elementsFullyInRect, type HandleId } from '../core/hit-test/hitTest'
import { zoomAt, panCamera, MIN_ZOOM, MAX_ZOOM } from '../core/camera/camera'
import { clamp, dist } from '../shared/math'
import { getExportBounds } from '../export/selectionExport'
import { translateElement } from '../core/diagram/toScene'

/** Plain clone — Pinia proxies are not structuredClone-able. */
function cloneElement<T extends SceneElement>(el: T): T {
  return JSON.parse(JSON.stringify(toRaw(el))) as T
}

export type EditorDefaults = {
  strokeColor: string
  fillColor: string | null
  strokeWidth: number
  fontSize: number
  fontFamily: string
  textAlign?: TextAlign
}

type ResizeState = {
  elementId: string
  handle: HandleId
  origin: SceneElement
}

type HistoryEntry = {
  elements: SceneElement[]
  selectedIds: string[]
  defaults: EditorDefaults
}

const HISTORY_LIMIT = 100

export const useEditorStore = defineStore('editor', {
  state: () => ({
    elements: [] as SceneElement[],
    selectedIds: [] as string[],
    camera: { x: 0, y: 0, zoom: 1 } as CameraState,
    activeTool: 'select' as ToolId,
    draftElement: null as SceneElement | null,
    draftStart: null as { x: number; y: number } | null,
    defaults: {
      strokeColor: '#1e1e1e',
      fillColor: null as string | null,
      strokeWidth: 2,
      fontSize: 20,
      fontFamily: DEFAULT_TEXT_FONT,
      textAlign: 'start',
    } satisfies EditorDefaults as EditorDefaults,
    editingTextId: null as string | null,
    textEditPoint: null as { x: number; y: number } | null,
    textCreation: null as { x: number; y: number; currentX: number; startedAt: number; fixed: boolean } | null,
    gpuSupported: null as boolean | null,
    spaceDown: false,
    isPanning: false,
    /** Present mode: UI hidden, canvas is view-only (pan + zoom). */
    presenting: false,
    resizeState: null as ResizeState | null,
    dragOrigin: null as { x: number; y: number; elements: SceneElement[] } | null,
    interaction: null as null | 'pan' | 'draw' | 'move' | 'resize' | 'marquee' | 'text-create',
    marquee: null as { x: number; y: number; width: number; height: number } | null,
    marqueeStart: null as { x: number; y: number } | null,
    marqueeAdditive: false,
    marqueeBaseSelection: [] as string[],
    past: [] as HistoryEntry[],
    future: [] as HistoryEntry[],
    /** Skip recording while applying undo/redo. */
    historyLocked: false,
    /** Last known canvas CSS size — used by zoom controls. */
    viewport: { width: 1, height: 1 },
  }),

  getters: {
    selectedElements(state): SceneElement[] {
      const set = new Set(state.selectedIds)
      return state.elements.filter((e) => set.has(e.id))
    },
    canUndo(state): boolean {
      return state.past.length > 0
    },
    canRedo(state): boolean {
      return state.future.length > 0
    },
    zoomPercent(state): number {
      return Math.round(state.camera.zoom * 100)
    },
  },

  actions: {
    setGpuSupported(value: boolean) {
      this.gpuSupported = value
    },

    setViewport(width: number, height: number) {
      this.viewport = { width: Math.max(1, width), height: Math.max(1, height) }
    },

    captureHistory(): HistoryEntry {
      return {
        elements: this.elements.map((e) => cloneElement(e)),
        selectedIds: [...this.selectedIds],
        defaults: { ...toRaw(this.defaults) },
      }
    },

    applyHistory(entry: HistoryEntry) {
      this.cancelTextCreation()
      this.textEditPoint = null
      this.historyLocked = true
      this.elements = entry.elements.map((e) => cloneElement(e))
      this.selectedIds = [...entry.selectedIds]
      this.defaults = { ...entry.defaults }
      this.draftElement = null
      this.draftStart = null
      this.editingTextId = null
      this.resizeState = null
      this.dragOrigin = null
      this.interaction = null
      this.marquee = null
      this.historyLocked = false
    },

    pushHistory() {
      if (this.historyLocked) return
      this.past.push(this.captureHistory())
      if (this.past.length > HISTORY_LIMIT) this.past.shift()
      this.future = []
    },

    clearHistory() {
      this.past = []
      this.future = []
    },

    undo() {
      if (!this.past.length) return
      this.commitTextEdit()
      const current = this.captureHistory()
      const prev = this.past.pop()!
      this.future.push(current)
      this.applyHistory(prev)
    },

    redo() {
      if (!this.future.length) return
      this.commitTextEdit()
      const current = this.captureHistory()
      const next = this.future.pop()!
      this.past.push(current)
      this.applyHistory(next)
    },

    /** Replace editor content from a persisted scene (clears transient UI state). */
    loadSceneSnapshot(snapshot: {
      elements: SceneElement[]
      camera: CameraState
      defaults: EditorDefaults
    }) {
      this.cancelTextCreation()
      this.textEditPoint = null
      this.elements = snapshot.elements.map((e) => {
        const el = cloneElement(e)
        // Legacy text was freely stretched. Normalize its geometry to the new layout.
        return isText(el) ? reflowText({ ...el, text: normalizeText(el.text) }) : el
      })
      this.camera = { ...snapshot.camera }
      this.defaults = { ...snapshot.defaults }
      this.selectedIds = []
      this.draftElement = null
      this.draftStart = null
      this.editingTextId = null
      this.resizeState = null
      this.dragOrigin = null
      this.interaction = null
      this.marquee = null
      this.marqueeStart = null
      this.marqueeAdditive = false
      this.marqueeBaseSelection = []
      this.activeTool = 'select'
      this.clearHistory()
    },

    snapshotScene(): {
      elements: SceneElement[]
      camera: CameraState
      defaults: EditorDefaults
    } {
      return {
        elements: this.elements.map((e) => cloneElement(e)),
        camera: { ...toRaw(this.camera) },
        defaults: { ...toRaw(this.defaults) },
      }
    },

    setPresenting(on: boolean) {
      if (on) {
        this.commitTextEdit()
        this.cancelTextCreation()
        this.cancelDraft()
        this.endMove()
        this.endResize()
        this.endMarquee()
        this.clearSelection()
        this.interaction = null
        this.isPanning = false
      }
      this.presenting = on
    },

    setActiveTool(tool: ToolId) {
      this.cancelTextCreation()
      this.activeTool = tool
      if (tool !== 'text') {
        this.commitTextEdit()
      }
      if (tool !== 'select' && tool !== 'hand') {
        this.selectedIds = []
      }
    },

    setSelection(ids: string[]) {
      this.selectedIds = ids
      if (ids.length === 1) {
        const el = this.elements.find((e) => e.id === ids[0])
        if (el) {
          this.defaults = {
            ...this.defaults,
            strokeColor: el.strokeColor,
            fillColor: el.fillColor,
            strokeWidth: el.strokeWidth || this.defaults.strokeWidth,
            fontSize: isText(el) ? el.fontSize : this.defaults.fontSize,
            fontFamily: isText(el) ? el.fontFamily : this.defaults.fontFamily,
            textAlign: isText(el) ? el.textAlign ?? 'start' : this.defaults.textAlign,
          }
        }
      }
    },

    clearSelection() {
      this.selectedIds = []
      this.commitTextEdit()
    },

    updateElement(id: string, patch: Partial<SceneElement>) {
      const idx = this.elements.findIndex((e) => e.id === id)
      if (idx < 0) return
      this.elements[idx] = { ...this.elements[idx], ...patch } as SceneElement
    },

    deleteSelected() {
      if (!this.selectedIds.length) return
      this.pushHistory()
      if (this.editingTextId && this.selectedIds.includes(this.editingTextId)) {
        this.editingTextId = null
      }
      const set = new Set(this.selectedIds)
      this.elements = this.elements.filter((e) => !set.has(e.id))
      this.selectedIds = []
    },

    setDraft(el: SceneElement | null) {
      this.draftElement = el
    },

    commitDraft() {
      if (!this.draftElement) return
      const el = this.draftElement
      this.draftElement = null
      this.draftStart = null
      if (isLineLike(el)) {
        const dx = el.x2 - el.x
        const dy = el.y2 - el.y
        if (Math.hypot(dx, dy) < MIN_SHAPE_SIZE) return
      } else if (isPen(el)) {
        if (el.points.length < 2 || pathLength(el.points) < MIN_SHAPE_SIZE) return
      } else if (el.width < MIN_SHAPE_SIZE && el.height < MIN_SHAPE_SIZE) {
        return
      }
      this.pushHistory()
      this.elements.push(el)
      if (!isPen(el)) {
        this.activeTool = 'select'
        this.selectedIds = [el.id]
      }
    },

    cancelDraft() {
      this.draftElement = null
      this.draftStart = null
      this.cancelTextCreation()
    },

    pan(dxScreen: number, dyScreen: number) {
      this.camera = panCamera(this.camera, dxScreen, dyScreen)
    },

    zoomToward(
      screenX: number,
      screenY: number,
      factor: number,
      viewport: { width: number; height: number },
    ) {
      this.camera = zoomAt(this.camera, viewport, { x: screenX, y: screenY }, factor)
      this.camera.zoom = clamp(this.camera.zoom, MIN_ZOOM, MAX_ZOOM)
    },

    /** Zoom toward the center of the last known viewport (footer +/-). */
    zoomBy(factor: number) {
      const { width, height } = this.viewport
      this.zoomToward(width / 2, height / 2, factor, { width, height })
    },

    setZoomPercent(percent: number) {
      const { width, height } = this.viewport
      const target = clamp(percent / 100, MIN_ZOOM, MAX_ZOOM)
      const factor = target / this.camera.zoom
      this.zoomToward(width / 2, height / 2, factor, { width, height })
    },

    setDefaults(patch: Partial<EditorDefaults>) {
      const touchesSelection = this.selectedIds.length > 0
      const discrete =
        patch.strokeColor !== undefined || patch.fillColor !== undefined ||
        patch.textAlign !== undefined || patch.fontFamily !== undefined
      if (touchesSelection && discrete) this.pushHistory()
      this.defaults = { ...this.defaults, ...patch }
      for (const id of this.selectedIds) {
        const el = this.elements.find((e) => e.id === id)
        if (!el) continue
        const next: Partial<SceneElement> = {}
        if (patch.strokeColor !== undefined) next.strokeColor = patch.strokeColor
        if (patch.fillColor !== undefined) next.fillColor = patch.fillColor
        if (patch.strokeWidth !== undefined) next.strokeWidth = patch.strokeWidth
        if (isText(el)) {
          if (patch.fontSize !== undefined) {
            ;(next as Partial<TextElement>).fontSize = patch.fontSize
          }
          if (patch.fontFamily !== undefined) {
            ;(next as Partial<TextElement>).fontFamily = patch.fontFamily
          }
          if (patch.textAlign !== undefined) {
            ;(next as Partial<TextElement>).textAlign = patch.textAlign
          }
        }
        this.updateElement(id, next)
        if (isText(el)) {
          const updated = this.elements.find((e) => e.id === id) as TextElement
          this.updateElement(id, reflowText(updated, el))
        }
      }
    },

    beginBoxDraft(type: 'rect' | 'diamond' | 'ellipse', x: number, y: number) {
      this.draftStart = { x, y }
      this.draftElement = {
        id: createId(type),
        type,
        x,
        y,
        width: 0,
        height: 0,
        rotation: 0,
        strokeColor: this.defaults.strokeColor,
        fillColor: this.defaults.fillColor,
        strokeWidth: this.defaults.strokeWidth,
      }
      this.interaction = 'draw'
    },

    beginLineDraft(type: 'line' | 'arrow', x: number, y: number) {
      this.draftStart = { x, y }
      this.draftElement = {
        id: createId(type),
        type,
        x,
        y,
        x2: x,
        y2: y,
        width: 0,
        height: 0,
        rotation: 0,
        strokeColor: this.defaults.strokeColor,
        fillColor: null,
        strokeWidth: this.defaults.strokeWidth,
      } satisfies LineElement
      this.interaction = 'draw'
    },

    updateBoxDraft(x2: number, y2: number) {
      if (!this.draftElement || !this.draftStart) return
      if (
        isLineLike(this.draftElement) ||
        isPen(this.draftElement) ||
        isText(this.draftElement)
      ) {
        return
      }
      const box = normalizeBox(this.draftStart.x, this.draftStart.y, x2, y2)
      this.draftElement = { ...this.draftElement, ...box }
    },

    updateLineDraft(x2: number, y2: number) {
      if (!this.draftElement || !isLineLike(this.draftElement)) return
      this.draftElement = {
        ...this.draftElement,
        x2,
        y2,
        width: Math.abs(x2 - this.draftElement.x),
        height: Math.abs(y2 - this.draftElement.y),
      }
    },

    beginPenDraft(x: number, y: number) {
      this.draftStart = { x, y }
      this.draftElement = {
        id: createId('pen'),
        type: 'pen',
        x,
        y,
        width: 1,
        height: 1,
        rotation: 0,
        strokeColor: this.defaults.strokeColor,
        fillColor: null,
        strokeWidth: this.defaults.strokeWidth,
        points: [{ x, y }],
      } satisfies PenElement
      this.interaction = 'draw'
    },

    updatePenDraft(x: number, y: number, force = false) {
      if (!this.draftElement || !isPen(this.draftElement)) return
      const points = this.draftElement.points
      const last = points[points.length - 1]
      if (!force && dist(last, { x, y }) < PEN_SAMPLE_DIST / this.camera.zoom) return
      if (force && last.x === x && last.y === y) return
      const nextPoints = [...points, { x, y }]
      const box = boundsFromPoints(nextPoints)
      this.draftElement = {
        ...this.draftElement,
        ...box,
        points: nextPoints,
      }
    },

    beginTextCreation(x: number, y: number) {
      this.textCreation = { x, y, currentX: x, startedAt: performance.now(), fixed: false }
      this.interaction = 'text-create'
    },

    updateTextCreation(x: number) {
      const state = this.textCreation
      if (!state) return
      state.currentX = x
      // Ignore tiny/accidental drags, as in tldraw's click-to-create gesture.
      if (performance.now() - state.startedAt >= 150 && Math.abs(x - state.x) * this.camera.zoom >= 24) {
        state.fixed = true
      }
    },

    completeTextCreation(x: number) {
      this.updateTextCreation(x)
      const state = this.textCreation
      if (!state) return
      this.cancelTextCreation()
      this.placeText(state.fixed ? Math.min(state.x, x) : state.x, state.y,
        state.fixed ? Math.abs(x - state.x) : undefined)
    },

    cancelTextCreation() {
      this.textCreation = null
      if (this.interaction === 'text-create') this.interaction = null
    },

    placeText(x: number, y: number, fixedWidth?: number) {
      this.commitTextEdit()
      this.pushHistory()
      const el: TextElement = {
        id: createId('text'),
        type: 'text',
        x,
        y,
        width: 1,
        height: 1,
        rotation: 0,
        strokeColor: this.defaults.strokeColor,
        fillColor: null,
        strokeWidth: 0,
        text: '',
        fontSize: this.defaults.fontSize,
        fontFamily: this.defaults.fontFamily,
        textAlign: this.defaults.textAlign ?? 'start',
        autoSize: fixedWidth === undefined,
        textWidth: fixedWidth,
        scale: 1,
      }
      const layout = getTextLayout(el)
      el.width = layout.width
      el.height = layout.height
      el.y -= el.height / 2
      if (el.autoSize) {
        el.x -= el.width * (el.textAlign === 'center' ? 0.5 : el.textAlign === 'end' ? 1 : 0)
      }
      this.elements.push(el)
      this.selectedIds = [el.id]
      this.textEditPoint = null
      this.editingTextId = el.id
      this.activeTool = 'select'
      return el
    },

    /** Insert a group of elements centered in the viewport, as one undo step, and select them. */
    insertElements(els: SceneElement[]) {
      if (!els.length) return
      this.commitTextEdit()
      const bounds = getExportBounds(els)
      const dx = this.camera.x - (bounds.x + bounds.width / 2)
      const dy = this.camera.y - (bounds.y + bounds.height / 2)
      const placed = els.map((el) => translateElement(el, dx, dy))
      this.pushHistory()
      this.elements.push(...placed)
      this.selectedIds = placed.map((el) => el.id)
      this.activeTool = 'select'
    },

    beginTextEdit(id: string, point: { x: number; y: number } | null = null) {
      const el = this.elements.find((e) => e.id === id)
      if (!el || !isText(el)) return
      if (this.editingTextId && this.editingTextId !== id) {
        this.commitTextEdit()
      }
      // Snapshot before edits so undo restores prior text.
      if (!this.editingTextId) this.pushHistory()
      this.textEditPoint = point
      this.editingTextId = id
      this.setSelection([id])
    },

    updateTextContent(id: string, text: string) {
      const el = this.elements.find((e) => e.id === id)
      if (!el || !isText(el)) return
      this.updateElement(id, reflowText({ ...el, text: normalizeText(text) }, el))
    },

    autoSizeSelectedText() {
      if (!this.selectedElements.some(el => isText(el) && el.autoSize === false)) return
      this.pushHistory()
      for (const el of this.selectedElements) {
        if (isText(el)) this.updateElement(el.id, reflowText({ ...el, autoSize: true, textWidth: undefined }, el))
      }
    },

    refreshTextLayouts() {
      for (const el of this.elements) {
        if (isText(el)) this.updateElement(el.id, reflowText(el))
      }
    },

    commitTextEdit() {
      if (!this.editingTextId) return
      const id = this.editingTextId
      this.editingTextId = null
      this.textEditPoint = null
      const el = this.elements.find((e) => e.id === id)
      if (el && isText(el) && !el.text.trim()) {
        this.elements = this.elements.filter((e) => e.id !== id)
        this.selectedIds = this.selectedIds.filter((s) => s !== id)
      }
    },

    beginMove(worldX: number, worldY: number) {
      this.pushHistory()
      this.dragOrigin = {
        x: worldX,
        y: worldY,
        elements: this.selectedElements.map((e) => cloneElement(e)),
      }
      this.interaction = 'move'
    },

    moveSelection(worldX: number, worldY: number) {
      if (!this.dragOrigin) return
      const dx = worldX - this.dragOrigin.x
      const dy = worldY - this.dragOrigin.y
      for (const origin of this.dragOrigin.elements) {
        if (isLineLike(origin)) {
          this.updateElement(origin.id, {
            x: origin.x + dx,
            y: origin.y + dy,
            x2: origin.x2 + dx,
            y2: origin.y2 + dy,
          })
        } else if (isPen(origin)) {
          this.updateElement(origin.id, {
            x: origin.x + dx,
            y: origin.y + dy,
            points: origin.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          })
        } else {
          this.updateElement(origin.id, {
            x: origin.x + dx,
            y: origin.y + dy,
          })
        }
      }
    },

    endMove() {
      this.dragOrigin = null
      if (this.interaction === 'move') this.interaction = null
    },

    beginResize(elementId: string, handle: HandleId) {
      const el = this.elements.find((e) => e.id === elementId)
      if (!el) return
      this.pushHistory()
      this.resizeState = {
        elementId,
        handle,
        origin: cloneElement(el),
      }
      this.interaction = 'resize'
    },

    resizeTo(worldX: number, worldY: number) {
      const state = this.resizeState
      if (!state) return
      const origin = state.origin
      if (isText(origin)) {
        this.updateElement(origin.id, resizeText(origin, state.handle, worldX, worldY))
        return
      }
      if (isLineLike(origin)) {
        if (state.handle === 'start') {
          this.updateElement(origin.id, { x: worldX, y: worldY })
        } else if (state.handle === 'end') {
          this.updateElement(origin.id, { x2: worldX, y2: worldY })
        }
        return
      }

      let { x, y, width, height } = origin
      const right = origin.x + origin.width
      const bottom = origin.y + origin.height

      switch (state.handle) {
        case 'nw':
          x = worldX
          y = worldY
          width = right - worldX
          height = bottom - worldY
          break
        case 'ne':
          y = worldY
          width = worldX - origin.x
          height = bottom - worldY
          break
        case 'sw':
          x = worldX
          width = right - worldX
          height = worldY - origin.y
          break
        case 'se':
          width = worldX - origin.x
          height = worldY - origin.y
          break
        default:
          break
      }

      if (width < 0) {
        x += width
        width = Math.abs(width)
      }
      if (height < 0) {
        y += height
        height = Math.abs(height)
      }
      width = Math.max(MIN_SHAPE_SIZE, width)
      height = Math.max(MIN_SHAPE_SIZE, height)

      if (isPen(origin)) {
        const ox = origin.x
        const oy = origin.y
        const ow = Math.max(origin.width, 1e-6)
        const oh = Math.max(origin.height, 1e-6)
        const sx = width / ow
        const sy = height / oh
        const points = origin.points.map((p) => ({
          x: x + (p.x - ox) * sx,
          y: y + (p.y - oy) * sy,
        }))
        const box = boundsFromPoints(points)
        this.updateElement(origin.id, { ...box, points })
        return
      }

      this.updateElement(origin.id, { x, y, width, height })
    },

    endResize() {
      this.resizeState = null
      if (this.interaction === 'resize') this.interaction = null
    },

    beginMarquee(x: number, y: number, additive: boolean) {
      this.marqueeStart = { x, y }
      this.marquee = { x, y, width: 0, height: 0 }
      this.marqueeAdditive = additive
      this.marqueeBaseSelection = additive ? [...this.selectedIds] : []
      if (!additive) this.selectedIds = []
      this.interaction = 'marquee'
    },

    updateMarquee(x2: number, y2: number) {
      if (!this.marqueeStart) return
      const box = normalizeBox(this.marqueeStart.x, this.marqueeStart.y, x2, y2)
      this.marquee = box
      const inside = elementsFullyInRect(
        this.elements,
        box.x,
        box.y,
        box.width,
        box.height,
      )
      if (this.marqueeAdditive) {
        const set = new Set([...this.marqueeBaseSelection, ...inside])
        this.selectedIds = [...set]
      } else {
        this.selectedIds = inside
      }
    },

    endMarquee() {
      const box = this.marquee
      this.marquee = null
      this.marqueeStart = null
      this.marqueeAdditive = false
      this.marqueeBaseSelection = []
      if (this.interaction === 'marquee') this.interaction = null
      // Tiny drag = click on empty canvas → clear (unless shift-additive kept base)
      if (box && box.width < 2 && box.height < 2 && !this.selectedIds.length) {
        // already cleared on begin when not additive
      }
    },
  },
})
