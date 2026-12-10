import type { SceneElement } from '../scene/types.ts'
import { parseAscii } from './ascii.ts'
import type { Measure } from './graph.ts'
import { layoutGraph } from './layout.ts'
import { isMermaidSource, parseMermaid } from './mermaid.ts'
import { diagramToElements, type DiagramStyle } from './toScene.ts'

export type DiagramFormat = 'mermaid' | 'ascii' | 'shorthand'

export type DiagramResult =
  | { format: DiagramFormat; elements: SceneElement[] }
  | { format: DiagramFormat | null; error: string; line?: number }

/** `[A] --> [B]` one-liners, rewritten as a left-to-right Mermaid flowchart. */
const SHORTHAND_LINE = /^\s*\[[^\]]+\](\s*(<?-{1,}>?|<?={2,}>?)(\s*\|[^|]*\|)?\s*\[[^\]]+\])+\s*$/

export function detectFormat(src: string): DiagramFormat | null {
  if (!src.trim()) return null
  if (isMermaidSource(src)) return 'mermaid'
  const lines = src.split('\n').filter((l) => l.trim())
  if (lines.length && lines.every((l) => SHORTHAND_LINE.test(l))) return 'shorthand'
  return 'ascii'
}

function shorthandToMermaid(src: string): string {
  const ids = new Map<string, string>()
  const idFor = (label: string) => {
    if (!ids.has(label)) ids.set(label, `n${ids.size}`)
    return ids.get(label)!
  }
  const out = ['flowchart LR']
  for (const line of src.split('\n')) {
    if (!line.trim()) continue
    out.push(
      line.replace(/\[([^\]]+)\]/g, (_, label: string) => `${idFor(label.trim())}["${label.trim().replace(/"/g, '#quot;')}"]`)
        .replace(/<-+>/g, '<-->')
        .replace(/(^|[^<-])-+>/g, '$1-->')
        .replace(/(\])\s*-{1,2}\s*(?=\w)/g, '$1 --- '),
    )
  }
  return out.join('\n')
}

export function textToDiagram(src: string, measure: Measure, style: DiagramStyle): DiagramResult {
  const format = detectFormat(src)
  if (!format) return { format, error: 'Type a Mermaid flowchart or an ASCII diagram' }

  if (format === 'ascii') {
    const { graph, boxes, connectors } = parseAscii(src, measure)
    if (!boxes && !connectors) {
      return {
        format,
        error: 'No diagram found. Start with "flowchart TD" for Mermaid, or draw boxes like +-----+',
      }
    }
    return { format, elements: diagramToElements(graph, measure, style) }
  }

  const parsed = parseMermaid(format === 'shorthand' ? shorthandToMermaid(src) : src)
  if ('error' in parsed) {
    return { format, error: parsed.error, line: format === 'shorthand' ? parsed.line - 1 : parsed.line }
  }
  layoutGraph(parsed.graph, measure)
  return { format, elements: diagramToElements(parsed.graph, measure, style) }
}

export type { DiagramStyle } from './toScene.ts'
export type { Measure } from './graph.ts'
