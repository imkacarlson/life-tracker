import { describe, it, expect } from 'vitest'
import { getPageRangeIds, listVisiblePages } from '../pageRangeSelection'
import { SECTION_PAGE_STATUS } from '../sectionPages'

const pages = (...ids) => ids.map((id) => ({ id }))

describe('getPageRangeIds', () => {
  const visible = pages('a', 'b', 'c', 'd', 'e')

  it('selects downwards, including both ends', () => {
    expect(getPageRangeIds(visible, 'b', 'd')).toEqual(['b', 'c', 'd'])
  })

  it('selects upwards, in display order', () => {
    expect(getPageRangeIds(visible, 'd', 'b')).toEqual(['b', 'c', 'd'])
  })

  it('selects one page when the anchor is clicked again', () => {
    expect(getPageRangeIds(visible, 'c', 'c')).toEqual(['c'])
  })

  it('selects only the clicked page when the anchor is missing or hidden', () => {
    expect(getPageRangeIds(visible, null, 'c')).toEqual(['c'])
    expect(getPageRangeIds(visible, 'hidden', 'c')).toEqual(['c'])
  })

  it('selects nothing when the clicked page is not showing', () => {
    expect(getPageRangeIds(visible, 'a', 'hidden')).toEqual([])
  })
})

describe('listVisiblePages', () => {
  const entry = (sectionId, ...ids) => ({
    status: SECTION_PAGE_STATUS.LOADED,
    pages: ids.map((id, index) => ({
      id,
      title: id,
      section_id: sectionId,
      sort_order: index + 1,
    })),
  })
  const tree = {
    notebooks: [{ id: 'n1' }, { id: 'n2' }],
    // Flat array holding every notebook's sections, as in useSections.
    sections: [
      { id: 's3', notebook_id: 'n2' },
      { id: 's1', notebook_id: 'n1' },
      { id: 's2', notebook_id: 'n1' },
    ],
    sectionPageCache: {
      s1: entry('s1', 'a', 'b'),
      s2: entry('s2', 'c'),
      s3: entry('s3', 'd'),
    },
  }
  const visibleIds = (expandedNotebooks, expandedSections) =>
    listVisiblePages({
      ...tree,
      expandedNotebooks: new Set(expandedNotebooks),
      expandedSections: new Set(expandedSections),
    }).map((page) => page.id)

  it('follows the order shown in the sidebar', () => {
    expect(visibleIds(['n1', 'n2'], ['s1', 's2', 's3'])).toEqual(['a', 'b', 'c', 'd'])
  })

  it('skips pages in collapsed sections and notebooks', () => {
    expect(visibleIds(['n1', 'n2'], ['s1', 's3'])).toEqual(['a', 'b', 'd'])
    expect(visibleIds(['n2'], ['s1', 's2', 's3'])).toEqual(['d'])
  })

  it('handles expanded sections whose pages have not loaded', () => {
    expect(
      listVisiblePages({
        ...tree,
        sectionPageCache: {},
        expandedNotebooks: new Set(['n1']),
        expandedSections: new Set(['s1']),
      }),
    ).toEqual([])
  })
})
