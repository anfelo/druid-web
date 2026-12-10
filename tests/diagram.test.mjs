import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMermaid } from '../src/core/diagram/mermaid.ts'
import { layoutGraph } from '../src/core/diagram/layout.ts'
import { parseAscii } from '../src/core/diagram/ascii.ts'
import { diagramToElements } from '../src/core/diagram/toScene.ts'
import { textToDiagram, detectFormat } from '../src/core/diagram/index.ts'

/** Fixed-width stand-in for DOM text measurement. */
const measure = (text, fontSize) => {
  const lines = text.split('\n')
  return {
    width: Math.max(...lines.map((l) => l.length)) * fontSize * 0.6 + 2,
    height: lines.length * fontSize * 1.35,
  }
}
const style = { strokeColor: '#000', fillColor: null, strokeWidth: 2, fontFamily: 'sans-serif' }

const parse = (src) => {
  const result = parseMermaid(src)
  assert.ok('graph' in result, `parse failed: ${result.error}`)
  return result.graph
}

const overlaps = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const CHRISTMAS = `flowchart TD
  A[Christmas] -->|Get money| B(Go shopping)
  B --> C{Let me think}
  C -->|One| D[Laptop]
  C -->|Two| E[iPhone]
  C -->|Three| F[Car]`

test('mermaid: node shapes and labels', () => {
  const g = parse(`graph LR
    a[Rect] --> b(Round) --> c{Diamond}
    c --> d((Circle)) & e([Stadium])
    f["Quoted [label]"] --- g
    h[Line one<br/>Line two]`)
  const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]))
  assert.equal(g.direction, 'LR')
  assert.equal(byId.a.shape, 'rect')
  assert.equal(byId.b.shape, 'rect')
  assert.equal(byId.c.shape, 'diamond')
  assert.equal(byId.d.shape, 'ellipse')
  assert.equal(byId.e.shape, 'ellipse')
  assert.equal(byId.f.label, 'Quoted [label]')
  assert.equal(byId.g.label, 'g')
  assert.equal(byId.h.label, 'Line one\nLine two')
})

test('mermaid: edge forms, chains, fan-out and labels', () => {
  const g = parse(`flowchart TD
    %% a comment
    A --> B --> C
    A & B --> D
    A -- inline label --> E
    A -.-> F
    A ==> G
    A --- H
    A <--> I
    A -->|piped| J
    classDef red fill:#f00
    style A fill:#0f0`)
  const edge = (from, to) => g.edges.find((e) => e.from === from && e.to === to)
  assert.equal(g.edges.length, 10)
  assert.ok(edge('B', 'C').arrow)
  assert.ok(edge('A', 'D') && edge('B', 'D'))
  assert.equal(edge('A', 'E').label, 'inline label')
  assert.ok(edge('A', 'F').arrow)
  assert.ok(edge('A', 'G').arrow)
  assert.equal(edge('A', 'H').arrow, false)
  assert.ok(edge('A', 'I').arrow && edge('A', 'I').arrowStart)
  assert.equal(edge('A', 'J').label, 'piped')
})

test('mermaid: semicolons and subgraphs are flattened', () => {
  const g = parse(`graph TD; A-->B; B-->C
    subgraph one [Group]
      C --> D
    end`)
  assert.deepEqual(g.nodes.map((n) => n.id), ['A', 'B', 'C', 'D'])
  assert.equal(g.edges.length, 3)
})

test('mermaid: errors report line numbers', () => {
  const bad = parseMermaid('flowchart TD\n  A --> B\n  C --> ')
  assert.ok('error' in bad)
  assert.equal(bad.line, 3)

  const seq = parseMermaid('sequenceDiagram\n  Alice->>Bob: hi')
  assert.ok('error' in seq)
  assert.match(seq.error, /Only Mermaid flowcharts/)
  assert.equal(seq.line, 1)
})

test('layout: TD ranks go down, no overlaps', () => {
  const g = layoutGraph(parse(CHRISTMAS), measure)
  const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]))
  assert.ok(byId.A.y < byId.B.y && byId.B.y < byId.C.y && byId.C.y < byId.D.y)
  assert.equal(byId.D.y, byId.E.y)
  assert.ok(byId.D.x < byId.E.x && byId.E.x < byId.F.x)
  for (const a of g.nodes) for (const b of g.nodes) if (a !== b) assert.ok(!overlaps(a, b), `${a.id}/${b.id}`)
  // The decision node sits centered over its three children.
  const center = (n) => n.x + n.w / 2
  const childCenter = (center(byId.D) + center(byId.E) + center(byId.F)) / 3
  assert.ok(Math.abs(byId.C.x + byId.C.w / 2 - childCenter) < 1)
})

test('layout: LR ranks go right; cycles terminate', () => {
  const g = layoutGraph(parse('graph LR\n A --> B --> C --> A\n D'), measure)
  const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]))
  assert.ok(byId.A.x < byId.B.x && byId.B.x < byId.C.x)
  for (const a of g.nodes) for (const b of g.nodes) if (a !== b) assert.ok(!overlaps(a, b))
})

test('ascii: boxes, straight and bent connectors, free text', () => {
  const src = [
    '+-------+      +--------+',
    '| Client| ---> | Server |',
    '+-------+      +---+----+',
    '                   |',
    '                   v',
    '               +--------+',
    '               |   DB   |   note',
    '               +--------+',
  ].join('\n')
  const { graph, boxes } = parseAscii(src, measure)
  assert.equal(boxes, 3)
  assert.deepEqual(graph.nodes.map((n) => n.label), ['Client', 'Server', 'DB'])
  assert.equal(graph.edges.length, 2)
  const [h, v] = graph.edges
  assert.equal(h.from, 'box0')
  assert.equal(h.to, 'box1')
  assert.ok(h.arrow)
  // Endpoints land on the box borders.
  const client = graph.nodes[0]
  const server = graph.nodes[1]
  assert.equal(h.points[0].x, client.x + client.w)
  assert.equal(h.points[h.points.length - 1].x, server.x)
  assert.equal(v.from, 'box1')
  assert.equal(v.to, 'box2')
  assert.equal(v.points[v.points.length - 1].y, graph.nodes[2].y)
  assert.deepEqual(graph.texts.map((t) => t.text), ['note'])
})

test('ascii: box-drawing glyphs, multi-line labels and an L-shaped connector', () => {
  const src = [
    '┌──────┐',
    '│ Load │',
    '│ data │',
    '└──┬───┘',
    '   │',
    '   └─────► ┌──────┐',
    '           │ Save │',
    '           └──────┘',
  ].join('\n')
  const { graph } = parseAscii(src, measure)
  assert.deepEqual(graph.nodes.map((n) => n.label), ['Load\ndata', 'Save'])
  assert.equal(graph.edges.length, 1)
  const e = graph.edges[0]
  assert.ok(e.arrow)
  assert.equal(e.points.length, 3)
  assert.equal(e.from, 'box0')
  assert.equal(e.to, 'box1')
  assert.equal(graph.texts.length, 0)
})

test('ascii: dashes in prose are not connectors', () => {
  const { graph, boxes, connectors } = parseAscii('a well-known -- thing, C++ rocks', measure)
  assert.equal(boxes, 0)
  assert.equal(connectors, 0)
  assert.equal(graph.texts.length, 1)
})

test('toScene: the Christmas example', () => {
  const g = layoutGraph(parse(CHRISTMAS), measure)
  const els = diagramToElements(g, measure, style)
  const count = (pred) => els.filter(pred).length
  assert.equal(count((e) => e.type === 'rect'), 5)
  assert.equal(count((e) => e.type === 'diamond'), 1)
  assert.equal(count((e) => e.type === 'arrow'), 5)
  // Labeled edges are cut around their label: one plain line before each label.
  assert.equal(count((e) => e.type === 'line'), 4)
  const texts = els.filter((e) => e.type === 'text').map((e) => e.text)
  for (const t of ['Christmas', 'Go shopping', 'Let me think', 'Get money', 'One', 'Two', 'Three']) {
    assert.ok(texts.includes(t), t)
  }
  // Normalized to the origin.
  assert.equal(Math.min(...els.map((e) => e.x)), 0)
  assert.equal(Math.min(...els.map((e) => e.y)), 0)
})

test('toScene: labels are centered on their boxes and arrows touch borders', () => {
  const g = layoutGraph(parse('graph TD\n A[Top] --> B[Bottom]'), measure)
  const els = diagramToElements(g, measure, style)
  const [top, topLabel, bottom, bottomLabel, arrow] = els
  for (const [box, label] of [[top, topLabel], [bottom, bottomLabel]]) {
    assert.ok(Math.abs(box.x + box.width / 2 - (label.x + label.width / 2)) < 1e-6)
    assert.ok(Math.abs(box.y + box.height / 2 - (label.y + label.height / 2)) < 1e-6)
  }
  assert.equal(arrow.type, 'arrow')
  assert.ok(Math.abs(arrow.y - (top.y + top.height)) < 1e-6)
  assert.ok(Math.abs(arrow.y2 - bottom.y) < 1e-6)
})

test('textToDiagram: format detection and shorthand', () => {
  assert.equal(detectFormat('flowchart TD\nA-->B'), 'mermaid')
  assert.equal(detectFormat('[A] --> [B]'), 'shorthand')
  assert.equal(detectFormat('+--+\n|a |\n+--+'), 'ascii')
  assert.equal(detectFormat('   '), null)

  const r = textToDiagram('[Write] -> [Test] -> [Ship]', measure, style)
  assert.ok('elements' in r)
  assert.equal(r.elements.filter((e) => e.type === 'rect').length, 3)
  assert.equal(r.elements.filter((e) => e.type === 'arrow').length, 2)

  const none = textToDiagram('just some words', measure, style)
  assert.ok('error' in none)
})
