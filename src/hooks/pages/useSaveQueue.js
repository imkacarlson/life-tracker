import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  getAccessTokenSync,
  supabase,
} from '../../lib/supabase'
import { sanitizeContentForSave } from '../../utils/contentHelpers'
import { deleteImagesFromStorage, findRemovedImagePaths } from '../../utils/imageCleanup'
import { clearPageDraft } from '../../utils/localDrafts'
import { createSaveQueueController } from './saveQueueController'
import { logActivity } from '../../lib/activityLog'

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
  pagesRef,
  activePageRef,
  titleDraftRef,
  pageContentCacheRef,
  remoteContentApplierRef,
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
}) {
  const [saveStatus, setSaveStatus] = useState('Saved')
  const [hasPendingSaves, setHasPendingSaves] = useState(false)
  const pendingTitlesRef = useRef({})

  const handleSaved = useCallback(
    ({ pageId, payload, outcome }) => {
      const oldContent = pageContentCacheRef.current[pageId]?.content ?? null
      if (pendingTitlesRef.current[pageId] === payload.title) {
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
        const sectionId = pagesRef.current.find((item) => item.id === pageId)?.section_id
        updateCachedPage(sectionId, pageId, { title: payload.title })
      }

      // Storage cleanup is best-effort; a failed delete only leaves an orphan
      // for the existing manual cleanup script.
      const removedPaths = findRemovedImagePaths(oldContent, payload.content)
      if (removedPaths.length > 0) {
        void deleteImagesFromStorage(removedPaths)
      }
    },
    [pageContentCacheRef, setPageContent, setPages, pagesRef, updateCachedPage],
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
          // Successful saves are already covered by 'edit' events; keep the problems.
          if (status === 'Error' || status === 'Conflict') {
            logActivity(status === 'Error' ? 'save_error' : 'save_conflict', {}, { pageId })
          }
        },
        onConflict: setDraftConflict,
        onError: setMessage,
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
      handleSaved,
      setDraftConflict,
      setDraftInvalidation,
      setKnownUpdatedAt,
      setMessage,
    ],
  )

  useEffect(() => {
    if (userId) return
    pendingTitlesRef.current = {}
    controller.reset()
    setSaveStatus('Saved')
  }, [controller, userId])

  useEffect(() => () => controller.dispose(), [controller])

  const clearPendingTitle = useCallback((pageId) => {
    delete pendingTitlesRef.current[pageId]
  }, [])

  const scheduleSave = useCallback(
    (nextContent, nextTitle, pageIdOverride = null) => {
      const pageId = pageIdOverride ?? activePageRef.current?.id
      if (!pageId) return
      // Atomic navigation can resolve the active page from the metadata cache
      // before the section's full page list has finished loading. The editor is
      // already safe to use at that point, so let its resolved active page back
      // the save instead of silently dropping an early edit.
      const page =
        pagesRef.current.find((item) => item.id === pageId) ??
        (activePageRef.current?.id === pageId ? activePageRef.current : null)
      if (!page) return

      if (typeof nextTitle === 'string') {
        pendingTitlesRef.current[pageId] = nextTitle
      }

      const pendingTitle = pendingTitlesRef.current[pageId]
      const fallbackTitle =
        pendingTitle ??
        (pageId === activePageRef.current?.id ? titleDraftRef.current : page.title)
      const title = (nextTitle ?? fallbackTitle)?.trim() || 'Untitled Tracker'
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
    [activePageRef, controller, titleDraftRef, pagesRef],
  )

  const handleTitleChange = useCallback(
    (value, editor) => {
      setTitleDraft(value)
      titleDraftRef.current = value
      if (!editor || !activePageRef.current) return
      scheduleSave(editor.getJSON(), value)
    },
    [activePageRef, scheduleSave, setTitleDraft, titleDraftRef],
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
      setPages((previous) =>
        previous.map((item) =>
          item.id === draftConflict.pageId
            ? {
                ...item,
                title: draftConflict.serverTitle,
                updated_at: draftConflict.serverUpdatedAt,
              }
            : item,
        ),
      )
    }
    controller.discardConflict(draftConflict.pageId)
    setActiveDraft(null)
    setDraftConflict(null)
    setDraftInvalidation((value) => value + 1)
    setSaveStatus('Saved')
  }, [
    controller,
    draftConflict,
    setActiveDraft,
    setDraftConflict,
    setDraftInvalidation,
    setPageContent,
    setPages,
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
    getHasPendingForPage: controller.hasPendingForPage,
    hasLocalChanges: controller.hasLocalChanges,
    settleBeacon: controller.settleBeacon,
    flushAllPendingSaves: controller.flushAll,
    flushSaveForPage: controller.flush,
    clearPendingTitle,
    // Drops everything queued for a page, including retries.
    discardPendingSave: controller.discardConflict,
    resolveConflictWithServer,
    resolveConflictWithDraft,
  }
}
