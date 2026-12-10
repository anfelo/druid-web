import {
  NODE_FONT_SIZE,
  type DiagramEdge,
  type DiagramGraph,
  type DiagramNode,
  type DiagramText,
  type Measure,
  type Point,
} from './graph.ts'

/** Box-drawing and arrow glyphs mapped to their plain-ASCII equivalents. */
const GLYPHS: Record<string, string> = {
  '┌': '+', '┐': '+', '└': '+', '┘': '+', '├': '+', '┤': '+', '┬': '+', '┴': '+', '┼': '+',
  '╭': '+', '╮': '+', '╯': '+', '╰': '+', '╔': '+', '╗': '+', '╚': '+', '╝': '+',
  '╠': '+', '╣': '+', '╦': '+', '╩': '+', '╬': '+', '┏': '+', '┓': '+', '┗': '+', '┛': '+',
  '─': '-', '━': '-', '═': '-', '│': '|', '┃': '|', '║': '|',
  '►': '>', '▶': '>', '→': '>', '◄': '<', '◀': '<', '←': '<',
  '▲': '^', '↑': '^', '▼': 'v', '↓': 'v',
}

type Dir = 'up' | 'down' | 'left' | 'right'
type Cell = [number, number]
const STEP: Record<Dir, Cell> = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' }
const HEADS: Record<string, Dir> = { '>': 'right', '<': 'left', v: 'down', V: 'down', '^': 'up' }
/** How many blank cells may separate a connector end from a box border. */
const MAX_GAP = 2

type Box = { r1: number; c1: number; r2: number; c2: number; node: DiagramNode }

export type AsciiResult = { graph: DiagramGraph; boxes: number; connectors: number }

export function parseAscii(src: string, measure: Measure): AsciiResult {
  const rows = src
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .split('\n')
    .map((line) => Array.from(line, (ch) => GLYPHS[ch] ?? ch))
  const H = rows.length
  const W = Math.max(0, ...rows.map((r) => r.length))
  const at = (r: number, c: number) => (r >= 0 && r < H && c >= 0 ? (rows[r][c] ?? ' ') : ' ')
  const key = (r: number, c: number) => `${r},${c}`

  // --- Boxes ---------------------------------------------------------------
  const boxes: Box[] = []
  /** Innermost box containing the cell (border or interior). */
  const owner: (number | undefined)[][] = Array.from({ length: H }, () => new Array(W))
  const border: boolean[][] = Array.from({ length: H }, () => new Array(W).fill(false))
  const isH = (ch: string) => ch === '-' || ch === '+' || ch === '='
  const isV = (ch: string) => ch === '|' || ch === '+'

  /** Smallest closed rectangle whose top-left corner is (r, c). */
  const findBox = (r: number, c: number): Cell | null => {
    for (let c2 = c + 2; c2 < W && isH(at(r, c2 - 1)); c2++) {
      if (at(r, c2) !== '+') continue
      for (let r2 = r + 2; r2 < H && isV(at(r2 - 1, c)); r2++) {
        if (at(r2, c) !== '+' || at(r2, c2) !== '+') continue
        let ok = true
        for (let x = c + 1; ok && x < c2; x++) ok = isH(at(r2, x))
        for (let y = r + 1; ok && y < r2; y++) ok = isV(at(y, c2))
        if (ok) return [r2, c2]
      }
    }
    return null
  }

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (at(r, c) !== '+') continue
      const found = findBox(r, c)
      if (!found) continue
      const [r2, c2] = found
      const id = boxes.length
      boxes.push({ r1: r, c1: c, r2, c2, node: { id: `box${id}`, label: '', shape: 'rect' } })
      // Boxes are discovered outer-first, so nested boxes overwrite ownership.
      for (let y = r; y <= r2; y++) {
        for (let x = c; x <= c2; x++) {
          if (y === r || y === r2 || x === c || x === c2) border[y][x] = true
          owner[y][x] = id
        }
      }
    }
  }

  for (const [i, b] of boxes.entries()) {
    const lines: string[] = []
    for (let y = b.r1 + 1; y < b.r2; y++) {
      let line = ''
      for (let x = b.c1 + 1; x < b.c2; x++) line += owner[y][x] === i && !border[y][x] ? at(y, x) : ' '
      lines.push(line.trim())
    }
    while (lines.length && !lines[0]) lines.shift()
    while (lines.length && !lines[lines.length - 1]) lines.pop()
    b.node.label = lines.join('\n')
  }

  // --- Connectors ------------------------------------------------------------
  // v1: connectors live outside boxes.
  const free = (r: number, c: number) => !border[r]?.[c] && owner[r]?.[c] === undefined

  const linksH = (r: number, c: number, d: 'left' | 'right') => {
    const x = c + STEP[d][1]
    const n = at(r, x)
    return free(r, x) && (n === '-' || n === '=' || n === '+' || n === (d === 'right' ? '>' : '<'))
  }
  const linksV = (r: number, c: number, d: 'up' | 'down') => {
    const y = r + STEP[d][0]
    const n = at(y, c)
    return free(y, c) && (n === '|' || n === '+' || (d === 'down' ? n === 'v' || n === 'V' : n === '^'))
  }
  /** Directions a connector cell links to. */
  const links = (r: number, c: number): Dir[] => {
    if (!free(r, c)) return []
    switch (at(r, c)) {
      case '-':
      case '=':
        return (['left', 'right'] as const).filter((d) => linksH(r, c, d))
      case '|':
        return (['up', 'down'] as const).filter((d) => linksV(r, c, d))
      case '+':
        return [
          ...(['up', 'down'] as const).filter((d) => linksV(r, c, d)),
          ...(['left', 'right'] as const).filter((d) => linksH(r, c, d)),
        ]
      case '>':
        return linksH(r, c, 'left') ? ['left'] : []
      case '<':
        return linksH(r, c, 'right') ? ['right'] : []
      case 'v':
      case 'V':
        return linksV(r, c, 'up') ? ['up'] : []
      case '^':
        return linksV(r, c, 'down') ? ['down'] : []
      default:
        return []
    }
  }

  /** Box border reached from (r, c) heading `d`, allowing a small blank gap. */
  const boxBeyond = (r: number, c: number, d: Dir): { cell: Cell; box: number } | null => {
    const [dr, dc] = STEP[d]
    for (let k = 1; k <= MAX_GAP + 1; k++) {
      const y = r + dr * k
      const x = c + dc * k
      if (border[y]?.[x]) return { cell: [y, x], box: owner[y][x]! }
      if (at(y, x) !== ' ') return null
    }
    return null
  }

  /** Where a connector end lands: on a box border if one is adjacent, else the cell edge. */
  const endPoint = (cell: Cell, d: Dir | null): { point: Point; box?: number } => {
    if (!d) return { point: { x: cell[1] + 0.5, y: cell[0] + 0.5 } }
    const hit = boxBeyond(cell[0], cell[1], d)
    if (hit) {
      const horizontal = d === 'left' || d === 'right'
      return {
        point: horizontal ? { x: hit.cell[1] + 0.5, y: cell[0] + 0.5 } : { x: cell[1] + 0.5, y: hit.cell[0] + 0.5 },
        box: hit.box,
      }
    }
    const [dr, dc] = STEP[d]
    return { point: { x: cell[1] + 0.5 + dc * 0.5, y: cell[0] + 0.5 + dr * 0.5 } }
  }

  const edges: DiagramEdge[] = []
  const used = new Set<string>()
  const visited = new Set<string>()

  const makeEdge = (cells: Cell[], corners: Cell[], startDir: Dir | null, endDir: Dir | null): DiagramEdge => {
    const first = cells[0]
    const last = cells[cells.length - 1]
    const start = endPoint(first, startDir)
    const end = endPoint(last, endDir)
    const pts = corners.map(([y, x]) => ({ x: x + 0.5, y: y + 0.5 }))
    pts[0] = start.point
    pts[pts.length - 1] = end.point
    return {
      from: start.box !== undefined ? boxes[start.box].node.id : undefined,
      to: end.box !== undefined ? boxes[end.box].node.id : undefined,
      arrow: at(last[0], last[1]) in HEADS,
      arrowStart: (cells.length > 1 && at(first[0], first[1]) in HEADS) || undefined,
      points: dedupe(pts),
    }
  }

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (visited.has(key(r, c)) || !free(r, c)) continue
      const ch = at(r, c)

      // A lone '|' or '-' bridging two boxes.
      if (!links(r, c).length) {
        const axis: [Dir, Dir] | null = ch === '|' ? ['up', 'down'] : ch === '-' ? ['left', 'right'] : null
        if (axis && boxBeyond(r, c, axis[0]) && boxBeyond(r, c, axis[1])) {
          visited.add(key(r, c))
          used.add(key(r, c))
          edges.push(makeEdge([[r, c]], [[r, c], [r, c]], axis[0], axis[1]))
        }
        continue
      }

      // Flood the connector component.
      const comp: Cell[] = []
      const stack: Cell[] = [[r, c]]
      visited.add(key(r, c))
      while (stack.length) {
        const [y, x] = stack.pop()!
        comp.push([y, x])
        for (const d of links(y, x)) {
          const n: Cell = [y + STEP[d][0], x + STEP[d][1]]
          if (!visited.has(key(...n))) {
            visited.add(key(...n))
            stack.push(n)
          }
        }
      }

      const degree = (cell: Cell) => links(cell[0], cell[1]).length
      const ends = comp.filter((cell) => degree(cell) === 1)
      const junctions = new Set(comp.filter((cell) => degree(cell) >= 3).map((cell) => key(...cell)))
      const touchesBox = ends.some((cell) => boxBeyond(cell[0], cell[1], OPPOSITE[links(cell[0], cell[1])[0]]))
      const hasHead = comp.some(([y, x]) => at(y, x) in HEADS)
      // Stray dashes/pipes in prose must not become lines.
      if (!touchesBox && !hasHead) continue
      comp.forEach((cell) => used.add(key(...cell)))

      // Split into segments between endpoints/junctions; record corners.
      const walked = new Set<string>()
      const starts = [...ends, ...comp.filter((cell) => junctions.has(key(...cell)))]
      for (const start of starts) {
        for (const d0 of links(start[0], start[1])) {
          if (walked.has(`${key(...start)}>${d0}`)) continue
          let cell = start
          let d = d0
          const cells: Cell[] = [cell]
          const corners: Cell[] = [cell]
          // Junction ends stay at the cell center; free ends may extend to a box.
          const startDir = junctions.has(key(...start)) ? null : OPPOSITE[d0]
          while (true) {
            walked.add(`${key(...cell)}>${d}`)
            cell = [cell[0] + STEP[d][0], cell[1] + STEP[d][1]]
            walked.add(`${key(...cell)}>${OPPOSITE[d]}`)
            cells.push(cell)
            if (junctions.has(key(...cell))) break
            const next = links(cell[0], cell[1]).filter((n) => n !== OPPOSITE[d])
            if (next.length !== 1) break
            if (next[0] !== d) corners.push(cell)
            d = next[0]
          }
          corners.push(cell)
          edges.push(makeEdge(cells, corners, startDir, junctions.has(key(...cell)) ? null : d))
        }
      }
    }
  }

  // --- Free text -------------------------------------------------------------
  const texts: DiagramText[] = []
  const textCell = (r: number, c: number) => at(r, c) !== ' ' && free(r, c) && !used.has(key(r, c))
  for (let r = 0; r < H; r++) {
    let c = 0
    while (c < W) {
      if (!textCell(r, c)) {
        c++
        continue
      }
      // Runs end at two spaces or a connector.
      let end = c
      while (end < W && (textCell(r, end) || (at(r, end) === ' ' && textCell(r, end + 1)))) end++
      texts.push({ text: rows[r].slice(c, end).join(''), x: c, y: r })
      c = end
    }
  }

  // --- Grid → world ----------------------------------------------------------
  // Cell width follows the real font so labels fit; height is one text line.
  const samples = boxes.flatMap((b) => b.node.label.split('\n')).concat(texts.map((t) => t.text)).filter(Boolean)
  let cw = NODE_FONT_SIZE * 0.6
  for (const s of samples) cw = Math.max(cw, measure(s, NODE_FONT_SIZE).width / Array.from(s).length)
  cw = Math.ceil(cw)
  const ch = Math.ceil(NODE_FONT_SIZE * 1.35)

  for (const b of boxes) {
    b.node.x = (b.c1 + 0.5) * cw
    b.node.y = (b.r1 + 0.5) * ch
    b.node.w = (b.c2 - b.c1) * cw
    b.node.h = (b.r2 - b.r1) * ch
  }
  for (const e of edges) e.points = e.points!.map((p) => ({ x: p.x * cw, y: p.y * ch }))
  for (const t of texts) {
    t.x *= cw
    t.y *= ch
  }

  return {
    graph: { direction: 'TD', nodes: boxes.map((b) => b.node), edges, texts },
    boxes: boxes.length,
    connectors: edges.length,
  }
}

function dedupe(pts: Point[]): Point[] {
  return pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y)
}
