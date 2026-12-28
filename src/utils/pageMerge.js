// JSONB can reorder object fields. Array order (blocks, rows and marks) matters.
export function sameJson(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
}

// Treat rich text as atomic. Combining individual text runs could detach marks,
// links or references. Only descend through containers with identifiable children.
const containers = new Set([
  'doc', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem',
  'table', 'tableRow', 'tableCell', 'tableHeader',
])

function blockId(node) {
  if (node.attrs?.id) return node.attrs.id
  // Rows, cells and list items usually have no ID of their own.
  if (['listItem', 'taskItem', 'tableCell', 'tableHeader', 'tableRow'].includes(node.type)) {
    return node.content?.length ? blockId(node.content[0]) : null
  }
  return null
}

function indexChildren(nodes) {
  const map = new Map()
  for (const node of nodes) {
    const id = blockId(node)
    if (!id || map.has(id)) return null
    map.set(id, node)
  }
  return map
}

function mergeBlock(base, local, server) {
  if (sameJson(local, server) || sameJson(base, server)) return local
  if (sameJson(base, local)) return server
  if (!base || !local || !server || !containers.has(base.type)) return null

  const { content: original = [], ...meta } = base
  const { content: edited = [], ...localMeta } = local
  const { content: remote = [], ...serverMeta } = server
  if (!sameJson(meta, localMeta) || !sameJson(meta, serverMeta)) return null

  const before = indexChildren(original)
  const left = indexChildren(edited)
  const right = indexChildren(remote)
  if (!before || !left || !right) return null

  // Accept a structural edit on one side. Never guess the order of two
  // insertions, or combine a table resize with a competing cell edit.
  const ids = [...before.keys()]
  const leftChanged = !sameJson(ids, [...left.keys()])
  const rightChanged = !sameJson(ids, [...right.keys()])
  if (leftChanged && rightChanged) return null
  if ((leftChanged || rightChanged) && ['table', 'tableRow'].includes(base.type)) return null
  const order = leftChanged ? left : right
  for (const [id, node] of before) {
    if (!order.has(id) && !sameJson(node, (leftChanged ? right : left).get(id))) return null
  }
  const content = []
  for (const [id, node] of order) {
    const merged = before.has(id)
      ? mergeBlock(before.get(id), left.get(id), right.get(id))
      : node
    if (!merged) return null
    content.push(merged)
  }
  return { ...meta, content }
}

function uniqueIds(node, seen = new Set()) {
  const id = node.attrs?.id
  if (id && seen.has(id)) return false
  if (id) seen.add(id)
  return !node.content || node.content.every(child => uniqueIds(child, seen))
}

// A draft carries the exact page it started from. Without that snapshot
// there is no way to tell an untouched block from an intentional deletion.
export function mergePage(base, local, server) {
  if (![base, local, server].every(page =>
    typeof page?.title === 'string' && page.content?.type === 'doc')) return null
  if (local.title !== server.title && local.title !== base.title && server.title !== base.title) {
    return null
  }
  const title = local.title === base.title ? server.title : local.title
  const content = mergeBlock(base.content, local.content, server.content)
  // Concurrent moves into different parents must not duplicate a linked block.
  if (!content || !uniqueIds(content)) return null
  return { title, content }
}
