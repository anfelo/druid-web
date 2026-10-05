import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getPenGeometry } from '../src/core/geometry/pen.ts'

test('empty, single-point and repeated samples stay finite', () => {
  assert.equal(getPenGeometry([]).path, '')
  for (const raw of [[{ x: 2, y: 3 }], Array(5).fill({ x: 2, y: 3 })]) {
    const geometry = getPenGeometry(raw)
    assert.deepEqual(geometry.points, [{ x: 2, y: 3 }])
    assert.equal(geometry.curves.length, 0)
  }
})

test('two points produce a straight stroke with exact endpoints', () => {
  const raw = [{ x: 0, y: 0 }, { x: 100, y: 0 }]
  const { points } = getPenGeometry(raw)
  assert.deepEqual(points[0], raw[0])
  assert.deepEqual(points.at(-1), raw.at(-1))
  assert.ok(points.every(p => p.y === 0))
})

test('curves preserve endpoints and bounds without mutating samples', () => {
  const raw = Object.freeze([
    Object.freeze({ x: 0, y: 0 }), Object.freeze({ x: 30, y: 60 }),
    Object.freeze({ x: 60, y: -20 }), Object.freeze({ x: 90, y: 0 }),
  ])
  const geometry = getPenGeometry(raw)
  assert.deepEqual(geometry.points[0], raw[0])
  assert.deepEqual(geometry.points.at(-1), raw.at(-1))
  assert.ok(geometry.path.includes(' Q'))
  assert.ok(geometry.points.length > raw.length)
  assert.ok(geometry.points.every(p => p.x >= 0 && p.x <= 90 && p.y >= -20 && p.y <= 60))
  // Midpoint joins have matching incoming and outgoing tangent vectors.
  for (let i = 1; i < geometry.curves.length; i++) {
    const a = geometry.curves[i - 1], b = geometry.curves[i]
    assert.ok(Math.abs((a.end.x - a.control.x) - (b.control.x - b.start.x)) < 1e-9)
    assert.ok(Math.abs((a.end.y - a.control.y) - (b.control.y - b.start.y)) < 1e-9)
  }
  assert.equal(getPenGeometry(raw), geometry)
  assert.notEqual(getPenGeometry([...raw]), geometry)
})

test('collinear reversals retain the turn instead of collapsing to a chord', () => {
  const geometry = getPenGeometry([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }])
  assert.ok(Math.max(...geometry.points.map(p => p.x)) > 40)
  assert.deepEqual(geometry.points.at(-1), { x: 0, y: 0 })
})
