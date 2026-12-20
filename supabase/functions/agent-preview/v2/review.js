import { check, locate, walk, lineTypes } from './model.js'
import { cell } from './edit.js'
import { previewImages } from './assets.js'

// Postgres JSONB may reorder object keys between propose and review.
// Array order is significant, object key order is not.
export function sameContent(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameContent(a[key], b[key]))
}

// Diff at block granularity, then isolate changed rows of stable tables.
// Preserve the original cell widths and neighboring columns for context.
function changed(page, side) {
  const before = page.base?.content.content ?? [], after = page.content.content
  const [nodes, others] = side === 'before' ? [before, after] : [after, before]
  const lookup = new Map(others.map((n, i) => [n.attrs?.id, { n, i }]))
  const ids = xs => new Set(xs.map(n => n.attrs?.id).filter(Boolean))
  const common = ids(others)
  const retained = ids(nodes.filter(n => common.has(n.attrs?.id)))
  const ranks = xs => new Map(xs.filter(n => retained.has(n.attrs?.id)).map((n, i) => [n.attrs.id, i]))
  const previous = ranks(others), current = ranks(nodes)
  return nodes.flatMap((node, i) => {
    const match = node.attrs?.id ? lookup.get(node.attrs.id) : { n: others[i], i }
    if (!match) return [{ node, i }]
    const other = match.n
    const same = sameContent(node, other)
    if (same) {
      // Retain repositioned blocks only when relative order has changed.
      if (previous.get(node.attrs?.id) === current.get(node.attrs?.id)) return []
      return [{ node, i }]
    }
    if (node.type === 'table' && other?.type === 'table' && node.content.length === other.content.length) {
      const rows = node.content.flatMap((row, j) => sameContent(row, other.content[j]) ? [] : [j])
      if (rows.length) return rows.map(j => ({ node: { ...node, content: [node.content[j]] }, i, row: j }))
    }
    return [{ node, i }]
  })
}

export function focus(doc, target) {
  if (!target) return doc.content.map((node, i) => ({ node, i }))
  const { n, path } = locate(doc, target.id)
  const i = doc.content.indexOf(path[1] ?? n)
  if (target.section) {
    check(n.type === 'heading' && path.length === 1)
    let end = i + 1
    while (end < doc.content.length && !(doc.content[end].type === 'heading' &&
      doc.content[end].attrs.level <= n.attrs.level)) end++
    return doc.content.slice(i, end).map((node, j) => ({ node, i: i + j }))
  }
  if (target.row !== undefined) {
    cell(n, { ...target, column: target.column ?? 0 })
    return [{ node: { ...n, content: [n.content[target.row]] }, i, row: target.row }]
  }
  return [{ node: n, i }]
}

export function panels(entries, title) {
  const result = []
  for (const { node, i, row } of entries) {
    const table = node.type === 'table', list = ['orderedList', 'taskList', 'bulletList'].includes(node.type)
    const parts = table || list ? node.content : [node]
    let chunk = [], size = 0, start = 0
    function flush() {
      const caption = title + ' · block ' + (i + 1) + (table ? ' · row ' + ((row ?? start) + 1) : list ? ' · item ' + (start + 1) : '')
      const content = table || list ? [{ ...node, content: chunk }] : chunk
      result.push({ caption, doc: { type: 'doc', content } })
      start += chunk.length
      chunk = []
      size = 0
    }
    for (const part of parts) {
      let weight = 0
      walk(part, x => { weight += 1 + (x.text?.length ?? 0) / 50 })
      if (chunk.length && size + weight > 100) flush()
      chunk.push(part)
      size += weight
    }
    if (chunk.length) flush()
  }
  return result
}

export function review(pages) {
  const result = []
  for (const p of pages) {
    const start = result.length
    for (const side of ['before', 'after']) {
      if (!p.base && side === 'before') continue
      const meta = side === 'before' ? p.base : p
      const entries = changed(p, side)
      if (!entries.length && (p.base?.title !== p.title || p.base?.section_id !== p.section_id))
        entries.push({ node: { type: 'paragraph', content: [{ type: 'text', text: meta.title }] }, i: 0 })
      result.push(...panels(entries, side + ' · ' + meta.title).map(x => ({ ...x, side, page_id: p.id, assets: p.assets })))
    }
    check(result.length > start, 'no_change')
  }
  check(result.length > 0 && result.length <= 32, 'no_change_or_too_many_panels')
  return result
}

export function screenshot(panel) {
  const doc = previewImages(panel.doc, panel.assets ?? {})
  const ids = []
  walk(doc, n => {
    if (lineTypes.includes(n.type) || n.type === 'table') {
      n.attrs = { ...n.attrs, id: crypto.randomUUID() }
      ids.push(n.attrs.id)
    }
  })
  return { doc, ids, caption: panel.caption }
}
