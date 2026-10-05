import type { Vec2 } from '../../shared/math'

export type PenCurve = { start: Vec2; control: Vec2; end: Vec2 }
export type PenGeometry = { start: Vec2 | undefined; curves: PenCurve[]; points: Vec2[]; path: string }

// Point arrays are replaced by drawing / transforms, never mutated. Cache derived
// geometry so the render loop and hit tests don't repeatedly smooth saved strokes.
const cache = new WeakMap<readonly Vec2[], PenGeometry>()
const midpoint = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Flatten a quadratic with a bounded chord error (including collinear reversals). */
function flatten(a: Vec2, b: Vec2, c: Vec2, out: Vec2[], depth = 0) {
  const error = Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y) / 4
  if (error <= 0.05 || depth >= 16) {
    out.push(c)
    return
  }
  const ab = midpoint(a, b)
  const bc = midpoint(b, c)
  const center = midpoint(ab, bc)
  flatten(a, ab, center, out, depth + 1)
  flatten(center, bc, c, out, depth + 1)
}

/** Shared constant-width centerline for GPU rendering, export and picking.
 * Raw samples remain untouched. Convex interpolation avoids overshooting bounds.
 */
export function getPenGeometry(raw: readonly Vec2[]): PenGeometry {
  const cached = cache.get(raw)
  if (cached) return cached

  const filtered: Vec2[] = []
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]
    const previous = filtered[filtered.length - 1]
    // Light streamlining, preserving both endpoints (also during live drawing).
    const next = !previous || i === raw.length - 1 ? p : {
      x: previous.x + (p.x - previous.x) * 0.65,
      y: previous.y + (p.y - previous.y) * 0.65,
    }
    if (!previous || next.x !== previous.x || next.y !== previous.y) filtered.push(next)
  }

  const start = filtered[0]
  const points = start ? [start] : []
  const curves: PenCurve[] = []
  let path = start ? `M${start.x} ${start.y}` : ''
  let cursor = start
  for (let i = 1; i < filtered.length; i++) {
    const control = filtered[i]
    const end = i === filtered.length - 1 ? control : midpoint(control, filtered[i + 1])
    curves.push({ start: cursor!, control, end })
    flatten(cursor!, control, end, points)
    path += ` Q${control.x} ${control.y} ${end.x} ${end.y}`
    cursor = end
  }
  const geometry = { start, curves, points, path }
  cache.set(raw, geometry)
  return geometry
}
