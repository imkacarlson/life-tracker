import { check, locate, walk, lineTypes, isId } from './model.js'
import { cell } from './edit.js'
import { previewImages } from './assets.js'
import { layoutPanels, needsOriginal } from './layout.js'
import { excerpts, listItem } from './excerpts.js'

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
function changed(page, side, compact) {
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
    const moved = previous.get(node.attrs?.id) !== current.get(node.attrs?.id)
    if (compact && moved) return [{ node, i }]
    const select = (a, b, row) => (compact ? excerpts(a, b, sameContent) : [a])
      .map(part => ({ node: part, i, row }))
    if (node.type === 'table' && other?.type === 'table' && node.content.length === other.content.length) {
      const rows = node.content.flatMap((row, j) => sameContent(row, other.content[j]) ? [] : [j])
      if (rows.length) return rows.flatMap(j => select({ ...node, content: [node.content[j]] },
        { ...other, content: [other.content[j]] }, j))
    }
    return select(node, other)
  })
}

export function focus(doc, target) {
  if (!target) return doc.content.map((node, i) => ({ node, i }))
  const { n, path } = locate(doc, target.id)
  const i = doc.content.indexOf(path[1] ?? n)
  if (target.listItem !== undefined) {
    check(target.listItem === true && !target.section && target.row === undefined)
    return [{ node: listItem(doc, target.id), i }]
  }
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

// Only join consecutive rows of the same table. Omitted rows can contain
// unrelated private notes, so never fill a gap just to make a single image.
function adjacentRows(entries) {
  const groups = []
  for (const entry of entries) {
    const prev = groups.at(-1)
    if (entry.row !== undefined && prev?.i === entry.i &&
        prev.row + prev.node.content.length === entry.row) {
      prev.node.content.push(...entry.node.content)
    } else if (entry.row !== undefined) {
      groups.push({ ...entry, node: { ...entry.node, content: [...entry.node.content] } })
    } else groups.push(entry)
  }
  return groups
}

export function panels(entries, title, grouped = true) {
  const result = []
  let lastIndex = -2, firstIndex = 0, used = 0
  for (const { node, i, row } of grouped ? adjacentRows(entries) : entries) {
    const table = node.type === 'table', list = ['orderedList', 'taskList', 'bulletList'].includes(node.type)
    const parts = table || list ? node.content : [node]
    let chunk = [], size = 0, start = 0
    function flush() {
      const caption = title + ' · block ' + (i + 1) + (table ? ' · row ' + ((row ?? 0) + start + 1) : list ? ' · item ' + (start + 1) : '')
      const content = table || list ? [{ ...node, content: chunk }] : chunk
      // A heading starts a new section and stays with its first chunk.
      // Keep separate chunks from a long list/table on separate panels.
      const previous = result.at(-1)
      const headingOnly = previous?.doc.content.length === 1 && previous.doc.content[0].type === 'heading'
      const nextBlock = grouped && i === lastIndex + 1 && start === 0 &&
        node.type !== 'heading' && (row === undefined || row === 0)
      if (nextBlock && (headingOnly || used + size <= 100)) {
        previous.doc.content.push(...content)
        previous.caption = title + ' · blocks ' + (firstIndex + 1) + '–' + (i + 1)
        used += size
      } else {
        result.push({ caption, doc: { type: 'doc', content } })
        firstIndex = i
        used = size
      }
      lastIndex = row === undefined ? i : -2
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

function withHeading(entries, doc) {
  return entries.flatMap((entry, index) => {
    const i = entry.i - 1
    const heading = doc.content?.[i]
    if (heading?.type !== 'heading' || entries[index - 1]?.i === i ||
        entry.node.type === 'heading' || (entry.row ?? 0) > 0) return [entry]
    return [{ node: heading, i }, entry]
  })
}

export function review(pages, grouped = true, options) {
  const result = []
  for (const p of pages) {
    const start = result.length
    for (const side of ['before', 'after']) {
      if (!p.base && side === 'before') continue
      if (options && side === 'before' && !options.compare && !needsOriginal(p, sameContent)) continue
      const meta = side === 'before' ? p.base : p
      const entries = changed(p, side, options?.compact && !options.context)
      if (!entries.length && (p.base?.title !== p.title || p.base?.section_id !== p.section_id))
        entries.push({ node: { type: 'paragraph', content: [{ type: 'text', text: meta.title }] }, i: 0 })
      const region = grouped ? withHeading(entries, meta.content) : entries
      const images = options
        ? layoutPanels(region, meta.content, p.base?.is_tracker_page, options)
        : panels(region, side + ' · ' + meta.title, grouped)
      result.push(...images.map(x => ({ ...x, side, page_id: p.id, assets: p.assets })))
    }
    check(result.length > start, 'no_change')
  }
  if (result.length > 32 && options?.compact) return review(pages, grouped, { ...options, compact: false })
  check(result.length > 0 && result.length <= 32, 'no_change_or_too_many_panels')
  return result
}

export function describePanel({ caption, side, page_id, doc }, panel) {
  const line_ids = []
  walk(doc, n => {
    if (lineTypes.includes(n.type) && isId(n.attrs?.id)) line_ids.push(n.attrs.id)
  })
  return { panel, caption, side, page_id, line_ids }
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
  return { doc, ids, caption: panel.caption, width: panel.width }
}
