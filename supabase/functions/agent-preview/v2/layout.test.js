import { it, expect } from 'vitest'
import { edit } from './edit.js'
import { focus, review } from './review.js'
import { defaults, layoutOptions, layoutPanels } from './layout.js'

const insert = blocks => ({ op: 'insert', at: { position: 'start' }, blocks })
const para = text => ({ type: 'paragraph', runs: [{ text }] })
const heading = text => ({ type: 'heading', level: 2, runs: [{ text }] })
const make = blocks => edit({ type: 'doc', content: [] }, [insert(blocks)])
function day(date, count) {
  const items = Array.from({ length: count }, (_, i) => ({
    runs: [{ text: 'Sample task with a few words' }, ...(i < 8 ? [{ text: ' [1]', underline: true }] : [])]
  }))
  return [heading(date), { type: 'table', rows: [
    [{ blocks: [para('ASAP'), { type: 'bulletList', items }] }],
    [{ blocks: [para('FYI'), para('Reminder')] }]
  ] }]
}

it('shows a large new day and the shaded previous day together, preserving old review layouts', () => {
  const doc = make(day('December 15', 20))
  const content = edit(doc, [
    insert(day('December 20', 24)),
    { op: 'setCellStyle', id: doc.content[1].attrs.id, patch: { backgroundColor: '#cccccc' } },
    { op: 'format', id: doc.content[1].content[1].content[0].content[1].attrs.id, patch: { strike: true } }
  ])
  const pages = [{ title: 'Notes', base: { content: doc, title: 'Notes' }, content }]
  expect(review(pages, true)).toHaveLength(4)
  const result = review(pages, true, defaults)
  expect(result).toHaveLength(1)
  expect(result[0].doc).toEqual(content)
  expect(result[0].caption).toBe('')
  const compare = review(pages, true, layoutOptions({ compare: true }))
  expect(compare.map(x => x.side)).toEqual(['before', 'after'])
  const shorter = review(pages, true, layoutOptions({ targetHeight: 300, width: 480 }))
  expect(shorter.length).toBeGreaterThan(1)
  expect(shorter.every(p => p.width === 480)).toBe(true)
})

it('retains the original for removal and isolates distant edits by default', () => {
  const doc = make(['old','private','last'].map(para))
  const content = edit(doc, [{ op: 'remove', id: doc.content[0].attrs.id },
    { op: 'replace', id: doc.content[2].attrs.id, quote: 'last', text: 'next' }])
  const pages = [{ title: 'Notes', base: { title: 'Notes', content: doc }, content }]
  const result = review(pages, true, defaults)
  expect(result.map(x => x.side)).toEqual(['before', 'before', 'after'])
  expect(JSON.stringify(result)).not.toContain('private')
  expect(JSON.stringify(review(pages, true, layoutOptions({ context: 1 })))).toContain('private')
})

it('names a missing tracker section only when not shown', () => {
  const doc = make([heading('Running'), para('First'), para('Second')])
  const entries = focus(doc, { id: doc.content[2].attrs.id })
  expect(layoutPanels(entries, doc, true, defaults)[0].caption).toBe('Running')
  expect(layoutPanels(entries, doc, false, defaults)[0].caption).toBe('')
  expect(layoutPanels(entries, doc, true, layoutOptions({ context: 2 }))[0].caption).toBe('')
})

it('rejects unsafe dimensions and unsupported options', () => {
  for (const bad of [{ width: 0 }, { width: '500' }, { targetHeight: 99999 }, { context: -1 }, { compare: 1 }, { css: '' }]) {
    expect(() => layoutOptions(bad)).toThrow('invalid_preview')
  }
})
