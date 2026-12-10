import type { DiagramEdge, DiagramGraph, DiagramNode, Direction, NodeShape } from './graph.ts'

export type MermaidResult = { graph: DiagramGraph } | { error: string; line: number }

/** Mermaid diagram keywords we recognise but cannot convert. */
const OTHER_DIAGRAMS = [
  'sequenceDiagram', 'classDiagram', 'classDiagram-v2', 'stateDiagram', 'stateDiagram-v2',
  'erDiagram', 'gantt', 'pie', 'journey', 'mindmap', 'timeline', 'gitGraph', 'quadrantChart',
  'requirementDiagram', 'C4Context', 'sankey-beta', 'xychart-beta', 'block-beta', 'packet-beta',
  'architecture-beta', 'kanban', 'radar-beta',
]

const IGNORED_STATEMENT = /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr|subgraph|end)\b/

/** Opening delimiter → [closing delimiter, shape]. Longest openers first. */
const SHAPES: [string, string, NodeShape][] = [
  ['(((', ')))', 'ellipse'],
  ['((', '))', 'ellipse'],
  ['([', '])', 'ellipse'],
  ['[[', ']]', 'rect'],
  ['[(', ')]', 'rect'],
  ['[/', '/]', 'rect'],
  ['[/', '\\]', 'rect'],
  ['[\\', '\\]', 'rect'],
  ['[\\', '/]', 'rect'],
  ['{{', '}}', 'diamond'],
  ['[', ']', 'rect'],
  ['(', ')', 'rect'],
  ['{', '}', 'diamond'],
  ['>', ']', 'rect'],
]

/** Labeled links: `-- text -->`, `== text ==>`, `-. text .->`. */
const LABELED_LINK = /^(<?)(--|==|-\.)(?![-=.>])\s*([^|]+?)\s*(-{2,}>|={2,}>|\.-+>|-{3,}|={3,}|\.-+)(?=[\s\w"'[({]|$)/
const PLAIN_LINKS = [
  /^<?-\.+->/,
  /^<?-\.+-/,
  /^<?={2,}>/,
  /^<?={3,}/,
  /^<?-{2,}>/,
  /^<?-{2,}[ox](?=\s)/,
  /^<?-{3,}/,
]
const INVISIBLE_LINK = /^~{3,}/
const NODE_ID = /^[\p{L}\p{N}_][\p{L}\p{N}_.]*/u

export function isMermaidSource(src: string): boolean {
  const first = firstMeaningfulLine(src)
  if (!first) return false
  const word = first.text.split(/[\s;]/)[0]
  return word === 'flowchart' || word === 'graph' || OTHER_DIAGRAMS.includes(word)
}

function firstMeaningfulLine(src: string): { text: string; index: number } | null {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  // YAML front matter
  if (lines[0]?.trim() === '---') {
    i = 1
    while (i < lines.length && lines[i].trim() !== '---') i++
    i++
  }
  for (; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t && !t.startsWith('%%')) return { text: t, index: i }
  }
  return null
}

function cleanLabel(raw: string): string {
  let s = raw.trim()
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1)
  // Markdown strings: "`**bold**`"
  if (s.length >= 2 && s.startsWith('`') && s.endsWith('`')) s = s.slice(1, -1).replace(/\*\*?|__?/g, '')
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/#quot;/g, '"')
    .replace(/#amp;/g, '&')
    .replace(/#lt;/g, '<')
    .replace(/#gt;/g, '>')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
}

/** Split a line on `;` that are outside quotes and brackets. */
function splitStatements(line: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote = false
  let start = 0
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') quote = !quote
    else if (quote) continue
    else if ('[({'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1)
    else if (ch === ';' && depth === 0) {
      out.push(line.slice(start, i))
      start = i + 1
    }
  }
  out.push(line.slice(start))
  return out.map((s) => s.trim()).filter(Boolean)
}

type Cursor = { s: string; pos: number }

function skipWs(c: Cursor) {
  while (c.pos < c.s.length && /\s/.test(c.s[c.pos])) c.pos++
}

type NodeRef = { id: string; label?: string; shape?: NodeShape }

function parseNodeRef(c: Cursor): NodeRef | string {
  const m = NODE_ID.exec(c.s.slice(c.pos))
  if (!m) return `Expected a node id at "${c.s.slice(c.pos, c.pos + 12)}"`
  c.pos += m[0].length
  const ref: NodeRef = { id: m[0] }
  const rest = c.s.slice(c.pos)
  for (const [open, close, shape] of SHAPES) {
    if (!rest.startsWith(open)) continue
    let bodyStart = c.pos + open.length
    let end: number
    if (c.s[bodyStart] === '"') {
      const q = c.s.indexOf('"', bodyStart + 1)
      if (q < 0) return 'Unterminated quoted label'
      end = c.s.indexOf(close, q + 1)
    } else {
      end = c.s.indexOf(close, bodyStart)
    }
    if (end < 0) continue
    ref.label = cleanLabel(c.s.slice(bodyStart, end))
    ref.shape = shape
    c.pos = end + close.length
    break
  }
  // `:::className` suffix
  const cls = /^:::[\w-]+/.exec(c.s.slice(c.pos))
  if (cls) c.pos += cls[0].length
  return ref
}

type LinkToken = { arrow: boolean; arrowStart: boolean; label?: string; invisible: boolean }

function parseLink(c: Cursor): LinkToken | null {
  const rest = c.s.slice(c.pos)
  let token: LinkToken | null = null
  const labeled = LABELED_LINK.exec(rest)
  if (labeled) {
    c.pos += labeled[0].length
    token = {
      arrowStart: labeled[1] === '<',
      arrow: labeled[4].endsWith('>'),
      label: cleanLabel(labeled[3]),
      invisible: false,
    }
  } else if (INVISIBLE_LINK.test(rest)) {
    c.pos += INVISIBLE_LINK.exec(rest)![0].length
    token = { arrow: false, arrowStart: false, invisible: true }
  } else {
    for (const re of PLAIN_LINKS) {
      const m = re.exec(rest)
      if (!m) continue
      c.pos += m[0].length
      const last = m[0][m[0].length - 1]
      token = {
        arrowStart: m[0].startsWith('<'),
        arrow: last === '>' || last === 'o' || last === 'x',
        invisible: false,
      }
      break
    }
  }
  if (!token) return null
  // `-->|label|`
  skipWs(c)
  if (c.s[c.pos] === '|') {
    const end = c.s.indexOf('|', c.pos + 1)
    if (end > 0) {
      token.label = cleanLabel(c.s.slice(c.pos + 1, end))
      c.pos = end + 1
    }
  }
  return token
}

export function parseMermaid(src: string): MermaidResult {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const header = firstMeaningfulLine(src)
  if (!header) return { error: 'Empty diagram', line: 1 }

  const headerParts = splitStatements(header.text)
  const headerMatch = /^(flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?\s*$/i.exec(headerParts[0])
  if (!headerMatch) {
    const word = headerParts[0].split(/\s/)[0]
    if (OTHER_DIAGRAMS.includes(word)) {
      return { error: `Only Mermaid flowcharts are supported (found "${word}")`, line: header.index + 1 }
    }
    return { error: 'Expected "flowchart TD" or "graph LR" header', line: header.index + 1 }
  }
  const dirRaw = (headerMatch[2] ?? 'TD').toUpperCase()
  const direction: Direction = dirRaw === 'TB' ? 'TD' : (dirRaw as Direction)

  const nodes = new Map<string, DiagramNode>()
  const edges: DiagramEdge[] = []

  const upsert = (ref: NodeRef) => {
    const existing = nodes.get(ref.id)
    if (existing) {
      if (ref.label !== undefined) {
        existing.label = ref.label
        existing.shape = ref.shape ?? existing.shape
      }
      return
    }
    nodes.set(ref.id, { id: ref.id, label: ref.label ?? ref.id, shape: ref.shape ?? 'rect' })
  }

  const statementsByLine: { text: string; line: number }[] = []
  headerParts.slice(1).forEach((text) => statementsByLine.push({ text, line: header.index + 1 }))
  for (let i = header.index + 1; i < lines.length; i++) {
    const raw = lines[i].replace(/%%.*$/, '').trim()
    if (!raw) continue
    for (const text of splitStatements(raw)) statementsByLine.push({ text, line: i + 1 })
  }

  for (const { text, line } of statementsByLine) {
    if (IGNORED_STATEMENT.test(text)) continue
    const c: Cursor = { s: text, pos: 0 }
    const groups: NodeRef[][] = []
    const links: LinkToken[] = []
    while (true) {
      skipWs(c)
      const group: NodeRef[] = []
      while (true) {
        const ref = parseNodeRef(c)
        if (typeof ref === 'string') return { error: ref, line }
        group.push(ref)
        skipWs(c)
        if (c.s[c.pos] === '&') {
          c.pos++
          skipWs(c)
          continue
        }
        break
      }
      groups.push(group)
      skipWs(c)
      if (c.pos >= c.s.length) break
      const link = parseLink(c)
      if (!link) return { error: `Unexpected "${c.s.slice(c.pos, c.pos + 12)}"`, line }
      links.push(link)
    }
    if (groups.length === links.length) return { error: 'Link is missing a target node', line }
    for (const group of groups) group.forEach(upsert)
    links.forEach((link, i) => {
      if (link.invisible) return
      for (const a of groups[i]) {
        for (const b of groups[i + 1]) {
          edges.push({
            from: a.id,
            to: b.id,
            arrow: link.arrow,
            arrowStart: link.arrowStart || undefined,
            label: link.label || undefined,
          })
        }
      }
    })
  }

  if (nodes.size === 0) return { error: 'No nodes found', line: header.index + 1 }
  return { graph: { direction, nodes: [...nodes.values()], edges } }
}
