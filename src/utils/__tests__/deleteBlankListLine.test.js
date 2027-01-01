import { describe, it, expect } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { buildDeleteBlankListLineTransaction } from '../deleteBlankListLine'

// Minimal schema mirroring the app's list nodes, plus a table-cell stand-in.
const schema = new Schema({
  nodes: {
    doc: { content: '(block | cell)+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
    bulletList: { group: 'block', content: 'listItem+' },
    taskList: { group: 'block', content: 'taskItem+' },
    listItem: { content: 'paragraph block*', defining: true },
    taskItem: { content: 'paragraph block*', defining: true },
    cell: { content: 'block+', isolating: true },
  },
})

const build = (type) => (...children) => schema.nodes[type].create(null, children)
const [doc, ul, li, tl, ti, cell] = ['doc', 'bulletList', 'listItem', 'taskList', 'taskItem', 'cell'].map(build)
const p = (text) => schema.nodes.paragraph.create(null, text ? schema.text(text) : undefined)

// Put the caret in the first blank paragraph and press Delete.
const pressDelete = (docNode) => {
  let caret = null
  docNode.descendants((node, pos) => {
    if (caret === null && node.type.name === 'paragraph' && node.content.size === 0) caret = pos + 1
  })
  const state = EditorState.create({ doc: docNode, selection: TextSelection.create(docNode, caret) })
  const tr = buildDeleteBlankListLineTransaction(state)
  if (!tr) return null
  tr.doc.check()
  return { doc: tr.doc, caretIn: tr.selection.$from.parent.textContent, offset: tr.selection.$from.parentOffset }
}

describe('buildDeleteBlankListLineTransaction', () => {
  it('removes a blank line at the end of a bullet and keeps the next bullet (the reported bug)', () => {
    const coded = li(p('Coded idea'), ul(li(p('sub'))))
    const result = pressDelete(doc(cell(ul(li(p('Keep in mind'), p()), coded))))
    expect(result.doc.eq(doc(cell(ul(li(p('Keep in mind')), coded))))).toBe(true)
    expect(result).toMatchObject({ caretIn: 'Coded idea', offset: 0 })
  })

  it('removes an empty bullet between two bullets', () => {
    const result = pressDelete(doc(ul(li(p('a')), li(p()), li(p('b')))))
    expect(result.doc.eq(doc(ul(li(p('a')), li(p('b')))))).toBe(true)
    expect(result.caretIn).toBe('b')
  })

  it('removes an empty nested bullet along with its now-empty list', () => {
    const result = pressDelete(doc(ul(li(p('a'), ul(li(p()))), li(p('b')))))
    expect(result.doc.eq(doc(ul(li(p('a')), li(p('b')))))).toBe(true)
    expect(result.caretIn).toBe('b')
  })

  it('removes a blank line before nested bullets', () => {
    const result = pressDelete(doc(ul(li(p('a'), p(), ul(li(p('child')))))))
    expect(result.doc.eq(doc(ul(li(p('a'), ul(li(p('child')))))))).toBe(true)
  })

  it('works in task lists', () => {
    const result = pressDelete(doc(tl(ti(p('a'), p()), ti(p('b')))))
    expect(result.doc.eq(doc(tl(ti(p('a')), ti(p('b')))))).toBe(true)
  })

  it('leaves the default behavior alone outside lists, and when nothing follows in the cell', () => {
    expect(pressDelete(doc(p(), p('a')))).toBeNull()
    expect(pressDelete(doc(cell(ul(li(p('a'), p()))), cell(p('other cell'))))).toBeNull()
  })

  it('leaves an empty bullet that has nested bullets alone', () => {
    expect(pressDelete(doc(ul(li(p(), ul(li(p('child')))))))).toBeNull()
  })
})
