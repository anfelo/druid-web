function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Failed to create shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Shader compile failed: ${info}`)
  }
  return shader
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSrc: string,
  fragmentSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc)
  const program = gl.createProgram()
  if (!program) throw new Error('Failed to create program')
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(`Program link failed: ${info}`)
  }
  return program
}

export const SOLID_VS = /* glsl */ `#version 300 es
uniform vec4 uCam;
uniform vec4 uSize;
layout(location = 0) in vec2 aPosition;
layout(location = 1) in vec4 aColor;
out vec4 vColor;
void main() {
  float zoom = uCam.z;
  float width = uCam.w;
  float height = uSize.x;
  float cx = uCam.x;
  float cy = uCam.y;
  float clipX = 2.0 * (aPosition.x - cx) * zoom / width;
  float clipY = -2.0 * (aPosition.y - cy) * zoom / height;
  gl_Position = vec4(clipX, clipY, 0.0, 1.0);
  vColor = aColor;
}
`

export const SOLID_FS = /* glsl */ `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vColor;
}
`

export const TEXTURED_VS = /* glsl */ `#version 300 es
uniform vec4 uCam;
uniform vec4 uSize;
layout(location = 0) in vec2 aPosition;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;
out vec2 vUv;
out vec4 vColor;
void main() {
  float zoom = uCam.z;
  float width = uCam.w;
  float height = uSize.x;
  float cx = uCam.x;
  float cy = uCam.y;
  float clipX = 2.0 * (aPosition.x - cx) * zoom / width;
  float clipY = -2.0 * (aPosition.y - cy) * zoom / height;
  gl_Position = vec4(clipX, clipY, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
}
`

export const TEXTURED_FS = /* glsl */ `#version 300 es
precision mediump float;
uniform sampler2D uTexture;
in vec2 vUv;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = texture(uTexture, vUv) * vColor;
}
`
