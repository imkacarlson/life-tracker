import { toClientPage } from './pageModel'

export const SECTION_PAGE_STATUS = {
  IDLE: 'idle',
  LOADING: 'loading',
  LOADED: 'loaded',
  ERROR: 'error',
}

export function toSectionPageMeta(page) {
  const clientPage = toClientPage(page)
  return {
    id: clientPage.id,
    title: clientPage.title,
    section_id: clientPage.section_id,
    sort_order: clientPage.sort_order ?? null,
    isDailySource: clientPage.isDailySource,
  }
}

export function sortSectionPages(pages = []) {
  return [...pages].sort((a, b) => {
    const aOrder = a.sort_order ?? Infinity
    const bOrder = b.sort_order ?? Infinity
    return aOrder - bOrder
  })
}

export function makeSectionPageEntry(status, pages = [], error = null) {
  return {
    status,
    pages: sortSectionPages(pages.map(toSectionPageMeta)),
    error,
  }
}

export function getSectionPageEntry(sectionPageCache = {}, sectionId) {
  const entry = sectionPageCache[sectionId]
  if (Array.isArray(entry)) {
    return makeSectionPageEntry(SECTION_PAGE_STATUS.LOADED, entry)
  }
  if (!entry) {
    return makeSectionPageEntry(SECTION_PAGE_STATUS.IDLE)
  }
  return makeSectionPageEntry(
    entry.status ?? SECTION_PAGE_STATUS.IDLE,
    entry.pages ?? [],
    entry.error ?? null,
  )
}

/**
 * Returns a sorted copy of the pages cached for a given section.
 * Pages with a null/undefined sort_order sort to the end.
 */
export function getSectionPages(sectionPageCache, sectionId) {
  return getSectionPageEntry(sectionPageCache, sectionId).pages
}

export function areSectionPagesLoaded(sectionPageCache, sectionId) {
  return getSectionPageEntry(sectionPageCache, sectionId).status === SECTION_PAGE_STATUS.LOADED
}

export function setSectionPagesLoading(sectionPageCache, sectionId) {
  const current = getSectionPageEntry(sectionPageCache, sectionId)
  return {
    ...sectionPageCache,
    [sectionId]: makeSectionPageEntry(SECTION_PAGE_STATUS.LOADING, current.pages),
  }
}

export function setSectionPagesLoaded(sectionPageCache, sectionId, pages) {
  return {
    ...sectionPageCache,
    [sectionId]: makeSectionPageEntry(SECTION_PAGE_STATUS.LOADED, pages),
  }
}

/**
 * Fills in many sections at once from a single list of pages. Sections in
 * `sectionIds` with no pages in the list are marked as loaded and empty.
 */
export function setAllSectionPagesLoaded(sectionPageCache, sectionIds, pages) {
  const pagesBySection = new Map(sectionIds.map((id) => [id, []]))
  for (const page of pages) {
    pagesBySection.get(page.section_id)?.push(page)
  }
  const next = { ...sectionPageCache }
  for (const [sectionId, sectionPages] of pagesBySection) {
    next[sectionId] = makeSectionPageEntry(SECTION_PAGE_STATUS.LOADED, sectionPages)
  }
  return next
}

export function setSectionPagesError(sectionPageCache, sectionId, error) {
  const current = getSectionPageEntry(sectionPageCache, sectionId)
  return {
    ...sectionPageCache,
    [sectionId]: makeSectionPageEntry(SECTION_PAGE_STATUS.ERROR, current.pages, error),
  }
}

export function updateSectionPage(sectionPageCache, sectionId, pageId, changes) {
  const current = getSectionPageEntry(sectionPageCache, sectionId)
  if (current.status !== SECTION_PAGE_STATUS.LOADED) return sectionPageCache
  const pages = current.pages.map((page) =>
    page.id === pageId ? toSectionPageMeta({ ...page, ...changes }) : page,
  )
  return setSectionPagesLoaded(sectionPageCache, sectionId, pages)
}

export function removeSectionPage(sectionPageCache, sectionId, pageId) {
  const current = getSectionPageEntry(sectionPageCache, sectionId)
  if (current.status !== SECTION_PAGE_STATUS.LOADED) return sectionPageCache
  return setSectionPagesLoaded(
    sectionPageCache,
    sectionId,
    current.pages.filter((page) => page.id !== pageId),
  )
}

/**
 * Brings the open section's page list in line with a fresh list from the
 * server. Fields the fresh list doesn't carry are kept. The open page always
 * stays, so the editor is never pulled out from under you.
 */
export function mergeFreshPages(currentPages, freshPages, openPageId) {
  const currentById = new Map(currentPages.map((page) => [page.id, page]))
  const merged = freshPages.map((page) => ({
    ...currentById.get(page.id),
    ...toSectionPageMeta(page),
  }))
  const openPage = currentById.get(openPageId)
  if (openPage && !merged.some((page) => page.id === openPageId)) merged.push(openPage)
  return sortSectionPages(merged)
}

export function setSectionDailySourcePage(sectionPageCache, sectionId, pageId) {
  const current = getSectionPageEntry(sectionPageCache, sectionId)
  if (current.status !== SECTION_PAGE_STATUS.LOADED) return sectionPageCache
  const pages = current.pages.map((page) => ({
    ...page,
    isDailySource: page.id === pageId,
  }))
  return setSectionPagesLoaded(sectionPageCache, sectionId, pages)
}
