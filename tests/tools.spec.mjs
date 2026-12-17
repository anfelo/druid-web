import { test, expect } from '@playwright/test'

test('drawing selects the new shape, while pen stays active until Escape', async ({ page }) => {
  await page.goto('/')
  const selection = page.getByRole('button', { name: 'Selection (1)' })
  await expect(selection).toHaveAttribute('aria-pressed', 'true')

  const tools = { r: 'rect', d: 'diamond', o: 'ellipse', a: 'arrow', l: 'line', p: 'pen' }
  for (const [key, type] of Object.entries(tools)) {
    await page.keyboard.press(key)
    await expect(selection).toHaveAttribute('aria-pressed', 'false')
    await page.mouse.move(470, 250)
    await page.mouse.down()
    await page.mouse.move(670, 350, { steps: 4 })
    await page.mouse.up()
    const selected = await page.evaluate(async () => {
      const { useEditorStore } = await import('/src/editor/store.ts')
      return useEditorStore().selectedElements.map(el => el.type)
    })
    expect(selected).toEqual(type === 'pen' ? [] : [type])
    if (type === 'pen') {
      await expect(page.getByRole('button', { name: 'Pen (8)' })).toHaveAttribute('aria-pressed', 'true')
      await page.keyboard.press('Escape')
    }
    await expect(selection).toHaveAttribute('aria-pressed', 'true')
  }
})
