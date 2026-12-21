import { expect, it } from 'vitest'
import { edit } from './edit.js'
import { layoutOptions } from './layout.js'
import { describePanel, focus, review } from './review.js'

const compact = layoutOptions({ compact: true })
function sample() {
  const items = ['Alpha', 'unrelated', 'Bravo'].map(text => ({ runs: [{ text }] }))
  const table = { type: 'table', rows: [[{ blocks: [{ type: 'orderedList', items }] }]] }
  const doc = edit({ type: 'doc', content: [] }, [{ op: 'insert', at: { position: 'start' }, blocks: [table] }])
  const list = doc.content[0].content[0].content[0].content[0]
  const ids = list.content.map(x => x.content[0].attrs.id)
  const page = operations => ({ id: crypto.randomUUID(), base: { content: doc }, content: edit(doc, operations) })
  return { page, doc, ids }
}

it('keeps every required original and final excerpt in a mixed batch', () => {
  const { page, ids } = sample()
  const scratch = page([ids[0], ids[2]].map(id => ({ op: 'format', id, patch: { strike: true, underline: true } })))
  const tracker = page([{ op: 'replace', id: ids[2], quote: 'Bravo', text: 'New date' }])
  const batch = review([scratch, tracker], true, compact)
  expect(batch.map(describePanel).map(p => [p.panel, p.page_id, p.side, ...p.line_ids])).toEqual([
    [0, scratch.id, 'after', ids[0]], [1, scratch.id, 'after', ids[2]],
    [2, tracker.id, 'before', ids[2]], [3, tracker.id, 'after', ids[2]]
  ])
  expect(JSON.stringify(batch)).not.toContain('unrelated')
  expect(JSON.stringify(batch[2])).toContain('Bravo')
  expect(JSON.stringify(batch[3])).toContain('New date')
  expect(JSON.stringify(review([scratch], true, layoutOptions()))).toContain('unrelated')
  expect(review([scratch], true, layoutOptions({ compact: true, compare: true }))).toHaveLength(4)
})

it('keeps list numbering and rejects incompatible selectors', () => {
  const { doc, ids } = sample()
  const target = { id: ids[2], listItem: true }
  const [{ node }] = focus(doc, target)
  expect(node.attrs.start).toBe(3)
  expect(node.content).toHaveLength(1)
  expect(JSON.stringify(node)).toContain('Bravo')
  expect(() => focus(doc, { ...target, row: 0 })).toThrow()
  expect(() => layoutOptions({ compact: 'yes' })).toThrow()
})

it('falls back to the complete row on structural changes or explicit row context', () => {
  const { doc, page, ids } = sample()
  const p = page([{ op: 'format', id: ids[0], patch: { bold: true } }])
  expect(JSON.stringify(review([p], true, { ...compact, context: 1 }))).toContain('unrelated')
  p.content.content[0].content[0].content[0].content[0].content.pop()
  expect(review([p], true, compact)[0].doc).toEqual(doc)
})
