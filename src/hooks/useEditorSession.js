import { useState, useEffect, useRef, useCallback } from 'react'
import { normalizeContent, withBlankLastLine } from '../utils/contentHelpers'
import {
  computeSessionMode,
  computeSessionStatusSync,
  computeSessionKey,
} from '../utils/editorSessionHelpers'

// When you switch to a page that isn't loaded yet, the page you were on stays up
// this long before the loading placeholder takes over. Most pages arrive sooner,
// so the switch is one clean swap instead of a flash.
const LOADING_DELAY_MS = 150

/**
 * Manages the editor session lifecycle using Notesnook's pattern:
 * pre-load content before the editor mounts, gate on a 'ready' status,
 * and drive remounts via a stable sessionKey.
 *
 * Returns { session, sessionKey, bumpSessionNonce } where:
 *   session.status is 'idle' | 'loading' | 'ready'
 *   sessionKey changes on every page switch or forced refresh
 *   bumpSessionNonce() forces a remount without changing the page (e.g. conflict resolution)
 */
export function useEditorSession({
  activePageId,
  activePage,
  dataLoading,
  settingsMode,
  settingsContentVersion,
  templateContentRef,
  hydrateContentWithSignedUrls,
}) {
  const [nonce, setNonce] = useState(0)
  const [session, setSession] = useState({
    id: 'idle',
    pageId: null,
    mode: 'idle',
    title: '',
    content: null,
    status: 'idle',
  })

  // Prevent re-hydrating the same session on every autosave (activePage changes
  // frequently as content is saved back). Only re-hydrate when session identity changes.
  const lastHydratedSessionKeyRef = useRef(null)
  // Cancel stale in-flight hydration when session changes before hydration completes.
  const hydrationRequestIdRef = useRef(0)
  // Track page switches so we always re-hydrate when returning to a previously visited
  // page whose content is already in the cache (same key, but content changed since last visit).
  const lastActivePageIdRef = useRef(activePageId)
  const sessionStatusRef = useRef(session.status)
  useEffect(() => {
    sessionStatusRef.current = session.status
  }, [session.status])

  const bumpSessionNonce = useCallback(() => {
    setNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    const mode = computeSessionMode(settingsMode, activePageId)
    const syncStatus = computeSessionStatusSync(mode, activePage)
    const sessionKey = computeSessionKey(mode, activePageId, nonce, activePage, settingsContentVersion)

    // When switching to a different page, clear the hydration guard so we always
    // re-hydrate — even if the content is already in the cache and the session key
    // happens to be the same as a previous visit (e.g., same nonce, cache hit).
    if (lastActivePageIdRef.current !== activePageId) {
      lastActivePageIdRef.current = activePageId
      lastHydratedSessionKeyRef.current = null
    }

    if (syncStatus === 'idle') {
      lastHydratedSessionKeyRef.current = null
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset session state when sync transitions to idle
      setSession({
        id: sessionKey,
        pageId: null,
        mode,
        title: '',
        content: null,
        status: 'idle',
      })
      return
    }

    if (syncStatus === 'loading') {
      const showLoading = () =>
        setSession((prev) =>
          prev.status === 'loading' && prev.id === sessionKey
            ? prev
            : {
                id: sessionKey,
                pageId: activePageId,
                mode,
                title: '',
                content: null,
                status: 'loading',
              },
        )
      if (sessionStatusRef.current !== 'ready') {
        showLoading()
        return
      }
      const timer = window.setTimeout(showLoading, LOADING_DELAY_MS)
      return () => window.clearTimeout(timer)
    }

    // syncStatus === 'pending-hydration'
    // Skip re-hydration for the same session key (avoids redundant work on autosave updates).
    if (lastHydratedSessionKeyRef.current === sessionKey) return

    const requestId = ++hydrationRequestIdRef.current
    let cancelled = false

    const hydrate = async () => {
      let rawContent
      if (mode === 'template') {
        rawContent = normalizeContent(templateContentRef?.current)
      } else {
        rawContent = normalizeContent(activePage?.content)
      }

      const hydratedContent = await hydrateContentWithSignedUrls(rawContent)

      if (cancelled || hydrationRequestIdRef.current !== requestId) return

      lastHydratedSessionKeyRef.current = sessionKey
      setSession({
        id: sessionKey,
        pageId: mode === 'page' ? activePageId : null,
        mode,
        title: activePage?.title ?? '',
        content: withBlankLastLine(hydratedContent),
        status: 'ready',
      })
    }

    hydrate()

    return () => {
      cancelled = true
    }
  }, [
    activePageId,
    activePage,
    dataLoading,
    settingsMode,
    settingsContentVersion,
    nonce,
    hydrateContentWithSignedUrls,
    templateContentRef,
  ])

  // Key the editor off the committed session state, not the optimistic derived
  // inputs. Otherwise the editor can mount with EMPTY_DOC while hydration is
  // still in flight and then miss the later ready-state content.
  return { session, sessionKey: session.id, bumpSessionNonce }
}
