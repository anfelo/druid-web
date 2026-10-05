export type GpuContext = {
  adapter: GPUAdapter
  device: GPUDevice
  context: GPUCanvasContext
  format: GPUTextureFormat
  canvas: HTMLCanvasElement
}

/** Probe WebGPU without locking the canvas. */
export async function canUseWebGpu(): Promise<{
  adapter: GPUAdapter
  device: GPUDevice
} | null> {
  if (!navigator.gpu) return null
  try {
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) return null
    const device = await adapter.requestDevice()
    return { adapter, device }
  } catch {
    return null
  }
}

export function initWebGpuContext(
  canvas: HTMLCanvasElement,
  adapter: GPUAdapter,
  device: GPUDevice,
): GpuContext | null {
  const context = canvas.getContext('webgpu')
  if (!context) return null

  const format = navigator.gpu!.getPreferredCanvasFormat()
  context.configure({
    device,
    format,
    alphaMode: 'premultiplied',
  })

  return { adapter, device, context, format, canvas }
}
