import { randomUUID } from 'node:crypto'
import { expect, line, lines, test } from './helpers.js'

test('a link lands on its line and the page stays there', async ({ app, notebook }) => {
  const [firstId, secondId] = [randomUUID(), randomUUID()]
  const seen = await notebook.addPage('Seen', [...lines(60), line('First target', { id: firstId }), ...lines(20)])
  const unseen = await notebook.addPage('Unseen', [...lines(60), line('Second target', { id: secondId }), ...lines(20)])
  const start = await notebook.addPage('Start', [
    line('Link one', { link: `${seen.hash}&block=${firstId}` }),
    line('Link two', { link: `${unseen.hash}&block=${secondId}` }),
  ])

  const followLink = async (link, target, targetLine) => {
    await app.press(app.editor.getByText(link))
    await app.expectOpen(target)
    await expect(app.editor.getByText(targetLine)).toBeInViewport()
    // The page used to land correctly and then jump away a moment later.
    await app.page.waitForTimeout(1200)
    await expect(app.editor.getByText(targetLine)).toBeInViewport()
  }

  // To a page that remembers another spot.
  await app.open(seen)
  await app.scrollTo(200)
  await app.switchTo(start)
  await followLink('Link one', seen, 'First target')

  // To a page that is slow to arrive.
  await app.switchTo(start)
  await app.page.route('**/rest/v1/pages*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900))
    await route.continue()
  })
  await followLink('Link two', unseen, 'Second target')
})

test('a link to a deleted line or page says so', async ({ app, notebook, otherDevice }) => {
  const kept = await notebook.addPage('Kept', [line('Still here')])
  const deleted = await notebook.addPage('Deleted', [line('Gone')])
  const start = await notebook.addPage('Start', [
    line('To the line', { link: `${kept.hash}&block=${randomUUID()}` }),
    line('To the page', { link: deleted.hash }),
  ])
  await otherDevice.deletePage(deleted)

  await app.open(start)
  await app.press(app.editor.getByText('To the page'))
  await expect(app.notice).toContainText('That page no longer exists.')

  await app.switchTo(start)
  await app.press(app.editor.getByText('To the line'))
  await app.expectOpen(kept)
  await expect(app.notice).toContainText('That line no longer exists.')

  // The page still works after that.
  await app.putCursorAfter('Still here')
  await app.page.keyboard.type(' and working')
  await expect(app.editor).toContainText('Still here and working')
})
