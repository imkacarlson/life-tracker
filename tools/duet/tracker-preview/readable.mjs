// The approval text: the plain-English list of changes shown in the save_changes prompt.
//
//   write(proposals, pages) turns proposals into text.
//   read(text) turns that text back into proposals.
//
// The text is the only thing sent, there is no hidden JSON. The server reads it, then
// writes it again from the saved page and refuses to save unless both match exactly.
// That is what makes the quoted lines trustworthy: a wrong quote cannot be saved.
//
// Keep the copies in edge/ and tracker-preview/ identical.
import { createHash } from 'node:crypto'
import { need, onlyKeys, showHidden, quote, Reader } from './approval-base.mjs'
import { isSection, isLocalName, standardSection, writeSection, readSectionFooter, readSectionLine } from './sections.mjs'

const TITLE = 'Life Tracker changes'
const DIVIDER = '---'
const FOOTER = 'For the connector only, nothing to review below'
const MARKS = ['bold', 'italic', 'underline', 'strike', 'code']
const LISTS = { bulletList: 'Bullets', orderedList: 'Numbered list', taskList: 'Checklist' }

const checkCode = text => createHash('sha256').update(text).digest('hex').slice(0, 16)

const colorName = c => c === '#67e8f9' ? 'cyan' : c
const COLOR = '(cyan|#[0-9a-fA-F]{6})'
const colorValue = name => name === 'cyan' ? '#67e8f9' : name
// Box shading also says gray. Highlights and inserted tables keep showing #cccccc,
// so texts written by an older copy of this file still match.
const SHADE = '(gray|cyan|#[0-9a-fA-F]{6})'
const shadeName = c => c === '#cccccc' ? 'gray' : colorName(c)
const shadeValue = name => name === 'gray' ? '#cccccc' : colorValue(name)

// ---------------------------------------------------------------------------
// One standard shape per proposal, so equivalent spellings compare as equal.
// ---------------------------------------------------------------------------

function plainRun(run) {
  if (run.break === true) return { break: true }
  onlyKeys(run, ['type', 'text', 'reference', 'highlight', 'color', ...MARKS])
  const out = { text: run.text }
  for (const [key, value] of Object.entries(run)) {
    if (MARKS.includes(key) && value === true) out[key] = true
    if (['highlight', 'color'].includes(key) && value) out[key] = value
  }
  if (run.reference) {
    out.reference = { page_id: run.reference.page_id }
    if (run.reference.block_id) out.reference.block_id = run.reference.block_id
  }
  return out
}

// The editor treats neighbouring unstyled runs as one piece of text, so join them.
function plainRuns(runs) {
  const out = []
  for (const run of (runs ?? []).map(plainRun)) {
    const last = out.at(-1)
    if (last && !last.break && !run.break && Object.keys(last).length === 1 && Object.keys(run).length === 1) last.text += run.text
    else out.push(run)
  }
  return out
}

function plainBlock(b) {
  onlyKeys(b, ['type', 'runs', 'level', 'align', 'local_id', 'items', 'rows', 'blocks', 'text'])
  const out = { type: b.type }
  if (b.local_id) out.local_id = b.local_id
  if (['paragraph', 'heading'].includes(b.type)) {
    if (b.type === 'heading') out.level = b.level
    if (b.align) out.align = b.align
    out.runs = plainRuns(b.runs)
  } else if (LISTS[b.type]) {
    out.items = b.items.map(item => {
      onlyKeys(item, ['runs', 'local_id', 'blocks', 'checked'])
      const next = { runs: plainRuns(item.runs) }
      if (item.local_id) next.local_id = item.local_id
      if (b.type === 'taskList') next.checked = item.checked === true
      if (item.blocks?.length) next.blocks = item.blocks.map(plainBlock)
      return next
    })
  } else if (b.type === 'table') {
    out.rows = b.rows.map(row => row.map(cell => {
      onlyKeys(cell, ['header', 'backgroundColor', 'blocks'])
      const next = { blocks: (cell.blocks ?? [{ type: 'paragraph' }]).map(plainBlock) }
      if (cell.header) next.header = true
      if (cell.backgroundColor) next.backgroundColor = cell.backgroundColor
      return next
    }))
  } else if (b.type === 'blockquote') out.blocks = b.blocks.map(plainBlock)
  else if (b.type === 'codeBlock') out.text = b.text
  else need(b.type === 'horizontalRule', 'unsupported block ' + b.type)
  return out
}

// draft.cjs inserts use inspect-style nodes (content arrays). Convert them to the
// runs/items/rows shape above and back, so both formats share one block layout.
function fromNode(n) {
  onlyKeys(n, ['type', 'id', 'level', 'content'])
  if (['paragraph', 'heading'].includes(n.type)) {
    return { type: n.type, ...(n.type === 'heading' && { level: n.level }), runs: n.content.map(plainRun) }
  }
  if (LISTS[n.type]) {
    return { type: n.type, items: n.content.map(item => ({
      runs: item.content[0].content.map(plainRun),
      ...(n.type === 'taskList' && { checked: item.checked }),
      ...(item.content.length > 1 && { blocks: item.content.slice(1).map(fromNode) })
    })) }
  }
  need(n.type === 'table', 'unsupported block ' + n.type)
  return { type: 'table', rows: n.content.map(row => row.content.map(cell => ({
    blocks: cell.content.map(fromNode),
    ...(cell.type === 'tableHeader' && { header: true }),
    ...(cell.backgroundColor && { backgroundColor: cell.backgroundColor })
  }))) }
}
function toNode(b) {
  const text = runs => runs.map(run => {
    need(!run.break && !run.reference && !run.color && !run.code, 'unsupported text style')
    return { type: 'text', ...run }
  })
  need(!b.local_id && !b.align, 'unsupported block option')
  if (['paragraph', 'heading'].includes(b.type)) {
    return { type: b.type, ...(b.type === 'heading' && { level: b.level }), content: text(b.runs) }
  }
  if (LISTS[b.type]) {
    const task = b.type === 'taskList'
    return { type: b.type, content: b.items.map(item => {
      need(!item.local_id, 'unsupported block option')
      return { type: task ? 'taskItem' : 'listItem', ...(task && { checked: item.checked }),
        content: [{ type: 'paragraph', content: text(item.runs) }, ...(item.blocks ?? []).map(toNode)] }
    }) }
  }
  need(b.type === 'table', 'unsupported block ' + b.type)
  return { type: 'table', content: b.rows.map(row => ({ type: 'tableRow', content: row.map(cell => ({
    type: cell.header ? 'tableHeader' : 'tableCell',
    ...(cell.backgroundColor && { backgroundColor: cell.backgroundColor }),
    content: cell.blocks.map(toNode)
  })) })) }
}

// Fields each document operation may use. Anything else is refused, never hidden.
const FIELDS = {
  insert: ['at', 'blocks'], image: ['at', 'png'], replace: ['quote', 'start', 'text'],
  link: ['quote', 'start', 'reference'], webLink: ['quote', 'start', 'url'],
  format: ['quote', 'start', 'patch'], setBlock: ['type', 'level', 'align'], check: ['checked'],
  move: ['at'], copy: ['at', 'layout', 'local_id', 'source_page', 'source_version'], copyStyle: ['from'],
  setCellStyle: ['patch'] // target: {id: table ID, row, column}, zero-based. patch: {backgroundColor}, null clears.
}
function plainPlace(t) {
  onlyKeys(t, ['position', 'id', 'local_id', 'row', 'column'])
  return Object.fromEntries(['position', 'id', 'local_id', 'row', 'column']
    .filter(k => t[k] !== undefined).map(k => [k, t[k]]))
}
function plainOperation(o) {
  need(Object.hasOwn(FIELDS, o.op), 'unsupported operation ' + o.op)
  const out = { op: o.op }
  const targeted = !['insert', 'image'].includes(o.op)
  if (targeted) {
    // A copy's own local_id names the copy, so it is not part of the target.
    out.target = plainPlace(o.target ?? { id: o.id, ...(o.op !== 'copy' && { local_id: o.local_id }) })
    need(!out.target.position && !!out.target.id !== !!out.target.local_id, 'one target required')
  }
  onlyKeys(o, ['op', ...(targeted ? ['target', 'id', 'local_id'] : []), ...FIELDS[o.op]])
  for (const key of FIELDS[o.op]) {
    const value = o[key]
    if (value === undefined) continue
    if (key === 'at') out.at = plainPlace(value)
    else if (key === 'blocks') out.blocks = value.map(plainBlock)
    else if (key === 'reference') out.reference = plainRun({ reference: value }).reference
    else if (key === 'patch' && o.op === 'setCellStyle') {
      onlyKeys(value, ['backgroundColor'])
      need(value.backgroundColor === null || /^#[0-9a-f]{6}$/i.test(value.backgroundColor), 'a box needs a #rrggbb color, or null to clear it')
      out.patch = { backgroundColor: value.backgroundColor }
    } else if (key === 'patch') out.patch = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, v || false]))
    else if (key === 'layout') { if (value) out.layout = true }
    else out[key] = value
  }
  need(out.start === undefined || out.quote !== undefined, 'start needs a quote')
  if (o.op === 'setCellStyle') {
    need(out.patch && Number.isInteger(out.target.row) && Number.isInteger(out.target.column), 'shading needs a row, a column and a color')
  }
  return out
}

function plainEdit(o) {
  const out = { ...o, op: o.op ?? 'edit' }
  if (out.op === 'insert_blocks') out.blocks = o.blocks.map(b => toNode(fromNode(b)))
  if (out.op === 'add') {
    delete out.new_id // Both sides derive the same ID, see changes.cjs.
    if (!out.checked) delete out.checked
  }
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key]
  return out
}

// Drop hashes, generated IDs and settings that match the page already.
export function standard(p, page, tree) {
  if (isSection(p)) return standardSection(p, tree)
  if (p.format === 'tracker-review-2') {
    return { format: p.format, page_id: p.page_id, updated_at: p.updated_at, edits: p.edits.map(plainEdit) }
  }
  need(p.format === 'document-1', 'unknown format')
  onlyKeys(p, ['format', 'revision', 'page_id', 'updated_at', 'create', 'title', 'section_id', 'new_section', 'operations'])
  const out = { format: p.format }
  if (p.create) out.create = true
  else Object.assign(out, { page_id: p.page_id, updated_at: p.updated_at })
  if (p.title !== undefined && (p.create || p.title !== page?.title)) out.title = p.title
  if (p.section_id !== undefined && (p.create || p.section_id !== page?.section_id)) out.section_id = p.section_id
  if (p.new_section !== undefined) {
    need(isLocalName(p.new_section) && p.section_id === undefined, 'use either section_id or new_section')
    out.new_section = p.new_section
  }
  out.operations = (p.operations ?? []).map(plainOperation)
  return out
}

// ---------------------------------------------------------------------------
// Describing existing lines. Works on inspect output and on stored editor nodes.
// ---------------------------------------------------------------------------

const idOf = n => n.attrs?.id ?? n.id
const textOf = n => n.type === 'text' ? n.text : n.type === 'hardBreak' ? '\n' : (n.content ?? []).map(textOf).join('')
function find(docs, id) {
  const search = (n, parent) => {
    if (idOf(n) === id) return { n, parent }
    for (const child of n.content ?? []) {
      const hit = search(child, n)
      if (hit) return hit
    }
  }
  for (const blocks of docs ?? []) {
    const hit = search({ content: blocks })
    if (hit) return hit
  }
  need(false, 'a changed line is missing from the supplied page exports')
}
function firstText(n) {
  if (['paragraph', 'heading'].includes(n.type)) return textOf(n).trim()
  for (const child of n.content ?? []) {
    const text = firstText(child)
    if (text) return text
  }
  return ''
}
function shorten(text) {
  const letters = [...text.trim().replace(/\s+/g, ' ')]
  return quote(letters.length > 80 ? letters.slice(0, 77).join('') + '...' : letters.join(''))
}
function describe(n) {
  if (['paragraph', 'heading'].includes(n.type)) return textOf(n).trim() ? shorten(textOf(n)) : 'a blank line'
  if (n.type === 'table') return 'the table starting ' + shorten(firstText(n))
  if (LISTS[n.type]) return 'the list starting ' + shorten(firstText(n))
  return 'a block'
}
// The ASAP box under "December 29, 2026". Names a table cell by its first line and the
// heading above it. Boxes that would read the same also get their position.
function describeBox(docs, t) {
  const { n: table } = find(docs, t.id)
  const target = table.type === 'table' && table.content[t.row]?.content[t.column]
  need(target, 'no such table box')
  const holds = n => n === table || (n.content ?? []).some(holds)
  const blocks = docs.find(d => d.some(holds)), at = blocks.findIndex(holds)
  const isTitle = n => n.type === 'heading' && textOf(n).trim() !== ''
  const above = blocks.slice(0, at).findLastIndex(isTitle)
  const below = blocks.findIndex((n, i) => i > at && isTitle(n))
  const tables = []
  const collect = n => { if (n.type === 'table') tables.push(n); (n.content ?? []).forEach(collect) }
  blocks.slice(above + 1, below < 0 ? undefined : below).forEach(collect)
  const name = cell => {
    const text = firstText(cell)
    if (!text) return 'the box with no text'
    return `the ${/^[A-Za-z0-9]{1,30}$/.test(text) ? text : shorten(text)} box`
  }
  const twins = tables.flatMap(x => x.content).flatMap(row => row.content).filter(cell => name(cell) === name(target))
  return name(target) +
    (twins.length > 1 ? ` at row ${t.row + 1}, column ${t.column + 1} of table ${tables.indexOf(table) + 1}` : '') +
    (above < 0 ? '' : ' under ' + shorten(textOf(blocks[above])))
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const escapeRun = s => showHidden(s.replace(/[\\{}|]/g, '\\$&'))
function writeRuns(runs, ref) {
  let out = '', lastPlain = false
  for (const run of runs) {
    if (run.break) { out += '{line break}'; lastPlain = false; continue }
    const styles = Object.entries(run).filter(([k]) => k !== 'text').map(([k, v]) => {
      if (k === 'reference') return 'link ' + ref.link(v)
      return k === 'highlight' || k === 'color' ? k + ' ' + colorName(v) : k
    })
    if (styles.length) out += '{' + escapeRun(run.text) + '|' + styles.join(', ') + '}'
    else out += (lastPlain ? '{}' : '') + escapeRun(run.text)
    lastPlain = !styles.length
  }
  // {} marks the end when a trailing space (or nothing) would be invisible.
  return !out || /\s$/.test(out) ? out + '{}' : out
}

function writeBlocks(blocks, ref, indent) {
  return blocks.flatMap(b => {
    const options = [b.align && 'align ' + b.align, b.local_id && 'named ' + b.local_id].filter(Boolean)
    const suffix = options.length ? ' (' + options.join(', ') + ')' : ''
    if (b.type === 'horizontalRule') return [indent + 'Divider line']
    if (b.type === 'codeBlock') return [indent + 'Code: ' + quote(b.text)]
    if (b.type === 'blockquote') return [indent + 'Quote:', ...writeBlocks(b.blocks, ref, indent + '  ')]
    if (b.type === 'paragraph' && !b.runs.length) return [indent + 'Blank line' + suffix]
    if (b.type === 'paragraph') return [indent + 'Text' + suffix + ': ' + writeRuns(b.runs, ref)]
    if (b.type === 'heading') return [indent + 'Heading ' + b.level + suffix + ': ' + writeRuns(b.runs, ref)]
    if (b.type === 'table') {
      return [indent + 'Table' + suffix + ':', ...b.rows.flatMap((row, r) => row.flatMap((cell, c) => {
        const look = [cell.header && 'header', cell.backgroundColor && 'shaded ' + colorName(cell.backgroundColor)].filter(Boolean)
        return [`${indent}  Row ${r + 1}${row.length > 1 ? ', column ' + (c + 1) : ''}${look.length ? ' (' + look.join(', ') + ')' : ''}:`,
          ...writeBlocks(cell.blocks, ref, indent + '    ')]
      }))]
    }
    return [indent + LISTS[b.type] + suffix + ':', ...b.items.flatMap((item, i) => {
      const bullet = b.type === 'taskList' ? (item.checked ? '[x] ' : '[ ] ') : b.type === 'orderedList' ? i + 1 + '. ' : '- '
      const name = item.local_id ? '{named ' + item.local_id + '}' : ''
      return [indent + '  ' + bullet + name + writeRuns(item.runs, ref),
        ...writeBlocks(item.blocks ?? [], ref, indent + '    ')]
    })]
  })
}

function pngSize(b64) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  return `PNG, ${view.getUint32(16)}x${view.getUint32(20)}, ${Math.ceil(bytes.length / 1024)} KB`
}

// pages: Map of page id -> {title, section_id, docs: [blocks, ...]}. docs are searched in
// order, so put the page as it is now first. A line added in the same batch is found in the
// second one, the page after the changes.
// tree: the list_sections result, only needed when the batch changes sections. Section
// changes come first, so a page can be put in a section created above it.
export function write(proposals, pages, tree) {
  need(Array.isArray(proposals) && proposals.length > 0, 'nothing to save')
  const newSections = new Map()
  const footer = [], numbers = new Map(), images = []
  const pageOf = id => {
    need(typeof pages.get(id)?.title === 'string', 'missing page export')
    return pages.get(id)
  }
  const number = definition => {
    if (!numbers.has(definition)) numbers.set(definition, numbers.size + 1)
    return '#' + numbers.get(definition)
  }
  const parts = proposals.map((input, i) => {
    if (isSection(input)) {
      need(i === 0 || isSection(proposals[i - 1]), 'list section changes before pages')
      if (input.create) {
        need(!newSections.has(input.local_id), 'two new sections share a name')
        newSections.set(input.local_id, input.title)
      }
      const { line, footer: definition } = writeSection(input, tree)
      footer.push(definition)
      return line
    }
    const page = input.page_id ? pageOf(input.page_id) : undefined
    const p = standard(input, page)
    const linked = new Map()
    const ref = { link(r) {
      const title = pageOf(r.page_id).title
      const n = number((r.block_id ? r.block_id + ' on ' : 'page ') + r.page_id)
      if (!linked.has(title)) linked.set(title, new Set())
      linked.get(title).add(n)
      return n
    } }
    // "Call back" (#2): the words are for people, #2 finds the exact line.
    function line(t, extra = '', from, nested) {
      const cell = t.row !== undefined || t.column !== undefined ? `row ${t.row + 1}, column ${t.column + 1} of ` : ''
      if (t.local_id) return `${cell}the new item (${number('new ' + t.local_id + extra)})`
      const { n, parent } = find((from ? pageOf(from) : page)?.docs, t.id)
      const more = nested && ['listItem', 'taskItem'].includes(parent?.type) && parent.content[0] === n && parent.content.length > 1
      return `${cell}${describe(n)} (${number(t.id + extra)})${more ? ' and everything nested under it' : ''}`
    }
    // Quoted words in a line. Skip repeating the line when the words are all of it.
    function words(text, t, extra) {
      if (!t.local_id && textOf(find(page?.docs, t.id).n) === text) return `${quote(text)} (${number(t.id + extra)})`
      return `${quote(text)} in ${line(t, extra)}`
    }
    const at = a => ['start', 'end'].includes(a.position) ? `at the ${a.position} of the page` : `${a.position} ${line(a)}`

    function edit(o) {
      const t = { id: o.id }, run = o.run === undefined ? '' : ' run ' + o.run
      switch (o.op) {
        case 'add': return `Add ${quote(o.text)}${o.date === undefined ? '' : ' with date ' + quote(o.date)}${o.checked ? ', checked off,' : ''} ${o.position} ${line(t)}`
        case 'remove': return `Remove ${quote(o.from)} (${number(o.id)})`
        case 'move': {
          const tail = line(t, '', undefined, true).endsWith(' and everything nested under it') ? ' and everything nested under it' : ''
          return `Move ${quote(o.from)} (${number(o.id)})${tail} ${o.position} ${line({ id: o.anchor })}`
        }
        case 'check': return `${o.to ? 'Check off' : 'Uncheck'} ${line(t)}`
        case 'date': return o.from === undefined ? `Add date ${quote(o.to)} to ${line(t)}`
          : `Change date ${words(o.from, t, run)} to ${quote(o.to)}`
        case 'edit': {
          const styles = [
            o.strike !== undefined && (o.strike ? 'cross out' : 'remove crossing out'),
            o.underline !== undefined && (o.underline ? 'underline' : 'remove underline')].filter(Boolean)
          need(o.to !== undefined || styles.length, 'empty edit')
          if (o.to !== undefined) return `Change ${words(o.from, t, run)} to ${[quote(o.to), ...styles].join(', ')}`
          if (styles.length > 1) return `Restyle ${words(o.from, t, run)}: ${styles.join(', ')}`
          const verb = styles[0][0].toUpperCase() + styles[0].slice(1)
          return `${verb}${verb.startsWith('Remove') ? ' from' : ''} ${words(o.from, t, run)}`
        }
        case 'insert_blocks': return [`Insert ${at({ position: o.position, id: o.id })}:`, ...writeBlocks(o.blocks.map(fromNode), ref, '   ')].join('\n')
      }
      need(false, 'unsupported edit ' + o.op)
    }
    function operation(o) {
      const t = o.target, extra = o.start === undefined ? '' : ' start ' + o.start
      const where = () => o.quote === undefined ? 'all of ' + line(t) : words(o.quote, t, extra)
      switch (o.op) {
        case 'insert': return [`Insert ${at(o.at)}:`, ...writeBlocks(o.blocks, ref, '   ')].join('\n')
        case 'image': images.push(o.png); return `Insert image ${images.length} (${pngSize(o.png)}) ${at(o.at)}`
        case 'replace': return `Change ${where()} to ${quote(o.text)}`
        case 'link': return `Link ${where()} to ${ref.link(o.reference)}`
        case 'webLink': return `Link ${where()} to web address ${quote(o.url)}`
        case 'format': return `Format ${where()} as ${Object.entries(o.patch).map(([k, v]) =>
          v === false ? 'no ' + k : v === true ? k : k + ' ' + colorName(v)).join(', ')}`
        case 'setBlock': return `Set ${line(t)} to ${[o.type && (o.type === 'heading' ? 'heading ' + o.level : 'normal text'),
          o.align !== undefined && 'align ' + (o.align ?? 'default')].filter(Boolean).join(', ')}`
        case 'check': return `${o.checked ? 'Check off' : 'Uncheck'} ${line(t)}`
        case 'move': return `Move ${line(t, '', undefined, true)} ${at(o.at)}`
        case 'setCellStyle': {
          const color = o.patch.backgroundColor
          const box = t.local_id ? `row ${t.row + 1}, column ${t.column + 1} of the new item` : describeBox(page?.docs, t)
          const key = number(`${t.local_id ? 'new ' + t.local_id : t.id} row ${t.row + 1}, column ${t.column + 1}`)
          return color === null ? `Clear the shading of ${box} (${key})` : `Shade ${box} ${shadeName(color)} (${key})`
        }
        case 'copyStyle': return `Copy the styling of ${line({ id: o.from })} onto ${line(t)}`
        case 'copy': {
          const version = o.source_page ? ` on ${o.source_page} version ${o.source_version}` : ''
          return `Copy ${line(t, version, o.source_page, true)}${o.source_page ? ' from page ' + quote(pageOf(o.source_page).title) : ''} ${at(o.at)}` +
            `${o.layout ? ', layout only' : ''}${o.local_id ? ', named ' + o.local_id : ''}`
        }
      }
    }
    const changes = []
    if (!p.create && p.title !== undefined) changes.push('Rename the page to ' + quote(p.title))
    if (!p.create && p.section_id !== undefined) changes.push(`Move the page to a different section (${number(p.section_id)})`)
    if (p.new_section) need(newSections.has(p.new_section), 'the batch does not create section ' + p.new_section)
    const newSection = p.new_section && 'new section ' + quote(newSections.get(p.new_section))
    if (!p.create && newSection) changes.push('Move the page to ' + newSection)
    changes.push(...(p.edits?.map(edit) ?? p.operations.map(operation)))
    need(changes.length, 'nothing to save')
    const kind = (p.edits ? 'line edits' : 'page operations') + (p.new_section ? ' in new section ' + p.new_section : '')
    footer.push(p.create ? `New page: ${kind}` : `Page: ${p.page_id} version ${p.updated_at}, ${kind}`)
    return [
      p.create ? `New page: ${quote(p.title)} in ${newSection || `section (${number(p.section_id)})`}` : 'Page: ' + quote(page.title),
      ...changes.map((c, i) => `${i + 1}. ${c}`),
      ...[...linked].map(([title, ns]) => `Links go to page ${quote(title)}: ${[...ns].join(', ')}`)
    ].join('\n\n')
  })
  const body = [TITLE, ...parts].join('\n\n') + '\n\n' + [DIVIDER, FOOTER, ...footer,
    ...[...numbers].map(([definition, n]) => `#${n}: ${definition}`),
    ...images.map((png, i) => `Image ${i + 1}: ${png}`)].join('\n') + '\n'
  return body + 'Check: ' + checkCode(body)
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function readRuns(r, refs) {
  const runs = []
  const TEXT = '(?:[^\\\\{}|]|\\\\u[0-9a-f]{4}|\\\\[\\\\{}|])+'
  const clean = s => s.replace(/\\(?:u([0-9a-f]{4})|(.))/g, (_, hex, c) => hex ? String.fromCharCode(parseInt(hex, 16)) : c)
  while (r.at < r.text.length) {
    if (r.take('\\{\\}')) continue
    if (r.take('\\{line break\\}')) { runs.push({ break: true }); continue }
    const plain = r.take(TEXT)
    if (plain) { runs.push({ text: clean(plain[0]) }); continue }
    r.must('\\{')
    const run = { text: clean(r.must(TEXT)[0]) }
    r.must('\\|')
    do {
      const link = r.take('link (#\\d+)'), color = !link && r.take('(highlight|color) ' + COLOR)
      if (link) run.reference = refs.link(link[1])
      else if (color) run[color[1]] = colorValue(color[2])
      else run[r.must(MARKS.join('|'))[0]] = true
    } while (r.take(', '))
    r.must('\\}')
    runs.push(run)
  }
  return runs
}

// Indentation shows what belongs to what, two spaces per level.
function readBlocks(lines, refs, indent) {
  const blocks = []
  const depth = s => s.match(/^ */)[0].length
  const inside = (i, d) => { let j = i + 1; while (j < lines.length && depth(lines[j]) > d) j++; return j }
  for (let i = 0; i < lines.length;) {
    need(depth(lines[i]) === indent, 'unexpected indentation')
    const next = inside(i, indent), children = lines.slice(i + 1, next)
    const r = new Reader(lines[i].slice(indent))
    const options = b => {
      if (r.take(' \\(')) {
        do {
          const align = r.take('align (left|center|right)')
          if (align) b.align = align[1]
          else b.local_id = r.must('named (\\w+)')[1]
        } while (r.take(', '))
        r.must('\\)')
      }
      return b
    }
    let b, m, list
    if (r.take('Divider line$')) b = { type: 'horizontalRule' }
    else if (r.take('Code: ')) { b = { type: 'codeBlock', text: r.quote() }; r.end() }
    else if (r.take('Quote:$')) b = { type: 'blockquote', blocks: readBlocks(children, refs, indent + 2) }
    else if (r.take('Blank line')) { b = options({ type: 'paragraph', runs: [] }); r.end() }
    else if (r.take('Text')) { b = options({ type: 'paragraph' }); r.must(': '); b.runs = readRuns(r, refs) }
    else if ((m = r.take('Heading ([1-6])'))) { b = options({ type: 'heading', level: Number(m[1]) }); r.must(': '); b.runs = readRuns(r, refs) }
    else if (r.take('Table')) {
      b = options({ type: 'table', rows: [] })
      r.must(':$')
      for (let k = 0; k < children.length;) {
        need(depth(children[k]) === indent + 2, 'unexpected indentation')
        let j = k + 1
        while (j < children.length && depth(children[j]) > indent + 2) j++
        const c = new Reader(children[k].slice(indent + 2)), cell = {}
        const column = c.must('Row \\d+(?:, column (\\d+))?')[1] ?? '1'
        if (c.take(' \\(')) {
          if (c.take('header')) { cell.header = true; c.take(', ') }
          const shade = c.take('shaded ' + COLOR)
          if (shade) cell.backgroundColor = colorValue(shade[1])
          c.must('\\)')
        }
        c.must(':$')
        cell.blocks = readBlocks(children.slice(k + 1, j), refs, indent + 4)
        if (column === '1') b.rows.push([])
        need(b.rows.length, 'missing first column')
        b.rows.at(-1).push(cell)
        k = j
      }
    } else {
      list = Object.entries(LISTS).find(([, label]) => r.take(label))
      need(list, 'unknown block')
      b = options({ type: list[0], items: [] })
      r.must(':$')
      for (let k = 0; k < children.length;) {
        need(depth(children[k]) === indent + 2, 'unexpected indentation')
        let j = k + 1
        while (j < children.length && depth(children[j]) > indent + 2) j++
        const c = new Reader(children[k].slice(indent + 2)), item = {}
        const bullet = c.must({ taskList: '\\[([ x])\\] ', orderedList: '\\d+\\. ', bulletList: '- ' }[b.type])
        if (b.type === 'taskList') item.checked = bullet[1] === 'x'
        const name = c.take('\\{named (\\w+)\\}')
        if (name) item.local_id = name[1]
        item.runs = readRuns(c, refs)
        if (j > k + 1) item.blocks = readBlocks(children.slice(k + 1, j), refs, indent + 4)
        b.items.push(item)
        k = j
      }
    }
    need(b.type === 'blockquote' || b.type === 'table' || list || !children.length, 'unexpected indentation')
    blocks.push(b)
    i = next
  }
  return blocks
}

const NESTED = '(?: and everything nested under it)?'
function readChange(first, body, refs, images, edits) {
  const r = new Reader(first)
  const id = () => refs.line(r.must(' \\((#\\d+)\\)')[1])
  function line() {
    const cell = r.take('row (\\d+), column (\\d+) of ')
    if (!r.take('the new item|a blank line|a block')) { r.take('the (?:table|list) starting '); r.quote() }
    const t = id()
    r.take(NESTED)
    if (cell) Object.assign(t, { row: cell[1] - 1, column: cell[2] - 1 })
    return t
  }
  function words() {
    const text = r.quote()
    return { text, ...(r.take(' in ') ? line() : id()) }
  }
  function at() {
    const edge = r.take(' at the (start|end) of the page')
    if (edge) return { position: edge[1] }
    const position = r.must(' (before|after|inside) ')[1]
    return { position, ...line() }
  }
  const spot = ({ id, local_id, row, column }) =>
    Object.fromEntries(Object.entries({ id, local_id, row, column }).filter(([, v]) => v !== undefined))
  const optional = (key, value) => value === undefined ? {} : { [key]: value }
  function change() {
    if (r.take('Insert image ')) {
      const n = r.must('(\\d+) \\([^)]*\\)')[1]
      need(images.has(n), 'missing image')
      return { op: 'image', at: at(), png: images.get(n) }
    }
    if (r.take('Insert')) {
      const where = at()
      r.must(':$')
      const blocks = readBlocks(body, refs, 3)
      return edits ? { op: 'insert_blocks', ...where, blocks: blocks.map(toNode) } : { op: 'insert', at: where, blocks }
    }
    const checked = r.take('Check off |Uncheck ')
    if (checked) {
      const to = checked[0] === 'Check off ', t = line()
      return edits ? { op: 'check', id: t.id, from: !to, to } : { op: 'check', target: spot(t), checked: to }
    }
    if (edits) {
      if (r.take('Add date ')) { const to = r.quote(); r.must(' to '); return { op: 'date', id: line().id, to } }
      if (r.take('Add ')) {
        const text = r.quote(), date = r.take(' with date ') ? r.quote() : undefined
        const done = r.take(', checked off,')
        const position = r.must(' (before|after) ')[1]
        return { op: 'add', id: line().id, position, text, ...optional('date', date), ...(done && { checked: true }) }
      }
      const single = r.take('(Cross out|Remove crossing out from|Underline|Remove underline from) ')
      if (single) {
        const w = words()
        return { op: 'edit', id: w.id, run: w.run, from: w.text, [single[1].includes('nderline') ? 'underline' : 'strike']: !single[1].startsWith('Remove') }
      }
      const styles = out => {
        do {
          const m = r.must('(cross out|remove crossing out)|underline|remove underline')
          out[m[1] ? 'strike' : 'underline'] = !m[0].startsWith('remove')
        } while (r.take(', '))
        return out
      }
      if (r.take('Restyle ')) { const w = words(); r.must(': '); return styles({ op: 'edit', id: w.id, run: w.run, from: w.text }) }
      if (r.take('Remove ')) { const w = words(); return { op: 'remove', id: w.id, from: w.text } }
      if (r.take('Move ')) {
        const from = r.quote(), t = id()
        r.take(NESTED)
        const position = r.must(' (before|after) ')[1]
        return { op: 'move', id: t.id, from, anchor: line().id, position }
      }
      const op = r.must('Change (date )?')[1] ? 'date' : 'edit', w = words(), out = { op, id: w.id, run: w.run, from: w.text }
      r.must(' to ')
      out.to = r.quote()
      return op === 'edit' && r.take(', ') ? styles(out) : out
    }
    const where = () => {
      if (r.take('all of ')) return { target: spot(line()) }
      const w = words()
      return { target: spot(w), quote: w.text, ...optional('start', w.start) }
    }
    if (r.take('Change ')) { const w = where(); r.must(' to '); return { op: 'replace', ...w, text: r.quote() } }
    if (r.take('Link ')) {
      const w = where()
      if (r.take(' to web address ')) return { op: 'webLink', ...w, url: r.quote() }
      return { op: 'link', ...w, reference: refs.link(r.must(' to (#\\d+)')[1]) }
    }
    if (r.take('Format ')) {
      const w = where(), patch = {}
      r.must(' as ')
      do {
        const color = r.take('(highlight|color) ' + COLOR)
        if (color) { patch[color[1]] = colorValue(color[2]); continue }
        const m = r.must('(no )?(' + [...MARKS, 'highlight', 'color'].join('|') + ')')
        patch[m[2]] = !m[1]
      } while (r.take(', '))
      return { op: 'format', ...w, patch }
    }
    const shading = r.take('Shade |Clear the shading of ')
    if (shading) {
      // The words describe the box, the reference finds it. write() proves they agree.
      if (!r.take('row \\d+, column \\d+ of the new item|the box with no text|the [A-Za-z0-9]+ box')) {
        r.must('the '); r.quote(); r.must(' box')
      }
      r.take(' at row \\d+, column \\d+ of table \\d+')
      if (r.take(' under ')) r.quote()
      const backgroundColor = shading[0] === 'Shade ' ? shadeValue(r.must(' ' + SHADE)[1]) : null
      return { op: 'setCellStyle', target: refs.cell(r.must(' \\((#\\d+)\\)')[1]), patch: { backgroundColor } }
    }
    if (r.take('Set ')) {
      const out = { op: 'setBlock', target: spot(line()) }
      r.must(' to ')
      do {
        const m = r.must('heading ([1-6])|normal text|align (left|center|right|default)')
        if (m[1]) Object.assign(out, { type: 'heading', level: Number(m[1]) })
        else if (m[2]) out.align = m[2] === 'default' ? null : m[2]
        else out.type = 'paragraph'
      } while (r.take(', '))
      return out
    }
    if (r.take('Move ')) return { op: 'move', target: spot(line()), at: at() }
    if (r.take('Copy the styling of ')) { const from = line().id; r.must(' onto '); return { op: 'copyStyle', target: spot(line()), from } }
    r.must('Copy ')
    const t = line()
    if (r.take(' from page ')) r.quote()
    const out = { op: 'copy', target: spot(t), at: at() }
    if (t.page) Object.assign(out, { source_page: t.page, source_version: t.version })
    if (r.take(', layout only')) out.layout = true
    const name = r.take(', named (\\w+)')
    if (name) out.local_id = name[1]
    return out
  }
  const out = change()
  r.end()
  need(!body.length || out.blocks, 'unexpected extra lines')
  return out
}

export const isApprovalText = text => text.trimStart().startsWith(TITLE)

// Returns {proposals, check}. Reading alone proves nothing: the caller must write() the
// result again and compare it with tidy(text) before saving.
export const tidy = text => text.replace(/\r\n/g, '\n').trim()
export function read(input) {
  const text = tidy(input), lines = text.split('\n')
  const check = /^Check: ([0-9a-f]{16})$/.exec(lines.at(-1))?.[1]
  need(check && checkCode(text.slice(0, text.lastIndexOf('Check: '))) === check, 'text was altered, send it exactly as generated')
  const split = lines.indexOf(DIVIDER)
  need(lines[0] === TITLE && split > 0 && lines[split + 1] === FOOTER, 'unknown layout')

  const definitions = new Map(), images = new Map(), headers = []
  for (const line of lines.slice(split + 2, -1)) {
    let m
    if ((m = /^(#\d+): (.+)$/.exec(line))) definitions.set(m[1], m[2])
    else if ((m = /^Image (\d+): (.+)$/.exec(line))) images.set(m[1], m[2])
    else {
      const section = readSectionFooter(line)
      if (section) { headers.push({ section }); continue }
      m = /^(?:New page: |Page: (\S+) version (\S+), )(line edits|page operations)(?: in new section (\w+))?$/.exec(line)
      need(m && !(m[4] && m[3] === 'line edits'), 'unknown footer line')
      headers.push({ page_id: m[1], updated_at: m[2], edits: m[3] === 'line edits', new_section: m[4] })
    }
  }
  const define = (key, pattern) => {
    const m = pattern.exec(definitions.get(key) ?? '')
    need(m, 'unknown reference ' + key)
    return m
  }
  const refs = {
    line(key) {
      const fresh = /^new (\w+)(?: start (\d+))?$/.exec(definitions.get(key) ?? '')
      if (fresh) return { local_id: fresh[1], ...(fresh[2] && { start: Number(fresh[2]) }) }
      const m = define(key, /^([0-9a-f-]{36})(?: (run|start) (\d+)| on (\S+) version (\S+))?$/i)
      return { id: m[1], ...(m[2] && { [m[2]]: Number(m[3]) }), ...(m[4] && { page: m[4], version: m[5] }) }
    },
    cell(key) {
      const m = define(key, /^(?:new (\w+)|([0-9a-f-]{36})) row (\d+), column (\d+)$/i)
      return { ...(m[1] ? { local_id: m[1] } : { id: m[2] }), row: m[3] - 1, column: m[4] - 1 }
    },
    link(key) {
      const m = define(key, /^(?:page (\S+)|(\S+) on (\S+))$/)
      return m[1] ? { page_id: m[1] } : { page_id: m[3], block_id: m[2] }
    }
  }

  const proposals = []
  let current, block
  const finish = () => {
    if (!block) return
    const { first, body } = block
    block = undefined
    const rename = /^Rename the page to (".*")$/.exec(first)
    const section = /^Move the page to a different section \((#\d+)\)$/.exec(first)
    const toNew = /^Move the page to new section ".*"$/.test(first)
    if (!current.edits && toNew) need(current.new_section, 'unknown new section')
    else if (!current.edits && rename) current.title = JSON.parse(rename[1])
    else if (!current.edits && section) current.section_id = refs.line(section[1]).id
    else (current.edits ?? current.operations).push(readChange(first, body, refs, images, !!current.edits))
  }
  for (const line of lines.slice(1, split)) {
    if (!line) continue
    const page = /^(New page|Page): (.*)$/.exec(line), item = /^\d+\. (.*)$/.exec(line)
    if (/^(New|Move|Rename) section: /.test(line)) {
      finish()
      const h = headers[proposals.length]
      need(h?.section, 'sections do not match')
      proposals.push(readSectionLine(line, h.section))
      current = undefined
    } else if (page) {
      finish()
      const h = headers[proposals.length]
      need(h && !h.section && !h.page_id === (page[1] === 'New page'), 'pages do not match')
      if (h.page_id) current = { format: h.edits ? 'tracker-review-2' : 'document-1', page_id: h.page_id, updated_at: h.updated_at }
      else {
        const r = new Reader(page[2])
        const title = r.quote()
        current = { format: 'document-1', create: true, title }
        if (h.new_section) { r.must(' in new section '); r.quote(); r.end() }
        else current.section_id = refs.line(r.must(' in section \\((#\\d+)\\)$')[1]).id
      }
      if (h.new_section) current.new_section = h.new_section
      current[h.edits ? 'edits' : 'operations'] = []
      proposals.push(current)
    } else if (line.startsWith('Links go to page ')) finish()
    else if (item) { need(current, 'missing page'); finish(); block = { first: item[1], body: [] } }
    else { need(block, 'unexpected line'); block.body.push(line) }
  }
  finish()
  need(proposals.length && proposals.length === headers.length, 'pages do not match')
  return { proposals, check }
}

// Every other page the text mentions: link destinations and copy sources.
export function mentioned(proposals) {
  const ids = new Set()
  const visit = x => {
    if (!x || typeof x !== 'object') return
    if (x.reference?.page_id) ids.add(x.reference.page_id)
    if (x.source_page) ids.add(x.source_page)
    Object.values(x).forEach(visit)
  }
  visit(proposals)
  return [...ids]
}
