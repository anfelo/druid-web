import { EDGE_FONT_SIZE, NODE_FONT_SIZE, type DiagramGraph, type DiagramNode, type Measure } from './graph.ts'

const MIN_W = 120
const MIN_H = 56
const PAD_X = 28
const PAD_Y = 18
const RANK_GAP = 70
const SIBLING_GAP = 50
const COMPONENT_GAP = 90
const ORDER_SWEEPS = 4

/** Size a node so its measured label fits inside the shape outline. */
export function sizeNode(node: DiagramNode, measure: Measure) {
  const t = measure(node.label, NODE_FONT_SIZE)
  if (node.shape === 'diamond') {
    // A tw×th box fits inside a diamond with full diagonals 2tw × 2th.
    node.w = Math.max(140, Math.ceil(t.width * 2 + 24))
    node.h = Math.max(80, Math.ceil(t.height * 2 + 16))
  } else if (node.shape === 'ellipse') {
    node.w = Math.max(MIN_W, Math.ceil(t.width * Math.SQRT2 + 28))
    node.h = Math.max(MIN_H, Math.ceil(t.height * Math.SQRT2 + 20))
  } else {
    node.w = Math.max(MIN_W, Math.ceil(t.width + PAD_X * 2))
    node.h = Math.max(MIN_H, Math.ceil(t.height + PAD_Y * 2))
  }
}

/**
 * Layered (Sugiyama-style) layout: cycle breaking, longest-path ranking,
 * barycenter ordering, then neighbour-averaged placement within each rank.
 * Mutates node x/y/w/h in place and returns the graph.
 */
export function layoutGraph(graph: DiagramGraph, measure: Measure): DiagramGraph {
  for (const n of graph.nodes) sizeNode(n, measure)
  const horizontal = graph.direction === 'LR' || graph.direction === 'RL'
  const breadth = (n: DiagramNode) => (horizontal ? n.h! : n.w!)
  const depth = (n: DiagramNode) => (horizontal ? n.w! : n.h!)

  const index = new Map(graph.nodes.map((n, i) => [n.id, i]))
  const pairs = graph.edges
    .filter((e) => e.from !== undefined && e.to !== undefined && e.from !== e.to)
    .map((e) => ({ a: index.get(e.from!)!, b: index.get(e.to!)!, label: e.label }))

  // Connected components, laid out independently and placed side by side.
  const parent = graph.nodes.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (const p of pairs) parent[find(p.a)] = find(p.b)
  const components = new Map<number, number[]>()
  graph.nodes.forEach((_, i) => {
    const root = find(i)
    if (!components.has(root)) components.set(root, [])
    components.get(root)!.push(i)
  })

  const along = new Array<number>(graph.nodes.length).fill(0) // rank-axis center
  const across = new Array<number>(graph.nodes.length).fill(0) // breadth-axis center
  let offset = 0

  for (const members of components.values()) {
    const inComp = new Set(members)
    const compPairs = pairs.filter((p) => inComp.has(p.a))

    // 1. Break cycles: DFS, reversing edges that point back into the stack.
    const out = new Map<number, number[]>(members.map((m) => [m, []]))
    for (const p of compPairs) out.get(p.a)!.push(p.b)
    const state = new Map<number, 0 | 1 | 2>()
    const dag: { a: number; b: number; label?: string }[] = []
    const reversed = new Set<string>()
    const visit = (v: number) => {
      state.set(v, 1)
      for (const w of out.get(v)!) {
        if (state.get(w) === 1) reversed.add(`${v}>${w}`)
        else if (!state.get(w)) visit(w)
      }
      state.set(v, 2)
    }
    for (const m of members) if (!state.get(m)) visit(m)
    for (const p of compPairs) {
      dag.push(reversed.has(`${p.a}>${p.b}`) ? { a: p.b, b: p.a, label: p.label } : p)
    }

    // 2. Longest-path ranking (Kahn order).
    const rank = new Map<number, number>(members.map((m) => [m, 0]))
    const indeg = new Map<number, number>(members.map((m) => [m, 0]))
    for (const e of dag) indeg.set(e.b, indeg.get(e.b)! + 1)
    const queue = members.filter((m) => indeg.get(m) === 0)
    while (queue.length) {
      const v = queue.shift()!
      for (const e of dag) {
        if (e.a !== v) continue
        rank.set(e.b, Math.max(rank.get(e.b)!, rank.get(v)! + 1))
        indeg.set(e.b, indeg.get(e.b)! - 1)
        if (indeg.get(e.b) === 0) queue.push(e.b)
      }
    }
    const maxRank = Math.max(...members.map((m) => rank.get(m)!))
    const layers: number[][] = Array.from({ length: maxRank + 1 }, () => [])
    for (const m of members) layers[rank.get(m)!].push(m)

    const preds = new Map<number, number[]>(members.map((m) => [m, []]))
    const succs = new Map<number, number[]>(members.map((m) => [m, []]))
    for (const e of dag) {
      preds.get(e.b)!.push(e.a)
      succs.get(e.a)!.push(e.b)
    }

    // 3. Barycenter ordering to reduce crossings.
    const order = new Map<number, number>()
    const renumber = () => layers.forEach((layer) => layer.forEach((v, i) => order.set(v, i)))
    renumber()
    const reorder = (layer: number[], neighbours: Map<number, number[]>) => {
      const bary = new Map<number, number>()
      for (const v of layer) {
        const ns = neighbours.get(v)!
        bary.set(v, ns.length ? ns.reduce((s, n) => s + order.get(n)!, 0) / ns.length : order.get(v)!)
      }
      layer.sort((x, y) => bary.get(x)! - bary.get(y)!)
      layer.forEach((v, i) => order.set(v, i))
    }
    for (let sweep = 0; sweep < ORDER_SWEEPS; sweep++) {
      for (let r = 1; r < layers.length; r++) reorder(layers[r], preds)
      for (let r = layers.length - 2; r >= 0; r--) reorder(layers[r], succs)
    }

    // 4. Breadth placement: pack each layer, then pull nodes toward neighbours.
    const pos = new Map<number, number>()
    const pack = (layer: number[], desired: (v: number) => number) => {
      const placed = layer.map(desired)
      for (let i = 1; i < layer.length; i++) {
        const min = placed[i - 1] + (breadth(graph.nodes[layer[i - 1]]) + breadth(graph.nodes[layer[i]])) / 2 + SIBLING_GAP
        placed[i] = Math.max(placed[i], min)
      }
      const shift = layer.reduce((s, v, i) => s + placed[i] - desired(v), 0) / Math.max(1, layer.length)
      layer.forEach((v, i) => pos.set(v, placed[i] - shift))
    }
    const mean = (v: number, ns: number[]) =>
      ns.length ? ns.reduce((s, n) => s + pos.get(n)!, 0) / ns.length : (pos.get(v) ?? 0)
    for (const layer of layers) pack(layer, () => 0)
    for (let pass = 0; pass < 3; pass++) {
      for (let r = 1; r < layers.length; r++) pack(layers[r], (v) => mean(v, preds.get(v)!))
      for (let r = layers.length - 2; r >= 0; r--) pack(layers[r], (v) => mean(v, succs.get(v)!))
    }

    // 5. Rank placement: band per layer, extra room for edge labels.
    let cursor = 0
    for (let r = 0; r < layers.length; r++) {
      const band = Math.max(...layers[r].map((v) => depth(graph.nodes[v])))
      for (const v of layers[r]) along[v] = cursor + band / 2
      let labelRoom = 0
      for (const e of dag) {
        if (!e.label || rank.get(e.a) !== r) continue
        const t = measure(e.label, EDGE_FONT_SIZE)
        labelRoom = Math.max(labelRoom, (horizontal ? t.width : t.height) + 24)
      }
      cursor += band + RANK_GAP + labelRoom
    }

    // Shift the component next to the previous one.
    const lo = Math.min(...members.map((m) => pos.get(m)! - breadth(graph.nodes[m]) / 2))
    const hi = Math.max(...members.map((m) => pos.get(m)! + breadth(graph.nodes[m]) / 2))
    for (const m of members) across[m] = pos.get(m)! - lo + offset
    offset += hi - lo + COMPONENT_GAP
  }

  graph.nodes.forEach((n, i) => {
    const flip = graph.direction === 'BT' || graph.direction === 'RL' ? -1 : 1
    const a = along[i] * flip
    const cx = horizontal ? a : across[i]
    const cy = horizontal ? across[i] : a
    n.x = cx - n.w! / 2
    n.y = cy - n.h! / 2
  })
  return graph
}
