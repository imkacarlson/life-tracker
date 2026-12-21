import { findPlacementPath } from '../../_shared/sectionTitle.ts'
import { check, lineTypes, lists, walk } from './model.js'

export const defaults = { width: 768, targetHeight: 1800, context: 0, compare: false, compact: false }

export function layoutOptions(input = {}, prior = defaults) {
  check(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key => Object.hasOwn(defaults, key)), 'invalid_preview')
  const options = { ...defaults, ...prior, ...input }
  const valid = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
  check(valid(options.width, 360, 1440) && valid(options.targetHeight, 300, 3600) &&
    valid(options.context, 0, 3) && typeof options.compare === 'boolean' &&
    typeof options.compact === 'boolean', 'invalid_preview')
  return options
}

// Suppress the original only when all old blocks remain in order and intact
// except for cosmetic marks and cell shading. Keep links and checkbox state.
export function needsOriginal(page, equal) {
  if (!page.base) return false
  if (page.base.title !== page.title || page.base.section_id !== page.section_id) return true
  function strip(node) {
    const copy = { ...node }
    if (node.attrs?.backgroundColor !== undefined) {
      copy.attrs = { ...node.attrs }
      delete copy.attrs.backgroundColor
      if (!Object.keys(copy.attrs).length) delete copy.attrs
    }
    if (node.content) copy.content = node.content.map(strip)
    if (node.marks) {
      copy.marks = node.marks.filter(m => m.type === 'link')
      if (!copy.marks.length) delete copy.marks
    }
    return copy
  }
  const next = page.content.content.map(strip)
  let i = 0
  for (const node of page.base.content.content ?? []) {
    const original = strip(node)
    while (i < next.length && !equal(original, next[i])) i++
    if (i === next.length) return true
    i++
  }
  return false
}

// Estimate wrapped lines, not the number of styled runs in a paragraph.
// Never clip a row or list item to make it fit the requested height.
function height(node, width) {
  const children = node.content ?? []
  if (lineTypes.includes(node.type) || node.type === 'codeBlock') {
    const chars = Math.max(12, Math.floor((width - 48) / 8))
    const lines = children.map(x => x.type === 'hardBreak' ? '\n' : x.text ?? '').join('')
      .split('\n').reduce((sum, s) => sum + Math.max(1, Math.ceil(s.length / chars)), 0)
    return node.type === 'heading' ? 28 + lines * 28 : 24 * lines
  }
  if (node.type === 'image') return 1000
  if (node.type === 'tableRow') {
    return 18 + Math.max(0, ...children.map(c => height(c, width / children.length)))
  }
  const inner = lists.includes(node.type) ? width - 26 : width
  return children.reduce((sum, c) => sum + height(c, inner), 0) + 2
}

function contextEntries(entries, doc, amount) {
  if (!amount) return entries
  const byIndex = new Map()
  for (const entry of entries) {
    const full = doc.content[entry.i]
    if (entry.row !== undefined && full?.type === 'table') {
      const rows = byIndex.get(entry.i) ?? new Set()
      for (let j = entry.row - amount; j < entry.row + entry.node.content.length + amount; j++) {
        if (full.content[j]) rows.add(j)
      }
      byIndex.set(entry.i, rows)
    } else if (full === entry.node) {
      for (let i = entry.i - amount; i <= entry.i + amount; i++) {
        if (doc.content[i] && !byIndex.has(i)) byIndex.set(i, null)
      }
    } else return entries
  }
  const result = []
  for (const [i, rows] of [...byIndex].sort(([a], [b]) => a - b)) {
    const node = doc.content[i]
    if (!rows) result.push({ node, i })
    else for (const row of [...rows].sort((a,b) => a-b)) {
      result.push({ node: { ...node, content: [node.content[row]] }, i, row })
    }
  }
  return result
}

function trackerCaption(doc, visible) {
  let id
  walk(visible, node => {
    if (!id && lineTypes.includes(node.type)) id = node.attrs?.id
  })
  if (!id) return ''
  const { section, category } = findPlacementPath(doc, id)
  const labels = new Set()
  walk(visible, n => {
    if (lineTypes.includes(n.type)) labels.add(n.content?.map(x => x.text).join('').trim())
  })
  return [section, category].filter(s => s && !labels.has(s)).join(' / ')
}

export function layoutPanels(entries, doc, tracker, options) {
  const { width, targetHeight, context } = options
  const result = []
  let last = -2, lastRow = -2, used = 0, current, endsBlock = false
  for (const { node, i, row } of contextEntries(entries, doc, context)) {
    const container = node.type === 'table' || lists.includes(node.type)
    const parts = container ? node.content : [node]
    for (let j = 0; j < parts.length; j++) {
      const part = parts[j]
      const r = (row ?? 0) + j
      const sameBlock = last === i && r === lastRow + 1
      const adjacent = sameBlock || (endsBlock && last + 1 === i && r === 0)
      const size = height(part, width)
      const next = doc.content[i + 1]
      const reserve = node.type === 'heading' && next ? height(next.type === 'table' ? next.content[0] : next, width) : 0
      const split = !adjacent || (used + size + reserve > targetHeight && current?.at(-1)?.type !== 'heading')
      if (split) {
        current = []
        result.push({ doc: { type: 'doc', content: current }, width, caption: '' })
        used = 48
      }
      if (!split && sameBlock && container) current.at(-1).content.push(part)
      else if (container) {
        const chunk = { ...node, content: [part] }
        if (node.type === 'orderedList' && r) chunk.attrs = { ...node.attrs, start: (node.attrs?.start ?? 1) + r }
        current.push(chunk)
      } else current.push(node)
      used += size
      last = i
      lastRow = r
      endsBlock = row === undefined || r + 1 === doc.content[i].content.length
    }
  }
  if (tracker) for (const panel of result) panel.caption = trackerCaption(doc, panel.doc)
  return result
}
