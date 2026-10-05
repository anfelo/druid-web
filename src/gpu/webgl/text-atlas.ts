import type { TextElement } from '../../core/scene/types'
import {
  buildTextVertices,
  fingerprintTexts,
  packTextAtlas,
  type AtlasEntry,
} from '../text/pack'

export type WebGlAtlasResult = {
  vertices: Float32Array
  vertexCount: number
  texture: WebGLTexture
  version: number
}

export class WebGlTextAtlas {
  private gl: WebGL2RenderingContext
  private texture: WebGLTexture | null = null
  private version = 0
  private lastKey = ''
  private lastEntries = new Map<string, AtlasEntry>()

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
  }

  destroy() {
    if (this.texture) {
      this.gl.deleteTexture(this.texture)
    }
    this.texture = null
  }

  build(
    texts: TextElement[],
    skipIds: ReadonlySet<string>,
    pixelScale = 1,
    darkMode = false,
  ): WebGlAtlasResult | null {
    const visible = texts.filter((t) => !skipIds.has(t.id) && (t.text?.length ?? 0) > 0)
    const key = fingerprintTexts(visible, pixelScale, darkMode)

    if (key === this.lastKey && this.texture) {
      return {
        vertices: buildTextVertices(visible, this.lastEntries, { flipV: true }),
        vertexCount: visible.length * 6,
        texture: this.texture,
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

    const gl = this.gl
    if (!this.texture) {
      this.texture = gl.createTexture()
    }
    if (!this.texture) return null

    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      packed.canvas,
    )
    gl.bindTexture(gl.TEXTURE_2D, null)

    this.lastKey = key
    this.lastEntries = packed.entries
    this.version += 1

    return {
      vertices: buildTextVertices(visible, packed.entries, { flipV: true }),
      vertexCount: packed.vertexCount,
      texture: this.texture,
      version: this.version,
    }
  }
}
