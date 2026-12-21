import { check, lineTypes, lists, locate } from './model.js'

// Keep real list markers, parent task labels and cell styling. Each gap
// starts a separate excerpt so distant bullets never appear consecutive.
function wrap(parent, index, node) {
  const copy = { ...parent, content: [node] }
  if (parent.type === 'orderedList') {
    copy.attrs = { ...parent.attrs, start: (parent.attrs?.start ?? 1) + index }
  }
  if (index && ['listItem', 'taskItem'].includes(parent.type)) {
    copy.content.unshift(parent.content[0])
  }
  return copy
}

export function listItem(doc, id) {
  const { n, path } = locate(doc, id)
  const index = path.findLastIndex(x => lists.includes(x.type))
  check(index >= 0, 'list_item_required')
  const list = path[index], item = path[index + 1] ?? n
  return wrap(list, list.content.indexOf(item), item)
}

// Descend only through stable containers. A move, insertion, checkbox,
// resize or other structural change needs the full original review region.
export function excerpts(node, other, equal) {
  const output = []
  function visit(a, b, parents) {
    if (equal(a, b)) return true
    if (!b || a.type !== b.type) return false
    if (lineTypes.includes(a.type)) {
      if (!a.attrs?.id || a.attrs.id !== b.attrs?.id) return false
      let result = a
      for (const [parent, index] of parents) result = wrap(parent, index, result)
      output.push(result)
      return output.length <= 8
    }
    if (![...lists, 'table', 'tableRow', 'tableCell', 'tableHeader',
      'listItem', 'taskItem', 'blockquote'].includes(a.type)) return false
    if (a.type === 'tableRow' && a.content.length !== 1) return false
    if (!a.content?.length || a.content.length !== b.content?.length ||
      !equal({ ...a, content: null }, { ...b, content: null })) return false
    return a.content.every((child, i) => visit(child, b.content[i], [[a, i], ...parents]))
  }
  return visit(node, other, []) && output.length ? output : [node]
}
