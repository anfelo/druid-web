import type { BoxElement, LineElement, SceneElement, TextElement } from '../scene/types.ts'
import { createId } from '../../shared/ids.ts'
import {
  EDGE_FONT_SIZE,
  NODE_FONT_SIZE,
  clipToNode,
  nodeCenter,
  type DiagramGraph,
  type DiagramNode,
  type Measure,
  type Point,
} from './graph.ts'

export type DiagramStyle = {
  strokeColor: string
  fillColor: string | null
  strokeWidth: number
  fontFamily: string
}

/** Space kept clear around an edge label where the line is cut. */
const LABEL_GAP = 6
/** Perpendicular spacing between parallel edges joining the same pair of nodes. */
const PARALLEL_SPACING = 18

/** Convert a positioned diagram into scene elements, normalized so the top-left is (0, 0). */
export function diagramToElements(graph: DiagramGraph, measure: Measure, style: DiagramStyle): SceneElement[] {
  const out: SceneElement[] = []
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))

  const text = (value: string, fontSize: number, cx: number, cy: number, align: 'center' | 'start'): TextElement => {
    const size = measure(value, fontSize)
    return {
      id: createId('text'),
      type: 'text',
      x: align === 'center' ? cx - size.width / 2 : cx,
      y: cy - size.height / 2,
      width: size.width,
      height: size.height,
      rotation: 0,
      strokeColor: style.strokeColor,
      fillColor: null,
      strokeWidth: 0,
      text: value,
      fontSize,
      fontFamily: style.fontFamily,
      textAlign: align,
      autoSize: true,
      scale: 1,
    }
  }

  const segment = (type: 'line' | 'arrow', a: Point, b: Point): LineElement => ({
    id: createId(type),
    type,
    x: a.x,
    y: a.y,
    x2: b.x,
    y2: b.y,
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
    rotation: 0,
    strokeColor: style.strokeColor,
    fillColor: null,
    strokeWidth: style.strokeWidth,
  })

  /** Polyline → line segments, arrowheads on the outer segments as requested. */
  const polyline = (pts: Point[], arrowEnd: boolean, arrowStart: boolean): LineElement[] => {
    if (pts.length < 2) return []
    if (pts.length === 2 && arrowEnd && arrowStart) {
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
      return [segment('arrow', mid, pts[1]), segment('arrow', mid, pts[0])]
    }
    const segs: LineElement[] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const isLast = i === pts.length - 2
      if (i === 0 && arrowStart) segs.push(segment('arrow', pts[1], pts[0]))
      else segs.push(segment(isLast && arrowEnd ? 'arrow' : 'line', pts[i], pts[i + 1]))
    }
    return segs
  }

  // Nodes
  for (const node of graph.nodes) {
    if (node.x === undefined || node.y === undefined) continue
    const box: BoxElement = {
      id: createId(node.shape),
      type: node.shape,
      x: node.x,
      y: node.y,
      width: node.w ?? 0,
      height: node.h ?? 0,
      rotation: 0,
      strokeColor: style.strokeColor,
      fillColor: style.fillColor,
      strokeWidth: style.strokeWidth,
    }
    out.push(box)
    if (node.label) {
      const c = nodeCenter(node)
      out.push(text(node.label, NODE_FONT_SIZE, c.x, c.y, 'center'))
    }
  }

  // Edges
  const parallel = new Map<string, number>()
  const parallelTotal = new Map<string, number>()
  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`)
  for (const e of graph.edges) {
    if (!e.points && e.from && e.to) {
      const k = pairKey(e.from, e.to)
      parallelTotal.set(k, (parallelTotal.get(k) ?? 0) + 1)
    }
  }

  for (const e of graph.edges) {
    let pts: Point[]
    if (e.points) {
      pts = e.points
    } else {
      const a = e.from ? byId.get(e.from) : undefined
      const b = e.to ? byId.get(e.to) : undefined
      if (!a || !b || a === b) continue
      pts = straightEdge(a, b, parallel, parallelTotal, pairKey(a.id, b.id))
    }

    if (e.label && pts.length === 2) {
      // Cut the line around the label, like a label sitting on the edge.
      const [p, q] = pts
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
      const size = measure(e.label, EDGE_FONT_SIZE)
      const len = Math.hypot(q.x - p.x, q.y - p.y)
      const ux = (q.x - p.x) / (len || 1)
      const uy = (q.y - p.y) / (len || 1)
      // Distance from the label center to its padded box edge along the line.
      const hw = size.width / 2 + LABEL_GAP
      const hh = size.height / 2 + LABEL_GAP
      const reach = Math.min(ux ? hw / Math.abs(ux) : Infinity, uy ? hh / Math.abs(uy) : Infinity)
      out.push(text(e.label, EDGE_FONT_SIZE, mid.x, mid.y, 'center'))
      if (reach * 2 < len - 16) {
        const before = { x: mid.x - ux * reach, y: mid.y - uy * reach }
        const after = { x: mid.x + ux * reach, y: mid.y + uy * reach }
        out.push(...polyline([p, before], false, !!e.arrowStart))
        out.push(...polyline([after, q], e.arrow, false))
        continue
      }
    } else if (e.label) {
      const m = polylineMidpoint(pts)
      out.push(text(e.label, EDGE_FONT_SIZE, m.x, m.y, 'center'))
    }
    out.push(...polyline(pts, e.arrow, !!e.arrowStart))
  }

  // Free text (ASCII); positions are top-left of the first cell.
  for (const t of graph.texts ?? []) {
    const size = measure(t.text, NODE_FONT_SIZE)
    out.push(text(t.text, NODE_FONT_SIZE, t.x, t.y + size.height / 2, 'start'))
  }

  return normalize(out)
}

function straightEdge(
  a: DiagramNode,
  b: DiagramNode,
  seen: Map<string, number>,
  total: Map<string, number>,
  k: string,
): Point[] {
  const index = seen.get(k) ?? 0
  seen.set(k, index + 1)
  const n = total.get(k) ?? 1
  const ca = nodeCenter(a)
  const cb = nodeCenter(b)
  // Offset parallel edges sideways; direction-independent so A→B and B→A separate.
  const [lo, hi] = a.id < b.id ? [ca, cb] : [cb, ca]
  const len = Math.hypot(hi.x - lo.x, hi.y - lo.y) || 1
  const off = (index - (n - 1) / 2) * PARALLEL_SPACING
  const ox = (-(hi.y - lo.y) / len) * off
  const oy = ((hi.x - lo.x) / len) * off
  const start = clipToNode(a, cb)
  const end = clipToNode(b, ca)
  return [
    { x: start.x + ox, y: start.y + oy },
    { x: end.x + ox, y: end.y + oy },
  ]
}

function polylineMidpoint(pts: Point[]): Point {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y))
  let half = lens.reduce((s, l) => s + l, 0) / 2
  for (let i = 0; i < lens.length; i++) {
    if (half <= lens[i]) {
      const t = lens[i] ? half / lens[i] : 0
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t }
    }
    half -= lens[i]
  }
  return pts[pts.length - 1]
}

function normalize(els: SceneElement[]): SceneElement[] {
  if (!els.length) return els
  let minX = Infinity
  let minY = Infinity
  for (const el of els) {
    minX = Math.min(minX, el.x)
    minY = Math.min(minY, el.y)
    if (el.type === 'line' || el.type === 'arrow') {
      minX = Math.min(minX, el.x2)
      minY = Math.min(minY, el.y2)
    }
  }
  return els.map((el) => translateElement(el, -minX, -minY))
}

/** Shift any scene element by (dx, dy), returning a new object. */
export function translateElement<T extends SceneElement>(el: T, dx: number, dy: number): T {
  const moved = { ...el, x: el.x + dx, y: el.y + dy }
  if (moved.type === 'line' || moved.type === 'arrow') {
    moved.x2 += dx
    moved.y2 += dy
  } else if (moved.type === 'pen') {
    moved.points = moved.points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
  }
  return moved
}
