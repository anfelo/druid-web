import { test, expect } from '@playwright/test'

async function selectedText(page) {
  return page.evaluate(async () => {
    const { useEditorStore } = await import('/src/editor/store.ts')
    return JSON.parse(JSON.stringify(useEditorStore().selectedElements[0]))
  })
}
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  // Text tool intentionally distinguishes a deliberate drag from a tiny click wobble.
  await page.waitForTimeout(180)
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
}
async function screenBounds(page, el) {
  return page.evaluate(async (el) => {
    const { useEditorStore } = await import('/src/editor/store.ts')
    const { worldToScreen } = await import('/src/core/camera/camera.ts')
    const store = useEditorStore()
    const root = document.querySelector('.canvas-host').getBoundingClientRect()
    const p = worldToScreen(el, store.camera, { width: root.width, height: root.height })
    return { x: p.x + root.x, y: p.y + root.y, width: el.width * store.camera.zoom, height: el.height * store.camera.zoom }
  }, el)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Text (7)', exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})

test('browser text layout, geometry, history, persistence and export regressions', async ({ page }) => {
  const result = await page.evaluate(async () => (await import('/tests/text.browser.mjs')).runTextBrowserTests())
  expect(result.passed).toBe(12)
})

test('click, caret placement, IME, Tab, auto width and alignment', async ({ page }) => {
  await page.getByRole('button', { name: 'Text (7)', exact: true }).click()
  await page.mouse.move(470, 210)
  await page.mouse.down()
  await expect(page.getByRole('textbox', { name: 'Edit text' })).toHaveCount(0)
  await page.mouse.up()
  const input = page.getByRole('textbox', { name: 'Edit text' })
  await expect(input).toBeFocused()
  await input.fill('A label to edit')
  await input.press('Escape')
  const el = await selectedText(page)
  const rect = await screenBounds(page, el)
  // Double-click near the start, not select-all.
  await page.mouse.dblclick(rect.x + 10, rect.y + rect.height / 2)
  await expect(input).toBeFocused()
  const caret = await input.evaluate(el => [el.selectionStart, el.selectionEnd])
  expect(caret[0]).toBe(caret[1])
  expect(caret[0]).toBeLessThan(4)
  await input.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', ctrlKey: true, isComposing: true, bubbles: true,
  })))
  await expect(input).toBeVisible()
  await input.press('Tab')
  await expect(input).toHaveValue('  A label to edit')
  await input.press('Shift+Tab')
  await expect(input).toHaveValue('A label to edit')
  await input.press('Control+Enter')
  await expect(input).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(input).toBeFocused()
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([0, 15])
  await input.press('Escape')
  await page.getByRole('radio', { name: 'Right', exact: true }).click()
  expect((await selectedText(page)).textAlign).toBe('end')
})

test('drag width, side reflow, corner scale, edit parity and undo', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'Text (7)', exact: true }).click()
  await drag(page, { x: 470, y: 300 }, { x: 670, y: 300 })
  const input = page.getByRole('textbox', { name: 'Edit text' })
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS('box-sizing', 'border-box')
  await expect(input).toHaveCSS('white-space', 'pre-wrap')
  await expect(input).toHaveCSS('overflow-wrap', 'break-word')
  const content = 'This text wraps inside a fixed-width box. Drag its sides to reflow the words.'
  await input.fill(content)
  const original = await selectedText(page)
  expect(original.autoSize).toBe(false)
  expect(original.width).toBe(200)
  await input.press('Escape')
  const bounds = await screenBounds(page, original)
  await drag(page, { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 },
    { x: bounds.x + bounds.width + 100, y: bounds.y + bounds.height / 2 })
  const wider = await selectedText(page)
  expect(wider.width).toBeCloseTo(300)
  expect(wider.height).toBeLessThan(original.height)
  expect(wider.scale).toBe(1)
  const wideBounds = await screenBounds(page, wider)
  await drag(page, { x: wideBounds.x + wideBounds.width, y: wideBounds.y + wideBounds.height },
    { x: wideBounds.x + wideBounds.width * 1.4, y: wideBounds.y + wideBounds.height * 1.4 })
  const scaled = await selectedText(page)
  expect(scaled.scale).toBeCloseTo(1.4, 1)
  expect(scaled.width / scaled.height).toBeCloseTo(wider.width / wider.height)
  await page.keyboard.press('Enter')
  const editingBounds = await input.boundingBox()
  expect(editingBounds.width).toBeCloseTo(scaled.width, 2)
  expect(editingBounds.height).toBeCloseTo(scaled.height, 2)
  await input.fill(content + ' Extra words.')
  await input.press('Escape')
  const edited = await selectedText(page)
  expect(edited.scale).toBe(scaled.scale)
  expect(edited.width).toBe(scaled.width)
  await page.keyboard.press('Control+z')
  expect((await selectedText(page)).text).toBe(content)
  expect((await selectedText(page)).scale).toBe(scaled.scale)
  await page.getByRole('radio', { name: 'Center', exact: true }).click()
  await page.screenshot({ path: testInfo.outputPath('wrapped-scaled-text.png') })
  await page.getByRole('button', { name: 'Auto width', exact: true }).click()
  const auto = await selectedText(page)
  expect(auto.autoSize).toBe(true)
  expect(auto.height).toBeLessThan(scaled.height)
})

test('handwritten font is loaded locally, editable, switchable and undoable', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'Text (7)', exact: true }).click()
  await page.mouse.click(470, 250)
  const input = page.getByRole('textbox', { name: 'Edit text' })
  await input.fill('Ideas start with a little scribble.')
  await expect(input).toHaveCSS('font-family', 'Excalifont, "Shantell Sans", cursive')
  const loaded = await page.evaluate(() => [...document.fonts].some(face =>
    face.family.replace(/["']/g, '') === 'Excalifont' && face.status === 'loaded'))
  expect(loaded).toBe(true)
  expect((await selectedText(page)).fontFamily).toBe('Excalifont, "Shantell Sans", cursive')
  await page.screenshot({ path: testInfo.outputPath('handwritten-font.png') })
  await input.press('Escape')
  await page.getByRole('combobox', { name: 'Text font' }).click()
  await page.getByRole('option', { name: 'Sans serif', exact: true }).click()
  expect((await selectedText(page)).fontFamily).toContain('IBM Plex Sans')
  // Font changes are discrete, undoable style edits.
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect((await selectedText(page)).fontFamily).toBe('Excalifont, "Shantell Sans", cursive')
})

test('Escape and pointer cancellation discard pending creation', async ({ page }) => {
  await page.getByRole('button', { name: 'Text (7)', exact: true }).click()
  await page.mouse.move(470, 300)
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.getByRole('textbox', { name: 'Edit text' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Text (7)', exact: true }).click()
  await page.mouse.move(470, 300)
  await page.mouse.down()
  await page.locator('.canvas-host').dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  await expect(page.getByRole('textbox', { name: 'Edit text' })).toHaveCount(0)
})
