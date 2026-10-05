import { canvasStrokeColor, parseColor } from '../../shared/colors'
import type { TextElement } from '../../core/scene/types'
import { canvasFont, getTextFontRevision, getTextLayout, measureTextElement, textScale } from '../../core/text/layout'

export type AtlasEntry = {
  id: string
  u0: number
  v0: number
  u1: number
  v1: number
  worldWidth: number
  worldHeight: number
}

export type PackedAtlas = {
  canvas: HTMLCanvasElement
  entries: Map<string, AtlasEntry>
  vertices: Float32Array
  vertexCount: number
  fingerprint: string
}

const PADDING = 4
const ATLAS_WIDTH = 4096

/**
 * Raster scale for the text atlas so glyphs stay sharp when zoomed.
 * Bucketed to avoid rebuilding on every tiny zoom tweak.
 */
export function textPixelScale(zoom: number, dpr: number): number {
  const raw = Math.max(1, zoom * Math.max(1, dpr))
  // Half-step buckets, capped so the atlas stays manageable.
  return Math.min(Math.ceil(raw * 2) / 2, 6)
}

export function fingerprintTexts(
  texts: TextElement[],
  pixelScale = 1,
  darkMode = false,
): string {
  // Rebuild atlas once webfonts finish loading so Canvas matches the DOM editor.
  const fontsStatus =
    typeof document !== 'undefined' && document.fonts ? document.fonts.status : 'na'
  return (
    `${fontsStatus}|f${getTextFontRevision()}|s${pixelScale}|d${darkMode ? 1 : 0}||` +
    texts
      .map(
        (t) =>
          JSON.stringify([t.id, t.text, t.fontSize, t.fontFamily, t.strokeColor, t.x, t.y, t.width, t.height, t.autoSize, t.textWidth, t.textAlign, t.scale]),
      )
      .join('||')
  )
}

/**
 * Pack text into an atlas rasterized at `pixelScale` (≈ zoom × dpr) so zoomed
 * views stay sharp. World-space quad sizes remain logical (unscaled).
 */
export function packTextAtlas(
  texts: TextElement[],
  pixelScale = 1,
  darkMode = false,
): PackedAtlas | null {
  if (texts.length === 0) return null
  const scale = Math.max(1, pixelScale)

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  let cursorX = PADDING
  let cursorY = PADDING
  let rowHeight = 0
  let atlasHeight = PADDING

  type Pack = {
    el: TextElement
    x: number
    y: number
    /** Atlas slot size in pixels (scaled). */
    w: number
    h: number
    /** Logical world size. */
    worldW: number
    worldH: number
  }
  const packs: Pack[] = []

  for (const el of texts) {
    const measure = measureTextElement(el)
    const worldW = Math.max(1, measure.width)
    const worldH = Math.max(1, measure.height)
    const w = Math.max(1, Math.ceil(worldW * scale))
    const h = Math.max(1, Math.ceil(worldH * scale))
    if (cursorX + w + PADDING > ATLAS_WIDTH) {
      cursorX = PADDING
      cursorY += rowHeight + PADDING
      rowHeight = 0
    }
    packs.push({ el, x: cursorX, y: cursorY, w, h, worldW, worldH })
    cursorX += w + PADDING
    rowHeight = Math.max(rowHeight, h)
    atlasHeight = Math.max(atlasHeight, cursorY + h + PADDING)
  }

  canvas.width = ATLAS_WIDTH
  canvas.height = Math.max(64, atlasHeight)
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  const entries = new Map<string, AtlasEntry>()

  for (const pack of packs) {
    const { el, x, y, w, h, worldW, worldH } = pack
    const drawScale = scale * textScale(el)
    ctx.font = canvasFont(el.fontSize * drawScale, el.fontFamily)
    ctx.fillStyle = canvasStrokeColor(el.strokeColor || '#111', darkMode)
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    for (const line of getTextLayout(el).lines) {
      ctx.fillText(line.text, x + line.x * drawScale, y + line.baseline * drawScale)
    }
    entries.set(el.id, {
      id: el.id,
      u0: x / canvas.width,
      v0: y / canvas.height,
      u1: (x + w) / canvas.width,
      v1: (y + h) / canvas.height,
      worldWidth: worldW,
      worldHeight: worldH,
    })
  }

  return {
    canvas,
    entries,
    vertices: buildTextVertices(texts, entries),
    vertexCount: texts.length * 6,
    fingerprint: fingerprintTexts(texts, scale, darkMode),
  }
}

export function buildTextVertices(
  texts: TextElement[],
  entries: Map<string, AtlasEntry>,
  options?: { flipV?: boolean },
): Float32Array {
  const floats: number[] = []
  const white = parseColor('#ffffff')
  const flipV = options?.flipV ?? false
  for (const el of texts) {
    const e = entries.get(el.id)
    if (!e) continue
    const x = el.x
    const y = el.y
    const w = el.width || e.worldWidth
    const h = el.height || e.worldHeight
    // WebGL texture origin is bottom-left; flip V so atlas rows map correctly.
    const v0 = flipV ? 1 - e.v0 : e.v0
    const v1 = flipV ? 1 - e.v1 : e.v1
    const quad: [number, number, number, number][] = [
      [x, y, e.u0, v0],
      [x + w, y, e.u1, v0],
      [x + w, y + h, e.u1, v1],
      [x, y + h, e.u0, v1],
    ]
    const indices = [0, 1, 2, 0, 2, 3]
    for (const i of indices) {
      const [px, py, u, v] = quad[i]
      floats.push(px, py, u, v, white[0], white[1], white[2], white[3])
    }
  }
  return new Float32Array(floats)
}
