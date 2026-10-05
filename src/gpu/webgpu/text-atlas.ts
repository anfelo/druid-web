import type { TextElement } from '../../core/scene/types'
import {
  buildTextVertices,
  fingerprintTexts,
  packTextAtlas,
  type AtlasEntry,
} from '../text/pack'

export type WebGpuAtlasResult = {
  vertices: Float32Array
  vertexCount: number
  bindGroup: GPUBindGroup
  version: number
}

export class WebGpuTextAtlas {
  private device: GPUDevice
  private sampler: GPUSampler
  private bindGroupLayout: GPUBindGroupLayout
  private texture: GPUTexture | null = null
  private bindGroup: GPUBindGroup | null = null
  private version = 0
  private lastKey = ''
  private lastEntries = new Map<string, AtlasEntry>()

  constructor(device: GPUDevice, bindGroupLayout: GPUBindGroupLayout) {
    this.device = device
    this.bindGroupLayout = bindGroupLayout
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    })
  }

  destroy() {
    this.texture?.destroy()
    this.texture = null
    this.bindGroup = null
  }

  build(
    texts: TextElement[],
    skipIds: ReadonlySet<string>,
    pixelScale = 1,
    darkMode = false,
  ): WebGpuAtlasResult | null {
    const visible = texts.filter((t) => !skipIds.has(t.id) && (t.text?.length ?? 0) > 0)
    const key = fingerprintTexts(visible, pixelScale, darkMode)

    if (key === this.lastKey && this.texture && this.bindGroup) {
      return {
        vertices: buildTextVertices(visible, this.lastEntries),
        vertexCount: visible.length * 6,
        bindGroup: this.bindGroup,
        version: this.version,
      }
    }

    if (visible.length === 0) {
      this.lastKey = key
      this.lastEntries = new Map()
      return null
    }

    const packed = packTextAtlas(visible, pixelScale, darkMode)
    if (!packed) return null

    this.texture?.destroy()
    this.texture = this.device.createTexture({
      size: [packed.canvas.width, packed.canvas.height],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    })

    this.device.queue.copyExternalImageToTexture(
      { source: packed.canvas },
      { texture: this.texture },
      [packed.canvas.width, packed.canvas.height],
    )

    this.bindGroup = this.device.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.texture.createView() },
      ],
    })

    this.lastKey = key
    this.lastEntries = packed.entries
    this.version += 1

    return {
      vertices: packed.vertices,
      vertexCount: packed.vertexCount,
      bindGroup: this.bindGroup,
      version: this.version,
    }
  }
}
