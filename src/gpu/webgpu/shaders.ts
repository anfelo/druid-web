const SOLID_WGSL = /* wgsl */ `
struct Camera {
  cam : vec4f,
  size : vec4f,
}

@group(0) @binding(0) var<uniform> camera : Camera;

struct VSOut {
  @builtin(position) position : vec4f,
  @location(0) color : vec4f,
}

@vertex
fn vs_main(
  @location(0) position : vec2f,
  @location(1) color : vec4f,
) -> VSOut {
  var out : VSOut;
  let zoom = camera.cam.z;
  let width = camera.cam.w;
  let height = camera.size.x;
  let cx = camera.cam.x;
  let cy = camera.cam.y;
  let clipX = 2.0 * (position.x - cx) * zoom / width;
  let clipY = -2.0 * (position.y - cy) * zoom / height;
  out.position = vec4f(clipX, clipY, 0.0, 1.0);
  out.color = color;
  return out;
}

@fragment
fn fs_main(in : VSOut) -> @location(0) vec4f {
  return in.color;
}
`

export function createSolidPipeline(
  device: GPUDevice,
  format: GPUTextureFormat,
  frameBindGroupLayout: GPUBindGroupLayout,
  sampleCount = 1,
): GPURenderPipeline {
  const module = device.createShaderModule({ code: SOLID_WGSL })
  return device.createRenderPipeline({
    layout: device.createPipelineLayout({
      bindGroupLayouts: [frameBindGroupLayout],
    }),
    vertex: {
      module,
      entryPoint: 'vs_main',
      buffers: [
        {
          arrayStride: 24,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32x4' },
          ],
        },
      ],
    },
    fragment: {
      module,
      entryPoint: 'fs_main',
      targets: [
        {
          format,
          blend: {
            color: {
              srcFactor: 'src-alpha',
              dstFactor: 'one-minus-src-alpha',
              operation: 'add',
            },
            alpha: {
              srcFactor: 'one',
              dstFactor: 'one-minus-src-alpha',
              operation: 'add',
            },
          },
        },
      ],
    },
    primitive: { topology: 'triangle-list' },
    multisample: { count: sampleCount },
  })
}

const TEXTURED_WGSL = /* wgsl */ `
struct Camera {
  cam : vec4f,
  size : vec4f,
}

@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var textSampler : sampler;
@group(1) @binding(1) var textTexture : texture_2d<f32>;

struct VSOut {
  @builtin(position) position : vec4f,
  @location(0) uv : vec2f,
  @location(1) color : vec4f,
}

@vertex
fn vs_main(
  @location(0) position : vec2f,
  @location(1) uv : vec2f,
  @location(2) color : vec4f,
) -> VSOut {
  var out : VSOut;
  let zoom = camera.cam.z;
  let width = camera.cam.w;
  let height = camera.size.x;
  let cx = camera.cam.x;
  let cy = camera.cam.y;
  let clipX = 2.0 * (position.x - cx) * zoom / width;
  let clipY = -2.0 * (position.y - cy) * zoom / height;
  out.position = vec4f(clipX, clipY, 0.0, 1.0);
  out.uv = uv;
  out.color = color;
  return out;
}

@fragment
fn fs_main(in : VSOut) -> @location(0) vec4f {
  let texel = textureSample(textTexture, textSampler, in.uv);
  return texel * in.color;
}
`

export function createTexturedPipeline(
  device: GPUDevice,
  format: GPUTextureFormat,
  frameBindGroupLayout: GPUBindGroupLayout,
  textBindGroupLayout: GPUBindGroupLayout,
  sampleCount = 1,
): GPURenderPipeline {
  const module = device.createShaderModule({ code: TEXTURED_WGSL })
  return device.createRenderPipeline({
    layout: device.createPipelineLayout({
      bindGroupLayouts: [frameBindGroupLayout, textBindGroupLayout],
    }),
    vertex: {
      module,
      entryPoint: 'vs_main',
      buffers: [
        {
          arrayStride: 32,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32x2' },
            { shaderLocation: 2, offset: 16, format: 'float32x4' },
          ],
        },
      ],
    },
    fragment: {
      module,
      entryPoint: 'fs_main',
      targets: [
        {
          format,
          blend: {
            color: {
              srcFactor: 'src-alpha',
              dstFactor: 'one-minus-src-alpha',
              operation: 'add',
            },
            alpha: {
              srcFactor: 'one',
              dstFactor: 'one-minus-src-alpha',
              operation: 'add',
            },
          },
        },
      ],
    },
    primitive: { topology: 'triangle-list' },
    multisample: { count: sampleCount },
  })
}
