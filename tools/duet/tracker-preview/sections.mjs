// Section changes: create a section, move one (with its pages) to another notebook, rename one.
//
//   {format:'section-1', create:true, local_id:'tv', title:'TV Shows', notebook_id}
//   {format:'section-1', section_id, updated_at, notebook_id?, title?}
//
// local_id is a short name for the new section. A page in the same batch uses it as
// new_section:'tv' instead of a section_id. "tree" is the list_sections result.
// Keep the copies in edge/ and tracker-preview/ identical.
import { check, isId, validText } from './native-model.mjs'
import { need, onlyKeys, quote, Reader } from './approval-base.mjs'

const FORMAT = 'section-1'
export const isSection = p => p?.format === FORMAT
export const isLocalName = x => typeof x === 'string' && /^\w{1,40}$/.test(x)

function lookUp(tree) {
  need(Array.isArray(tree?.notebooks), 'the list_sections result is missing')
  return {
    notebook(id) {
      const hit = tree.notebooks.find(n => n.id === id)
      need(hit, 'unknown notebook')
      return hit
    },
    section(id) {
      const notebook = tree.notebooks.find(n => n.sections.some(s => s.id === id))
      need(notebook, 'unknown section')
      return { notebook, section: notebook.sections.find(s => s.id === id) }
    }
  }
}

// One standard shape, without settings that already match the section.
export function standardSection(p, tree) {
  onlyKeys(p, ['format', 'create', 'local_id', 'title', 'notebook_id', 'section_id', 'updated_at'])
  need(p.title === undefined || validText(p.title) && p.title.trim() === p.title && p.title.length <= 200, 'invalid section title')
  need(p.notebook_id === undefined || isId(p.notebook_id), 'invalid notebook')
  if (p.create) {
    need(p.create === true && p.title && p.notebook_id && isLocalName(p.local_id) && !p.section_id && !p.updated_at,
      'a new section needs a title, a notebook_id and a local_id')
    return { format: FORMAT, create: true, local_id: p.local_id, title: p.title, notebook_id: p.notebook_id }
  }
  need(isId(p.section_id) && p.updated_at && !p.local_id, 'a section change needs its section_id and updated_at')
  const now = lookUp(tree).section(p.section_id)
  const out = { format: FORMAT, section_id: p.section_id, updated_at: p.updated_at }
  if (p.notebook_id !== undefined && p.notebook_id !== now.notebook.id) out.notebook_id = p.notebook_id
  if (p.title !== undefined && p.title !== now.section.title) out.title = p.title
  need(out.notebook_id || out.title, 'the section already looks like that')
  return out
}

// Returns the line people read and the matching connector-only footer line.
export function writeSection(input, tree) {
  const p = standardSection(input, tree), find = lookUp(tree)
  if (p.create) {
    return {
      line: `New section: ${quote(p.title)} in notebook ${quote(find.notebook(p.notebook_id).title)}`,
      footer: `New section: ${p.local_id} in notebook ${p.notebook_id}`
    }
  }
  const { section, notebook } = find.section(p.section_id)
  const n = section.page_count
  const pages = n === 0 ? 'with no pages' : n === 1 ? 'with its 1 page' : `with its ${n} pages`
  return {
    line: p.notebook_id
      ? `Move section: ${quote(section.title)} from notebook ${quote(notebook.title)} to notebook ${quote(find.notebook(p.notebook_id).title)}, ${pages}` +
        (p.title ? `, renamed to ${quote(p.title)}` : '')
      : `Rename section: ${quote(section.title)} in notebook ${quote(notebook.title)} to ${quote(p.title)}`,
    footer: `Section: ${p.section_id} version ${p.updated_at}` + (p.notebook_id ? ` to notebook ${p.notebook_id}` : '')
  }
}

// Footer line to a partial proposal, or null when the line is about something else.
export function readSectionFooter(line) {
  let m = /^New section: (\w+) in notebook (\S+)$/.exec(line)
  if (m) return { format: FORMAT, create: true, local_id: m[1], notebook_id: m[2] }
  m = /^Section: (\S+) version (\S+)(?: to notebook (\S+))?$/.exec(line)
  return m && { format: FORMAT, section_id: m[1], updated_at: m[2], ...(m[3] && { notebook_id: m[3] }) }
}

// Adds the title from the visible line. The other quoted names are only read past here:
// writing the text again from the saved sections proves them.
export function readSectionLine(line, footer) {
  const r = new Reader(line), out = { ...footer }
  if (r.take('New section: ')) {
    need(footer.create, 'sections do not match')
    out.title = r.quote(); r.must(' in notebook '); r.quote()
  } else if (r.take('Move section: ')) {
    need(footer.section_id && footer.notebook_id, 'sections do not match')
    r.quote(); r.must(' from notebook '); r.quote(); r.must(' to notebook '); r.quote()
    r.must(', with (?:no pages|its 1 page|its \\d+ pages)')
    if (r.take(', renamed to ')) out.title = r.quote()
  } else {
    need(footer.section_id && !footer.notebook_id, 'sections do not match')
    r.must('Rename section: '); r.quote(); r.must(' in notebook '); r.quote(); r.must(' to ')
    out.title = r.quote()
  }
  r.end()
  return out
}

// Server side: what the database should write, and the ID behind each new local name.
export function planSections(proposals, tree) {
  const created = new Map(), sections = [], find = lookUp(tree)
  for (const input of proposals) {
    if (!input.create) {
      const now = tree.notebooks.flatMap(n => n.sections).find(s => s.id === input.section_id)
      check(now && now.updated_at === input.updated_at, 'refresh_version', 409)
    }
    const p = standardSection(input, tree)
    if (p.create) {
      need(!created.has(p.local_id), 'two new sections share a name')
      const id = crypto.randomUUID()
      created.set(p.local_id, id)
      sections.push({ id, title: p.title, notebook_id: p.notebook_id, notebook_title: find.notebook(p.notebook_id).title, base: null })
      continue
    }
    const { section, notebook } = find.section(p.section_id)
    need(!sections.some(s => s.id === section.id), 'list each section once')
    const to = p.notebook_id ? find.notebook(p.notebook_id) : notebook
    sections.push({
      id: section.id, title: p.title ?? section.title, notebook_id: to.id, notebook_title: to.title,
      base: { title: section.title, updated_at: section.updated_at, page_count: section.page_count, notebook_id: notebook.id, notebook_title: notebook.title }
    })
  }
  return { sections, created }
}
