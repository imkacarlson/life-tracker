import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  getAccessTokenSync,
  supabase,
} from '../../lib/supabase'
import { sanitizeContentForSave } from '../../utils/contentHelpers'
import { clearPageDraft } from '../../utils/localDrafts'
import { SAVE_STATUS } from '../../utils/saveStatus'
import { hideNotice, showNotice } from '../../stores/noticeStore'
import { createSaveQueueController } from './saveQueueController'

const persistPage = (pageId, payload, knownTs) =>
  supabase
    .from('pages')
    .update(payload)
    .eq('id', pageId)
    .eq('updated_at', knownTs)
    .select('updated_at')
    .maybeSingle()

// fetch(..., { keepalive: true }) caps the request body at 64 KB across the whole
// set of in-flight keepalive requests. Stay well under it; oversized pages fall
// back to the normal save path plus the localStorage draft.
const KEEPALIVE_MAX_BYTES = 50_000

/**
 * Save that outlives the page. Unlike persistPage this must be callable
 * synchronously from an unload handler, so it targets PostgREST directly rather
 * than going through supabase-js (whose .update() awaits the session before it
 * ever hits the network).
 *
 * Keeps persistPage's optimistic-concurrency filter: a stale knownTs matches
 * zero rows exactly as `.eq('updated_at', knownTs)` does.
 *
 * Returns false when the save could not be dispatched this way, so the caller
 * falls back to the normal path. Otherwise returns a promise that settles to:
 *   'delivered' -> the row was updated
 *   'rejected'  -> zero rows matched (another device wrote first)
 *   'failed'    -> the request errored
 * If the tab is killed the promise simply never settles; the localStorage
 * draft is the backstop for that case.
 */
const persistPageBeacon = (pageId, payload, knownTs) => {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !knownTs) return false
  if (typeof fetch !== 'function') return false

  const token = getAccessTokenSync()
  if (!token) return false

  const body = JSON.stringify(payload)
  if (new Blob([body]).size > KEEPALIVE_MAX_BYTES) return false

  // select=id asks PostgREST to echo back the updated rows, so an empty list
  // tells us the version check rejected the write.
  const url =
    `${SUPABASE_URL}/rest/v1/pages` +
    `?id=eq.${encodeURIComponent(pageId)}` +
    `&updated_at=eq.${encodeURIComponent(knownTs)}` +
    `&select=id`

  try {
    return fetch(url, {
      method: 'PATCH',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        Prefer: 'return=representation',
      },
      body,
    })
      .then(async (response) => {
        if (!response.ok) return 'failed'
        const rows = await response.json()
        return Array.isArray(rows) && rows.length > 0 ? 'delivered' : 'rejected'
      })
      .catch(() => 'failed')
  } catch {
    return false
  }
}

const fetchServerPage = async (pageId) => {
  const { data } = await supabase
    .from('pages')
    .select('content, updated_at, title')
    .eq('id', pageId)
    .maybeSingle()
  return data ?? null
}

export function useSaveQueue({
  userId,
  activePageRef,
  titleDraftRef,
  pageContentCacheRef,
  remoteContentApplierRef,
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
}) {
  const [saveStatus, setSaveStatus] = useState(SAVE_STATUS.SAVED)
  const [hasPendingSaves, setHasPendingSaves] = useState(false)
  const pendingTitlesRef = useRef({})
  // The notice about saving not working, while it isn't.
  const troubleNoticeRef = useRef(null)

  // Saving is retried every few seconds, so say it once rather than every time.
  const handleSaveError = useCallback((error) => {
    console.error('Saving failed, will try again:', error)
    if (troubleNoticeRef.current !== null) return
    troubleNoticeRef.current = showNotice(
      'Couldn\u2019t save just now. Your changes are kept on this device and will save once the connection is back.',
    )
  }, [])

  const handleSaved = useCallback(
    ({ pageId, payload, outcome }) => {
      if (troubleNoticeRef.current !== null) {
        hideNotice(troubleNoticeRef.current)
        troubleNoticeRef.current = null
      }
      if (pendingTitlesRef.current[pageId]?.trim() === payload.title) {
        delete pendingTitlesRef.current[pageId]
      }
      setPages((previous) =>
        previous.map((item) => (item.id === pageId ? { ...item, ...payload } : item)),
      )

      // Write through so the editor sees its own save without another fetch.
      if (payload.content !== undefined) {
        setPageContent(pageId, payload.content, outcome.nextKnownTs, payload.title)
      }
      if (typeof payload.title === 'string') {
        updateCachedPage(findPage(pageId)?.section_id, pageId, { title: payload.title })
      }

      // Images taken off the page keep their stored file. Deleting it here would
      // break Undo, and break pasting the image into another page.
      // scripts/cleanup-orphaned-images.js removes files nothing uses any more.
    },
    [findPage, setPageContent, setPages, updateCachedPage],
  )

  const controller = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- the factory stores ref-backed getters; it does not read ref values during render
      createSaveQueueController({
        persistPage,
        persistPageBeacon,
        fetchServerPage,
        getBasePage: (id, version) => {
          const entry = pageContentCacheRef.current[id]
          return entry?.updatedAt === version ? entry : undefined
        },
        applyMergedContent: (id, content) => remoteContentApplierRef.current?.(id, content) ?? false,
        onMerged: (id, merged, server) => {
          setPageContent(id, server.content, server.updated_at, server.title)
          setPages(previous => previous.map(page => page.id === id ? { ...page, ...server } : page))
          if (id === activePageRef.current?.id) {
            titleDraftRef.current = merged.title
            setActiveDraft({ ...merged, pageId: id })
          }
          if (merged.title === server.title) delete pendingTitlesRef.current[id]
        },
        getKnownUpdatedAt,
        setKnownUpdatedAt,
        onPendingChange: setHasPendingSaves,
        onStatusChange: (pageId, status) => {
          if (pageId === activePageRef.current?.id) setSaveStatus(status)
        },
        onConflict: setDraftConflict,
        onError: handleSaveError,
        onSaved: handleSaved,
        onDraftCleared: (pageId) => {
          if (pageId === activePageRef.current?.id) {
            setDraftInvalidation((value) => value + 1)
          }
        },
      }),
    [
      activePageRef,
      pageContentCacheRef,
      remoteContentApplierRef,
      setActiveDraft,
      setPageContent,
      setPages,
      titleDraftRef,
      getKnownUpdatedAt,
      handleSaveError,
      handleSaved,
      setDraftConflict,
      setDraftInvalidation,
      setKnownUpdatedAt,
    ],
  )

  useEffect(() => {
    if (userId) return
    pendingTitlesRef.current = {}
    controller.reset()
    troubleNoticeRef.current = null
    setSaveStatus(SAVE_STATUS.SAVED)
  }, [controller, userId])

  useEffect(() => () => controller.dispose(), [controller])

  const clearPendingTitle = useCallback((pageId) => {
    delete pendingTitlesRef.current[pageId]
  }, [])

  const scheduleSave = useCallback(
    (nextContent, nextTitle, pageIdOverride = null) => {
      const pageId = pageIdOverride ?? activePageRef.current?.id
      if (!pageId) return
      const page = findPage(pageId)
      if (!page) return

      if (typeof nextTitle === 'string') {
        pendingTitlesRef.current[pageId] = nextTitle
      }

      const pendingTitle = pendingTitlesRef.current[pageId]
      const fallbackTitle =
        pendingTitle ??
        (pageId === activePageRef.current?.id ? titleDraftRef.current : page.title)
      const title = (nextTitle ?? fallbackTitle)?.trim() || 'Untitled'
      const payload = {
        title,
        content: sanitizeContentForSave(nextContent),
        updated_at: new Date().toISOString(),
      }
      const payloadKey = JSON.stringify({ title: payload.title, content: payload.content })

      controller.schedule({
        pageId,
        payload,
        payloadKey,
      })
    },
    [activePageRef, controller, findPage, titleDraftRef],
  )

  // A title you typed that hasn't finished saving yet.
  const getPendingTitle = useCallback((pageId) => pendingTitlesRef.current[pageId], [])

  // Show a page's title everywhere it appears, including the sidebar.
  const showTitle = useCallback(
    (pageId, title) => {
      const sectionId = findPage(pageId)?.section_id
      setPages((previous) =>
        previous.map((item) => (item.id === pageId ? { ...item, title } : item)),
      )
      updateCachedPage(sectionId, pageId, { title })
    },
    [findPage, setPages, updateCachedPage],
  )

  const handleTitleChange = useCallback(
    (value, editor) => {
      setTitleDraft(value)
      titleDraftRef.current = value
      const page = activePageRef.current
      if (!editor || !page) return
      scheduleSave(editor.getJSON(), value)
      // Don't wait for the save, so the sidebar keeps up with your typing.
      showTitle(page.id, value.trim() || 'Untitled')
    },
    [activePageRef, scheduleSave, setTitleDraft, showTitle, titleDraftRef],
  )

  const resolveConflictWithServer = useCallback(() => {
    if (!draftConflict) return
    clearPageDraft(draftConflict.pageId)
    delete pendingTitlesRef.current[draftConflict.pageId]
    // Save-time conflicts still have the pre-remote-write cache snapshot.
    if (draftConflict.serverContent !== undefined) {
      setPageContent(
        draftConflict.pageId,
        draftConflict.serverContent,
        draftConflict.serverUpdatedAt,
        draftConflict.serverTitle,
      )
    }
    if (typeof draftConflict.serverTitle === 'string') {
      showTitle(draftConflict.pageId, draftConflict.serverTitle)
    }
    controller.discardConflict(draftConflict.pageId)
    setActiveDraft(null)
    setDraftConflict(null)
    setDraftInvalidation((value) => value + 1)
    setSaveStatus(SAVE_STATUS.SAVED)
  }, [
    controller,
    draftConflict,
    setActiveDraft,
    setDraftConflict,
    setDraftInvalidation,
    setPageContent,
    showTitle,
  ])

  const resolveConflictWithDraft = useCallback(() => {
    if (!draftConflict) return
    const { pageId, draftContent, draftTitle } = draftConflict
    setKnownUpdatedAt(pageId, draftConflict.serverUpdatedAt)
    setActiveDraft({ pageId, content: draftContent, title: draftTitle })
    setDraftConflict(null)
    scheduleSave(draftContent, draftTitle, pageId)
  }, [draftConflict, scheduleSave, setActiveDraft, setDraftConflict, setKnownUpdatedAt])

  return {
    saveStatus,
    setSaveStatus,
    hasPendingSaves,
    scheduleSave,
    handleTitleChange,
    showTitle,
    getHasPendingForPage: controller.hasPendingForPage,
    hasLocalChanges: controller.hasLocalChanges,
    settleBeacon: controller.settleBeacon,
    flushAllPendingSaves: controller.flushAll,
    flushSaveForPage: controller.flush,
    clearPendingTitle,
    getPendingTitle,
    // Drops everything queued for a page, including retries.
    discardPendingSave: controller.discardConflict,
    resolveConflictWithServer,
    resolveConflictWithDraft,
  }
}
