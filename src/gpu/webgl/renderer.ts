import type { TextElement } from '../../core/scene/types'
import { isText } from '../../core/scene/types'
import { cameraUniforms } from '../../core/camera/camera'
import { tessellateScene, SOLID_VERTEX_FLOATS } from '../../core/geometry/tessellate'
import { canvasClearColor } from '../../shared/colors'
import { textPixelScale } from '../text/pack'
import type { Renderer, RenderFrame } from '../types'
import { resizeCanvas } from '../types'
import {
  createProgram,
  SOLID_FS,
  SOLID_VS,
  TEXTURED_FS,
  TEXTURED_VS,
} from './shaders'
import { WebGlTextAtlas } from './text-atlas'

export function createWebGlRenderer(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
): Renderer {
  const solidProgram = createProgram(gl, SOLID_VS, SOLID_FS)
  const texturedProgram = createProgram(gl, TEXTURED_VS, TEXTURED_FS)

  const solidCamLoc = gl.getUniformLocation(solidProgram, 'uCam')
  const solidSizeLoc = gl.getUniformLocation(solidProgram, 'uSize')
  const texturedCamLoc = gl.getUniformLocation(texturedProgram, 'uCam')
  const texturedSizeLoc = gl.getUniformLocation(texturedProgram, 'uSize')
  const texturedSamplerLoc = gl.getUniformLocation(texturedProgram, 'uTexture')

  const solidVao = gl.createVertexArray()!
  const solidBuffer = gl.createBuffer()!
  gl.bindVertexArray(solidVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, solidBuffer)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8)

  const textVao = gl.createVertexArray()!
  const textBuffer = gl.createBuffer()!
  gl.bindVertexArray(textVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, textBuffer)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 8)
  gl.enableVertexAttribArray(2)
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16)

  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER, null)

  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

  const textAtlas = new WebGlTextAtlas(gl)
  let viewport = { width: 1, height: 1 }
  let dpr = 1

  return {
    backend: 'webgl2',

    getViewport: () => ({ ...viewport }),

    resize(cssWidth: number, cssHeight: number, nextDpr: number) {
      dpr = nextDpr || 1
      const size = resizeCanvas(canvas, cssWidth, cssHeight, dpr)
      viewport = { width: size.width, height: size.height }
      gl.viewport(0, 0, canvas.width, canvas.height)
    },

    render(frame: RenderFrame) {
      const selected = new Set(frame.selectedIds)
      const solidData = tessellateScene(
        frame.elements,
        selected,
        frame.draft,
        frame.marquee,
        frame.darkMode,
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

      const uniforms = cameraUniforms(frame.camera, viewport)
      const cam = uniforms.subarray(0, 4)
      const size = uniforms.subarray(4, 8)

      const clear = canvasClearColor(frame.darkMode)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(clear[0], clear[1], clear[2], clear[3])
      gl.clear(gl.COLOR_BUFFER_BIT)

      if (solidVertexCount > 0) {
        gl.useProgram(solidProgram)
        gl.uniform4fv(solidCamLoc, cam)
        gl.uniform4fv(solidSizeLoc, size)
        gl.bindVertexArray(solidVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, solidBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, solidData, gl.DYNAMIC_DRAW)
        gl.drawArrays(gl.TRIANGLES, 0, solidVertexCount)
      }

      if (atlas && atlas.vertexCount > 0) {
        gl.useProgram(texturedProgram)
        gl.uniform4fv(texturedCamLoc, cam)
        gl.uniform4fv(texturedSizeLoc, size)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, atlas.texture)
        gl.uniform1i(texturedSamplerLoc, 0)
        gl.bindVertexArray(textVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, textBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, atlas.vertices, gl.DYNAMIC_DRAW)
        gl.drawArrays(gl.TRIANGLES, 0, atlas.vertexCount)
      }

      gl.bindVertexArray(null)
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.useProgram(null)
    },

    destroy() {
      textAtlas.destroy()
      gl.deleteBuffer(solidBuffer)
      gl.deleteBuffer(textBuffer)
      gl.deleteVertexArray(solidVao)
      gl.deleteVertexArray(textVao)
      gl.deleteProgram(solidProgram)
      gl.deleteProgram(texturedProgram)
    },
  }
}
