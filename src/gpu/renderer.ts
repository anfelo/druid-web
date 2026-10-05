import type { Renderer } from './types'
import { canUseWebGpu, initWebGpuContext } from './webgpu/device'
import { createWebGpuRenderer } from './webgpu/renderer'
import { createWebGlRenderer } from './webgl/renderer'

/**
 * Prefer WebGPU; fall back to WebGL2.
 * Probes WebGPU without locking the canvas so WebGL2 remains available.
 */
export async function createRenderer(canvas: HTMLCanvasElement): Promise<Renderer | null> {
  const gpu = await canUseWebGpu()
  if (gpu) {
    const ctx = initWebGpuContext(canvas, gpu.adapter, gpu.device)
    if (ctx) {
      return createWebGpuRenderer(ctx)
    }
    // Context acquisition failed — device is unused; try WebGL2 on same canvas.
    try {
      gpu.device.destroy()
    } catch {
      // ignore
    }
  }

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  })
  if (!gl) return null

  try {
    return createWebGlRenderer(canvas, gl)
  } catch (err) {
    console.error('WebGL2 renderer init failed', err)
    return null
  }
}

export type { Renderer, RenderFrame, RenderBackend } from './types'
