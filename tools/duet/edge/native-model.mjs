const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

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

export function style(run, patch) {
  const next = { ...run }
  let values = [...(run.marks ?? [])]
  for (const [key, value] of Object.entries(patch)) {
    check(marks.includes(key), 'unknown_mark')
    const type = key === 'color' ? 'textStyle' : key
    values = values.filter(m => m.type !== type)
    if (value === false || value === null) continue
    if (type === 'highlight' || type === 'textStyle') {
      check(color(value), 'invalid_color')
      values.push({ type, attrs: { color: value } })
    } else {
      check(value === true, 'invalid_mark')
      values.push({ type })
    }
  }
  check(!values.some(m => m.type === 'code') || values.length === 1, 'code_excludes_other_marks')
  if (values.length) next.marks = values
  else delete next.marks
  return next
}

export function builder(refs, names) {
  let count = 0
  function run(r) {
    if (r.break === true) return { type: 'hardBreak' }
    const { text, reference, ...patch } = r
    check(validText(text), 'invalid_text')
    const result = style({ type: 'text', text }, patch)
    if (reference) {
      const href = refs.get(reference.page_id + '|' + (reference.block_id ?? ''))
      check(href && !patch.code, 'invalid_reference')
      result.marks = [...(result.marks ?? []), { type: 'link', attrs: { href, target: '_self' } }]
    }
    return result
  }
  function block(b, depth = 0) {
    check(++count <= 500 && depth < 12 && blocks.includes(b.type), 'invalid_fragment')
    const type = b.type
    if (type === 'horizontalRule') return { type }
    if (type === 'codeBlock') {
      check(validText(b.text))
      return { type, content: [{ type: 'text', text: b.text }] }
    }
    const attrs = fresh()
    if (b.local_id) {
      check(/^[a-z][a-z0-9_]{0,31}$/i.test(b.local_id) && !Object.hasOwn(names, b.local_id), 'invalid_local_id')
      names[b.local_id] = attrs.id
    }
    const children = xs => {
      check(Array.isArray(xs) && xs.length > 0, 'empty_container')
      return xs.map(x => block(x, depth + 1))
    }
    if (lineTypes.includes(type)) {
      if (type === 'heading') {
        check([1, 2, 3, 4, 5, 6].includes(b.level))
        attrs.level = b.level
      }
      if (b.align) {
        check(['left', 'center', 'right'].includes(b.align))
        attrs.textAlign = b.align
      }
      return { type, attrs, content: (b.runs ?? []).map(run) }
    }
    if (type === 'blockquote') {
      check(!b.local_id)
      return { type, content: children(b.blocks) }
    }
    if (lists.includes(type)) {
      check(b.items.length > 0)
      const task = type === 'taskList'
      return { type, attrs, content: b.items.map(i => ({
        type: task ? 'taskItem' : 'listItem', ...(task && { attrs: { checked: i.checked === true } }),
        content: [block({ type: 'paragraph', runs: i.runs, local_id: i.local_id }, depth + 1),
          ...(i.blocks ? children(i.blocks) : [])]
      })) }
    }
    const width = b.rows[0]?.length
    check(width > 0 && width <= 20 && b.rows.length <= 60, 'invalid_table_size')
    return { type, attrs, content: b.rows.map(row => {
      check(row.length === width, 'uneven_table')
      return { type: 'tableRow', content: row.map(c => {
        const backgroundColor = c.backgroundColor ?? null
        check(backgroundColor === null || color(backgroundColor), 'invalid_color')
        return { type: c.header ? 'tableHeader' : 'tableCell', attrs: { backgroundColor },
          content: children(c.blocks ?? [{ type: 'paragraph' }]) }
      }) }
    }) }
  }
  return block
}
