import { Selection } from '@tiptap/pm/state'

const LIST_ITEMS = ['listItem', 'taskItem']
const LISTS = ['bulletList', 'orderedList', 'taskList']

// True when the content that follows is ordinary text (possibly inside a list),
// so the caret has somewhere sensible to land.
const startsWithText = (node) => {
  let current = node
  while (current && (LISTS.includes(current.type.name) || LIST_ITEMS.includes(current.type.name))) {
    current = current.firstChild
  }
  return Boolean(current?.isTextblock)
}

// Delete on a blank line inside a list should remove just that line. The stock
// behavior joins the next bullet into the blank line instead, which strips the
// next bullet of its own marker.
//
// Returns a transaction, or null when the default Delete should run.
export const buildDeleteBlankListLineTransaction = (state) => {
  const { selection } = state
  if (!selection.empty) return null

  const { $from } = selection
  if (!$from.parent.isTextblock || $from.parent.content.size > 0) return null

  const itemDepth = $from.depth - 1
  if (itemDepth <= 0 || !LIST_ITEMS.includes($from.node(itemDepth).type.name)) return null

  // By default remove only the blank paragraph. If it is the bullet's first
  // line, the whole bullet goes, but only when the bullet holds nothing else.
  let removeDepth = $from.depth
  if ($from.index(itemDepth) === 0) {
    if ($from.node(itemDepth).childCount > 1) return null
    removeDepth = itemDepth
    // Don't leave an empty list behind if this was its only bullet.
    if ($from.node(itemDepth - 1).childCount === 1) removeDepth = itemDepth - 1
  }

  // Find what comes next, without looking past the list's container (e.g. a table cell).
  let next = null
  for (let depth = removeDepth - 1; depth >= 0; depth -= 1) {
    const container = $from.node(depth)
    next = container.maybeChild($from.index(depth) + 1)
    const insideList = LISTS.includes(container.type.name) || LIST_ITEMS.includes(container.type.name)
    if (next || !insideList) break
  }
  if (!next || !startsWithText(next)) return null

  const from = $from.before(removeDepth)
  const tr = state.tr.delete(from, $from.after(removeDepth))
  return tr.setSelection(Selection.near(tr.doc.resolve(from), 1)).scrollIntoView()
}
