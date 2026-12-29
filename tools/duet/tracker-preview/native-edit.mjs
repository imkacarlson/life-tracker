import { builder, check, color, fresh, isId, lineTypes, lists, locate, style, validText, walk } from './native-model.mjs'

const index = (i, n) => Number.isInteger(i) && i >= 0 && i < n

function grid(table) {
  check(table.type === 'table', 'expected_table')
  const rows = table.content.map(r => r.content)
  check(rows.every(row => row.length === rows[0].length && row.every(c =>
    (c.attrs?.rowspan ?? 1) === 1 && (c.attrs?.colspan ?? 1) === 1)), 'unsupported_spans')
  return rows
}

export function cell(table, t) {
  const rows = grid(table)
  check(index(t.row, rows.length) && index(t.column, rows[0].length), 'missing_cell')
  return rows[t.row][t.column]
}

function tableEdit(n, o) {
  const rows = grid(n), h = rows.length, w = rows[0].length
  const { row: r, column: c, op } = o
  check((r === undefined || index(r, h)) && (c === undefined || index(c, w)), 'invalid_coordinates')
  const empty = x => ({ type: x.type, attrs: structuredClone(x.attrs ?? {}), content: [{ type: 'paragraph', attrs: fresh() }] })
  if (op === 'insertRow' || op === 'deleteRow') {
    check(r !== undefined)
    if (op === 'insertRow') n.content.splice(r + Number(o.after === true), 0, { type: 'tableRow', content: rows[r].map(empty) })
    else { check(h > 1); n.content.splice(r, 1) }
    return
  }
  if (op === 'insertColumn' || op === 'deleteColumn') {
    check(c !== undefined)
    if (op === 'insertColumn') rows.forEach(row => row.splice(c + Number(o.after === true), 0, empty(row[c])))
    else { check(w > 1); rows.forEach(row => row.splice(c, 1)) }
    return
  }
  const p = o.patch
  check(p && Object.keys(p).length && Object.keys(p).every(k => ['header', 'width', 'backgroundColor'].includes(k)))
  if ('width' in p) check(r === undefined && Number.isInteger(p.width) && p.width >= 30 && p.width <= 1200)
  if ('header' in p) check(typeof p.header === 'boolean')
  if ('backgroundColor' in p) check(p.backgroundColor === null || color(p.backgroundColor))
  const bottom = o.toRow ?? r ?? h - 1, right = o.toColumn ?? c ?? w - 1
  check(index(bottom, h) && bottom >= (r ?? 0) && index(right, w) && right >= (c ?? 0))
  for (let i = r ?? 0;i <= bottom;i++) for (let j = c ?? 0;j <= right;j++) {
    const x = rows[i][j]
    x.attrs ??= {}
    if ('backgroundColor' in p) x.attrs.backgroundColor = p.backgroundColor
    if ('width' in p) x.attrs.colwidth = [p.width]
    if ('header' in p) x.type = p.header ? 'tableHeader' : 'tableCell'
  }
}

function inline(n, o, refs) {
  const runs = n.content ?? []
  check(runs.every(r => r.type === 'text'), 'text_required')
  const text = runs.map(r => r.text).join('')
  const quote = o.quote ?? text
  const start = o.start ?? text.indexOf(quote)
  check(quote && index(start, text.length) && text.startsWith(quote, start) &&
    (o.start !== undefined || start === text.lastIndexOf(quote)), 'ambiguous_text')
  const end = start + quote.length
  check(!/[\udc00-\udfff]/.test(text[start] + (text[end] ?? '')), 'invalid_boundary')
  let offset = 0
  n.content = runs.flatMap(run => {
    const a = Math.max(0, start - offset), b = Math.min(run.text.length, end - offset)
    offset += run.text.length
    if (a >= b) return [run]
    let mid = { ...run, text: run.text.slice(a, b) }
    if (o.op === 'replace') {
      check(validText(o.text) && b - a === quote.length && !run.marks?.some(m => m.type === 'link'), 'split_or_linked')
      mid.text = o.text
    } else if (o.op === 'link' || o.op === 'webLink') {
      const href = o.op === 'webLink' ? o.url : refs.get(o.reference.page_id + '|' + (o.reference.block_id ?? ''))
      check(href && !run.marks?.some(m => ['code', 'link'].includes(m.type)))
      mid.marks = [...(run.marks ?? []), { type: 'link', attrs: { href, target: '_self' } }]
    } else mid = style(mid, o.patch)
    return [...(a ? [{ ...run, text: run.text.slice(0, a) }] : []), mid,
      ...(b < run.text.length ? [{ ...run, text: run.text.slice(b) }] : [])]
  })
}

const tableOps = ['setCellStyle', 'insertRow', 'insertColumn', 'deleteRow', 'deleteColumn']
export const operations = ['insert', 'replace', 'format', 'link', 'webLink', 'image', 'setBlock', 'check', 'convertList', 'move', 'copy', 'remove', 'split', 'join', 'copyStyle', ...tableOps]

function lineEdit(doc, n, parent, o) {
  const i = parent.content.indexOf(n)
  if (o.op === 'copyStyle') {
    const from = locate(doc, o.from).n
    check(lineTypes.includes(from.type) && from.content?.length, 'missing_style')
    const styles = from.content[0].marks?.filter(m => ['bold', 'italic', 'underline', 'strike', 'textStyle', 'highlight'].includes(m.type)) ?? []
    n.attrs.textAlign = from.attrs.textAlign ?? null
    for (const run of n.content ?? []) {
      if (run.type !== 'text') continue
      check(!run.marks?.some(m => m.type === 'code'), 'code_excludes_other_marks')
      run.marks = [...(run.marks ?? []).filter(m => m.type === 'link'), ...styles]
    }
    return
  }
  check(!['listItem', 'taskItem'].includes(parent.type), 'standalone_line_required')
  if (o.op === 'join') {
    const next = parent.content[i + 1]
    check(next?.type === n.type && isId(o.next) && next.attrs?.id === o.next, 'neighbor_required')
    n.content = [...(n.content ?? []), ...(next.content ?? [])]
    parent.content.splice(i + 1, 1)
    return
  }
  const runs = n.content ?? []
  const text = runs.map(r => r.text).join('')
  check(runs.every(r => r.type === 'text') && index(o.start, text.length) && o.start > 0 &&
    !/[\udc00-\udfff]/.test(text[o.start]), 'invalid_boundary')
  const left = [], right = []
  let cursor = 0
  for (const r of runs) {
    const cut = Math.max(0, Math.min(r.text.length, o.start - cursor))
    if (cut) left.push({ ...r, text: r.text.slice(0, cut) })
    if (cut < r.text.length) right.push({ ...r, text: r.text.slice(cut) })
    cursor += r.text.length
  }
  n.content = left
  parent.content.splice(i + 1, 0, { type: n.type, attrs: { ...n.attrs, ...fresh() }, content: right })
}

function place(doc, at, items, resolve) {
  const { position } = at
  let container = doc, i = 0
  if (at.id || at.local_id) {
    const { n, parent } = locate(doc, resolve(at))
    if (position === 'inside') {
      container = n.type === 'table' ? cell(n, at) : n
      check(['tableCell', 'tableHeader', 'blockquote'].includes(container.type), 'invalid_container')
      i = container.content.length
    } else {
      check(['before', 'after'].includes(position))
      container = parent
      i = parent.content.indexOf(n) + Number(position === 'after')
    }
  } else {
    check(['start', 'end'].includes(position))
    if (position === 'end') i = doc.content.length
  }
  check(['doc', 'tableCell', 'tableHeader', 'blockquote', 'listItem', 'taskItem'].includes(container.type))
  check(!['listItem', 'taskItem'].includes(container.type) || i > 0, 'required_first_paragraph')
  container.content.splice(i, 0, ...items)
}

export function edit(original, ops, refs = new Map(), names = {}, sources = new Map(), uploads = new Map()) {
  check(Array.isArray(ops) && ops.length <= 50, 'batch_limit')
  const doc = structuredClone(original)
  doc.content ??= []
  const make = builder(refs, names)
  const resolve = t => t.local_id ? names[t.local_id] : t.id
  for (const o of ops) {
    check(operations.includes(o.op), 'unsupported_action')
    if (o.op === 'image') {
      check(uploads.has(o), 'media_disabled')
      place(doc, o.at, [uploads.get(o)], resolve)
      continue
    }
    if (o.op === 'insert') {
      check(o.blocks.length)
      place(doc, o.at, o.blocks.map(b => make(b)), resolve)
      continue
    }
    const source = o.source_page && o.op === 'copy' ? sources.get(o.source_page) : doc
    check(source, 'invalid_source')
    const { n, parent, path } = locate(source, resolve(o.target ?? o))
    const isLine = lineTypes.includes(n.type)
    if (['split', 'join', 'copyStyle'].includes(o.op)) {
      check(isLine)
      lineEdit(doc, n, parent, o)
    } else if (tableOps.includes(o.op)) tableEdit(n, { ...o, ...(o.target ?? {}), op: o.op, patch: o.patch })
    else if (['format', 'replace', 'link', 'webLink'].includes(o.op)) {
      check(isLine)
      inline(n, o, refs)
    } else if (o.op === 'setBlock') {
      check(isLine)
      if (o.type) {
        check(lineTypes.includes(o.type) && !['taskItem', 'listItem'].includes(parent.type))
        n.type = o.type
        delete n.attrs.level
        if (n.type === 'heading') { check(index(o.level - 1, 6) && Number.isInteger(o.level)); n.attrs.level = o.level }
      }
      if ('align' in o) { check([null, 'left', 'center', 'right'].includes(o.align));n.attrs.textAlign = o.align }
    } else if (o.op === 'check') {
      check(parent.type === 'taskItem' && typeof o.checked === 'boolean')
      ;(parent.attrs ??= {}).checked = o.checked
    } else if (o.op === 'convertList') {
      check(lists.includes(n.type) && lists.includes(o.type))
      n.type = o.type
      delete n.attrs.start
      for (const item of n.content) {
        item.type = o.type === 'taskList' ? 'taskItem' : 'listItem'
        if (item.type === 'taskItem') item.attrs ??= { checked: false }
        else delete item.attrs
      }
    } else {
      const item = ['listItem', 'taskItem'].includes(parent.type) && parent.content[0] === n
      const node = item ? parent : n
      const container = item ? path.at(-2) : parent
      let value = node
      if (o.op === 'copy') {
        value = structuredClone(node)
        walk(value, x => {
          check(x.type !== 'image', 'media_protected')
          if ([...lineTypes, ...lists, 'table'].includes(x.type)) x.attrs = { ...x.attrs, ...fresh() }
          if (o.layout && [...lineTypes, 'codeBlock'].includes(x.type)) x.content = []
          if (o.layout && x.type === 'taskItem') x.attrs = { checked: false }
        })
        if (o.local_id) {
          check(/^[a-z]\w{0,31}$/i.test(o.local_id) && !Object.hasOwn(names, o.local_id))
          names[o.local_id] = (item ? value.content[0] : value).attrs.id
        }
      } else {
        container.content.splice(container.content.indexOf(node), 1)
        if (!container.content.length && item) {
          const owner = path.at(-3)
          owner.content = owner.content.filter(x => x !== container)
          if (!owner.content.length) owner.content = [make({ type: 'paragraph' })]
        } else if (!container.content.length) container.content = [make({ type: 'paragraph' })]
      }
      if (o.op === 'remove') continue
      if (!item) place(doc, o.at, [value], resolve)
      else {
        const dest = locate(doc, resolve(o.at))
        if (o.at.position === 'inside' && dest.n.type === 'table') {
          const target = cell(dest.n, o.at)
          const matches = target.content.filter(child => child.type === container.type)
          check(matches.length <= 1, 'ambiguous_list')
          if (matches.length) matches[0].content.push(value)
          else target.content.push({ type: container.type, attrs: fresh(), content: [value] })
          continue
        }
        const list = dest.path.at(-2)
        check(dest.parent.type === node.type && dest.parent.content[0] === dest.n && list.type === container.type, 'incompatible_item')
        if (o.at.position === 'inside') {
          const children = dest.parent.content.filter(x => x.type === container.type)
          check(children.length <= 1)
          if (children.length) children[0].content.push(value)
          else dest.parent.content.push({ type: container.type, attrs: fresh(), content: [value] })
        } else {
          check(['before', 'after'].includes(o.at.position))
          list.content.splice(list.content.indexOf(dest.parent) + Number(o.at.position === 'after'), 0, value)
        }
      }
    }
    check(JSON.stringify(doc).length < 1500000, 'document_limit')
  }
  const images = d => { const a = [];walk(d, x => { if (x.type === 'image')a.push(JSON.stringify(x)) });return a.sort().join() }
  check(images({ content: [original, ...uploads.values()] }) === images(doc), 'media_protected')
  check(JSON.stringify(doc).length < 1500000, 'document_limit')
  return doc
}
