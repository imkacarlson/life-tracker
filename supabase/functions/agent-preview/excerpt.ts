import type { Node } from '../_shared/agentAccess.ts'
import { locate, InvalidChange } from './changes.ts'

function label(node?: Node) {
  const p = node?.type === 'paragraph' ? node : node?.content?.[0]
  const text = p?.content?.map(n => n.text ?? '').join('').trim()
  if (!text) return ''
  return text.length > 85 ? text.slice(0,82) + '…' : text
}

// Build a new document from visible text alone. Don't send the renderer the
// full page, storage references, links, or arbitrary formatting attributes.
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

export function summarize(before: Node, after: Node, ids: string[]) {
  return [...new Set(ids)].map(id => ({ id, before: excerpt(before,id), after: excerpt(after,id) }))
}

function paragraph(text: string, bold = false): Node {
  return { type: 'paragraph', content: [{ type: 'text', text, marks: bold ? [{ type: 'bold' }] : [] }] }
}

export function previewDoc(title: string, entries: ReturnType<typeof summarize>): Node {
  const content: Node[] = [paragraph(title + ' · Preview only', true)]
  for (const [i, entry] of entries.entries()) {
    for (const side of ['before','after'] as const) {
      const part = entry[side]
      const heading = (side === 'before' ? 'Before' : 'After') + ' · ' + (i+1) + ' of ' + entries.length
      content.push(paragraph(heading, true))
      if (part.location) content.push(paragraph(part.location))
      if (part.previous) content.push(paragraph('↑ ' + part.previous))
      const row: Node = { type: 'paragraph', content: part.content }
      content.push({ type: 'table', content: [{ type: 'tableRow', content: [{
        type: 'tableCell', attrs: { backgroundColor: side === 'after' ? '#F0FDFA' : '#F5F5F4' },
        content: [row],
      }] }] })
      if (part.next) content.push(paragraph('↓ ' + part.next))
      content.push(paragraph('Position ' + part.position + ' of ' + part.total +
        (part.children ? ' · Includes ' + part.children + ' nested items' : '')))
    }
  }
  return { type: 'doc', content }
}
