import { UUID } from '../_shared/agentAccess.ts'
import type { Node } from '../_shared/agentAccess.ts'

type Change =
  | { action: 'replace'; id: string; find: string; replacement: string }
  | { action: 'strike'; id: string; enabled: boolean }
  | { action: 'move'; id: string; anchor: string; position: 'before' | 'after' | 'inside' }

export class InvalidChange extends Error {}
function requireValid(value: unknown, reason: string): asserts value {
  if (!value) throw new InvalidChange(reason)
}

const validText = (s: unknown) => typeof s === 'string' && s.length <= 500 &&
  s.trim() && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s)

export function parseChanges(input: unknown): Change[] {
  requireValid(Array.isArray(input) && input.length >= 1 && input.length <= 5, 'invalid_batch')
  return input.map(c => {
    requireValid(c && typeof c.id === 'string' && UUID.test(c.id), 'invalid_block')
    const exact = (...keys: string[]) => Object.keys(c).every(k => ['action', 'id', ...keys].includes(k))
    if (c.action === 'strike') {
      requireValid(exact('enabled') && typeof c.enabled === 'boolean', 'invalid_strike')
    } else if (c.action === 'replace') {
      requireValid(exact('find','replacement') && validText(c.find) && validText(c.replacement) &&
        c.find !== c.replacement, 'invalid_replacement')
    } else if (c.action === 'move') {
      requireValid(exact('anchor','position') && typeof c.anchor === 'string' && UUID.test(c.anchor) &&
        ['before','after','inside'].includes(c.position), 'invalid_move')
    } else throw new InvalidChange('unsupported_action')
    return c
  })
}

type Path = Node[]
export function locate(doc: Node, id: string): Path {
  const matches: Path[] = []
  function walk(node: Node, path: Path) {
    const next = [...path, node]
    if (node.attrs?.id === id) matches.push(next)
    node.content?.forEach(child => walk(child, next))
  }
  walk(doc, [])
  requireValid(matches.length === 1, 'missing_or_duplicate_block')
  const path = matches[0]
  requireValid(path.at(-1)?.type === 'paragraph', 'paragraph_required')
  return path
}

function listEntry(path: Path) {
  const item = path.at(-2)
  const list = path.at(-3)
  requireValid(item && list?.content && ['bulletList','orderedList','taskList'].includes(list.type) &&
    ['listItem','taskItem'].includes(item.type) && item.content?.[0] === path.at(-1), 'list_item_required')
  return { item, list, items: list.content }
}

function move(doc: Node, path: Path, change: Extract<Change, { action: 'move' }>) {
  const src = listEntry(path)
  const destPath = locate(doc, change.anchor)
  const dest = listEntry(destPath)
  requireValid(!destPath.includes(src.item), 'recursive_move')
  let target = dest.items
  if (change.position === 'inside') {
    const lists = dest.item.content!.filter(n => n.type === src.list.type)
    requireValid(lists.length <= 1, 'ambiguous_list')
    if (!lists.length) {
      const nested: Node = { type: src.list.type, content: [] }
      dest.item.content!.push(nested)
      lists.push(nested)
    }
    target = lists[0].content!
  } else {
    requireValid(src.list.type === dest.list.type, 'different_list_types')
  }
  src.items.splice(src.items.indexOf(src.item), 1)
  const index = change.position === 'inside' ? target.length :
    target.indexOf(dest.item) + Number(change.position === 'after')
  target.splice(index, 0, src.item)
  // An empty list is invalid in ProseMirror. Keep the containing paragraph.
  if (!src.items.length) {
    const parent = path.at(-4)!
    parent.content = parent.content!.filter(child => child !== src.list)
  }
}

export function propose(doc: Node, changes: Change[]) {
  const copy = structuredClone(doc)
  for (const c of changes) {
    const path = locate(copy, c.id)
    if (c.action === 'move') {
      move(copy, path, c)
      continue
    }
    const runs = path.at(-1)!.content ?? []
    requireValid(runs.length && runs.every(n => n.type === 'text' && n.text), 'plain_text_required')
    if (c.action === 'strike') {
      for (const run of runs) {
        const marks = (run.marks ?? []).filter(m => m.type !== 'strike')
        if (c.enabled) marks.push({ type: 'strike' })
        if (marks.length) run.marks = marks
        else delete run.marks
      }
    } else {
      // Replace only within one existing formatting run. Never flatten a link,
      // date highlight or other mark into the adjacent text.
      const text = runs.map(n => n.text).join('')
      const run = runs.find(n => n.text!.includes(c.find))
      requireValid(run && text.indexOf(c.find) === text.lastIndexOf(c.find), 'ambiguous_or_split_text')
      requireValid(!run.marks?.some(m => m.type === 'link'), 'linked_text')
      run.text = run.text!.replace(c.find, () => c.replacement)
    }
  }
  requireValid(JSON.stringify(copy) !== JSON.stringify(doc), 'no_change')
  return copy
}
