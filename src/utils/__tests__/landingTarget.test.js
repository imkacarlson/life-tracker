import { describe, expect, it } from 'vitest'
import { landingTarget } from '../landingTarget'
import { setSectionPagesLoaded } from '../sectionPages'

const sections = [
  { id: 's1', notebook_id: 'n1' },
  { id: 's2', notebook_id: 'n1' },
  { id: 's3', notebook_id: 'n2' },
]
let sectionPageCache = setSectionPagesLoaded({}, 's1', [
  { id: 'p2', title: 'Second', section_id: 's1', sort_order: 2 },
  { id: 'p1', title: 'First', section_id: 's1', sort_order: 1 },
])
sectionPageCache = setSectionPagesLoaded(sectionPageCache, 's2', [
  { id: 'p3', title: 'Third', section_id: 's2', sort_order: 1 },
])

// `recent` lists the ids you have opened, newest first.
const land = (target, recent = []) =>
  landingTarget(target, {
    sections,
    sectionPageCache,
    getRecentExisting: (_kind, ids) => recent.find((id) => ids.includes(id)) ?? null,
  })

describe('landingTarget', () => {
  it('opens the first page of a section you have not been in', () => {
    expect(land({ notebookId: 'n1', sectionId: 's1' })).toEqual({
      notebookId: 'n1',
      sectionId: 's1',
      pageId: 'p1',
    })
  })

  it('goes back to the page you last had open in a section', () => {
    expect(land({ notebookId: 'n1', sectionId: 's1' }, ['p3', 'p2', 'p1']).pageId).toBe('p2')
  })

  it('opens the first page of a notebook you have not been in', () => {
    expect(land({ notebookId: 'n1' }).pageId).toBe('p1')
  })

  it('goes back to the section and page you last had open in a notebook', () => {
    expect(land({ notebookId: 'n1' }, ['s2', 'p3', 's1', 'p1'])).toEqual({
      notebookId: 'n1',
      sectionId: 's2',
      pageId: 'p3',
    })
  })

  it('goes to the section alone when its pages are not loaded', () => {
    expect(land({ notebookId: 'n2', sectionId: 's3' }).pageId).toBe(null)
  })

  it('handles a notebook with no sections', () => {
    expect(land({ notebookId: 'n9' })).toEqual({ notebookId: 'n9', sectionId: null, pageId: null })
  })
})
