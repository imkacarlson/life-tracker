import { getSectionPages } from './sectionPages'

/**
 * Where to land when you open a notebook or a section: the page you last had
 * open there, or else its first page.
 *
 * pageId is null when the section is empty or its page list hasn't loaded yet;
 * usePages then opens the first page as soon as the list arrives.
 *
 * @param {{ notebookId: string, sectionId?: string | null }} target
 * @param {object} data
 * @param {Array<{ id: string, notebook_id: string }>} data.sections
 * @param {object} data.sectionPageCache
 * @param {(kind: string, ids: string[]) => string | null} data.getRecentExisting - from useNavigationHistory
 */
export function landingTarget(
  { notebookId, sectionId = null },
  { sections, sectionPageCache, getRecentExisting },
) {
  const lastOpenedOrFirst = (kind, items) => {
    const ids = items.map((item) => item.id)
    return getRecentExisting(kind, ids) ?? ids[0] ?? null
  }
  const landingSectionId =
    sectionId ??
    lastOpenedOrFirst('sections', sections.filter((section) => section.notebook_id === notebookId))
  const pages = landingSectionId ? getSectionPages(sectionPageCache, landingSectionId) : []
  return { notebookId, sectionId: landingSectionId, pageId: lastOpenedOrFirst('pages', pages) }
}
