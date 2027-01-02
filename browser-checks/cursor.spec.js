import { bulletList, expect, line, lines, test } from './helpers.js'

test('the cursor stays put when you leave the app and come back', async ({ app, notebook }) => {
  const long = await notebook.addPage('Long', lines(80))
  await app.open(long)
  await app.scrollTo(600)
  await app.putCursorAfter('Line 30')
  await app.page.keyboard.type(' before')
  const spot = await app.scrolledTo()

  await app.leaveAndComeBack()

  await app.keepTyping(' after')
  await expect(app.editor).toContainText('Line 30 before after')
  await app.expectScrolledTo(spot)
})

test('the cursor stays put when another device edits the page', async ({ app, notebook, otherDevice }) => {
  const list = await notebook.addPage('List', [bulletList('Milk', 'Bread', 'Eggs')])
  await app.open(list)
  await app.putCursorAfter('Bread')

  await otherDevice.changeWords(list, 'Milk', 'Oat milk from the shop')
  await expect(app.editor).toContainText('Oat milk from the shop')

  await app.keepTyping(' rolls')
  await expect(app.editor).toContainText('Bread rolls')
  await expect
    .poll(() => otherDevice.wordsOn(list))
    .toMatch(/Oat milk from the shop\s+Bread rolls\s+Eggs/)
})

test('a page opens where you left it, with the cursor on the same line', async ({ app, notebook, isMobile }) => {
  const long = await notebook.addPage('Long', lines(80))
  const other = await notebook.addPage('Other', [line('Other words')])
  await app.open(long)
  await app.scrollTo(600)
  await app.putCursorAfter('Line 30')

  // Once further down, and once at the very top, away from the cursor.
  for (const spot of [500, 0]) {
    await app.scrollTo(spot)
    await app.page.waitForTimeout(300)
    await app.switchTo(other)
    await app.switchTo(long)
    await app.expectScrolledTo(spot)
    await app.page.waitForTimeout(500)
    await app.expectScrolledTo(spot)
  }

  // On a phone you tap to start typing, which puts the cursor where you tap.
  if (isMobile) return
  await app.page.keyboard.type(' found')
  await expect(app.editor).toContainText('Line 30 found')

  // A click wins over the old spot, even right after the page opens.
  await app.switchTo(other)
  await app.switchTo(long)
  await app.putCursorAfter('Line 3')
  await app.page.waitForTimeout(600)
  await app.page.keyboard.type(' clicked')
  await expect(app.editor).toContainText('Line 3 clicked')
})
