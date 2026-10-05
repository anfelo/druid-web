import { getPenGeometry } from '../geometry/pen'
import { dist, type Vec2 } from '../../shared/math'
import {
  type SceneElement,
  type LineElement,
  type PenElement,
  HIT_SLOP,
  HANDLE_SIZE,
  isLineLike,
  isPen,
  isText,
  getElementBounds,
} from '../scene/types'

export type HandleId =
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'left'
  | 'right'
  | 'start'
  | 'end'

export type HitResult =
  | { kind: 'handle'; elementId: string; handle: HandleId }
  | { kind: 'element'; elementId: string }
  | { kind: 'none' }

function pointInRect(p: Vec2, x: number, y: number, w: number, h: number, padding = 0): boolean {
  return (
    p.x >= x - padding &&
    p.x <= x + w + padding &&
    p.y >= y - padding &&
    p.y <= y + h + padding
  )
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-8) return dist(p, a)
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy })
}

function hitLine(el: LineElement, p: Vec2, zoom: number): boolean {
  const threshold = (el.strokeWidth / 2 + HIT_SLOP) / zoom
  return (
    distToSegment(p, { x: el.x, y: el.y }, { x: el.x2, y: el.y2 }) <= threshold
  )
}

function hitPen(el: PenElement, p: Vec2, zoom: number): boolean {
  const threshold = el.strokeWidth / 2 + HIT_SLOP / zoom
  const pts = getPenGeometry(el.points).points
  if (pts.length === 0) return false
  if (pts.length === 1) return dist(p, pts[0]) <= threshold
  for (let i = 0; i < pts.length - 1; i++) {
    if (distToSegment(p, pts[i], pts[i + 1]) <= threshold) return true
  }
  return false
}

function hitEllipse(el: SceneElement, p: Vec2): boolean {
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  const rx = el.width / 2
  const ry = el.height / 2
  if (rx <= 0 || ry <= 0) return false
  const nx = (p.x - cx) / rx
  const ny = (p.y - cy) / ry
  return nx * nx + ny * ny <= 1
}

/** Axis-aligned diamond (rhombus): |nx| + |ny| <= 1 in unit box space. */
function hitDiamond(el: SceneElement, p: Vec2): boolean {
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  const hw = el.width / 2
  const hh = el.height / 2
  if (hw <= 0 || hh <= 0) return false
  return Math.abs((p.x - cx) / hw) + Math.abs((p.y - cy) / hh) <= 1
}

function hitElement(el: SceneElement, p: Vec2, zoom: number): boolean {
  if (isLineLike(el)) return hitLine(el, p, zoom)
  if (isPen(el)) return hitPen(el, p, zoom)
  if (el.type === 'ellipse') {
    if (el.fillColor) return hitEllipse(el, p)
    // stroke-only: near ellipse rim
    const cx = el.x + el.width / 2
    const cy = el.y + el.height / 2
    const rx = Math.max(el.width / 2, 1)
    const ry = Math.max(el.height / 2, 1)
    const nx = (p.x - cx) / rx
    const ny = (p.y - cy) / ry
    const r = Math.sqrt(nx * nx + ny * ny)
    const threshold = (el.strokeWidth / 2 + HIT_SLOP) / Math.min(rx, ry) / zoom
    return Math.abs(r - 1) <= threshold * 3 || (el.fillColor !== null && r <= 1)
  }
  if (el.type === 'diamond') {
    if (el.fillColor) return hitDiamond(el, p)
    // stroke-only: near diamond rim in L1 unit space
    const cx = el.x + el.width / 2
    const cy = el.y + el.height / 2
    const hw = Math.max(el.width / 2, 1)
    const hh = Math.max(el.height / 2, 1)
    const d = Math.abs((p.x - cx) / hw) + Math.abs((p.y - cy) / hh)
    const threshold = (el.strokeWidth / 2 + HIT_SLOP) / Math.min(hw, hh) / zoom
    return Math.abs(d - 1) <= threshold * 3
  }
  const pad = HIT_SLOP / zoom
  return pointInRect(p, el.x, el.y, el.width, el.height, pad)
}

export function handlePositions(el: SceneElement): { id: HandleId; x: number; y: number }[] {
  if (isLineLike(el)) {
    return [
      { id: 'start', x: el.x, y: el.y },
      { id: 'end', x: el.x2, y: el.y2 },
    ]
  }
  return [
    { id: 'nw', x: el.x, y: el.y },
    { id: 'ne', x: el.x + el.width, y: el.y },
    { id: 'sw', x: el.x, y: el.y + el.height },
    { id: 'se', x: el.x + el.width, y: el.y + el.height },
    ...(isText(el) ? [
      { id: 'left' as const, x: el.x, y: el.y + el.height / 2 },
      { id: 'right' as const, x: el.x + el.width, y: el.y + el.height / 2 },
    ] : []),
  ]
}

export function hitTestHandles(
  elements: SceneElement[],
  selectedIds: ReadonlySet<string>,
  world: Vec2,
  zoom: number,
): HitResult {
  const half = HANDLE_SIZE / 2 / zoom
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]
    if (!selectedIds.has(el.id)) continue
    for (const h of handlePositions(el)) {
      if (
        world.x >= h.x - half &&
        world.x <= h.x + half &&
        world.y >= h.y - half &&
        world.y <= h.y + half
      ) {
        return { kind: 'handle', elementId: el.id, handle: h.id }
      }
    }
  }
  return { kind: 'none' }
}

export function hitTestElements(
  elements: SceneElement[],
  world: Vec2,
  zoom: number,
): HitResult {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]
    if (hitElement(el, world, zoom)) {
      return { kind: 'element', elementId: el.id }
    }
  }
  return { kind: 'none' }
}

export function hitTest(
  elements: SceneElement[],
  selectedIds: ReadonlySet<string>,
  world: Vec2,
  zoom: number,
): HitResult {
  const handleHit = hitTestHandles(elements, selectedIds, world, zoom)
  if (handleHit.kind !== 'none') return handleHit
  return hitTestElements(elements, world, zoom)
}

export function elementsFullyInRect(
  elements: SceneElement[],
  x: number,
  y: number,
  w: number,
  h: number,
): string[] {
  const left = Math.min(x, x + w)
  const top = Math.min(y, y + h)
  const right = Math.max(x, x + w)
  const bottom = Math.max(y, y + h)
  const ids: string[] = []
  for (const el of elements) {
    const b = getElementBounds(el)
    if (
      b.x >= left &&
      b.y >= top &&
      b.x + b.width <= right &&
      b.y + b.height <= bottom
    ) {
      ids.push(el.id)
    }
  }
  return ids
}

/** @deprecated use elementsFullyInRect for selection; kept for intersection queries */
export function elementsInRect(
  elements: SceneElement[],
  x: number,
  y: number,
  w: number,
  h: number,
): string[] {
  const left = Math.min(x, x + w)
  const top = Math.min(y, y + h)
  const right = Math.max(x, x + w)
  const bottom = Math.max(y, y + h)
  const ids: string[] = []
  for (const el of elements) {
    const b = getElementBounds(el)
    if (
      b.x < right &&
      b.x + b.width > left &&
      b.y < bottom &&
      b.y + b.height > top
    ) {
      ids.push(el.id)
    }
  }
  return ids
}
