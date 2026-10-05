// Run against the Vite dev server in a real browser:
// await (await import('/tests/text.browser.mjs')).runTextBrowserTests()
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { useEditorStore } from '../src/editor/store.ts'
import { getTextLayout, measureTextElement, reflowText, resizeText, textCaretAtPoint,
  invalidateTextLayout } from '../src/core/text/layout.ts'
import { handlePositions, hitTestHandles } from '../src/core/hit-test/hitTest.ts'
import { renderSelectionToSvg, renderSelectionToCanvas } from '../src/export/selectionExport.ts'
import { packTextAtlas } from '../src/gpu/text/pack.ts'
import { onPointerDown, onPointerUp, onPointerMove } from '../src/tools/pointer.ts'

export async function runTextBrowserTests() {
  await document.fonts.ready
  const passed = []
  function check(condition, message) {
    if (!condition) throw new Error(message)
  }
  function equal(a, b, message) { check(JSON.stringify(a) === JSON.stringify(b), message) }
  function test(name, fn) { fn(); passed.push(name) }
  const base = { id: 'test-text', type: 'text', x: 20, y: 30, width: 16, height: 29,
    rotation: 0, strokeColor: '#111111', fillColor: null, strokeWidth: 0,
    text: 'One two three four five six seven eight nine ten.', fontSize: 20,
    fontFamily: 'sans-serif', autoSize: true, scale: 1, textAlign: 'start' }
  const fixed = reflowText({ ...base, autoSize: false, textWidth: 130 })

  test('auto width, explicit newlines and trailing empty lines', () => {
    equal(getTextLayout(base).lines.length, 1, 'auto-sized label must not wrap')
    const layout = getTextLayout({ ...base, text: 'a\n\nb\n' })
    equal(layout.lines.map(l => l.text), ['a', '', 'b', ''], 'blank lines must survive')
    equal(layout.height, 4 * 27 + 2, 'height must include every line')
  })
  test('fixed width wraps with browser layout and matches textarea height', () => {
    const layout = getTextLayout(fixed)
    check(layout.lines.length > 1, 'expected wrapped lines')
    equal(layout.lines.map(l => l.text).join(''), base.text, 'wrapping must preserve text')
    const input = document.createElement('textarea')
    input.value = fixed.text
    input.wrap = 'soft'
    Object.assign(input.style, { position: 'fixed', visibility: 'hidden', font: '20px sans-serif',
      lineHeight: '27px', padding: '1px', border: '0', boxSizing: 'border-box',
      width: '130px', height: `${layout.height}px`, whiteSpace: 'pre-wrap',
      wordBreak: 'normal', overflowWrap: 'break-word', overflow: 'hidden' })
    document.body.appendChild(input)
    check(Math.abs(input.scrollHeight - layout.height) < 1, 'textarea/layout heights disagree')
    input.remove()
  })
  test('long words and emoji wrap without losing or splitting graphemes', () => {
    for (const text of ['Supercalifragilisticexpialidocious', '👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦', 'ééééééé']) {
      const layout = getTextLayout({ ...fixed, text, textWidth: 36 })
      equal(layout.lines.map(l => l.text).join(''), text, 'lost text while wrapping')
      const boundaries = new Set([0, text.length, ...[...new Intl.Segmenter(undefined,
        { granularity: 'grapheme' }).segment(text)].map(s => s.index)])
      check(layout.lines.every(l => boundaries.has(l.start) && boundaries.has(l.end)), 'split grapheme')
    }
  })
  test('alignment changes line positions and auto-sized growth preserves anchor', () => {
    const left = getTextLayout({ ...fixed, text: 'Hi', textAlign: 'start' }).lines[0].x
    const center = getTextLayout({ ...fixed, text: 'Hi', textAlign: 'center' }).lines[0].x
    const right = getTextLayout({ ...fixed, text: 'Hi', textAlign: 'end' }).lines[0].x
    check(left < center && center < right, 'alignment did not position lines')
    for (const [textAlign, factor] of [['center', 0.5], ['end', 1]]) {
      const old = reflowText({ ...base, text: 'Hi', textAlign })
      const next = reflowText({ ...old, text: 'A much longer label' }, old)
      check(Math.abs(old.x + old.width * factor - next.x - next.width * factor) < 1e-6, 'anchor moved')
    }
  })
  test('corners scale without reflow; side handles reflow without changing scale', () => {
    const doubled = resizeText(fixed, 'se', fixed.x + fixed.width * 2, fixed.y + fixed.height * 2)
    equal(doubled.scale, 2, 'corner must scale')
    equal(getTextLayout(doubled), getTextLayout(fixed), 'scale must not reflow')
    equal(measureTextElement(doubled), { width: doubled.width, height: doubled.height }, 'bounds mismatch')
    const wider = resizeText(doubled, 'right', doubled.x + doubled.width * 2, doubled.y)
    equal(wider.scale, 2, 'side resize changed scale')
    check(wider.height < doubled.height, 'wider text did not reflow')
    const left = resizeText(doubled, 'left', doubled.x - 100, doubled.y)
    equal(left.x + left.width, doubled.x + doubled.width, 'left resize moved right anchor')
  })
  test('caret mapping uses the displayed line at any scale', () => {
    const el = { ...fixed, scale: 2 }
    const line = getTextLayout(el).lines[1]
    const caret = line.carets[2]
    equal(textCaretAtPoint(el, { x: el.x + caret.x * 2, y: el.y + (line.y + 5) * 2 }),
      caret.offset, 'caret must land on the requested line/character')
  })
  test('side handles are rendered positions and hit-testable', () => {
    const handles = handlePositions(fixed)
    equal(handles.length, 6, 'text needs four corners plus two sides')
    for (const h of handles) {
      const hit = hitTestHandles([fixed], new Set([fixed.id]), h, 2)
      equal(hit.handle, h.id, 'handle not hit-testable')
    }
  })
  test('atlas, SVG and PNG share scaled bounds and lines', () => {
    const el = { ...fixed, scale: 2, width: fixed.width * 2, height: fixed.height * 2 }
    const layout = getTextLayout(el)
    const atlas = packTextAtlas([el])
    equal(atlas.entries.get(el.id).worldWidth, el.width, 'atlas width differs')
    equal(atlas.entries.get(el.id).worldHeight, el.height, 'atlas height differs')
    const xml = renderSelectionToSvg([el], { scale: 1, background: false })
    const svg = new DOMParser().parseFromString(xml, 'image/svg+xml')
    const spans = [...svg.querySelectorAll('tspan')]
    equal(spans.map(s => s.textContent), layout.lines.map(l => l.text), 'SVG line breaks differ')
    equal(svg.querySelector('text').getAttribute('font-size'), '40', 'SVG scale differs')
    check(spans.every((s, i) => Number(s.getAttribute('y')) === el.y + layout.lines[i].baseline * 2), 'SVG baselines differ')
    const png = renderSelectionToCanvas([el], { scale: 1, background: false })
    check(png.getContext('2d').getImageData(0, 0, png.width, png.height).data.some((v, i) => i % 4 === 3 && v > 0), 'empty PNG')
  })
  test('font invalidation refreshes cached layouts', () => {
    const old = getTextLayout(fixed)
    invalidateTextLayout()
    check(getTextLayout(fixed) !== old, 'font cache not invalidated')
  })

  const previousPinia = getActivePinia()
  const store = useEditorStore(createPinia())
  try {
    test('click vs drag creation, cancel and zoom-aware gesture threshold', () => {
      const ctx = { screenX: 300, screenY: 200, viewport: { width: 800, height: 600 }, shiftKey: false, button: 0 }
      store.setActiveTool('text')
      onPointerDown(ctx)
      equal(store.elements.length, 0, 'must not create until pointer-up')
      onPointerUp(ctx)
      check(store.elements[0].autoSize, 'click should auto-size')
      store.updateTextContent(store.editingTextId, 'Click label')
      store.commitTextEdit()
      store.setActiveTool('text')
      onPointerDown(ctx)
      store.textCreation.startedAt -= 200
      onPointerMove({ ...ctx, screenX: 500 }, { x: 300, y: 200 })
      onPointerUp({ ...ctx, screenX: 500 })
      const el = store.elements.at(-1)
      equal(el.autoSize, false, 'drag should fix width')
      equal(el.width, 200, 'drag width mismatch')
      store.commitTextEdit() // deletes empty text
      equal(store.elements.length, 1, 'empty text must be deleted')
      store.setActiveTool('text')
      store.camera.zoom = 2
      onPointerDown(ctx)
      store.textCreation.startedAt -= 200
      onPointerMove({ ...ctx, screenX: 310 }, { x: 300, y: 200 })
      check(!store.textCreation.fixed, 'tiny drag must remain auto-size at zoom')
      store.cancelDraft()
      equal(store.textCreation, null, 'cancel left a pending creation')
    })
    test('resize survives editing, undo/redo and persistence', () => {
      store.elements = [structuredClone(fixed)]
      store.setSelection([fixed.id])
      store.beginResize(fixed.id, 'se')
      store.resizeTo(fixed.x + fixed.width * 2, fixed.y + fixed.height * 2)
      store.endResize()
      store.beginTextEdit(fixed.id)
      store.updateTextContent(fixed.id, fixed.text + ' More text.')
      store.commitTextEdit()
      const edited = JSON.parse(JSON.stringify(store.elements[0]))
      equal(edited.scale, 2, 'editing reset scale')
      equal(edited.width, fixed.width * 2, 'editing reset fixed width')
      store.undo()
      equal(store.elements[0].text, fixed.text, 'undo did not restore content')
      equal(store.elements[0].scale, 2, 'undo content edit lost scale')
      store.redo()
      equal(store.elements[0].text, edited.text, 'redo lost content')
      const snapshot = store.snapshotScene()
      store.loadSceneSnapshot(snapshot)
      equal(store.elements[0], edited, 'roundtrip changed text geometry')
      store.setSelection([fixed.id])
      store.autoSizeSelectedText()
      check(store.elements[0].autoSize, 'auto-width reset failed')
      equal(getTextLayout(store.elements[0]).lines.length, 1, 'auto width must remove wrapping')
    })
    test('old scenes load without new text properties', () => {
      const legacy = { ...base, text: 'Legacy\ttext', width: 800, height: 300 }
      delete legacy.autoSize; delete legacy.textAlign; delete legacy.scale
      store.loadSceneSnapshot({ elements: [legacy], camera: store.camera, defaults: store.defaults })
      equal(store.elements[0].text, 'Legacy  text', 'legacy normalization failed')
      equal(store.elements[0].height, 29, 'legacy stretch must not survive as distorted glyphs')
    })
  } finally {
    store.$dispose()
    setActivePinia(previousPinia)
  }
  return { passed: passed.length, tests: passed }
}
