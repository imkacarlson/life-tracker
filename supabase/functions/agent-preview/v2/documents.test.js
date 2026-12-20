import { describe, it, expect, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import { renderExtensions } from '../../../../api/_lib/renderExtensions.js'
import { inspect, locate } from './model.js'
import { edit } from './edit.js'
import { handleDocuments } from './handler.js'
import { review, screenshot } from './review.js'
import { prepareAssets, uploadAssets } from './assets.js'

const schema = getSchema(renderExtensions)
const page = crypto.randomUUID()
const empty = { type: 'doc', content: [] }
const p = text => ({ type: 'paragraph', runs: [{ text }] })
const create = { op: 'insert', at: { position: 'start' }, blocks: [
  { type: 'heading', level: 2, runs: [{ text: 'December 21' }] },
  { type: 'table', local_id: 'plan', rows: [
    [{ blocks: [{ type: 'paragraph', runs: [{ text: 'ASAP', bold: true }] },
      { type: 'bulletList', local_id: 'tasks', items: [
        { local_id: 'a', runs: [{ text: 'Review ' }, { text: 'notes', italic: true }] },
        { local_id: 'b', runs: [{ text: 'Schedule' }] }] }] }],
    [{ blocks: [p('FYI')] }]
  ] }
] }
function make() {
  const names = {}
  const doc = edit(empty, [create], new Map(), names)
  schema.nodeFromJSON(doc).check()
  return { names, doc }
}
const shade = { op: 'setCellStyle', target: { local_id: 'plan', row: 0, column: 0 }, patch: { backgroundColor: '#ccfbf1' } }
describe('document edits', () => {
  it('keeps a new scratchpad together without including the older day', () => {
    const { doc } = make()
    const next = edit(doc, [create])
    const pages = [{ id: page, title: 'Notes', base: { content: doc, title: 'Notes' }, content: next }]
    const result = review(pages)
    expect(result).toHaveLength(1)
    expect(result[0].doc.content).toEqual(next.content.slice(0, 2))
    expect(review(pages, false)).toHaveLength(2)
  })
  it('groups consecutive paragraphs, keeping gaps, pages and sections separate', () => {
    const doc = edit(empty, [{ op: 'insert', at: { position: 'end' }, blocks:
      [p('one'), p('two'), p('three'), p('private'), p('five'), ...create.blocks] }])
    const base = { title: 'Notes', content: { type: 'doc', content: [doc.content[3]] } }
    const panels = review([{ id: page, title: 'Notes', base, content: doc },
      { id: 'other', title: 'Other', content: make().doc }])
    expect(panels.map(x => x.doc.content.length)).toEqual([3, 1, 2, 2])
    expect(JSON.stringify(panels)).not.toContain('private')
  })
  it('keeps a heading with the first part of a long table and preserves every row', () => {
    const { doc } = make()
    const table = doc.content[1]
    table.content = Array.from({ length: 40 }, () => table.content[0])
    const panels = review([{ id: page, title: 'Notes', content: doc }])
    expect(panels.length).toBeGreaterThan(1)
    expect(panels[0].doc.content.map(n => n.type)).toEqual(['heading', 'table'])
    expect(panels.flatMap(x => x.doc.content.at(-1).content)).toEqual(table.content)
  })
  it('keeps review coverage stable when JSONB reorders keys', () => {
    const { doc } = make()
    const content = JSON.parse(JSON.stringify(doc, (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse()) : value))
    const change = { title: 'Demo', base: { title: 'Demo', content: doc }, content }
    expect(() => review([change])).toThrow('no_change')
    content.content[0].content[0].text = 'New heading'
    expect(review([change]).map(panel => panel.side)).toEqual(['before', 'after'])
  })
  it('splits and joins styled paragraphs without changing linked text', () => {
    const doc = edit(empty, [{ op: 'insert', at: { position: 'end' }, blocks: [
      { type: 'paragraph', runs: [{ text: 'A line', bold: true }] }, p('Second')] }])
    const id = doc.content[0].attrs.id
    const split = edit(doc, [{ op: 'split', id, start: 2 }])
    const joined = edit(split, [{ op: 'join', id, next: split.content[1].attrs.id },
      { op: 'copyStyle', id: doc.content[1].attrs.id, from: id }])
    expect(inspect(joined.content[1]).content[0].bold).toBe(true)
    expect(schema.nodeFromJSON(joined).textContent).toBe('A lineSecond')
    expect(() => edit(doc, [{ op: 'join', id, next: crypto.randomUUID() }])).toThrow()
  })
  it('moves a bullet between cells without changing its ID', () => {
    const { doc, names } = make()
    const result = edit(doc, [{ op: 'move', id: names.a, at: { id: names.plan, row: 1, column: 0, position: 'inside' } }])
    expect(locate(result, names.a).path).toContain(result.content[1].content[1])
    const panels = review([{ id: page, title: 'X', base: { title: 'X', content: doc }, content: result }])
    expect(panels.map(x => x.side)).toEqual(['before', 'after'])
    expect(panels.map(x => x.doc)).toEqual([doc, result])
    schema.nodeFromJSON(result).check()
  })
  it('disallows unauthorized media and unsafe web links', async() => {
    const image = { op: 'image', at: { position: 'end' }, png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' }
    const target = { id: page, content: empty }
    expect(() => prepareAssets([image], target, {})).toThrow('media_disabled')
    expect(() => prepareAssets([{ op: 'webLink', url: 'javascript:test' }], target, { add_web_links: true })).toThrow()
    const uploads = prepareAssets([image], target, { add_media: true, owner: page })
    target.content = edit(empty, [image], new Map(), {}, new Map(), uploads)
    const [panel] = review([target])
    expect(screenshot(panel).doc.content[0].attrs.src).toContain('data:image/png')
    expect(JSON.stringify(inspect(target.content))).not.toContain('storagePath')
    const draft = { owner: page, payload: { media: true, pages: [target] } }
    const upload = vi.fn()
    await expect(uploadAssets(draft, upload)).rejects.toThrow()
    expect(upload).not.toHaveBeenCalled()
    await uploadAssets({ ...draft, ready: true }, upload)
    expect(upload).toHaveBeenCalledOnce()
  })
  it('produces schema-valid rich documents and row-specific style panels', () => {
    const { doc, names } = make()
    const next = edit(doc, [shade], new Map(), names)
    schema.nodeFromJSON(next).check()
    expect(next.content[1].content[1]).toEqual(doc.content[1].content[1])
    expect(next.content[1].content[0].content[0].attrs.backgroundColor).toBe('#ccfbf1')
    const panels = review([{ id: page, title: 'Notes', base: { content: doc, title: 'Notes' }, content: next }])
    expect(panels.map(x => x.side)).toEqual(['before', 'after'])
    expect(JSON.stringify(panels)).not.toContain('FYI')
  })
  it('formats across runs without losing italics and nests tasks', () => {
    const { doc, names } = make()
    const next = edit(doc, [
      { op: 'format', id: names.a, quote: 'ew no', patch: { underline: true, color: '#cc0000' } },
      { op: 'move', id: names.a, at: { id: names.b, position: 'inside' } },
      { op: 'convertList', id: names.tasks, type: 'taskList' },
      { op: 'check', id: names.b, checked: true }
    ])
    schema.nodeFromJSON(next).check()
    const runs = inspect(locate(next, names.a).n).content
    expect(runs[2]).toMatchObject({ text: 'no', italic: true, underline: true })
    expect(locate(next, names.b).parent.attrs.checked).toBe(true)
  })
  it('copies a layout with fresh IDs and no task text', () => {
    const { doc, names } = make()
    const copy = edit(doc, [{ op: 'copy', id: names.plan, layout: true, at: { position: 'end' } }])
    expect(JSON.stringify(copy.content.at(-1))).not.toContain('Schedule')
    expect(copy.content.at(-1).attrs.id).not.toBe(names.plan)
    schema.nodeFromJSON(copy).check()
  })
  it('edits dimensions and rejects invalid table styles, spans and coordinates', () => {
    const { doc, names } = make()
    const id = names.plan
    const next = edit(doc, [{ op: 'insertColumn', id, column: 0 }, { op: 'insertRow', id, row: 0 },
      { op: 'deleteRow', id, row: 2 }, { op: 'setCellStyle', id, column: 1, patch: { width: 240, header: true } }])
    schema.nodeFromJSON(next).check()
    expect(next.content[1].content[0].content[1].attrs.colwidth).toEqual([240])
    expect(() => edit(doc, [{ op: 'setCellStyle', id, patch: { backgroundColor: 'url(bad)' } }])).toThrow()
    expect(() => edit(doc, [{ op: 'deleteRow', id, row: 2 }])).toThrow()
    doc.content[1].content[0].content[0].attrs.rowspan = 2
    expect(() => edit(doc, [{ op: 'deleteRow', id, row: 0 }])).toThrow('unsupported_spans')
  })
  it('keeps URLs and storage paths out of tree and render output', () => {
    const doc = { type: 'doc', content: [{ type: 'image', attrs: { storagePath: 'secret' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'ref', marks: [{ type: 'link', attrs: { href: 'https://secret' } }] }] }] }
    expect(JSON.stringify(inspect(doc))).not.toContain('secret')
    expect(JSON.stringify(screenshot({ doc }))).not.toContain('secret')
  })
})
it('separates saved PNGs, review receipts, revisions and approval', async() => {
  const { doc } = make()
  let data
  const draft_id = crypto.randomUUID(), calls = []
  const deps = {
    fetchPages: async() => ({ status: 200, pages: [{ id: page, updated_at: 'v1', content: doc, title: 'Scratchpad' }] }),
    render: vi.fn(async() => new Uint8Array([1, 2, 3])),
    rpc: async(_, op, x) => {
      calls.push(op)
      if (op === 'propose') data = { status: 200, draft_id, revision: crypto.randomUUID(), payload: structuredClone(x.payload) }
      if (op === 'load') return x.revision === data.revision ? structuredClone(data) : { status: 409 }
      if (op === 'propose') return { status: 200, draft_id, revision: data.revision }
      return { status: 200, result: { saved: true } }
    }
  }
  const request = (route, x) => handleDocuments(new Request('https://test/agent-preview/v2/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ltr_' + 'a'.repeat(64) },
    body: JSON.stringify(x) }), deps)
  const saved = { page_id: page, updated_at: 'v1' }
  expect((await request('render.png', saved)).status).toBe(200)
  expect(calls).not.toContain('rendered')
  expect((await request('inspect', { ...saved, updated_at: 'old' })).status).toBe(409)
  const draft = await (await request('propose', { pages: [{ ...saved, operations: [create] }] })).json()
  expect(draft.pages[0].ids.plan).toBeTruthy()
  const key = { draft_id, revision: draft.revision }
  const revised = await (await request('revise', { ...key, pages: [{ page_id: page, operations: [shade] }] })).json()
  expect((await request('review.png', key)).status).toBe(409)
  key.revision = revised.revision
  expect((await request('review.png', key)).status).toBe(200)
  expect(calls).toContain('rendered')
  const snapshot = structuredClone(data.payload.pages)
  const reflow = await (await request('revise', { ...key, preview: { width: 520, targetHeight: 1500 } })).json()
  expect(data.payload.pages).toEqual(snapshot)
  expect((await request('review.png', key)).status).toBe(409)
  key.revision = reflow.revision
  expect((await request('review.png', { ...key, preview: { width: 600 } })).status).toBe(422)
  expect((await request('review.png', key)).status).toBe(200)
  expect(deps.render.mock.lastCall[0]).toMatchObject({ width: 520, caption: '' })
  expect((await request('commit', key)).status).toBe(400)
  expect(calls).not.toContain('commit')
})
