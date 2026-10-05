export type Rgba = [number, number, number, number]

/** Current light canvas clear — keep in sync with export background. */
export const CANVAS_CLEAR_LIGHT: Rgba = [0.965, 0.961, 0.949, 1]
/** Darker than UI chrome (sidebar ~#18181b) so the drawing surface recedes. */
export const CANVAS_CLEAR_DARK: Rgba = [0.02, 0.02, 0.024, 1]

export const CANVAS_CLEAR_LIGHT_HEX = '#f6f5f2'
export const CANVAS_CLEAR_DARK_HEX = '#050506'

export function canvasClearColor(darkMode: boolean): Rgba {
  return darkMode ? CANVAS_CLEAR_DARK : CANVAS_CLEAR_LIGHT
}

export function parseColor(input: string, alpha = 1): Rgba {
  const hex = input.trim()
  if (hex.startsWith('#')) {
    const raw = hex.slice(1)
    if (raw.length === 3) {
      const r = parseInt(raw[0] + raw[0], 16) / 255
      const g = parseInt(raw[1] + raw[1], 16) / 255
      const b = parseInt(raw[2] + raw[2], 16) / 255
      return [r, g, b, alpha]
    }
    if (raw.length === 6 || raw.length === 8) {
      const r = parseInt(raw.slice(0, 2), 16) / 255
      const g = parseInt(raw.slice(2, 4), 16) / 255
      const b = parseInt(raw.slice(4, 6), 16) / 255
      const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : alpha
      return [r, g, b, a]
    }
  }
  return [0, 0, 0, alpha]
}

/** True for pure/near black (covers #000, #111, default #1e1e1e). */
export function isBlackColor(input: string): boolean {
  const [r, g, b] = parseColor(input)
  return r <= 0.14 && g <= 0.14 && b <= 0.14
}

/** Display stroke/text color: black → white on a dark canvas. */
export function canvasStrokeColor(input: string, darkMode: boolean): string {
  if (darkMode && isBlackColor(input)) return '#ffffff'
  return input
}

export function canvasStrokeRgba(input: string, darkMode: boolean, alpha = 1): Rgba {
  return parseColor(canvasStrokeColor(input, darkMode), alpha)
}
