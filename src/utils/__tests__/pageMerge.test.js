import { expect, it } from 'vitest'
import { mergePage } from '../pageMerge'
import { classifyDraft } from '../draftHelpers'

const paragraph = (id, text) => ({
  type: 'paragraph', attrs: { id }, content: [{ type: 'text', text }],
})
const page = (...content) => ({ title: 'Demo', content: { type: 'doc', content } })
const a = paragraph('a', 'First')
const b = paragraph('b', 'Second')
const x = paragraph('a', 'Updated first')
const y = paragraph('b', 'Updated second')
const base = page(a, b)

it('recovers independent offline edits and preserves rich text', () => {
  const marked = { ...x, content: [{ ...x.content[0], marks: [{ type: 'strike' }] }] }
  const server = { ...page(a, y), updated_at: '2030-01-02T12:00:00Z' }
  const local = { ...page(marked, b), ts: 1, base, baseUpdatedAt: '2030-01-01T12:00:00Z' }
  expect(classifyDraft('p', server, local)).toEqual({ kind: 'merge', merged: page(marked, y) })
  expect(classifyDraft('p', server, { ...local, base: undefined }).kind).toBe('conflict')
  expect(classifyDraft('p', server, { ...local, ...base }).kind).toBe('saved')
})

it('combines a rename with a body edit and protects competing renames', () => {
  const renamed = { ...base, title: 'Renamed' }
  expect(mergePage(base, renamed, page(a, y))).toEqual({ ...page(a, y), title: 'Renamed' })
  expect(mergePage(base, renamed, { ...base, title: 'Other' })).toBeNull()
})

it('matches stable IDs after insertion and removal', () => {
  const extra = paragraph('c', 'New')
  expect(mergePage(base, page(x, b), page(extra, a, b))).toEqual(page(extra, x, b))
  expect(mergePage(base, page(x, b), page(a))).toEqual(page(x))
  expect(mergePage(base, page(x, b), page(b))).toBeNull()
})

it('declines overlapping edits, missing IDs and ambiguous ordering', () => {
  expect(mergePage(base, page(x, b), page(paragraph('a', 'Other'), b))).toBeNull()
  expect(mergePage(base, page(x, b), page(a, paragraph(null, 'Other')))).toBeNull()
  expect(mergePage(base, page(b), page(a))).toBeNull()
  expect(mergePage(base, page(x, b), page(a, a))).toBeNull()
})

it('merges edits in different list items or table cells', () => {
  const list = (...nodes) => page({ type: 'bulletList', attrs: { id: 'list' },
    content: nodes.map(node => ({ type: 'listItem', content: [node] })) })
  const table = (...nodes) => page({ type: 'table', attrs: { id: 'grid' },
    content: [{ type: 'tableRow', content: nodes.map(node => ({ type: 'tableCell', content: [node] })) }] })
  for (const doc of [list, table]) {
    expect(mergePage(doc(a, b), doc(x, b), doc(a, y))).toEqual(doc(x, y))
  }
})

it('does not duplicate a paragraph moved into two different lists', () => {
  const list = (id, ...nodes) => ({ type: 'bulletList', attrs: { id },
    content: nodes.map(node => ({ type: 'listItem', content: [node] })) })
  const extra = paragraph('c', 'Third')
  const original = page(a, list('one', b), list('two', extra))
  const local = page(list('one', b, a), list('two', extra))
  const remote = page(list('one', b), list('two', extra, a))
  expect(mergePage(original, local, remote)).toBeNull()
})
