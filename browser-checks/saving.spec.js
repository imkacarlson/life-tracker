import { bulletList, expect, line, test } from './helpers.js'

// The app saves two seconds after the last change.
const LONGER_THAN_SAVE_DELAY = 2600

test('opening a page never saves it', async ({ app, notebook, otherDevice }) => {
  const plain = await notebook.addPage('Plain', [line('Some words')])
  const list = await notebook.addPage('List', [bulletList('Ends in a list')])
  const saves = []
  app.page.on('request', (request) => {
    if (request.method() === 'PATCH') saves.push(request.url())
  })

  await app.open(plain)
  await app.switchTo(list)
  await app.press(app.editor.getByText('Ends in a list'))
  await app.switchTo(plain)
  await app.switchTo(list)
  await app.page.waitForTimeout(LONGER_THAN_SAVE_DELAY)
  expect(saves).toEqual([])

  // Typing does save it, once.
  await app.putCursorAfter('Ends in a list')
  await app.page.keyboard.type(' now')
  await expect.poll(() => otherDevice.wordsOn(list)).toContain('Ends in a list now')
  expect(saves).toHaveLength(1)
})

test('typing is saved when you switch pages or close the app right away', async ({ app, notebook, otherDevice }) => {
  const first = await notebook.addPage('First', [line('First words')])
  const second = await notebook.addPage('Second', [line('Second words')])

  await app.open(first)
  await app.putCursorAfter('First words')
  await app.page.keyboard.type(' then switched')
  await app.switchTo(second)
  await expect.poll(() => otherDevice.wordsOn(first)).toBe('First words then switched')

  await app.putCursorAfter('Second words')
  await app.page.keyboard.type(' then closed')
  await app.page.close({ runBeforeUnload: true })
  await expect.poll(() => otherDevice.wordsOn(second)).toBe('Second words then closed')
  expect(await otherDevice.wordsOn(first)).toBe('First words then switched')
})

test('work done offline is kept, then saved', async ({ app, notebook, otherDevice, context }) => {
  const note = await notebook.addPage('Note', [line('Start')])
  await app.open(note)
  await app.putCursorAfter('Start')

  await context.setOffline(true)
  await app.page.keyboard.type(' offline')
  await expect(app.saveStatus).toContainText('Not saved yet')
  expect(await otherDevice.wordsOn(note)).toBe('Start')

  await context.setOffline(false)
  await expect.poll(() => otherDevice.wordsOn(note)).toBe('Start offline')
  await expect(app.saveStatus).toContainText('Saved')

  // The same, but the app is closed before the connection is back.
  await app.page.route('**/rest/v1/pages*', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.continue(),
  )
  await app.keepTyping(' twice')
  await expect(app.saveStatus).toContainText('Not saved yet')
  await app.page.reload()
  await app.page.unroute('**/rest/v1/pages*')
  await expect(app.editor).toContainText('Start offline twice')
  await expect.poll(() => otherDevice.wordsOn(note)).toBe('Start offline twice')
})

test('two different versions of a page ask you, and never overwrite', async ({ app, notebook, otherDevice }) => {
  const note = await notebook.addPage('Note', [line('Shared words')])
  await app.open(note)
  await app.putCursorAfter('Shared words')
  await app.page.keyboard.type(' from here')
  await otherDevice.changeWordsQuietly(note, 'Shared words', 'Words from elsewhere')

  const question = app.page.getByRole('dialog', { name: 'Two versions of this page' })
  await expect(question).toBeVisible()
  expect(await otherDevice.wordsOn(note)).toBe('Words from elsewhere')
  await expect(app.editor).toContainText('Shared words from here')

  await app.press(question.getByRole('button', { name: /Keep this device/ }))
  await expect(question).toBeHidden()
  await expect.poll(() => otherDevice.wordsOn(note)).toBe('Shared words from here')
})

test('AI Daily is saved even if you changed page while it was written', async ({ app, notebook, otherDevice, isMobile }) => {
  const today = await notebook.addPage('Today', [line('My day')])
  const tracker = await notebook.addPage('Tracker', [line('My tasks')], { is_tracker_page: true })

  let finishWriting
  const written = new Promise((resolve) => (finishWriting = resolve))
  await app.page.route('**/functions/v1/generate-daily', async (route) => {
    await written
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { asap: [{ task: 'Call the plumber', block_ids: [], priority: 'high' }], fyi: [] },
    })
  })

  await app.open(today)
  const pressButton = (name) => app.press(app.page.getByRole('button', { name, exact: true }))
  if (isMobile) {
    await pressButton('Show more tools')
    await pressButton('AI Daily')
    await pressButton('Write AI Daily')
  } else {
    await pressButton('AI Daily for today')
  }

  await app.switchTo(tracker)
  finishWriting()
  await app.press(app.page.getByRole('dialog', { name: 'AI Daily is ready' }).getByRole('button', { name: 'OK' }))
  await expect(app.editor).toHaveText('My tasks')

  await app.switchTo(today)
  await expect(app.editor).toContainText('Call the plumber')
  await expect.poll(() => otherDevice.wordsOn(today)).toContain('Call the plumber')
})
