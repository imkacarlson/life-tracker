import { useEffect, useState } from 'react'
import { getPageRangeIds } from '../../../utils/pageRangeSelection'

const NO_SELECTION = { ids: [], anchorId: null, openPageId: null }

/**
 * OneNote-style Shift+click selection for sidebar pages.
 *
 * The range starts at the open page, because plainly clicking a page opens it.
 * The selection only counts while that same page is open and while its pages are
 * showing, so navigating away or collapsing a section can't leave hidden pages
 * selected.
 *
 * @param {object} params
 * @param {Array<{ id: string }>} params.visiblePages - see listVisiblePages
 * @param {string|null} params.activePageId
 * @param {boolean} params.escapeDisabled - true while Escape belongs to the context menu
 */
export function usePageMultiSelect({ visiblePages, activePageId, escapeDisabled }) {
  const [selection, setSelection] = useState(NO_SELECTION)

  const ids = new Set(selection.openPageId === activePageId ? selection.ids : [])
  const selectedPages = visiblePages.filter((page) => ids.has(page.id))
  const hasSelection = selectedPages.length > 0

  const clearPageSelection = () => setSelection(NO_SELECTION)

  const selectRangeTo = (pageId) => {
    const openPageVisible = visiblePages.some((page) => page.id === activePageId)
    // With no open page showing, the first Shift+click becomes the start.
    const previousAnchorId = hasSelection ? selection.anchorId : null
    const anchorId = openPageVisible ? activePageId : (previousAnchorId ?? pageId)
    setSelection({
      ids: getPageRangeIds(visiblePages, anchorId, pageId),
      anchorId,
      openPageId: activePageId,
    })
  }

  useEffect(() => {
    if (!hasSelection || escapeDisabled) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setSelection(NO_SELECTION)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [hasSelection, escapeDisabled])

  return {
    selectedPages,
    isPageSelected: (pageId) => selectedPages.some((page) => page.id === pageId),
    selectRangeTo,
    clearPageSelection,
  }
}
