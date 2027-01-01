import { beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny stand-in for the database: it remembers every insert and delete.
const db = vi.hoisted(() => ({ pages: [], inserts: [], deletes: [], failPageInsert: false }))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      select: () => ({ eq: async () => ({ data: db.pages, error: null }) }),
      insert: (rows) => {
        if (table === 'pages') {
          if (db.failPageInsert) return Promise.resolve({ error: { message: 'no room' } })
          db.inserts.push(...rows)
          return Promise.resolve({ error: null })
        }
        const row = { id: 'new-section', ...rows }
        return { select: () => ({ single: async () => ({ data: row, error: null }) }) }
      },
      delete: () => ({
        eq: async (_column, id) => {
          db.deletes.push({ table, id })
          return { error: null }
        },
      }),
    }),
  },
}))

const { copySectionRows, pickUniqueTitle } = await import('../copySection')

const linkTo = (pageId) => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'see', marks: [{ type: 'link', attrs: { href: `#pg=${pageId}` } }] },
      ],
    },
  ],
})

const copy = () =>
  copySectionRows({
    section: { id: 'old-section', notebook_id: 'nb-1', color: '#fff' },
    title: 'Plans (1)',
    destNotebookId: 'nb-2',
    sortOrder: 4,
    userId: 'user-1',
  })

describe('pickUniqueTitle', () => {
  it('keeps a free title and numbers a taken one', () => {
    expect(pickUniqueTitle('Plans', ['Ideas'])).toBe('Plans')
    expect(pickUniqueTitle('Plans', ['Plans', 'Plans (1)'])).toBe('Plans (2)')
  })
})

describe('copySectionRows', () => {
  beforeEach(() => {
    db.pages = [
      { id: 'page-1', title: 'One', content: linkTo('page-2'), sort_order: 1, is_tracker_page: true },
      { id: 'page-2', title: 'Two', content: linkTo('elsewhere'), sort_order: 2, is_tracker_page: false },
    ]
    db.inserts = []
    db.deletes = []
    db.failPageInsert = false
  })

  it('copies every page under a new id, keeping order and tracker flag', async () => {
    const section = await copy()
    expect(section).toMatchObject({ id: 'new-section', notebook_id: 'nb-2', sort_order: 4 })
    expect(db.inserts).toHaveLength(2)
    expect(db.inserts[0]).toMatchObject({
      title: 'One', section_id: 'new-section', sort_order: 1, is_tracker_page: true,
    })
    expect(db.inserts.map((page) => page.id)).not.toContain('page-1')
  })

  it('points links between copied pages at the copies', async () => {
    await copy()
    const [first, second] = db.inserts
    const hrefOf = (page) => page.content.content[0].content[0].marks[0].attrs.href
    expect(hrefOf(first)).toBe(`#pg=${second.id}`)
    expect(hrefOf(second)).toBe('#pg=elsewhere')
  })

  it('removes the half-made copy when the pages cannot be saved', async () => {
    db.failPageInsert = true
    await expect(copy()).rejects.toMatchObject({ message: 'no room' })
    expect(db.deletes).toEqual([{ table: 'sections', id: 'new-section' }])
  })
})
