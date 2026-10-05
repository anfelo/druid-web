export type Vec2 = { x: number; y: number }

export function vec2(x: number, y: number): Vec2 {
  return { x, y }
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y }
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y }
}

export function scale(a: Vec2, s: number): Vec2 {
  return { x: a.x * s, y: a.y * s }
}

export function length(a: Vec2): number {
  return Math.hypot(a.x, a.y)
}

export function normalize(a: Vec2): Vec2 {
  const len = length(a)
  if (len < 1e-8) return { x: 0, y: 0 }
  return { x: a.x / len, y: a.y / len }
}

export function perpendicular(a: Vec2): Vec2 {
  return { x: -a.y, y: a.x }
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/** Column-major 3x3 affine matrix as 9 floats. */
export type Mat3 = Float32Array

export function mat3Identity(): Mat3 {
  return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
}
