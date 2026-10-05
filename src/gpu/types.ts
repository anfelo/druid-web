import type { CameraState, SceneElement } from '../core/scene/types'

export type RenderBackend = 'webgpu' | 'webgl2'

export type RenderFrame = {
  elements: SceneElement[]
  selectedIds: string[]
  draft: SceneElement | null
  camera: CameraState
  editingTextId: string | null
  marquee: { x: number; y: number; width: number; height: number } | null
  darkMode: boolean
}

export type Renderer = {
  backend: RenderBackend
  resize: (cssWidth: number, cssHeight: number, dpr: number) => void
  render: (frame: RenderFrame) => void
  destroy: () => void
  getViewport: () => { width: number; height: number }
}

export function resizeCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): { width: number; height: number; dpr: number } {
  const width = Math.max(1, Math.floor(cssWidth * dpr))
  const height = Math.max(1, Math.floor(cssHeight * dpr))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  canvas.style.width = `${cssWidth}px`
  canvas.style.height = `${cssHeight}px`
  return { width: cssWidth, height: cssHeight, dpr }
}
