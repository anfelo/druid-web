import { screenToWorld } from '../core/camera/camera'
import { hitTest } from '../core/hit-test/hitTest'
import { isText } from '../core/scene/types'
import { useEditorStore } from '../editor/store'

export type PointerCtx = {
  screenX: number
  screenY: number
  viewport: { width: number; height: number }
  shiftKey: boolean
  button: number
}

function worldFrom(store: ReturnType<typeof useEditorStore>, ctx: PointerCtx) {
  return screenToWorld(
    { x: ctx.screenX, y: ctx.screenY },
    store.camera,
    ctx.viewport,
  )
}

export function onPointerDown(ctx: PointerCtx) {
  const store = useEditorStore()

  // Middle mouse, space+drag, or hand tool pans; present mode only pans.
  if (store.presenting) {
    if (ctx.button === 0 || ctx.button === 1) {
      store.isPanning = true
      store.interaction = 'pan'
    }
    return
  }
  if (
    ctx.button === 1 ||
    (ctx.button === 0 && store.spaceDown) ||
    (ctx.button === 0 && store.activeTool === 'hand')
  ) {
    store.isPanning = true
    store.interaction = 'pan'
    return
  }
  if (ctx.button !== 0) return

  const world = worldFrom(store, ctx)

  if (store.activeTool === 'select') {
    const hit = hitTest(
      store.elements,
      new Set(store.selectedIds),
      world,
      store.camera.zoom,
    )

    if (hit.kind === 'handle') {
      store.beginResize(hit.elementId, hit.handle)
      return
    }

    if (hit.kind === 'element') {
      const already = store.selectedIds.includes(hit.elementId)
      if (ctx.shiftKey) {
        if (already) {
          store.setSelection(store.selectedIds.filter((id) => id !== hit.elementId))
        } else {
          store.setSelection([...store.selectedIds, hit.elementId])
        }
      } else if (!already) {
        store.setSelection([hit.elementId])
      }

      store.beginMove(world.x, world.y)
      return
    }

    // Empty canvas → drag marquee (fully-contained selection)
    store.beginMarquee(world.x, world.y, ctx.shiftKey)
    return
  }

  if (
    store.activeTool === 'rect' ||
    store.activeTool === 'diamond' ||
    store.activeTool === 'ellipse'
  ) {
    store.beginBoxDraft(store.activeTool, world.x, world.y)
    return
  }

  if (store.activeTool === 'line' || store.activeTool === 'arrow') {
    store.beginLineDraft(store.activeTool, world.x, world.y)
    return
  }

  if (store.activeTool === 'pen') {
    store.beginPenDraft(world.x, world.y)
    return
  }

  if (store.activeTool === 'text') {
    store.beginTextCreation(world.x, world.y)
  }
}

export function onPointerMove(ctx: PointerCtx, lastScreen: { x: number; y: number }) {
  const store = useEditorStore()
  const world = worldFrom(store, ctx)

  if (store.interaction === 'pan' || store.isPanning) {
    store.pan(ctx.screenX - lastScreen.x, ctx.screenY - lastScreen.y)
    return
  }

  if (store.interaction === 'text-create') {
    store.updateTextCreation(world.x)
    return
  }

  if (store.interaction === 'marquee') {
    store.updateMarquee(world.x, world.y)
    return
  }

  if (store.interaction === 'draw' && store.draftElement) {
    if (
      store.activeTool === 'rect' ||
      store.activeTool === 'diamond' ||
      store.activeTool === 'ellipse'
    ) {
      store.updateBoxDraft(world.x, world.y)
    } else if (store.activeTool === 'line' || store.activeTool === 'arrow') {
      store.updateLineDraft(world.x, world.y)
    } else if (store.activeTool === 'pen' || store.draftElement.type === 'pen') {
      store.updatePenDraft(world.x, world.y)
    } else if (
      store.draftElement.type === 'rect' ||
      store.draftElement.type === 'diamond' ||
      store.draftElement.type === 'ellipse'
    ) {
      store.updateBoxDraft(world.x, world.y)
    } else {
      store.updateLineDraft(world.x, world.y)
    }
    return
  }

  if (store.interaction === 'move') {
    store.moveSelection(world.x, world.y)
    return
  }

  if (store.interaction === 'resize') {
    store.resizeTo(world.x, world.y)
  }
}

export function onPointerUp(ctx: PointerCtx) {
  const store = useEditorStore()

  if (store.interaction === 'pan' || store.isPanning) {
    store.isPanning = false
    store.interaction = null
    return
  }

  if (store.interaction === 'text-create') {
    store.completeTextCreation(worldFrom(store, ctx).x)
    return
  }

  if (store.interaction === 'marquee') {
    store.endMarquee()
    return
  }

  if (store.interaction === 'draw') {
    if (store.draftElement?.type === 'pen') {
      const world = worldFrom(store, ctx)
      store.updatePenDraft(world.x, world.y, true)
    }
    store.commitDraft()
    store.interaction = null
    return
  }

  if (store.interaction === 'move') {
    store.endMove()
    return
  }

  if (store.interaction === 'resize') {
    store.endResize()
  }
}

export function onDoubleClick(ctx: PointerCtx) {
  const store = useEditorStore()
  if (store.presenting) return
  const world = worldFrom(store, ctx)
  const hit = hitTest(
    store.elements,
    new Set(store.selectedIds),
    world,
    store.camera.zoom,
  )

  if (hit.kind === 'element') {
    const el = store.elements.find((e) => e.id === hit.elementId)
    if (el && isText(el)) {
      store.beginTextEdit(el.id, world)
    }
    return
  }

  // Double-click empty canvas with select (or text) tool creates text.
  if (store.activeTool === 'select' || store.activeTool === 'text') {
    store.placeText(world.x, world.y)
  }
}

export function onWheel(
  screenX: number,
  screenY: number,
  deltaY: number,
  viewport: { width: number; height: number },
) {
  const store = useEditorStore()
  const factor = deltaY > 0 ? 0.9 : 1.1
  store.zoomToward(screenX, screenY, factor, viewport)
}

/** Two-finger trackpad / mouse-wheel pan in screen pixels. */
export function onWheelPan(deltaX: number, deltaY: number, deltaMode: number) {
  const store = useEditorStore()
  let dx = deltaX
  let dy = deltaY
  // Trackpads send pixels (0); mouse wheels often send lines (1).
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) {
    dx *= 16
    dy *= 16
  } else if (deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    dx *= store.viewport.width
    dy *= store.viewport.height
  }
  if (dx === 0 && dy === 0) return
  // Invert so two-finger scroll matches natural document scrolling.
  store.pan(-dx, -dy)
}

/**
 * Trackpad momentum keeps emitting wheel events after fingers lift. Pressing
 * Ctrl/Cmd mid-gesture must not flip those into zoom — lock pan vs zoom to
 * whatever the gesture started as until the stream goes idle.
 */
type WheelGesture = 'pan' | 'zoom'
let wheelGesture: WheelGesture | null = null
let wheelGestureClearTimer = 0
const WHEEL_GESTURE_IDLE_MS = 180

function touchWheelGesture(mode: WheelGesture) {
  wheelGesture = mode
  window.clearTimeout(wheelGestureClearTimer)
  wheelGestureClearTimer = window.setTimeout(() => {
    wheelGesture = null
  }, WHEEL_GESTURE_IDLE_MS)
}

export function handleCanvasWheel(
  e: WheelEvent,
  screenX: number,
  screenY: number,
  viewport: { width: number; height: number },
) {
  e.preventDefault()
  const modifierZoom = e.ctrlKey || e.metaKey
  if (!wheelGesture) {
    touchWheelGesture(modifierZoom ? 'zoom' : 'pan')
  } else {
    touchWheelGesture(wheelGesture)
  }

  if (wheelGesture === 'zoom') {
    // Pinch / Ctrl+wheel: only zoom while the modifier is still held so
    // releasing Cmd/Ctrl mid-stream doesn't keep zooming from leftovers.
    if (modifierZoom) onWheel(screenX, screenY, e.deltaY, viewport)
    return
  }

  onWheelPan(e.deltaX, e.deltaY, e.deltaMode)
}
