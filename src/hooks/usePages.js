import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { readPageDraft, clearPageDraft } from '../utils/localDrafts'
import { classifyDraft } from '../utils/draftHelpers'
import { runSupabaseQueryWithRetry } from '../utils/supabaseRetry'
import { withTimeout } from '../utils/promiseTimeout'
import { getSectionPages } from '../utils/sectionPages'
import { toClientPage } from '../utils/pageModel'
import { useSectionPageCache } from './useSectionPageCache'
import { usePageContentCache, PAGE_CONTENT_STATUS } from './usePageContentCache'
import { usePageRealtime } from './sync/usePageRealtime'
import { usePageCrud } from './pages/usePageCrud'
import { useSaveQueue } from './pages/useSaveQueue'
import { useNavigationSelectionStore } from '../stores/navigationSelectionStore'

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
  const [message, setMessage] = useState('')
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
    loadSectionPagesMeta,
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

  const {
    saveStatus,
    setSaveStatus,
    hasPendingSaves,
    scheduleSave,
    handleTitleChange,
    getHasPendingForPage,
    hasLocalChanges,
    settleBeacon,
    flushAllPendingSaves,
    flushSaveForPage,
    clearPendingTitle,
    discardPendingSave,
    resolveConflictWithServer,
    resolveConflictWithDraft,
  } = useSaveQueue({
    userId,
    pagesRef,
    activePageRef,
    titleDraftRef,
    remoteContentApplierRef,
    pageContentCacheRef,
    setPages,
    setPageContent,
    updateCachedPage,
    getKnownUpdatedAt,
    setKnownUpdatedAt,
    setMessage,
    draftConflict,
    setDraftConflict,
    setActiveDraft,
    setDraftInvalidation,
    setTitleDraft,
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
        setPages((prev) =>
          prev.map((item) => (item.id === pageId ? { ...item, title: row.title, updated_at: incomingTs } : item)),
        )
        // The title box shows titleDraft, not the page list.
        if (pageId === activePageIdRef.current) {
          setTitleDraft(row.title)
          titleDraftRef.current = row.title
        }
      }
    },
    [hasSeenVersion, hasLocalChanges, setPageContent],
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
  }, [handleRemotePageChange, settleBeacon])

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
    // undefined signals "content not yet fetched from cache" — keeps the editor
    // in loading state until the single-row content fetch completes.
    const serverContent = contentLoaded ? (contentEntry.content ?? null) : undefined

    // While a conflict is pending, show server content (modal blocks interaction).
    if (draftConflict?.pageId === activePageId) {
      return { ...activePageServer, content: serverContent }
    }
    if (!activeDraft || activeDraft.pageId !== activePageId) {
      return { ...activePageServer, content: serverContent }
    }
    return {
      ...activePageServer,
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
    loadPageContent(activePageId)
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
    setMessage('')
    setTitleDraft('')
    setActiveDraft(null)
  }, [userId])

  const loadPages = useCallback(
    async (sectionId) => {
      if (!userId || !sectionId) return
      const requestId = ++loadRequestIdRef.current
      setDataLoading(true)
      setMessage('')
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
        setMessage(error.message)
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
    setPages([])
    setLoadedPagesSectionId(null)
    loadPages(activeSectionId)
  }, [activeSectionId, loadPages])

  useEffect(() => {
    if (activePage) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the editable title when the selected page changes
      setTitleDraft(activePage.title)
    } else {
      setTitleDraft('')
    }
    if (!activePageId) {
      setSaveStatus('Saved')
      return
    }
    if (getHasPendingForPage(activePageId)) {
      setSaveStatus('Saving...')
      return
    }
    if (activeDraft) {
      setSaveStatus('Unsaved (local)')
      return
    }
    setSaveStatus('Saved')
  }, [activeDraft, activePageId, activePage, getHasPendingForPage, setSaveStatus])

  const {
    dailySourceSaving,
    createPage,
    reorderSectionPages,
    setDailySourcePage,
    deletePage,
    deletePages,
  } = usePageCrud({
    userId,
    pages,
    pagesRef,
    activePageRef,
    pageContentCacheRef,
    setPages,
    setMessage,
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
    loadSectionPagesMeta,
    loadedPagesSectionId,
    activePageId,
    activePage,
    titleDraft,
    setTitleDraft,
    saveStatus: resumeSyncing ? 'Syncing...' : saveStatus,
    setSaveStatus,
    hasPendingSaves,
    dataLoading,
    dailySourceSaving,
    message,
    setMessage,
    scheduleSave,
    handleTitleChange,
    createPage,
    reorderSectionPages,
    setDailySourcePage,
    deletePage,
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
