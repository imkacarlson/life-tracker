import { getSectionPageEntry } from './sectionPages'

// Pure helpers for Shift+click range selection in the sidebar.

/**
 * Lists the pages currently showing in the sidebar, top to bottom. Pages inside
 * a collapsed notebook or section are left out, so a batch action can never
 * touch a page the user can't see highlighted.
 *
 * @param {object} params
 * @param {Array<{ id: string }>} params.notebooks
 * @param {Array<{ id: string, notebook_id: string }>} params.sections
 * @param {Set<string>} params.expandedNotebooks
 * @param {Set<string>} params.expandedSections
 * @param {object} params.sectionPageCache
 * @returns {Array<{ id: string, title: string, section_id: string }>}
 */
export function listVisiblePages({
  notebooks,
  sections,
  expandedNotebooks,
  expandedSections,
  sectionPageCache,
}) {
  return notebooks
    .filter((notebook) => expandedNotebooks.has(notebook.id))
    .flatMap((notebook) => sections.filter((section) => section.notebook_id === notebook.id))
    .filter((section) => expandedSections.has(section.id))
    .flatMap((section) => getSectionPageEntry(sectionPageCache, section.id).pages)
}

/**
 * Returns the ids from the anchor page to the clicked page, both included, in
 * display order. Works in either direction. If the anchor isn't showing, only
 * the clicked page is selected.
 *
 * @param {Array<{ id: string }>} visiblePages
 * @param {string|null} anchorId
 * @param {string} targetId
 * @returns {string[]}
 */
export function getPageRangeIds(visiblePages, anchorId, targetId) {
  const targetIndex = visiblePages.findIndex((page) => page.id === targetId)
  if (targetIndex === -1) return []
  const anchorIndex = visiblePages.findIndex((page) => page.id === anchorId)
  if (anchorIndex === -1) return [targetId]

  const start = Math.min(anchorIndex, targetIndex)
  const end = Math.max(anchorIndex, targetIndex)
  return visiblePages.slice(start, end + 1).map((page) => page.id)
}
