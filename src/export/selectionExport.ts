import { getPenGeometry } from '../core/geometry/pen'
import {
  getElementBounds,
  isPen,
  isText,
  type LineElement,
  type SceneElement,
  type TextElement,
} from '../core/scene/types'
import { canvasFont, getTextLayout, textScale } from '../core/text/layout'
import { length, normalize, perpendicular, scale, sub, type Vec2 } from '../shared/math'

import { CANVAS_CLEAR_LIGHT_HEX } from '../shared/colors'

/** Matches WebGL/WebGPU light canvas clear. */
export const EXPORT_BG_COLOR = CANVAS_CLEAR_LIGHT_HEX

const EXPORT_PADDING = 8

export type ExportOptions = {
  scale: 1 | 2 | 3
  /** When true, fill with backgroundColor; otherwise transparent. */
  background: boolean
  /** Defaults to the canvas background color. */
  backgroundColor?: string
}

export type ExportBounds = {
  x: number
  y: number
  width: number
  height: number
}

/** Same corner radius rule as tessellate. */
function rectCornerRadius(w: number, h: number): number {
  const short = Math.min(w, h)
  if (short <= 0) return 0
  return Math.min(12, short * 0.16, short / 2)
}

/** Sharper than rect — matches tessellate.diamondCornerRadius. */
function diamondCornerRadius(w: number, h: number): number {
  const short = Math.min(w, h)
  if (short <= 0) return 0
  const edgeLen = Math.hypot(w / 2, h / 2)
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
 * Canvas path for a diamond with rounded corners (arcTo at each tip).
 */
function roundedDiamondPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const verts = diamondVertices(x, y, w, h)
  const rDesired = Math.max(0, radius)
  ctx.beginPath()
  if (rDesired < 0.5) {
    ctx.moveTo(verts[0].x, verts[0].y)
    for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y)
    ctx.closePath()
    return
  }

  const n = verts.length
  for (let i = 0; i < n; i++) {
    const prev = verts[(i - 1 + n) % n]
    const curr = verts[i]
    const next = verts[(i + 1) % n]
    const toPrevX = prev.x - curr.x
    const toPrevY = prev.y - curr.y
    const toNextX = next.x - curr.x
    const toNextY = next.y - curr.y
    const lenPrev = Math.hypot(toPrevX, toPrevY) || 1
    const lenNext = Math.hypot(toNextX, toNextY) || 1
    const u1x = toPrevX / lenPrev
    const u1y = toPrevY / lenPrev
    const u2x = toNextX / lenNext
    const u2y = toNextY / lenNext
    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y))
    const halfAngle = Math.acos(dot) / 2
    if (halfAngle < 1e-4) {
      if (i === 0) ctx.moveTo(curr.x, curr.y)
      else ctx.lineTo(curr.x, curr.y)
      continue
    }
    const maxDist = Math.min(lenPrev, lenNext) / 2 - 1e-3
    const distAlong = Math.min(rDesired / Math.tan(halfAngle), Math.max(0, maxDist))
    const r = distAlong * Math.tan(halfAngle)
    const startX = curr.x + u1x * distAlong
    const startY = curr.y + u1y * distAlong
    if (i === 0) ctx.moveTo(startX, startY)
    else ctx.lineTo(startX, startY)
    if (r < 0.5) {
      ctx.lineTo(curr.x, curr.y)
    } else {
      ctx.arcTo(curr.x, curr.y, curr.x + u2x * distAlong, curr.y + u2y * distAlong, r)
    }
  }
  ctx.closePath()
}

/** Same arrow head sizing as tessellate. */
function arrowHeadSize(el: LineElement, shaftLen: number) {
  const headLen = Math.min(Math.max(12, el.strokeWidth * 5), Math.max(1, shaftLen * 0.42))
  const headWidth = headLen * 0.48
  return { headLen, headWidth }
}

function arrowHeadPoints(el: LineElement): [Vec2, Vec2, Vec2] | null {
  const tip = { x: el.x2, y: el.y2 }
  const start = { x: el.x, y: el.y }
  const span = sub(tip, start)
  const shaftLen = length(span)
  if (shaftLen < 1e-6) return null
  const dir = normalize(span)
  const { headLen, headWidth } = arrowHeadSize(el, shaftLen)
  const back = { x: tip.x - dir.x * headLen, y: tip.y - dir.y * headLen }
  const n = scale(perpendicular(dir), headWidth / 2)
  return [tip, { x: back.x + n.x, y: back.y + n.y }, { x: back.x - n.x, y: back.y - n.y }]
}

function elementInflation(el: SceneElement): number {
  let pad = el.strokeWidth / 2
  if (el.type === 'arrow') {
    const shaftLen = Math.hypot(el.x2 - el.x, el.y2 - el.y)
    const { headLen, headWidth } = arrowHeadSize(el, shaftLen)
    pad = Math.max(pad, headLen, headWidth / 2)
  }
  return pad
}

export function getExportBounds(elements: SceneElement[]): ExportBounds {
  if (elements.length === 0) {
    return { x: 0, y: 0, width: 1, height: 1 }
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const el of elements) {
    const b = getElementBounds(el)
    const pad = elementInflation(el)
    minX = Math.min(minX, b.x - pad)
    minY = Math.min(minY, b.y - pad)
    maxX = Math.max(maxX, b.x + b.width + pad)
    maxY = Math.max(maxY, b.y + b.height + pad)
  }

  return {
    x: minX - EXPORT_PADDING,
    y: minY - EXPORT_PADDING,
    width: Math.max(1, maxX - minX + EXPORT_PADDING * 2),
    height: Math.max(1, maxY - minY + EXPORT_PADDING * 2),
  }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(Math.max(0, r), w / 2, h / 2)
  ctx.beginPath()
  if (radius < 0.5) {
    ctx.rect(x, y, w, h)
    return
  }
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function drawText(ctx: CanvasRenderingContext2D, el: TextElement) {
  ctx.fillStyle = el.strokeColor || '#111'
  const scale = textScale(el)
  ctx.font = canvasFont(el.fontSize * scale, el.fontFamily)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  for (const line of getTextLayout(el).lines) {
    ctx.fillText(line.text, el.x + line.x * scale, el.y + line.baseline * scale)
  }
}

function drawElement(ctx: CanvasRenderingContext2D, el: SceneElement) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = el.strokeColor
  ctx.lineWidth = el.strokeWidth

  if (el.type === 'rect') {
    const r = rectCornerRadius(el.width, el.height)
    if (el.fillColor) {
      ctx.fillStyle = el.fillColor
      roundedRectPath(ctx, el.x, el.y, el.width, el.height, r)
      ctx.fill()
    }
    if (el.strokeWidth > 0) {
      roundedRectPath(ctx, el.x, el.y, el.width, el.height, r)
      ctx.stroke()
    }
    return
  }

  if (el.type === 'diamond') {
    const r = diamondCornerRadius(el.width, el.height)
    if (el.fillColor) {
      ctx.fillStyle = el.fillColor
      roundedDiamondPath(ctx, el.x, el.y, el.width, el.height, r)
      ctx.fill()
    }
    if (el.strokeWidth > 0) {
      roundedDiamondPath(ctx, el.x, el.y, el.width, el.height, r)
      ctx.stroke()
    }
    return
  }

  if (el.type === 'ellipse') {
    const cx = el.x + el.width / 2
    const cy = el.y + el.height / 2
    const rx = Math.abs(el.width / 2)
    const ry = Math.abs(el.height / 2)
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
    if (el.fillColor) {
      ctx.fillStyle = el.fillColor
      ctx.fill()
    }
    if (el.strokeWidth > 0) ctx.stroke()
    return
  }

  if (el.type === 'line') {
    ctx.beginPath()
    ctx.moveTo(el.x, el.y)
    ctx.lineTo(el.x2, el.y2)
    ctx.stroke()
    return
  }

  if (el.type === 'arrow') {
    const tip = { x: el.x2, y: el.y2 }
    const start = { x: el.x, y: el.y }
    const span = sub(tip, start)
    const shaftLen = length(span)
    if (shaftLen < 1e-6) return
    const dir = normalize(span)
    const { headLen } = arrowHeadSize(el, shaftLen)
    const shaftEnd = {
      x: tip.x - dir.x * headLen,
      y: tip.y - dir.y * headLen,
    }
    ctx.beginPath()
    ctx.moveTo(start.x, start.y)
    ctx.lineTo(shaftEnd.x, shaftEnd.y)
    ctx.stroke()

    const head = arrowHeadPoints(el)
    if (head) {
      ctx.fillStyle = el.strokeColor
      ctx.beginPath()
      ctx.moveTo(head[0].x, head[0].y)
      ctx.lineTo(head[1].x, head[1].y)
      ctx.lineTo(head[2].x, head[2].y)
      ctx.closePath()
      ctx.fill()
    }
    return
  }

  if (isPen(el)) {
    if (el.points.length < 2) return
    ctx.stroke(new Path2D(getPenGeometry(el.points).path))
    return
  }

  if (isText(el)) {
    drawText(ctx, el)
  }
}

export function renderSelectionToCanvas(
  elements: SceneElement[],
  options: ExportOptions,
): HTMLCanvasElement {
  const bounds = getExportBounds(elements)
  const canvas = document.createElement('canvas')
  const w = Math.max(1, Math.ceil(bounds.width * options.scale))
  const h = Math.max(1, Math.ceil(bounds.height * options.scale))
  canvas.width = w
  canvas.height = h

  const ctx = canvas.getContext('2d')!
  if (options.background) {
    ctx.fillStyle = options.backgroundColor ?? EXPORT_BG_COLOR
    ctx.fillRect(0, 0, w, h)
  } else {
    ctx.clearRect(0, 0, w, h)
  }

  ctx.setTransform(options.scale, 0, 0, options.scale, -bounds.x * options.scale, -bounds.y * options.scale)
  for (const el of elements) {
    drawElement(ctx, el)
  }
  return canvas
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Failed to encode canvas'))
    }, type)
  })
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function svgRoundedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | null,
  stroke: string,
  strokeWidth: number,
): string {
  const radius = Math.min(Math.max(0, r), w / 2, h / 2)
  const fillAttr = fill ? ` fill="${escapeXml(fill)}"` : ' fill="none"'
  const strokeAttr =
    strokeWidth > 0
      ? ` stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"`
      : ' stroke="none"'
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" ry="${radius}"${fillAttr}${strokeAttr} />`
}

function svgRoundedDiamond(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fill: string | null,
  stroke: string,
  strokeWidth: number,
): string {
  const verts = diamondVertices(x, y, w, h)
  const rDesired = Math.max(0, radius)
  const fillAttr = fill ? ` fill="${escapeXml(fill)}"` : ' fill="none"'
  const strokeAttr =
    strokeWidth > 0
      ? ` stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linejoin="round"`
      : ' stroke="none"'

  if (rDesired < 0.5) {
    const points = verts.map((v) => `${v.x},${v.y}`).join(' ')
    return `<polygon points="${points}"${fillAttr}${strokeAttr} />`
  }

  const parts: string[] = []
  const n = verts.length
  for (let i = 0; i < n; i++) {
    const prev = verts[(i - 1 + n) % n]
    const curr = verts[i]
    const next = verts[(i + 1) % n]
    const toPrevX = prev.x - curr.x
    const toPrevY = prev.y - curr.y
    const toNextX = next.x - curr.x
    const toNextY = next.y - curr.y
    const lenPrev = Math.hypot(toPrevX, toPrevY) || 1
    const lenNext = Math.hypot(toNextX, toNextY) || 1
    const u1x = toPrevX / lenPrev
    const u1y = toPrevY / lenPrev
    const u2x = toNextX / lenNext
    const u2y = toNextY / lenNext
    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y))
    const halfAngle = Math.acos(dot) / 2
    if (halfAngle < 1e-4) {
      parts.push(i === 0 ? `M ${curr.x} ${curr.y}` : `L ${curr.x} ${curr.y}`)
      continue
    }
    const maxDist = Math.min(lenPrev, lenNext) / 2 - 1e-3
    const distAlong = Math.min(rDesired / Math.tan(halfAngle), Math.max(0, maxDist))
    const r = distAlong * Math.tan(halfAngle)
    const startX = curr.x + u1x * distAlong
    const startY = curr.y + u1y * distAlong
    const endX = curr.x + u2x * distAlong
    const endY = curr.y + u2y * distAlong
    parts.push(i === 0 ? `M ${startX} ${startY}` : `L ${startX} ${startY}`)
    if (r < 0.5) {
      parts.push(`L ${curr.x} ${curr.y}`)
    } else {
      const bisX = u1x + u2x
      const bisY = u1y + u2y
      const bisLen = Math.hypot(bisX, bisY) || 1
      const centerDist = r / Math.sin(halfAngle)
      const cx = curr.x + (bisX / bisLen) * centerDist
      const cy = curr.y + (bisY / bisLen) * centerDist
      const a0 = Math.atan2(startY - cy, startX - cx)
      const a1 = Math.atan2(endY - cy, endX - cx)
      const tipA = Math.atan2(curr.y - cy, curr.x - cx)
      // sweep 0 = CCW, 1 = CW — pick the one that passes near the tip.
      const sweep = angleOnCcwArc(a0, a1, tipA) ? 0 : 1
      parts.push(`A ${r} ${r} 0 0 ${sweep} ${endX} ${endY}`)
    }
  }
  parts.push('Z')
  return `<path d="${parts.join(' ')}"${fillAttr}${strokeAttr} />`
}

function elementToSvg(el: SceneElement): string {
  if (el.type === 'rect') {
    return svgRoundedRect(
      el.x,
      el.y,
      el.width,
      el.height,
      rectCornerRadius(el.width, el.height),
      el.fillColor,
      el.strokeColor,
      el.strokeWidth,
    )
  }

  if (el.type === 'diamond') {
    return svgRoundedDiamond(
      el.x,
      el.y,
      el.width,
      el.height,
      diamondCornerRadius(el.width, el.height),
      el.fillColor,
      el.strokeColor,
      el.strokeWidth,
    )
  }

  if (el.type === 'ellipse') {
    const cx = el.x + el.width / 2
    const cy = el.y + el.height / 2
    const rx = Math.abs(el.width / 2)
    const ry = Math.abs(el.height / 2)
    const fillAttr = el.fillColor ? ` fill="${escapeXml(el.fillColor)}"` : ' fill="none"'
    const strokeAttr =
      el.strokeWidth > 0
        ? ` stroke="${escapeXml(el.strokeColor)}" stroke-width="${el.strokeWidth}"`
        : ' stroke="none"'
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${fillAttr}${strokeAttr} />`
  }

  if (el.type === 'line') {
    return `<line x1="${el.x}" y1="${el.y}" x2="${el.x2}" y2="${el.y2}" stroke="${escapeXml(el.strokeColor)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" />`
  }

  if (el.type === 'arrow') {
    const tip = { x: el.x2, y: el.y2 }
    const start = { x: el.x, y: el.y }
    const span = sub(tip, start)
    const shaftLen = length(span)
    if (shaftLen < 1e-6) return ''
    const dir = normalize(span)
    const { headLen } = arrowHeadSize(el, shaftLen)
    const shaftEnd = {
      x: tip.x - dir.x * headLen,
      y: tip.y - dir.y * headLen,
    }
    const head = arrowHeadPoints(el)
    const line = `<line x1="${start.x}" y1="${start.y}" x2="${shaftEnd.x}" y2="${shaftEnd.y}" stroke="${escapeXml(el.strokeColor)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" />`
    if (!head) return line
    const poly = `<polygon points="${head[0].x},${head[0].y} ${head[1].x},${head[1].y} ${head[2].x},${head[2].y}" fill="${escapeXml(el.strokeColor)}" />`
    return `${line}${poly}`
  }

  if (isPen(el)) {
    if (el.points.length < 2) return ''
    const d = getPenGeometry(el.points).path
    return `<path d="${d}" fill="none" stroke="${escapeXml(el.strokeColor)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`
  }

  if (isText(el)) {
    const scale = textScale(el)
    const family = escapeXml(el.fontFamily || 'IBM Plex Sans')
    const color = escapeXml(el.strokeColor || '#111')
    const tspans = getTextLayout(el).lines.map(line =>
      `<tspan x="${el.x + line.x * scale}" y="${el.y + line.baseline * scale}">${escapeXml(line.text)}</tspan>`,
    ).join('')
    return `<text font-family="${family}" font-size="${el.fontSize * scale}" fill="${color}" xml:space="preserve" style="white-space:pre">${tspans}</text>`
  }

  return ''
}

export function renderSelectionToSvg(elements: SceneElement[], options: ExportOptions): string {
  const bounds = getExportBounds(elements)
  const w = bounds.width * options.scale
  const h = bounds.height * options.scale
  const bg = options.background
    ? `<rect width="100%" height="100%" fill="${escapeXml(options.backgroundColor ?? EXPORT_BG_COLOR)}" />`
    : ''
  const content = elements.map(elementToSvg).join('')
  const transform = `translate(${-bounds.x * options.scale} ${-bounds.y * options.scale}) scale(${options.scale})`
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    bg,
    `<g transform="${transform}">`,
    content,
    `</g>`,
    `</svg>`,
  ].join('')
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function downloadText(text: string, filename: string, mime = 'image/svg+xml') {
  downloadBlob(new Blob([text], { type: mime }), filename)
}
