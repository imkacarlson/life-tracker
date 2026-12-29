import { UUID } from './_shared/agentAccess.ts'

export class Fault extends Error {
  constructor(message, status = 422) { super(message); this.status = status }
}
export function check(ok, reason = 'invalid_input', status = 422) {
  if (!ok) throw new Fault(reason, status)
}
export const isId = x => typeof x === 'string' && UUID.test(x)
export const color = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)
export const validText = x => typeof x === 'string' && x.length > 0 && x.length <= 8000 &&
  !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(x)
export const lineTypes = ['paragraph', 'heading']
export const lists = ['bulletList', 'orderedList', 'taskList']
export const marks = ['bold', 'italic', 'underline', 'strike', 'code', 'highlight', 'color']
export const blocks = [...lineTypes, ...lists, 'table', 'horizontalRule', 'blockquote', 'codeBlock']
export const fresh = () => ({ id: crypto.randomUUID(), created_at: new Date().toISOString() })
export function walk(n, fn, path = []) {
  fn(n, path)
  n.content?.forEach(child => walk(child, fn, [...path, n]))
}
export function locate(doc, id) {
  const hits = []
  check(isId(id), 'bad_id')
  walk(doc, (n, path) => { if (n.attrs?.id === id) hits.push({ n, path, parent: path.at(-1) }) })
  check(hits.length === 1, 'missing_or_duplicate_id')
  return hits[0]
}

// Reconstruct the public view field by field. No storage attributes or link URLs.
export function inspect(n, outline = false) {
  if (n.type === 'image') return { type: 'attachment' }
  const a = n.attrs ?? {}
  const out = { type: n.type }
  if (isId(a.id)) out.id = a.id
  for (const key of ['level', 'checked', 'textAlign', 'backgroundColor', 'colspan', 'rowspan', 'colwidth', 'start']) {
    if (a[key] != null) out[key] = a[key]
  }
  if (n.type === 'text') {
    out.text = n.text
    for (const m of n.marks ?? []) {
      if (m.type === 'link') {
        out.link = true
        const href = m.attrs?.href
        if (href?.startsWith('#')) {
          const params = new URLSearchParams(href.slice(1))
          if (isId(params.get('block'))) out.reference = params.get('block')
        }
      } else if (m.type === 'textStyle') out.color = m.attrs?.color
      else if (m.type === 'highlight') out.highlight = m.attrs?.color ?? true
      else if (marks.includes(m.type)) out[m.type] = true
    }
  }
  if (outline && lineTypes.includes(n.type)) out.label = (n.content ?? []).map(r => r.text).join('').slice(0, 80)
  else if (n.content) out.content = n.content.map(child => inspect(child, outline))
  return out
}

