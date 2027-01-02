import { describe, expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { replaceChangedPart } from '../replaceChangedPart'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*', attrs: { id: { default: null } } },
    bulletList: { group: 'block', content: 'listItem+' },
    listItem: { content: 'paragraph block*' },
    text: {},
  },
})
const { doc, paragraph, bulletList, listItem } = schema.nodes
const p = (text) => paragraph.create(null, text ? schema.text(text) : null)
const list = (...items) => bulletList.create(null, items)
const item = (text, ...nested) => listItem.create(null, [p(text), ...nested])

/** The page's state with the cursor right after `text`. */
const stateAfter = (page, text) => {
  let cursor = null
  page.descendants((node, pos) => {
    if (cursor === null && node.isText && node.text.includes(text)) {
      cursor = pos + node.text.indexOf(text) + text.length
    }
  })
  const state = EditorState.create({ doc: page, schema })
  return state.apply(state.tr.setSelection(TextSelection.create(page, cursor)))
}
const textBeforeCursor = ({ selection: { $from } }) => $from.parent.textContent.slice(0, $from.parentOffset)

describe('replaceChangedPart', () => {
  it('does nothing when the page is the same', () => {
    const page = doc.create(null, [p('One'), list(item('Two'))])
    expect(replaceChangedPart(stateAfter(page, 'Two'), doc.create(null, [p('One'), list(item('Two'))]))).toBe(null)
  })

  it('keeps the cursor in place when another line changes', () => {
    const state = stateAfter(doc.create(null, [list(item('Milk'), item('Bread'), item('Eggs'))]), 'Bread')
    const next = doc.create(null, [list(item('Oat milk and more'), item('Bread'), item('Eggs'))])
    const result = state.apply(replaceChangedPart(state, next))
    expect(result.doc.eq(next)).toBe(true)
    expect(textBeforeCursor(result)).toBe('Bread')
  })

  // Every pair of these pages, both ways, including repeated and nested lines.
  const pages = [
    [p()],
    [p('a')],
    [p('a'), p('a')],
    [p('a'), p('a'), p('a')],
    [p('aa'), p()],
    [list(item('a'))],
    [list(item('a'), item('a')), p()],
    [list(item('a', list(item('a')))), p()],
    [list(item('a', list(item('a'), item('b')))), p('a')],
    [list(item('a', list(item('a', list(item('a')))))), list(item('a')), p('b')],
    [p('a'), list(item('a')), p('a')],
  ].map((blocks) => doc.create(null, blocks))

  it('always ends up with exactly the new page', () => {
    for (const from of pages) {
      for (const to of pages) {
        const state = EditorState.create({ doc: from, schema })
        const tr = replaceChangedPart(state, to)
        expect((tr ? state.apply(tr) : state).doc.toJSON()).toEqual(to.toJSON())
      }
    }
  })
})
