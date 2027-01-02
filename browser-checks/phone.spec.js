import { bulletList, expect, line, test } from './helpers.js'

test('the first tap on a toolbar button works @phone', async ({ app, notebook }) => {
  // Pages that end in a list used to swallow the first tap.
  const list = await notebook.addPage('List', [line('Shopping'), bulletList('Milk')])
  await app.open(list)
  await app.press(app.page.getByRole('button', { name: 'Bold' }))
  await expect(app.editor.locator('strong')).toHaveText('Shopping')
})

test('the sidebar opens the page you tap, in any section @phone', async ({ app, notebook }) => {
  const home = await notebook.addSection('Home')
  const work = await notebook.addSection('Work')
  const garden = await home.addPage('Garden', [line('Water the plants')])
  const report = await work.addPage('Report', [line('Write the summary')])
  const section = (name) => app.page.getByRole('treeitem', { name, exact: true })
  await app.open(garden)

  await app.openSidebar()
  await app.press(section('Work'))
  await app.press(section('Report'))
  await app.expectOpen(report)
  await expect(app.editor).toHaveText('Write the summary')
  // The sidebar gets out of the way.
  await expect(section('Report')).not.toBeInViewport()

  await app.switchTo(garden)
  await expect(app.editor).toHaveText('Water the plants')
  await app.switchTo(report)
  await expect(app.editor).toHaveText('Write the summary')
})
