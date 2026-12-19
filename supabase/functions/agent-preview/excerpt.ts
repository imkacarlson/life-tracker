import type { Node } from '../_shared/agentAccess.ts'
import { findPlacementPath } from '../_shared/sectionTitle.ts'
import { locate, InvalidChange } from './changes.ts'

function label(node?: Node) {
  const p = node?.type === 'paragraph' || node?.type === 'heading' ? node : node?.content?.[0]
  const text = p?.content?.map(n => n.text ?? '').join('').trim()
  if (!text) return ''
  return text.length > 85 ? text.slice(0,82) + '…' : text
}

// Text summary for the connector. The screenshot uses the document itself.
function excerpt(doc: Node, id: string) {
  const path = locate(doc, id)
  const line = path.at(-1)!
  const item = path.at(-2)!
  const isItem = ['listItem','taskItem'].includes(item.type)
  const parent = isItem ? path.at(-3)! : item
  const siblings = parent.content!
  const index = siblings.indexOf(isItem ? item : line)
  const ancestors = path.slice(0, isItem ? -2 : -1)
    .filter(n => ['tableCell','tableHeader','taskItem','listItem'].includes(n.type))
    .map(label).filter(Boolean)
  const runs = line.content ?? []
  if (!runs.length || runs.some(r => r.type !== 'text' || !r.text) ||
    runs.reduce((sum, r) => sum + r.text!.length, 0) > 1200) throw new InvalidChange('unsupported_preview')
  const content = runs.map(run => ({
    type: 'text', text: run.text,
    marks: (run.marks ?? []).filter(m => ['bold','italic','highlight','strike','underline'].includes(m.type))
      .map(m => ({ type: m.type })),
  }))
  return {
    location: ancestors.join(' / '), previous: label(siblings[index-1]), next: label(siblings[index+1]),
    position: index+1, total: siblings.length,
    children: isItem ? item.content!.slice(1).reduce((n, x) => n + (x.content?.length ?? 0), 0) : 0,
    content,
  }
}

export function summarize(before: Node, after: Node, ids: string[], inserted: Set<string>) {
  return [...new Set(ids)].map(id => ({
    id, before: inserted.has(id) ? null : excerpt(before,id), after: excerpt(after,id),
  }))
}

// Resolve the destination after moves, even when the heading is above the crop.
export function previewCaption(doc: Node, ids: string[], pageTitle: string) {
  const paths = ids.map(id => {
    const { section, category } = findPlacementPath(doc, id)
    return [section || pageTitle, category].filter(Boolean).join(' → ')
  })
  return [...new Set(paths)].join('\n')
}

// Keep the editor's real tables, nesting, marks and block IDs. The reader
// grant excludes attachments and hidden link destinations, even in PNGs.
export function forScreenshot(node: Node): Node {
  if (node.type === 'image') {
    return { type: 'paragraph', content: [{ type: 'text', text: '[image]' }] }
  }
  const copy = { ...node }
  if (node.content) copy.content = node.content.map(forScreenshot)
  if (node.marks) {
    copy.marks = node.marks.map(mark =>
      mark.type === 'link' ? { type: 'link', attrs: { href: '#' } } : mark)
  }
  return copy
}
