export function createDynamicBuffer(
  device: GPUDevice,
  initialSize: number,
  usage: GPUBufferUsageFlags,
): { buffer: GPUBuffer; size: number } {
  const size = Math.max(256, initialSize)
  const buffer = device.createBuffer({
    size,
    usage,
    mappedAtCreation: false,
  })
  return { buffer, size }
}

export function writeBuffer(
  device: GPUDevice,
  state: { buffer: GPUBuffer; size: number },
  data: Float32Array | ArrayBuffer,
  usage: GPUBufferUsageFlags,
): { buffer: GPUBuffer; size: number } {
  const bytes = data instanceof Float32Array ? data.byteLength : data.byteLength
  const need = Math.max(256, bytes)
  if (need > state.size) {
    state.buffer.destroy()
    const nextSize = Math.max(need, state.size * 2)
    state.buffer = device.createBuffer({
      size: nextSize,
      usage,
      mappedAtCreation: false,
    })
    state.size = nextSize
  }
  if (bytes > 0) {
    device.queue.writeBuffer(
      state.buffer,
      0,
      data instanceof Float32Array ? data : new Uint8Array(data),
    )
  }
  return state
}
