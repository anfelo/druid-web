import { getPenGeometry } from './pen'
import { handlePositions } from '../hit-test/hitTest'
import type { Rgba } from '../../shared/colors'
import { canvasStrokeRgba, parseColor } from '../../shared/colors'
import {
  normalize,
  perpendicular,
  scale,
  sub,
  length,
  clamp,
  type Vec2,
} from '../../shared/math'
import type { SceneElement, LineElement } from '../scene/types'
import { isLineLike, isPen, isText } from '../scene/types'

/** Interleaved: x, y, r, g, b, a */
export type SolidVertex = number

/** Target ~2 world-units per chord; keep a high floor for small shapes. */
function ellipseSegmentCount(rx: number, ry: number): number {
  const radius = Math.max(Math.abs(rx), Math.abs(ry), 1)
  return clamp(Math.ceil((Math.PI * 2 * radius) / 2), 64, 256)
}

function pushVertex(out: number[], x: number, y: number, color: Rgba) {
  out.push(x, y, color[0], color[1], color[2], color[3])
}

function pushTriangle(
  out: number[],
  a: Vec2,
  b: Vec2,
  c: Vec2,
  color: Rgba,
) {
  pushVertex(out, a.x, a.y, color)
  pushVertex(out, b.x, b.y, color)
  pushVertex(out, c.x, c.y, color)
}

function pushQuad(out: number[], a: Vec2, b: Vec2, c: Vec2, d: Vec2, color: Rgba) {
  // a--b
  // | /|
  // d--c
  pushTriangle(out, a, b, d, color)
  pushTriangle(out, b, c, d, color)
}

function strokeSegment(out: number[], p0: Vec2, p1: Vec2, halfWidth: number, color: Rgba) {
  const dir = sub(p1, p0)
  const len = length(dir)
  if (len < 1e-6) return
  const n = scale(perpendicular(normalize(dir)), halfWidth)
  pushQuad(
    out,
    { x: p0.x + n.x, y: p0.y + n.y },
    { x: p1.x + n.x, y: p1.y + n.y },
    { x: p1.x - n.x, y: p1.y - n.y },
    { x: p0.x - n.x, y: p0.y - n.y },
    color,
  )
}

/** Compact filled disk for round stroke joins/caps (avoids heavy ellipseSegmentCount floor). */
function fillDisk(out: number[], cx: number, cy: number, radius: number, color: Rgba) {
  if (radius <= 0) return
  const segments = clamp(Math.ceil((Math.PI * 2 * radius) / 2), 10, 24)
  const center = { x: cx, y: cy }
  let prev = { x: cx + radius, y: cy }
  for (let i = 1; i <= segments; i++) {
    const t = (i / segments) * Math.PI * 2
    const next = { x: cx + Math.cos(t) * radius, y: cy + Math.sin(t) * radius }
    pushTriangle(out, center, prev, next, color)
    prev = next
  }
}

/**
 * Constant-width polyline with round joins and caps.
 * Stamping disks at vertices avoids miter spikes on freehand curves.
 */
function strokePolyline(
  out: number[],
  points: Vec2[],
  width: number,
  color: Rgba,
  closed = false,
) {
  const half = width / 2
  if (points.length < 2 || half <= 0) return

  // Drop a duplicate closing vertex when callers pass [...pts, pts[0]].
  let pts = points
  if (closed && points.length > 2) {
    const first = points[0]
    const last = points[points.length - 1]
    if (first === last || (first.x === last.x && first.y === last.y)) {
      pts = points.slice(0, -1)
    }
  }

  if (closed && pts.length >= 3) {
    for (let i = 0; i < pts.length; i++) {
      strokeSegment(out, pts[i], pts[(i + 1) % pts.length], half, color)
    }
    for (const p of pts) {
      fillDisk(out, p.x, p.y, half, color)
    }
    return
  }

  for (let i = 0; i < pts.length - 1; i++) {
    strokeSegment(out, pts[i], pts[i + 1], half, color)
  }
  for (const p of pts) {
    fillDisk(out, p.x, p.y, half, color)
  }
}

function rectCorners(x: number, y: number, w: number, h: number): Vec2[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number, segments?: number): Vec2[] {
  const n = segments ?? ellipseSegmentCount(rx, ry)
  const pts: Vec2[] = []
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2
    pts.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry })
  }
  return pts
}

/**
 * Unit outward normal of the ellipse at parameter t (screen y-down, t increases clockwise).
 */
function ellipseOutwardNormal(rx: number, ry: number, t: number): Vec2 {
  const cos = Math.cos(t)
  const sin = Math.sin(t)
  // Tangent of (rx cos t, ry sin t) is (-rx sin t, ry cos t).
  const tx = -rx * sin
  const ty = ry * cos
  const tlen = Math.hypot(tx, ty) || 1
  // Right normal of the clockwise tangent points outward.
  return { x: ty / tlen, y: -tx / tlen }
}

function fillRect(out: number[], x: number, y: number, w: number, h: number, color: Rgba) {
  if (w <= 0 || h <= 0) return
  const [a, b, c, d] = rectCorners(x, y, w, h)
  pushQuad(out, a, b, c, d, color)
}

/** Slight corner radius that stays subtle and never exceeds half the short side. */
function rectCornerRadius(w: number, h: number): number {
  const short = Math.min(w, h)
  if (short <= 0) return 0
  return Math.min(12, short * 0.16, short / 2)
}

const ROUND_RECT_CORNER_SEGS = 10

/**
 * Clockwise rounded-rect outline (y-down). Same point count for a given
 * segments-per-corner so outer/inner stroke rings line up.
 */
function roundedRectPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  segmentsPerCorner = ROUND_RECT_CORNER_SEGS,
): Vec2[] {
  const r = Math.min(Math.max(0, radius), w / 2, h / 2)
  const pts: Vec2[] = []
  const pushArc = (cx: number, cy: number, a0: number, a1: number) => {
    for (let i = 0; i <= segmentsPerCorner; i++) {
      if (pts.length > 0 && i === 0) continue // shared with previous arc end
      const t = i / segmentsPerCorner
      const a = a0 + (a1 - a0) * t
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r })
    }
  }

  // TL → TR → BR → BL (clockwise in screen space)
  pushArc(x + r, y + r, Math.PI, Math.PI * 1.5)
  pushArc(x + w - r, y + r, Math.PI * 1.5, Math.PI * 2)
  pushArc(x + w - r, y + h - r, 0, Math.PI * 0.5)
  pushArc(x + r, y + h - r, Math.PI * 0.5, Math.PI)

  return pts
}

function fillRoundedRect(
  out: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: Rgba,
) {
  if (w <= 0 || h <= 0) return
  const r = rectCornerRadius(w, h)
  if (r < 0.5) {
    fillRect(out, x, y, w, h, color)
    return
  }
  const pts = roundedRectPoints(x, y, w, h, r)
  const center = { x: x + w / 2, y: y + h / 2 }
  for (let i = 0; i < pts.length; i++) {
    pushTriangle(out, center, pts[i], pts[(i + 1) % pts.length], color)
  }
}

/**
 * Axis-aligned stroked rect as four overlapping strips.
 * Avoids the butt-join notches that polyline segments leave at corners.
 */
function strokeRect(out: number[], x: number, y: number, w: number, h: number, width: number, color: Rgba) {
  if (width <= 0 || w < 0 || h < 0) return
  const hw = width / 2
  // Top & bottom span the full outer width so corners are solid.
  fillRect(out, x - hw, y - hw, w + width, width, color)
  fillRect(out, x - hw, y + h - hw, w + width, width, color)
  // Left & right fill the remaining middle (corners already covered).
  const midH = h - width
  if (midH > 0) {
    fillRect(out, x - hw, y + hw, width, midH, color)
    fillRect(out, x + w - hw, y + hw, width, midH, color)
  }
}

/** Constant-width rounded-rect stroke via outer/inner outline ring. */
function strokeRoundedRect(
  out: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  width: number,
  color: Rgba,
) {
  if (width <= 0 || w < 0 || h < 0) return
  const r = rectCornerRadius(w, h)
  if (r < 0.5) {
    strokeRect(out, x, y, w, h, width, color)
    return
  }

  const hw = width / 2
  const outer = roundedRectPoints(
    x - hw,
    y - hw,
    w + width,
    h + width,
    r + hw,
  )

  const innerW = w - width
  const innerH = h - width
  if (innerW <= 0.5 || innerH <= 0.5) {
    const center = { x: x + w / 2, y: y + h / 2 }
    for (let i = 0; i < outer.length; i++) {
      pushTriangle(out, center, outer[i], outer[(i + 1) % outer.length], color)
    }
    return
  }

  const inner = roundedRectPoints(
    x + hw,
    y + hw,
    innerW,
    innerH,
    Math.max(0, r - hw),
  )
  // Both paths use the same corner segment count → equal length.
  const n = Math.min(outer.length, inner.length)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    pushQuad(out, outer[i], outer[j], inner[j], inner[i], color)
  }
}

/** Sharper than rectCornerRadius (which uses 0.16 / max 12). */
function diamondCornerRadius(w: number, h: number): number {
  const short = Math.min(w, h)
  if (short <= 0) return 0
  const edgeLen = Math.hypot(w / 2, h / 2)
  // Modest rounding so tips stay clearly diamond-like.
  return Math.min(8, short * 0.1, edgeLen * 0.25, short / 2)
}

function diamondVertices(x: number, y: number, w: number, h: number): Vec2[] {
  return [
    { x: x + w / 2, y },
    { x: x + w, y: y + h / 2 },
    { x: x + w / 2, y: y + h },
    { x, y: y + h / 2 },
  ]
}

const ROUND_DIAMOND_CORNER_SEGS = 10

/** True if angle `t` lies on the CCW arc from `a0` to `a1`. */
function angleOnCcwArc(a0: number, a1: number, t: number): boolean {
  let span = a1 - a0
  let rel = t - a0
  while (span < 0) span += Math.PI * 2
  while (span >= Math.PI * 2) span -= Math.PI * 2
  while (rel < 0) rel += Math.PI * 2
  while (rel >= Math.PI * 2) rel -= Math.PI * 2
  return rel <= span + 1e-6
}

/**
 * Clockwise rounded-diamond outline (y-down). Corner arcs pass through each tip
 * so the silhouette stays a diamond (not an inset cushion).
 */
function roundedDiamondPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  segmentsPerCorner = ROUND_DIAMOND_CORNER_SEGS,
): Vec2[] {
  const verts = diamondVertices(x, y, w, h)
  const rDesired = Math.max(0, radius)
  if (rDesired < 0.5) return verts

  const pts: Vec2[] = []
  const n = verts.length

  for (let i = 0; i < n; i++) {
    const prev = verts[(i - 1 + n) % n]
    const curr = verts[i]
    const next = verts[(i + 1) % n]

    const toPrev = normalize(sub(prev, curr))
    const toNext = normalize(sub(next, curr))
    const dot = clamp(toPrev.x * toNext.x + toPrev.y * toNext.y, -1, 1)
    const angle = Math.acos(dot)
    const halfAngle = angle / 2
    if (halfAngle < 1e-4) {
      pts.push(curr)
      continue
    }

    const maxDist =
      Math.min(length(sub(prev, curr)), length(sub(next, curr))) / 2 - 1e-3
    const distAlong = Math.min(rDesired / Math.tan(halfAngle), Math.max(0, maxDist))
    const r = distAlong * Math.tan(halfAngle)
    if (r < 0.5) {
      pts.push(curr)
      continue
    }

    const start = { x: curr.x + toPrev.x * distAlong, y: curr.y + toPrev.y * distAlong }
    const end = { x: curr.x + toNext.x * distAlong, y: curr.y + toNext.y * distAlong }
    // Bisector of toPrev/toNext points into the diamond; arc center is inset from tip.
    const bis = normalize({ x: toPrev.x + toNext.x, y: toPrev.y + toNext.y })
    const centerDist = r / Math.sin(halfAngle)
    const center = { x: curr.x + bis.x * centerDist, y: curr.y + bis.y * centerDist }

    let a0 = Math.atan2(start.y - center.y, start.x - center.x)
    let a1 = Math.atan2(end.y - center.y, end.x - center.x)
    const tipA = Math.atan2(curr.y - center.y, curr.x - center.x)

    // Pick the sweep that passes near the tip (not through the interior).
    if (angleOnCcwArc(a0, a1, tipA)) {
      while (a1 < a0) a1 += Math.PI * 2
    } else {
      while (a1 > a0) a1 -= Math.PI * 2
    }

    for (let s = 0; s <= segmentsPerCorner; s++) {
      if (pts.length > 0 && s === 0) continue
      const t = s / segmentsPerCorner
      const a = a0 + (a1 - a0) * t
      pts.push({ x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r })
    }
  }

  return pts
}

function fillRoundedDiamond(
  out: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: Rgba,
) {
  if (w <= 0 || h <= 0) return
  const r = diamondCornerRadius(w, h)
  const pts = r < 0.5 ? diamondVertices(x, y, w, h) : roundedDiamondPoints(x, y, w, h, r)
  const center = { x: x + w / 2, y: y + h / 2 }
  for (let i = 0; i < pts.length; i++) {
    pushTriangle(out, center, pts[i], pts[(i + 1) % pts.length], color)
  }
}

/** Constant-width rounded-diamond stroke via normal-offset ring. */
function strokeRoundedDiamond(
  out: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  width: number,
  color: Rgba,
) {
  if (width <= 0 || w <= 0 || h <= 0) return
  const r = diamondCornerRadius(w, h)
  const half = width / 2
  const pts =
    r < 0.5 ? diamondVertices(x, y, w, h) : roundedDiamondPoints(x, y, w, h, r)
  const n = pts.length
  if (n < 3) return

  const outer: Vec2[] = []
  const inner: Vec2[] = []
  let minInset = Infinity

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]
    const curr = pts[i]
    const next = pts[(i + 1) % n]
    const e0 = normalize(sub(curr, prev))
    const e1 = normalize(sub(next, curr))
    // Clockwise path → left normal (perpendicular) points outward.
    const n0 = perpendicular(e0)
    const n1 = perpendicular(e1)
    let nx = n0.x + n1.x
    let ny = n0.y + n1.y
    const nlen = Math.hypot(nx, ny) || 1
    nx /= nlen
    ny /= nlen

    outer.push({ x: curr.x + nx * half, y: curr.y + ny * half })
    inner.push({ x: curr.x - nx * half, y: curr.y - ny * half })
    minInset = Math.min(minInset, Math.hypot(curr.x - (x + w / 2), curr.y - (y + h / 2)))
  }

  if (half >= minInset - 1e-6) {
    const center = { x: x + w / 2, y: y + h / 2 }
    for (let i = 0; i < n; i++) {
      pushTriangle(out, center, outer[i], outer[(i + 1) % n], color)
    }
    return
  }

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    pushQuad(out, outer[i], outer[j], inner[j], inner[i], color)
  }
}

function fillEllipse(out: number[], cx: number, cy: number, rx: number, ry: number, color: Rgba) {
  if (rx <= 0 || ry <= 0) return
  const pts = ellipsePoints(cx, cy, rx, ry)
  const center = { x: cx, y: cy }
  for (let i = 0; i < pts.length; i++) {
    const next = pts[(i + 1) % pts.length]
    pushTriangle(out, center, pts[i], next, color)
  }
}

/**
 * Constant-width ellipse stroke via a normal-offset ring (no polyline join artifacts).
 */
function strokeEllipse(
  out: number[],
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  width: number,
  color: Rgba,
) {
  if (width <= 0 || rx <= 0 || ry <= 0) return
  const half = width / 2
  const segments = ellipseSegmentCount(rx + half, ry + half)

  // Stroke thicker than the ellipse — fill the outer offset disc.
  if (half >= Math.min(rx, ry) - 1e-6) {
    const outer: Vec2[] = []
    for (let i = 0; i < segments; i++) {
      const t = (i / segments) * Math.PI * 2
      const cos = Math.cos(t)
      const sin = Math.sin(t)
      const n = ellipseOutwardNormal(rx, ry, t)
      outer.push({
        x: cx + rx * cos + n.x * half,
        y: cy + ry * sin + n.y * half,
      })
    }
    const center = { x: cx, y: cy }
    for (let i = 0; i < segments; i++) {
      pushTriangle(out, center, outer[i], outer[(i + 1) % segments], color)
    }
    return
  }

  const outer: Vec2[] = []
  const inner: Vec2[] = []
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2
    const cos = Math.cos(t)
    const sin = Math.sin(t)
    const px = cx + rx * cos
    const py = cy + ry * sin
    const n = ellipseOutwardNormal(rx, ry, t)
    outer.push({ x: px + n.x * half, y: py + n.y * half })
    inner.push({ x: px - n.x * half, y: py - n.y * half })
  }

  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments
    pushQuad(out, outer[i], outer[j], inner[j], inner[i], color)
  }
}

function arrowHeadSize(el: LineElement, shaftLen: number) {
  // Longer, narrower head reads as a full point instead of a stubby chevron.
  const headLen = Math.min(Math.max(12, el.strokeWidth * 5), Math.max(1, shaftLen * 0.42))
  const headWidth = headLen * 0.48
  return { headLen, headWidth }
}

function arrowHead(out: number[], el: LineElement, color: Rgba) {
  const tip = { x: el.x2, y: el.y2 }
  const start = { x: el.x, y: el.y }
  const span = sub(tip, start)
  const shaftLen = length(span)
  const dir = normalize(span)
  if (shaftLen < 1e-6) return

  const { headLen, headWidth } = arrowHeadSize(el, shaftLen)
  const back = { x: tip.x - dir.x * headLen, y: tip.y - dir.y * headLen }
  const n = scale(perpendicular(dir), headWidth / 2)
  pushTriangle(
    out,
    tip,
    { x: back.x + n.x, y: back.y + n.y },
    { x: back.x - n.x, y: back.y - n.y },
    color,
  )
}

function tessellateLine(out: number[], el: LineElement, darkMode: boolean) {
  const stroke = canvasStrokeRgba(el.strokeColor, darkMode)
  const half = el.strokeWidth / 2
  const start = { x: el.x, y: el.y }
  const tip = { x: el.x2, y: el.y2 }

  if (el.type === 'arrow') {
    const span = sub(tip, start)
    const shaftLen = length(span)
    const dir = normalize(span)
    if (shaftLen < 1e-6) return

    const { headLen } = arrowHeadSize(el, shaftLen)
    // Stop the shaft at the head base so the stroke butt doesn't blunt the tip.
    const shaftEnd = {
      x: tip.x - dir.x * headLen,
      y: tip.y - dir.y * headLen,
    }
    strokeSegment(out, start, shaftEnd, half, stroke)
    arrowHead(out, el, stroke)
    return
  }

  strokeSegment(out, start, tip, half, stroke)
}

function selectionColor(): Rgba {
  return [0.25, 0.47, 0.96, 1]
}

function tessellateSelectionOutline(out: number[], el: SceneElement) {
  const color = selectionColor()
  const width = 1.5
  if (isLineLike(el)) {
    strokeSegment(out, { x: el.x, y: el.y }, { x: el.x2, y: el.y2 }, (el.strokeWidth + 4) / 2, [
      color[0],
      color[1],
      color[2],
      0.5,
    ])
    return
  }
  if (isPen(el)) {
    strokeRect(out, el.x - 2, el.y - 2, el.width + 4, el.height + 4, width, color)
    return
  }
  if (isText(el)) {
    strokeRect(out, el.x - 2, el.y - 2, el.width + 4, el.height + 4, width, color)
    return
  }
  if (el.type === 'ellipse') {
    strokeEllipse(
      out,
      el.x + el.width / 2,
      el.y + el.height / 2,
      el.width / 2 + 2,
      el.height / 2 + 2,
      width,
      color,
    )
    return
  }
  if (el.type === 'diamond') {
    strokeRoundedDiamond(out, el.x - 2, el.y - 2, el.width + 4, el.height + 4, width, color)
    return
  }
  if (el.type === 'rect') {
    strokeRoundedRect(out, el.x - 2, el.y - 2, el.width + 4, el.height + 4, width, color)
    return
  }
  strokeRect(out, el.x - 2, el.y - 2, el.width + 4, el.height + 4, width, color)
}

function tessellateHandles(out: number[], el: SceneElement) {
  if (isLineLike(el)) {
    const handles = [
      { x: el.x, y: el.y },
      { x: el.x2, y: el.y2 },
    ]
    const color: Rgba = [1, 1, 1, 1]
    const border = selectionColor()
    const s = 6
    for (const h of handles) {
      fillRect(out, h.x - s / 2, h.y - s / 2, s, s, color)
      strokeRect(out, h.x - s / 2, h.y - s / 2, s, s, 1.5, border)
    }
    return
  }
  if (
    el.type === 'ellipse' ||
    el.type === 'rect' ||
    el.type === 'diamond' ||
    el.type === 'text' ||
    el.type === 'pen'
  ) {
    const corners = handlePositions(el)
    const color: Rgba = [1, 1, 1, 1]
    const border = selectionColor()
    const s = 7
    for (const h of corners) {
      fillRect(out, h.x - s / 2, h.y - s / 2, s, s, color)
      strokeRect(out, h.x - s / 2, h.y - s / 2, s, s, 1.5, border)
    }
  }
}

export function tessellateScene(
  elements: SceneElement[],
  selectedIds: ReadonlySet<string>,
  draft: SceneElement | null,
  marquee: { x: number; y: number; width: number; height: number } | null = null,
  darkMode = false,
): Float32Array {
  const out: number[] = []
  const all = draft ? [...elements, draft] : elements

  for (const el of all) {
    if (isText(el)) continue

    if (isLineLike(el)) {
      tessellateLine(out, el, darkMode)
      continue
    }

    if (isPen(el)) {
      if (el.strokeWidth > 0 && el.points.length >= 2) {
        strokePolyline(out, getPenGeometry(el.points).points, el.strokeWidth, canvasStrokeRgba(el.strokeColor, darkMode))
      }
      continue
    }

    const fill = el.fillColor ? parseColor(el.fillColor) : null
    const stroke = canvasStrokeRgba(el.strokeColor, darkMode)

    if (el.type === 'rect') {
      if (fill) fillRoundedRect(out, el.x, el.y, el.width, el.height, fill)
      if (el.strokeWidth > 0) {
        strokeRoundedRect(out, el.x, el.y, el.width, el.height, el.strokeWidth, stroke)
      }
    } else if (el.type === 'diamond') {
      if (fill) fillRoundedDiamond(out, el.x, el.y, el.width, el.height, fill)
      if (el.strokeWidth > 0) {
        strokeRoundedDiamond(out, el.x, el.y, el.width, el.height, el.strokeWidth, stroke)
      }
    } else if (el.type === 'ellipse') {
      const cx = el.x + el.width / 2
      const cy = el.y + el.height / 2
      const rx = el.width / 2
      const ry = el.height / 2
      if (fill && rx > 0 && ry > 0) fillEllipse(out, cx, cy, rx, ry, fill)
      if (el.strokeWidth > 0 && rx > 0 && ry > 0) {
        strokeEllipse(out, cx, cy, rx, ry, el.strokeWidth, stroke)
      }
    }
  }

  for (const el of elements) {
    if (!selectedIds.has(el.id)) continue
    tessellateSelectionOutline(out, el)
    tessellateHandles(out, el)
  }

  if (marquee && (marquee.width > 0 || marquee.height > 0)) {
    const fill: Rgba = [0.35, 0.45, 0.95, 0.12]
    const stroke: Rgba = [0.35, 0.45, 0.95, 0.85]
    fillRect(out, marquee.x, marquee.y, marquee.width, marquee.height, fill)
    strokeRect(out, marquee.x, marquee.y, marquee.width, marquee.height, 1, stroke)
  }

  return new Float32Array(out)
}

export const SOLID_VERTEX_FLOATS = 6
export const SOLID_VERTEX_STRIDE = SOLID_VERTEX_FLOATS * 4
