/** Shared intermediate representation for text → diagram conversion. Pure, DOM-free. */

export type NodeShape = 'rect' | 'diamond' | 'ellipse'

export type Direction = 'TD' | 'LR' | 'BT' | 'RL'

export type Point = { x: number; y: number }

export type DiagramNode = {
  id: string
  label: string
  shape: NodeShape
  /** Top-left position and size; set by layout (mermaid) or by the grid parser (ascii). */
  x?: number
  y?: number
  w?: number
  h?: number
}

export type DiagramEdge = {
  /** Node ids; undefined when an ASCII connector dangles in free space. */
  from?: string
  to?: string
  label?: string
  /** Arrowhead at the `to` end. */
  arrow: boolean
  /** Arrowhead at the `from` end (ASCII `<--->`). */
  arrowStart?: boolean
  /** Full polyline (world space). When absent, the edge is a straight line between node borders. */
  points?: Point[]
}

export type DiagramText = { text: string; x: number; y: number }

export type DiagramGraph = {
  direction: Direction
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  texts?: DiagramText[]
}

export type Measure = (text: string, fontSize: number) => { width: number; height: number }

export const NODE_FONT_SIZE = 20
export const EDGE_FONT_SIZE = 16

/** Point where the ray from the node center toward `toward` leaves the node outline. */
export function clipToNode(node: DiagramNode, toward: Point): Point {
  const w = node.w ?? 0
  const h = node.h ?? 0
  const cx = (node.x ?? 0) + w / 2
  const cy = (node.y ?? 0) + h / 2
  const dx = toward.x - cx
  const dy = toward.y - cy
  if (dx === 0 && dy === 0) return { x: cx, y: cy }
  const hw = w / 2
  const hh = h / 2
  let t: number
  if (node.shape === 'ellipse') {
    t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh))
  } else if (node.shape === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
  } else {
    t = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy))
  }
  return { x: cx + dx * t, y: cy + dy * t }
}

export function nodeCenter(node: DiagramNode): Point {
  return { x: (node.x ?? 0) + (node.w ?? 0) / 2, y: (node.y ?? 0) + (node.h ?? 0) / 2 }
}
