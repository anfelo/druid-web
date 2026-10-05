import type { TextElement } from '../scene/types'

export const TEXT_LINE_HEIGHT = 1.35
export const TEXT_PADDING = 1
export const MIN_TEXT_WIDTH = 16

export function formatFontFamily(fontFamily: string): string {
  return fontFamily.split(',').map(part => {
    const name = part.trim()
    return /\s/.test(name) && !/^["']/.test(name) ? `"${name.replace(/["']/g, '')}"` : name
  }).filter(Boolean).join(', ')
}

export function canvasFont(fontSize: number, fontFamily: string): string {
  return `${fontSize}px ${formatFontFamily(fontFamily)}`
}

export const normalizeText = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
export const textScale = (el: TextElement) => Math.max(0.01, el.scale ?? 1)

export type TextLine = {
  text: string
  x: number
  y: number
  baseline: number
  start: number
  end: number
  carets: { offset: number; x: number }[]
}
export type TextLayout = { width: number; height: number; lines: TextLine[] }

let measurement: HTMLDivElement | undefined
let context: CanvasRenderingContext2D | undefined
let fontRevision = 0
const cache = new Map<string, TextLayout>()

/** Called on font loading completion, including fonts loaded between frames. */
export function invalidateTextLayout() {
  fontRevision++
  cache.clear()
}
export function getTextFontRevision() { return fontRevision }

function getMeasurement() {
  if (!measurement) {
    measurement = document.createElement('div')
    measurement.setAttribute('aria-hidden', 'true')
    Object.assign(measurement.style, {
      position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden',
      pointerEvents: 'none', margin: '0', padding: '0', border: '0',
      boxSizing: 'content-box', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
      wordBreak: 'normal', letterSpacing: 'normal', fontWeight: '400',
      fontStyle: 'normal', fontVariant: 'normal', textIndent: '0', direction: 'ltr',
    })
    document.body.appendChild(measurement)
    context = document.createElement('canvas').getContext('2d')!
  }
  return measurement
}

/** Browser line breaking is shared with the textarea, not approximated by word widths.
 * The resulting lines/baselines are consumed by both GPU and PNG/SVG exporters.
 * Scale and position intentionally aren't cache keys: resizing corners never reflows.
 */
export function getTextLayout(el: TextElement): TextLayout {
  const text = normalizeText(el.text || '')
  const fixedWidth = el.autoSize === false
    ? Math.max(MIN_TEXT_WIDTH, el.textWidth ?? el.width / textScale(el)) : null
  const key = JSON.stringify([fontRevision, text, el.fontSize, el.fontFamily, fixedWidth, el.textAlign ?? 'start'])
  const cached = cache.get(key)
  if (cached) return cached

  const box = getMeasurement()
  const ctx = context!
  ctx.font = canvasFont(el.fontSize, el.fontFamily)
  const paragraphs = text.split('\n')
  const width = fixedWidth ?? Math.max(MIN_TEXT_WIDTH,
    Math.ceil(Math.max(...paragraphs.map(p => ctx.measureText(p).width))) + TEXT_PADDING * 2)
  const lineHeight = el.fontSize * TEXT_LINE_HEIGHT
  box.style.fontFamily = formatFontFamily(el.fontFamily)
  box.style.fontSize = `${el.fontSize}px`
  box.style.lineHeight = `${lineHeight}px`
  box.style.width = `${width - TEXT_PADDING * 2}px`
  box.style.whiteSpace = fixedWidth === null ? 'pre' : 'pre-wrap'
  box.style.textAlign = el.textAlign ?? 'start'

  // Font bounding metrics, unlike actual glyph ink metrics, provide a stable baseline
  // for empty lines, accents and descenders and match the browser's line box.
  const metrics = ctx.measureText('Mg')
  const ascent = metrics.fontBoundingBoxAscent ?? el.fontSize * 0.8
  const descent = metrics.fontBoundingBoxDescent ?? el.fontSize * 0.2
  const baselineOffset = (lineHeight - ascent - descent) / 2 + ascent
  const lines: TextLine[] = []
  let sourceOffset = 0
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  const range = document.createRange()

  for (const paragraph of paragraphs) {
    box.textContent = paragraph || '\u200b'
    const node = box.firstChild!
    const boxLeft = box.getBoundingClientRect().left
    let top: number | undefined
    let line: TextLine | undefined
    const segments = [...segmenter.segment(paragraph)]
    // Empty paragraphs (including trailing newlines) still occupy a complete line.
    if (!segments.length) {
      const x = TEXT_PADDING + (el.textAlign === 'center' ? (width - 2 * TEXT_PADDING) / 2
        : el.textAlign === 'end' ? width - 2 * TEXT_PADDING : 0)
      const y = TEXT_PADDING + lines.length * lineHeight
      lines.push({ text: '', x, y, baseline: y + baselineOffset,
        start: sourceOffset, end: sourceOffset, carets: [{ offset: sourceOffset, x }] })
    }
    for (const { segment, index } of segments) {
      range.setStart(node, index)
      range.setEnd(node, index + segment.length)
      const rect = range.getBoundingClientRect()
      const x = rect.left - boxLeft + TEXT_PADDING
      if (!line || top === undefined || Math.abs(rect.top - top) > lineHeight / 2) {
        const y = TEXT_PADDING + lines.length * lineHeight
        line = { text: '', x, y, baseline: y + baselineOffset,
          start: sourceOffset + index, end: sourceOffset + index, carets: [] }
        lines.push(line)
        top = rect.top
      }
      line.carets.push({ offset: sourceOffset + index, x })
      line.text += segment
      line.end = sourceOffset + index + segment.length
      // Keep a stop at each grapheme boundary; never split emoji / combining marks.
      line.carets.push({ offset: line.end, x: rect.right - boxLeft + TEXT_PADDING })
    }
    sourceOffset += paragraph.length + 1
  }
  box.textContent = ''
  const layout = { width, height: lines.length * lineHeight + TEXT_PADDING * 2, lines }
  if (cache.size >= 256) cache.delete(cache.keys().next().value!)
  cache.set(key, layout)
  return layout
}

export function measureTextElement(el: TextElement) {
  const layout = getTextLayout(el)
  const scale = textScale(el)
  return { width: layout.width * scale, height: layout.height * scale }
}

/** Preserve the aligned anchor when an auto-sized label grows or its font changes. */
export function reflowText(el: TextElement, previous: TextElement = el): TextElement {
  const bounds = measureTextElement(el)
  const align = el.textAlign === 'center' ? 0.5 : el.textAlign === 'end' ? 1 : 0
  return { ...el, ...bounds,
    x: el.x + (el.autoSize === false ? 0 : (previous.width - bounds.width) * align) }
}

export function textCaretAtPoint(el: TextElement, world: { x: number; y: number }): number {
  const layout = getTextLayout(el)
  const scale = textScale(el)
  const y = (world.y - el.y) / scale - TEXT_PADDING
  const index = Math.max(0, Math.min(layout.lines.length - 1, Math.floor(y / (el.fontSize * TEXT_LINE_HEIGHT))))
  const x = (world.x - el.x) / scale
  const carets = layout.lines[index].carets
  return carets.reduce((best, caret) => Math.abs(caret.x - x) < Math.abs(best.x - x) ? caret : best).offset
}

/** Side handles reflow; corners scale about the opposite corner without distorting glyphs. */
export function resizeText(el: TextElement, handle: string, x: number, y: number): TextElement {
  const scale = textScale(el)
  if (handle === 'left' || handle === 'right') {
    const right = el.x + el.width
    const width = Math.max(MIN_TEXT_WIDTH * scale, handle === 'left' ? right - x : x - el.x)
    return reflowText({ ...el, x: handle === 'left' ? right - width : el.x,
      autoSize: false, textWidth: width / scale })
  }
  const left = handle === 'nw' || handle === 'sw'
  const top = handle === 'nw' || handle === 'ne'
  const anchorX = left ? el.x + el.width : el.x
  const anchorY = top ? el.y + el.height : el.y
  const dx = left ? -el.width : el.width
  const dy = top ? -el.height : el.height
  const factor = Math.max(0.1 / scale, ((x - anchorX) * dx + (y - anchorY) * dy) / (dx * dx + dy * dy))
  const width = el.width * factor
  const height = el.height * factor
  return { ...el, scale: scale * factor, width, height,
    x: left ? anchorX - width : anchorX, y: top ? anchorY - height : anchorY }
}
