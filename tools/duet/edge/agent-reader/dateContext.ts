import { collectInlineSegments, firstBlockIdInRow } from '../_shared/dailyHelpers.ts'
import type { Node } from './blocks.ts'

type Context = {
  section?: string
  parents?: string[]
  columns?: { label: string; highlighted: boolean; value: string }[]
}

// Read only visible, unstruck text. Never serialize attributes or sibling notes.
function label(node?: Node) {
  if (!node || !['heading', 'paragraph'].includes(node.type)) return ''
  return collectInlineSegments(node.content ?? []).map(s => s.text).join('')
    .replace(/\s+/g, ' ').trim().slice(0, 120)
}

export function dateContexts(doc: Node, wanted: Set<string>) {
  const contexts = new Map<string, Context>()
  function visit(node: Node, context: Context) {
    const children = node.content ?? []
    const id = node.attrs?.id
    if (id && wanted.has(id)) contexts.set(id, context)

    // Match the toolbar's choice of a whole multi-column row as one item.
    if (node.type === 'table' && (children[0]?.content?.length ?? 0) > 1) {
      const headers = children[0].content ?? []
      for (const row of children.slice(1)) {
        const key = firstBlockIdInRow(row)
        if (!key || !wanted.has(key)) continue
        const columns = (row.content ?? []).slice(0, 12).map((cell, i) => ({
          label: label(headers[i]?.content?.[0]),
          highlighted: collectInlineSegments(cell.content ?? []).some(s => s.highlighted),
          value: label(cell.content?.[0]),
        }))
        contexts.set(key, { ...context, columns })
      }
      return
    }

    const item = node.type === 'listItem' || node.type === 'taskItem'
    let scope = context
    for (const [index, child] of children.entries()) {
      visit(child, scope)
      if (item && index === 0 && children.length > 1) {
        const parent = label(child)
        if (parent) scope = { ...scope, parents: [...(scope.parents ?? []), parent].slice(-3) }
      } else if (child.type === 'heading' ||
          (index === 0 && ['tableCell', 'tableHeader'].includes(node.type))) {
        const section = label(child)
        if (section) scope = { ...scope, section }
      }
    }
  }
  visit(doc, {})
  return contexts
}
