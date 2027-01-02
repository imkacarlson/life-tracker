import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { readPageDraft, clearPageDraft } from '../utils/localDrafts'
import { classifyDraft } from '../utils/draftHelpers'
import { runSupabaseQueryWithRetry } from '../utils/supabaseRetry'
import { withTimeout } from '../utils/promiseTimeout'
import { areSectionPagesLoaded, getSectionPages, mergeFreshPages } from '../utils/sectionPages'
import { toClientPage } from '../utils/pageModel'
import { useSectionPageCache } from './useSectionPageCache'
import { usePageContentCache, PAGE_CONTENT_STATUS } from './usePageContentCache'
import { usePageRealtime } from './sync/usePageRealtime'
import { usePageCrud } from './pages/usePageCrud'
import { useSaveQueue } from './pages/useSaveQueue'
import { SAVE_STATUS } from '../utils/saveStatus'
import { useNavigationSelectionStore } from '../stores/navigationSelectionStore'
import { showError, showNotice } from '../stores/noticeStore'

// How long the editor stays locked on resume while we check for edits made on
// another device. Normally the check takes a fraction of a second; on a bad
// connection we unlock anyway and let the save-time conflict check catch it.
const RESUME_SYNC_TIMEOUT_MS = 4000

export const usePages = (userId, getPostDeleteTarget = null) => {
  const [pages, setPages] = useState([])
  const [loadedPagesSectionId, setLoadedPagesSectionId] = useState(null)
  const activeSectionId = useNavigationSelectionStore((state) => state.activeSectionId)
  const activePageId = useNavigationSelectionStore((state) => state.activePageId)
  const selectSection = useNavigationSelectionStore((state) => state.selectSection)
  const selectPage = useNavigationSelectionStore((state) => state.selectPage)
  const [dataLoading, setDataLoading] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [draftConflict, setDraftConflict] = useState(null)
  const [draftInvalidation, setDraftInvalidation] = useState(0)
  const [activeDraft, setActiveDraft] = useState(null)
  // Bumped on resume to force the realtime channel to tear down + resubscribe.
  const [reconnectKey, setReconnectKey] = useState(0)
  // True while the resume check runs; the editor is read-only meanwhile so you
  // can't type into a stale copy of the page.
  const [resumeSyncing, setResumeSyncing] = useState(false)
  const resumeSyncIdRef = useRef(0)

  const titleDraftRef = useRef(titleDraft)
  const activePageRef = useRef(null)
  const draftConflictRef = useRef(null)
  const pagesRef = useRef(pages)
  const loadRequestIdRef = useRef(0)
  const {
    sectionPageCache,
    pageListsReady,
    loadSectionPagesMeta,
    loadAllSectionPages,
    seedSectionPages,
    updateCachedPage,
    removeCachedPage,
    markCachedDailySourcePage,
  } = useSectionPageCache(userId)

  const {
    pageContentCache,
    loadPageContent,
    setPageContent,
    getKnownUpdatedAt,
    setKnownUpdatedAt,
    hasSeenVersion,
  } = usePageContentCache(userId)
  const remoteContentApplierRef = useRef(null)
  const pageContentCacheRef = useRef(pageContentCache)

  useEffect(() => {
    pageContentCacheRef.current = pageContentCache
  }, [pageContentCache])

  const sectionPageCacheRef = useRef(sectionPageCache)
  useEffect(() => {
    sectionPageCacheRef.current = sectionPageCache
  }, [sectionPageCache])

  // Look a page up wherever we know it from, so an edit is never dropped because
  // you moved to another section (or its list is still loading).
  const findPage = useCallback((pageId) => {
    const matches = (page) => page.id === pageId
    if (activePageRef.current?.id === pageId) return activePageRef.current
    return (
      pagesRef.current.find(matches) ??
      Object.values(sectionPageCacheRef.current).flatMap((entry) => entry.pages).find(matches) ??
      null
    )
  }, [])

  const {
    saveStatus,
    setSaveStatus,
    hasPendingSaves,
    scheduleSave,
    handleTitleChange,
    showTitle,
    getHasPendingForPage,
    hasLocalChanges,
    settleBeacon,
    flushAllPendingSaves,
    flushSaveForPage,
    clearPendingTitle,
    getPendingTitle,
    discardPendingSave,
    resolveConflictWithServer,
    resolveConflictWithDraft,
  } = useSaveQueue({
    userId,
    activePageRef,
    titleDraftRef,
    remoteContentApplierRef,
    pageContentCacheRef,
    setPages,
    setPageContent,
    updateCachedPage,
    getKnownUpdatedAt,
    setKnownUpdatedAt,
    draftConflict,
    setDraftConflict,
    setActiveDraft,
    setDraftInvalidation,
    setTitleDraft,
    findPage,
  })

  // Keep the active page id in a ref so the stable resume handler can read it
  // without being recreated on every page switch.
  const activePageIdRef = useRef(activePageId)
  useEffect(() => {
    activePageIdRef.current = activePageId
  }, [activePageId])

  // App.jsx registers a function that puts another device's content into the
  // open editor (see useApplyRemoteContent). Updating the cache alone would
  // leave the old text on screen for the next keystroke to save back.
  const registerRemoteContentApplier = useCallback((fn) => {
    remoteContentApplierRef.current = typeof fn === 'function' ? fn : null
  }, [])

  // Realtime: when another device writes the active page, react accordingly.
  const applyRemotePageChange = useCallback(
    async (payload) => {
      const row = payload?.new
      if (!row?.id) return
      const pageId = row.id
      const incomingTs = row.updated_at
      // Ignore versions this device already held: echoes of our own saves,
      // including late ones that arrive after a newer save has gone through.
      if (incomingTs && hasSeenVersion(pageId, incomingTs)) return

      const isDirty = hasLocalChanges(pageId) || draftConflictRef.current?.pageId === pageId

      if (isDirty) {
        // Keep the old version token. The pending save must compare against the
        // version we loaded before editing so a remote write becomes an OCC conflict
        // instead of becoming the new baseline for a stale local overwrite.
        return
      }

      // Clean editor: show the server content, then advance the token. Order
      // matters — the token only moves once the editor really holds the new
      // content, so if you type in the gap the save still hits the conflict check.
      if (row.content !== undefined) {
        const applier = remoteContentApplierRef.current
        const applied = applier ? await applier(pageId, row.content) : true
        if (!applied || hasLocalChanges(pageId)) return
        setPageContent(pageId, row.content, incomingTs, row.title)
      } else return
      if (typeof row.title === 'string') {
        showTitle(pageId, row.title)
        // The title box shows titleDraft, not the page list.
        if (pageId === activePageIdRef.current) {
          setTitleDraft(row.title)
          titleDraftRef.current = row.title
        }
      }
    },
    [hasSeenVersion, hasLocalChanges, setPageContent, showTitle],
  )
  // Applying a remote version is async (image URLs get signed first), so run
  // them one at a time; otherwise two quick updates could trip over each other.
  const remoteChangeQueueRef = useRef(Promise.resolve())
  const handleRemotePageChange = useCallback(
    (payload) => {
      const next = remoteChangeQueueRef.current
        .then(() => applyRemotePageChange(payload))
        .catch((error) => console.warn('Applying remote page change failed', error))
      remoteChangeQueueRef.current = next
      return next
    },
    [applyRemotePageChange],
  )
  usePageRealtime(activePageId, handleRemotePageChange, reconnectKey)

  // Called when the app returns to the foreground (see useResumeRefresh). The
  // realtime socket may have died while backgrounded, so resubscribe; then pull
  // the latest server content for the active page through the same
  // conflict-aware path as realtime — catching edits made on another device
  // without clobbering unsaved local changes (handleRemotePageChange bails when
  // the editor is dirty).
  //
  // The editor is locked (resumeSyncing) until this finishes, so you see the
  // other device's edits before you can type over a stale copy.
  const handleResume = useCallback(async () => {
    setReconnectKey((key) => key + 1)
    const pageId = activePageIdRef.current
    if (!pageId) return

    const syncId = ++resumeSyncIdRef.current
    setResumeSyncing(true)

    const sync = async () => {
      // The page failed to load earlier, so there is nothing to compare: retry.
      if (pageContentCacheRef.current[pageId]?.status === PAGE_CONTENT_STATUS.ERROR) {
        await loadPageContent(pageId).catch(() => {})
        return
      }
      // If we were backgrounded right after typing, the last save went out as a
      // beacon. Wait for its answer first: until it's settled this device looks
      // like it has unsaved work and would refuse the remote content.
      await settleBeacon(pageId)
      const { data, error } = await runSupabaseQueryWithRetry(() =>
        supabase.from('pages').select('id, content, updated_at, title').eq('id', pageId).single(),
      )
      if (error || !data) return
      await handleRemotePageChange({ new: data })
    }

    await withTimeout(sync(), RESUME_SYNC_TIMEOUT_MS, () => undefined)
    // A newer resume owns the lock now; let it clear it.
    if (resumeSyncIdRef.current === syncId) setResumeSyncing(false)
  }, [handleRemotePageChange, loadPageContent, settleBeacon])

  // Refresh every section's page list in one request (see loadAllSectionPages).
  const refreshPageLists = useCallback(
    async (sectionIds) => {
      const rows = await loadAllSectionPages(sectionIds)
      const { activeSectionId: openSectionId, activePageId: openPageId } =
        useNavigationSelectionStore.getState()
      const fresh = (rows ?? []).filter((row) => row.section_id === openSectionId)
      if (fresh.length === 0) return
      setPages((previous) =>
        previous.length > 0 && previous[0].section_id === openSectionId
          ? mergeFreshPages(previous, fresh, openPageId)
          : previous,
      )
    },
    [loadAllSectionPages],
  )

  const cachedActiveSectionPages = useMemo(
    () => getSectionPages(sectionPageCache, activeSectionId),
    [sectionPageCache, activeSectionId],
  )
  const activePageServer = useMemo(() => {
    const pageFromLoadedSection = pages.find((page) => page.id === activePageId) ?? null
    if (pageFromLoadedSection) return pageFromLoadedSection
    return cachedActiveSectionPages.find((page) => page.id === activePageId) ?? null
  }, [activePageId, cachedActiveSectionPages, pages])
  const activePage = useMemo(() => {
    if (!activePageServer) return null
    const contentEntry = pageContentCache[activePageId]
    const contentLoaded = contentEntry?.status === PAGE_CONTENT_STATUS.LOADED
    const loadFailed = contentEntry?.status === PAGE_CONTENT_STATUS.ERROR
    // undefined signals "content not yet fetched from cache" — keeps the editor
    // in loading state until the single-row content fetch completes.
    const serverContent = contentLoaded ? (contentEntry.content ?? null) : undefined

    // While a conflict is pending, show server content (modal blocks interaction).
    if (draftConflict?.pageId === activePageId) {
      return { ...activePageServer, loadFailed, content: serverContent }
    }
    if (!activeDraft || activeDraft.pageId !== activePageId) {
      return { ...activePageServer, loadFailed, content: serverContent }
    }
    return {
      ...activePageServer,
      loadFailed,
      title: typeof activeDraft.title === 'string' ? activeDraft.title : activePageServer.title,
      content: contentLoaded && !activeDraft.waiting ? (activeDraft.content ?? serverContent) : undefined,
    }
  }, [activeDraft, activePageServer, draftConflict, activePageId, pageContentCache])

  useEffect(() => {
    titleDraftRef.current = titleDraft
  }, [titleDraft])

  useEffect(() => {
    activePageRef.current = activePage
  }, [activePage])

  useEffect(() => {
    draftConflictRef.current = draftConflict
  }, [draftConflict])

  // Trigger a single-row content fetch when the active page changes and content
  // isn't already cached (Notesnook openSession pattern).
  useEffect(() => {
    if (!activePageId) return
    const entry = pageContentCacheRef.current[activePageId]
    if (entry?.status === PAGE_CONTENT_STATUS.LOADED || entry?.status === PAGE_CONTENT_STATUS.LOADING) return
    // A failed load is shown in the editor, with a button to try again.
    loadPageContent(activePageId).catch(() => {})
  }, [activePageId, loadPageContent])

  const retryActivePage = useCallback(() => {
    loadPageContent(activePageId).catch(() => {})
  }, [activePageId, loadPageContent])

  // Read the draft and detect conflicts in a single effect so both values are
  // always computed from the same draft snapshot.  Two separate effects caused a
  // one-render flash of the conflict modal: the draft-read effect would call
  // setActiveDraft(null) which only took effect next render, while the conflict
  // effect ran with the stale activeDraft and briefly set a conflict.
  useEffect(() => {
    if (!activePageId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- page changes synchronize the local-draft snapshot
      setActiveDraft(null)
      setDraftConflict(null)
      return
    }
    // The queue owns in-flight edits, including unconfirmed background saves.
    // Only recover from storage after the queue has settled.
    if (hasLocalChanges(activePageId)) return
    const draft = readPageDraft(activePageId)
    const entry = pageContentCache[activePageId]
    const server = activePageServer && entry?.status === PAGE_CONTENT_STATUS.LOADED
      ? { content: entry.content, updated_at: entry.updatedAt, title: entry.title ?? activePageServer.title }
      : null
    const result = classifyDraft(activePageId, server, draft)
    if (result.kind === 'saved') clearPageDraft(activePageId)
    const recovered = result.merged ?? draft
    setActiveDraft(recovered && result.kind !== 'saved'
      ? { ...recovered, pageId: activePageId, waiting: !server }
      : null)
    setDraftConflict(result.conflict ?? null)
    if (['merge', 'retry'].includes(result.kind) && getKnownUpdatedAt(activePageId) === server.updated_at) {
      scheduleSave(recovered.content, recovered.title ?? server.title, activePageId)
    }
  }, [activePageId, activePageServer, pageContentCache, draftInvalidation,
    getKnownUpdatedAt, hasLocalChanges, scheduleSave])

  useEffect(() => {
    pagesRef.current = pages
  }, [pages])

  useEffect(() => {
    if (userId) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset user-scoped state on sign-out
    setPages([])
    setLoadedPagesSectionId(null)
    setDataLoading(false)
    setTitleDraft('')
    setActiveDraft(null)
  }, [userId])

  // `quiet` refreshes a list that is already on screen: no loading state, and a
  // failure just leaves the list as it was.
  const loadPages = useCallback(
    async (sectionId, { quiet = false } = {}) => {
      if (!userId || !sectionId) return
      const requestId = ++loadRequestIdRef.current
      setDataLoading(!quiet)
      const { data, error } = await runSupabaseQueryWithRetry(() =>
        supabase
          .from('pages')
          .select('id, title, created_at, updated_at, section_id, sort_order, is_tracker_page')
          .eq('section_id', sectionId)
          .order('sort_order', { ascending: true, nullsLast: true })
          .order('updated_at', { ascending: false }),
      )

      if (loadRequestIdRef.current !== requestId) return

      if (error) {
        if (!quiet) showError('Couldn\u2019t load the pages in this section', error)
        setDataLoading(false)
        return
      }

      const nextPages = (data ?? []).map(toClientPage)
      // Metadata alone must never advance the version of a cached document.
      setPages(nextPages)
      setLoadedPagesSectionId(sectionId)
      seedSectionPages(sectionId, nextPages)
      const selection = useNavigationSelectionStore.getState()
      if (
        selection.activeSectionId === sectionId &&
        !nextPages.some((item) => item.id === selection.activePageId)
      ) {
        // Deleted on another device while this list still showed it.
        if (selection.activePageId) showNotice('That page no longer exists.')
        const firstPageId = nextPages[0]?.id ?? null
        if (firstPageId) {
          selectPage(selection.activeNotebookId, sectionId, firstPageId)
        } else {
          selectSection(selection.activeNotebookId, sectionId)
        }
      }
      setDataLoading(false)
    },
    [seedSectionPages, selectSection, selectPage, userId],
  )

  useEffect(() => {
    if (!activeSectionId) {
      loadRequestIdRef.current += 1
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the section snapshot when there is no active section
      setPages([])
      setLoadedPagesSectionId(null)
      setDataLoading(false)
      return
    }
    // Show the list we already have straight away, then refresh it.
    const alreadyListed = areSectionPagesLoaded(sectionPageCacheRef.current, activeSectionId)
    setPages(getSectionPages(sectionPageCacheRef.current, activeSectionId))
    setLoadedPagesSectionId(alreadyListed ? activeSectionId : null)
    loadPages(activeSectionId, { quiet: alreadyListed })
  }, [activeSectionId, loadPages])

  // Keep the title box in step with the open page without undoing what you are
  // typing: a save that finishes mid-word reports the older title.
  const titlePageIdRef = useRef(null)
  useEffect(() => {
    const nextTitle = getPendingTitle(activePageId) ?? activePage?.title ?? ''
    const samePage = titlePageIdRef.current === activePageId
    titlePageIdRef.current = activePageId
    if (samePage && titleDraftRef.current.trim() === nextTitle.trim()) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the editable title with the open page
    setTitleDraft(nextTitle)
  }, [activePageId, activePage, getPendingTitle])

  useEffect(() => {
    if (!activePageId) {
      setSaveStatus(SAVE_STATUS.SAVED)
      return
    }
    if (getHasPendingForPage(activePageId)) {
      setSaveStatus(SAVE_STATUS.SAVING)
      return
    }
    setSaveStatus(activeDraft ? SAVE_STATUS.LOCAL : SAVE_STATUS.SAVED)
  }, [activeDraft, activePageId, getHasPendingForPage, setSaveStatus])

  const {
    dailySourceSaving,
    createPage,
    reorderSectionPages,
    setDailySourcePage,
    deleteActivePage,
    deletePages,
  } = usePageCrud({
    userId,
    pagesRef,
    sectionPageCacheRef,
    activePageRef,
    setPages,
    setPageContent,
    seedSectionPages,
    removeCachedPage,
    markCachedDailySourcePage,
    loadPages,
    getPostDeleteTarget,
    clearPendingTitle,
    flushSaveForPage,
    discardPendingSave,
  })

  const sectionDailySourcePage = pages.find((item) => item.isDailySource) ?? null

  const loadPageContentById = useCallback(
    async (pageId) => {
      if (!pageId) return null
      const entry = pageContentCacheRef.current[pageId]
      if (entry?.status === PAGE_CONTENT_STATUS.LOADED) {
        return entry.content ?? null
      }
      return loadPageContent(pageId)
    },
    [loadPageContent],
  )

  return {
    pages,
    sectionPageCache,
    pageListsReady,
    loadSectionPagesMeta,
    refreshPageLists,
    retryActivePage,
    loadedPagesSectionId,
    activePageId,
    activePage,
    titleDraft,
    setTitleDraft,
    saveStatus: resumeSyncing ? SAVE_STATUS.SYNCING : saveStatus,
    setSaveStatus,
    hasPendingSaves,
    dataLoading,
    dailySourceSaving,
    scheduleSave,
    handleTitleChange,
    createPage,
    reorderSectionPages,
    setDailySourcePage,
    deleteActivePage,
    deletePages,
    activePageRef,
    draftConflictRef,
    sectionDailySourcePage,
    loadPageContentById,
    draftConflict,
    resolveConflictWithServer,
    resolveConflictWithDraft,
    flushAllPendingSaves,
    flushSaveForPage,
    handleResume,
    resumeSyncing,
    registerRemoteContentApplier,
  }
}
