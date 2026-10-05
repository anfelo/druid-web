import type { TextElement } from '../../core/scene/types'
import { isText } from '../../core/scene/types'
import { cameraUniforms } from '../../core/camera/camera'
import { tessellateScene, SOLID_VERTEX_FLOATS } from '../../core/geometry/tessellate'
import { canvasClearColor } from '../../shared/colors'
import { textPixelScale } from '../text/pack'
import type { Renderer, RenderFrame } from '../types'
import { resizeCanvas } from '../types'
import { createDynamicBuffer, writeBuffer } from './buffers'
import type { GpuContext } from './device'
import { createSolidPipeline, createTexturedPipeline } from './shaders'
import { WebGpuTextAtlas } from './text-atlas'

/** 4x MSAA — swapchain itself isn't multisampled, so we resolve into it. */
const SAMPLE_COUNT = 4

export function createWebGpuRenderer(gpu: GpuContext): Renderer {
  const { device, context, format } = gpu

  const frameBindGroupLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX,
        buffer: { type: 'uniform' },
      },
    ],
  })

  const textBindGroupLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        sampler: { type: 'filtering' },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float' },
      },
    ],
  })

  const solidPipeline = createSolidPipeline(
    device,
    format,
    frameBindGroupLayout,
    SAMPLE_COUNT,
  )
  const texturedPipeline = createTexturedPipeline(
    device,
    format,
    frameBindGroupLayout,
    textBindGroupLayout,
    SAMPLE_COUNT,
  )

  const cameraBuffer = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })

  const frameBindGroup = device.createBindGroup({
    layout: frameBindGroupLayout,
    entries: [{ binding: 0, resource: { buffer: cameraBuffer } }],
  })

  let solidVerts = createDynamicBuffer(
    device,
    64 * 1024,
    GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  )
  let textVerts = createDynamicBuffer(
    device,
    16 * 1024,
    GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  )

  const textAtlas = new WebGpuTextAtlas(device, textBindGroupLayout)
  let viewport = { width: 1, height: 1 }
  let dpr = 1

  let msaaTexture: GPUTexture | null = null
  let msaaWidth = 0
  let msaaHeight = 0

  function ensureMsaaTarget() {
    const w = Math.max(1, gpu.canvas.width)
    const h = Math.max(1, gpu.canvas.height)
    if (msaaTexture && msaaWidth === w && msaaHeight === h) return
    msaaTexture?.destroy()
    msaaTexture = device.createTexture({
      size: [w, h],
      sampleCount: SAMPLE_COUNT,
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
    msaaWidth = w
    msaaHeight = h
  }

  return {
    backend: 'webgpu',

    getViewport: () => ({ ...viewport }),

    resize(cssWidth: number, cssHeight: number, nextDpr: number) {
      dpr = nextDpr || 1
      const size = resizeCanvas(gpu.canvas, cssWidth, cssHeight, dpr)
      viewport = { width: size.width, height: size.height }
      ensureMsaaTarget()
    },

    render(frame: RenderFrame) {
      ensureMsaaTarget()
      if (!msaaTexture) return

      const selected = new Set(frame.selectedIds)
      const solidData = tessellateScene(
        frame.elements,
        selected,
        frame.draft,
        frame.marquee,
        frame.darkMode,
      )
      solidVerts = writeBuffer(
        device,
        solidVerts,
        solidData,
        GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      )
      const solidVertexCount = solidData.length / SOLID_VERTEX_FLOATS

      const texts = frame.elements.filter(isText) as TextElement[]
      const skip = new Set<string>()
      if (frame.editingTextId) skip.add(frame.editingTextId)
      const atlas = textAtlas.build(
        texts,
        skip,
        textPixelScale(frame.camera.zoom, dpr),
        frame.darkMode,
      )

      let textVertexCount = 0
      if (atlas) {
        textVerts = writeBuffer(
          device,
          textVerts,
          atlas.vertices,
          GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        )
        textVertexCount = atlas.vertexCount
      }

      const uniforms = cameraUniforms(frame.camera, viewport)
      device.queue.writeBuffer(cameraBuffer, 0, uniforms)

      const clear = canvasClearColor(frame.darkMode)
      const resolveTarget = context.getCurrentTexture().createView()
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: msaaTexture.createView(),
            resolveTarget,
            clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
            loadOp: 'clear',
            storeOp: 'discard',
          },
        ],
      })

      if (solidVertexCount > 0) {
        pass.setPipeline(solidPipeline)
        pass.setBindGroup(0, frameBindGroup)
        pass.setVertexBuffer(0, solidVerts.buffer)
        pass.draw(solidVertexCount)
      }

      if (atlas && textVertexCount > 0) {
        pass.setPipeline(texturedPipeline)
        pass.setBindGroup(0, frameBindGroup)
        pass.setBindGroup(1, atlas.bindGroup)
        pass.setVertexBuffer(0, textVerts.buffer)
        pass.draw(textVertexCount)
      }

      pass.end()
      device.queue.submit([encoder.finish()])
    },

    destroy() {
      textAtlas.destroy()
      msaaTexture?.destroy()
      msaaTexture = null
      solidVerts.buffer.destroy()
      textVerts.buffer.destroy()
      cameraBuffer.destroy()
    },
  }
}
