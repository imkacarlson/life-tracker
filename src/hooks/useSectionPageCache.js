import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { runSupabaseQueryWithRetry } from '../utils/supabaseRetry'
import {
  SECTION_PAGE_STATUS,
  getSectionPageEntry,
  removeSectionPage,
  setAllSectionPagesLoaded,
  setSectionPagesError,
  setSectionPagesLoaded,
  setSectionPagesLoading,
  setSectionDailySourcePage,
  updateSectionPage,
} from '../utils/sectionPages'

// Supabase returns at most this many rows per request.
const MAX_ROWS = 1000

export function useSectionPageCache(userId) {
  const [sectionPageCache, setSectionPageCache] = useState({})
  // True once the first "load every page title" attempt has finished.
  const [pageListsReady, setPageListsReady] = useState(false)
  const cacheRef = useRef(sectionPageCache)
  const inFlightBySectionRef = useRef({})
  const userIdRef = useRef(userId)
  // Counts local changes per section, so a slow "load everything" reply can't
  // overwrite a page you just added, renamed, moved or deleted.
  const changeCounterRef = useRef(0)
  const lastChangeRef = useRef({})

  const noteChange = useCallback((sectionId) => {
    changeCounterRef.current += 1
    lastChangeRef.current[sectionId] = changeCounterRef.current
  }, [])

  useEffect(() => {
    cacheRef.current = sectionPageCache
  }, [sectionPageCache])

  useEffect(() => {
    userIdRef.current = userId
    if (userId) return
    inFlightBySectionRef.current = {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset cache when the userId prop changes (sign-out/user switch)
    setSectionPageCache({})
    setPageListsReady(false)
  }, [userId])

  const seedSectionPages = useCallback((sectionId, pages) => {
    if (!sectionId) return
    noteChange(sectionId)
    setSectionPageCache((prev) => setSectionPagesLoaded(prev, sectionId, pages ?? []))
  }, [noteChange])

  const markSectionPagesLoading = useCallback((sectionId) => {
    if (!sectionId) return
    setSectionPageCache((prev) => setSectionPagesLoading(prev, sectionId))
  }, [])

  const markSectionPagesError = useCallback((sectionId, error) => {
    if (!sectionId) return
    setSectionPageCache((prev) => setSectionPagesError(prev, sectionId, error))
  }, [])

  const loadSectionPagesMeta = useCallback(
    async (sectionId, { force = false } = {}) => {
      if (!userId || !sectionId) return

      const current = getSectionPageEntry(cacheRef.current, sectionId)
      if (!force && current.status === SECTION_PAGE_STATUS.LOADED) return
      if (!force && current.status === SECTION_PAGE_STATUS.LOADING) return
      if (inFlightBySectionRef.current[sectionId]) return

      inFlightBySectionRef.current[sectionId] = true
      markSectionPagesLoading(sectionId)

      const { data, error } = await runSupabaseQueryWithRetry(() =>
        supabase
          .from('pages')
          .select('id, title, section_id, sort_order, is_tracker_page')
          .eq('section_id', sectionId)
          .order('sort_order', { ascending: true, nullsLast: true }),
      )

      delete inFlightBySectionRef.current[sectionId]
      if (userIdRef.current !== userId) return

      if (error) {
        markSectionPagesError(sectionId, error.message)
        return
      }

      seedSectionPages(sectionId, data ?? [])
    },
    [markSectionPagesError, markSectionPagesLoading, seedSectionPages, userId],
  )

  /**
   * Loads every page's title in one request, so opening a section never waits.
   * Runs at startup and each time you come back to the app, which also picks up
   * pages added somewhere else. Resolves to the rows, or null if they can't be
   * used; sections then load one at a time as before.
   */
  const loadAllSectionPages = useCallback(
    async (sectionIds) => {
      if (!userId || sectionIds.length === 0) return null
      const startedAt = changeCounterRef.current
      const { data, error } = await runSupabaseQueryWithRetry(() =>
        supabase
          .from('pages')
          .select('id, title, section_id, sort_order, is_tracker_page')
          .order('sort_order', { ascending: true })
          .order('updated_at', { ascending: false })
          .limit(MAX_ROWS),
      )
      if (userIdRef.current !== userId) return null
      setPageListsReady(true)
      if (error) return null
      // A full response may have been cut short, so don't trust it.
      if (data.length >= MAX_ROWS) return null

      const unchangedIds = sectionIds.filter((id) => (lastChangeRef.current[id] ?? 0) <= startedAt)
      setSectionPageCache((prev) => setAllSectionPagesLoaded(prev, unchangedIds, data))
      return data.filter((page) => unchangedIds.includes(page.section_id))
    },
    [userId],
  )

  const updateCachedPage = useCallback((sectionId, pageId, changes) => {
    if (!sectionId || !pageId) return
    noteChange(sectionId)
    setSectionPageCache((prev) => updateSectionPage(prev, sectionId, pageId, changes))
  }, [noteChange])

  const removeCachedPage = useCallback((sectionId, pageId) => {
    if (!sectionId || !pageId) return
    noteChange(sectionId)
    setSectionPageCache((prev) => removeSectionPage(prev, sectionId, pageId))
  }, [noteChange])

  const markCachedDailySourcePage = useCallback((sectionId, pageId) => {
    if (!sectionId || !pageId) return
    noteChange(sectionId)
    setSectionPageCache((prev) => setSectionDailySourcePage(prev, sectionId, pageId))
  }, [noteChange])

  return {
    sectionPageCache,
    pageListsReady,
    loadSectionPagesMeta,
    loadAllSectionPages,
    seedSectionPages,
    updateCachedPage,
    removeCachedPage,
    markCachedDailySourcePage,
  }
}
