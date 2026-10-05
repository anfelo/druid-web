import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indentText } from '../src/core/text/indent.ts'
import { normalizeText, resizeText } from '../src/core/text/layout.ts'

const text = { id: 't', type: 'text', x: 10, y: 20, width: 100, height: 40,
  text: 'Hello', fontSize: 20, fontFamily: 'sans-serif', autoSize: false,
  textWidth: 100, scale: 1 }

test('corner resizing scales proportionally about the opposite corner', () => {
  for (const [handle, x, y, expectedX, expectedY] of [
    ['se', 210, 100, 10, 20], ['nw', -90, -20, -90, -20],
    ['ne', 210, -20, 10, -20], ['sw', -90, 100, -90, 20],
  ]) {
    const result = resizeText(text, handle, x, y)
    assert.equal(result.scale, 2)
    assert.equal(result.width, 200)
    assert.equal(result.height, 80)
    assert.equal(result.x, expectedX)
    assert.equal(result.y, expectedY)
    assert.equal(result.fontSize, 20)
    assert.equal(result.textWidth, 100)
  }
})

test('corner crossing cannot invert or collapse text', () => {
  const result = resizeText(text, 'se', -100, -100)
  assert.ok(result.scale > 0)
  assert.equal(result.width / result.height, text.width / text.height)
})

test('legacy text without scale resizes safely', () => {
  assert.equal(resizeText({ ...text, scale: undefined }, 'se', 210, 100).scale, 2)
})

test('normalizes clipboard line endings and tabs', () => {
  assert.equal(normalizeText('a\r\nb\rc\td'), 'a\nb\nc  d')
})

test('Tab indents a line and keeps its caret with the text', () => {
  assert.deepEqual(indentText('abc', 1, 1), { text: '  abc', start: 3, end: 3 })
  assert.deepEqual(indentText('\nabc', 0, 0), { text: '  \nabc', start: 2, end: 2 })
})

test('Tab and Shift+Tab preserve a multiline selection', () => {
  const original = 'one\ntwo\nthree'
  const indented = indentText(original, 0, 7)
  assert.deepEqual(indented, { text: '  one\n  two\nthree', start: 2, end: 11 })
  assert.deepEqual(indentText(indented.text, indented.start, indented.end, true),
    { text: original, start: 0, end: 7 })
})

test('a selection ending at a new line does not indent that next line', () => {
  assert.deepEqual(indentText('one\ntwo', 0, 4), { text: '  one\ntwo', start: 2, end: 6 })
  assert.deepEqual(indentText('one', 0, 0, true), { text: 'one', start: 0, end: 0 })
})
