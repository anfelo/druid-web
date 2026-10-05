export type ToolId =
  | 'hand'
  | 'select'
  | 'rect'
  | 'diamond'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'pen'
  | 'text'

export type ElementType = 'rect' | 'diamond' | 'ellipse' | 'line' | 'arrow' | 'pen' | 'text'

export type ElementBase = {
  id: string
  type: ElementType
  x: number
  y: number
  width: number
  height: number
  rotation: number
  strokeColor: string
  fillColor: string | null
  strokeWidth: number
}

export type BoxElement = ElementBase & {
  type: 'rect' | 'diamond' | 'ellipse'
}

export type LineElement = ElementBase & {
  type: 'line' | 'arrow'
  x2: number
  y2: number
}

export type PenElement = ElementBase & {
  type: 'pen'
  points: { x: number; y: number }[]
}

export type TextAlign = 'start' | 'center' | 'end'

export type TextElement = ElementBase & {
  type: 'text'
  text: string
  fontSize: number
  fontFamily: string
  /** Optional for compatibility with scenes saved before text layout was added. */
  autoSize?: boolean
  textAlign?: TextAlign
  /** Unscaled wrapping width; width/height on ElementBase are world-space bounds. */
  textWidth?: number
  scale?: number
}

export type SceneElement = BoxElement | LineElement | PenElement | TextElement

export type CameraState = {
  x: number
  y: number
  zoom: number
}

export const MIN_SHAPE_SIZE = 4
export const HANDLE_SIZE = 8
export const HIT_SLOP = 6
/** Minimum screen-space distance (CSS pixels) between consecutive freehand samples. */
export const PEN_SAMPLE_DIST = 1.5

export function isLineLike(el: SceneElement): el is LineElement {
  return el.type === 'line' || el.type === 'arrow'
}

export function isBoxLike(el: SceneElement): el is BoxElement {
  return el.type === 'rect' || el.type === 'diamond' || el.type === 'ellipse'
}

export function isPen(el: SceneElement): el is PenElement {
  return el.type === 'pen'
}

export function isText(el: SceneElement): el is TextElement {
  return el.type === 'text'
}

export function normalizeBox(x: number, y: number, x2: number, y2: number) {
  const left = Math.min(x, x2)
  const top = Math.min(y, y2)
  const width = Math.abs(x2 - x)
  const height = Math.abs(y2 - y)
  return { x: left, y: top, width, height }
}

export function boundsFromPoints(points: { x: number; y: number }[]): {
  x: number
  y: number
  width: number
  height: number
} {
  if (points.length === 0) return { x: 0, y: 0, width: 1, height: 1 }
  let minX = points[0].x
  let minY = points[0].y
  let maxX = points[0].x
  let maxY = points[0].y
  for (let i = 1; i < points.length; i++) {
    const p = points[i]
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  }
}

export function pathLength(points: { x: number; y: number }[]): number {
  let len = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    len += Math.hypot(b.x - a.x, b.y - a.y)
  }
  return len
}

export function getElementBounds(el: SceneElement): {
  x: number
  y: number
  width: number
  height: number
} {
  if (isLineLike(el)) {
    const minX = Math.min(el.x, el.x2)
    const minY = Math.min(el.y, el.y2)
    const maxX = Math.max(el.x, el.x2)
    const maxY = Math.max(el.y, el.y2)
    return {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    }
  }
  if (isPen(el)) {
    return boundsFromPoints(el.points)
  }
  return { x: el.x, y: el.y, width: el.width, height: el.height }
}
