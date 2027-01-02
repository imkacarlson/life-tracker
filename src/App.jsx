import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from './hooks/useAuth'
import { useNotebooks } from './hooks/useNotebooks'
import { useSections } from './hooks/useSections'
import { usePages } from './hooks/usePages'
import { useSettings } from './hooks/useSettings'
import { useNavigation } from './hooks/useNavigation'
import { useNavigationHistory } from './hooks/useNavigationHistory'
import { useContentHydration } from './hooks/useContentHydration'
import { useImageUpload } from './hooks/useImageUpload'
import { useCloseOnBack } from './hooks/useCloseOnBack'
import { useEditorSetup } from './hooks/useEditorSetup'
import { useCustomDictionary } from './hooks/useCustomDictionary'
import { useEditorSession } from './hooks/useEditorSession'
import { useResumeRefresh } from './hooks/useResumeRefresh'
import { useApplyRemoteContent } from './hooks/sync/useApplyRemoteContent'
import { useSaveLifecycle } from './components/app/hooks/useSaveLifecycle'
import { useSidebarLayout } from './components/app/hooks/useSidebarLayout'
import { useSidebarMenus } from './components/app/hooks/useSidebarMenus'
import { clearNavHierarchyCache } from './utils/resolveNavHierarchy'
import { isTouchOnlyDevice } from './utils/device'
import { getMountedEditorView } from './utils/editorView'
import { registerDeepLinkSelectionApplier } from './utils/navigationHelpers'
import { applyDeepLinkSelection } from './utils/deepLinkSelection'
import { pickPostDeleteTarget } from './utils/navigationHistoryHelpers'
import { SECTION_PAGE_STATUS, getSectionPageEntry } from './utils/sectionPages'
import { landingTarget } from './utils/landingTarget'
import { SAVE_STATUS } from './utils/saveStatus'
import { useEditorUIStore } from './stores/editorUIStore'
import { useNavigationSelectionStore } from './stores/navigationSelectionStore'
import { hideNotice } from './stores/noticeStore'
import AuthForm from './components/AuthForm'
import WelcomeScreen from './components/WelcomeScreen'
import LoadErrorScreen from './components/LoadErrorScreen'
import Workspace from './components/app/Workspace'
import './styles/index.css'

const POINTER_TAP_DISTANCE_PX = 10

function App() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
  const missingEnv = !supabaseUrl || !supabaseAnonKey

  const pendingEditTapRef = useRef(null)
  const touchNavigationGuardRef = useRef(false)
  const deepLinkFocusGuardRef = useRef(false)
  const [touchNavigationGuard, setTouchNavigationGuard] = useState(false)
  const [deepLinkFocusGuard, setDeepLinkFocusGuard] = useState(false)
  const pointerGestureRef = useRef(null)
  const {
    workspaceRef,
    isMobileViewport,
    sidebarCollapsed,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    isSidebarOpen,
    compactBadges,
    workspaceClassName,
    workspaceStyle,
    handleToggleSidebar,
    handleSidebarResizeStart,
    handleSidebarResizeKeyDown,
  } = useSidebarLayout()

  const clearSelection = useNavigationSelectionStore((state) => state.clearSelection)
  const setDeepLinkFocusGuardValue = useCallback((value) => {
    deepLinkFocusGuardRef.current = value
    setDeepLinkFocusGuard(value)
  }, [])
  const setTouchNavigationGuardValue = useCallback((value) => {
    touchNavigationGuardRef.current = value
    setTouchNavigationGuard(value)
  }, [])

  // Visited-history → "back to previous" on delete. Each resolver returns where
  // to land after deleting the open item: the most-recent surviving sibling,
  // else the adjacent one, else the first remaining (else null).
  const { recordVisit: recordNavVisit, getRecentExisting } = useNavigationHistory()
  const pickAfterDelete = useMemo(() => {
    const pickFor = (kind) => (remainingItems, deletedId, deletedIndex) =>
      pickPostDeleteTarget({
        history: { getRecentExisting },
        kind,
        remainingItems,
        deletedId,
        deletedIndex,
      })
    return { page: pickFor('pages'), section: pickFor('sections'), notebook: pickFor('notebooks') }
  }, [getRecentExisting])
  const { session, loading, message: signInMessage, signIn, signOut, userId } = useAuth()

  const hydrateContentWithSignedUrls = useContentHydration(session)

  // Custom spell-check dictionary (desktop only; no-ops on touch devices).
  const { addWord: addCustomWord } = useCustomDictionary(userId)

  const {
    settingsMode,
    setSettingsMode,
    settingsRow,
    settingsLoading,
    reloadSettings,
    templateSaveStatus,
    settingsContentVersion,
    templateContentRef,
    handleTemplateChange,
    saveTemplateNow,
    setSportsScoresEnabled,
    openSettings,
    closeSettings,
    openDailyTemplate,
    backToSettingsHub,
  } = useSettings(userId, hydrateContentWithSignedUrls)

  const {
    notebooks,
    notebooksLoading,
    notebooksLoadFailed,
    activeNotebookId,
    activeNotebook,
    createNotebook,
    renameNotebook,
    deleteNotebook,
    reorderNotebooks,
  } = useNotebooks(userId, pickAfterDelete.notebook)

  // Keep the boot splash up until BOTH auth and the initial notebooks fetch
  // resolve. Gating on auth alone tore the splash down before notebooks loaded,
  // briefly flashing the empty-account WelcomeScreen for returning users.
  const bootLoading = loading || (Boolean(session) && notebooksLoading)

  const {
    sections,
    sectionsLoading,
    sectionsLoaded,
    sectionsLoadFailed,
    activeSectionId,
    createSection,
    renameSection,
    deleteSection,
    moveSection,
    copySection,
    reorderSections,
  } = useSections(userId, pickAfterDelete.section)
  const bootLoadFailed = notebooksLoadFailed || sectionsLoadFailed

  const {
    pages,
    sectionPageCache,
    loadSectionPagesMeta,
    refreshPageLists,
    retryActivePage,
    activePageId,
    activePage,
    sectionDailySourcePage,
    loadPageContentById,
    titleDraft,
    saveStatus,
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
    draftConflict,
    resolveConflictWithServer,
    resolveConflictWithDraft,
    flushAllPendingSaves,
    flushSaveForPage,
    handleResume,
    resumeSyncing,
    registerRemoteContentApplier,
  } = usePages(userId, pickAfterDelete.page)

  const { session: editorSession, sessionKey, bumpSessionNonce } = useEditorSession({
    activePageId,
    activePage,
    dataLoading,
    settingsMode,
    settingsContentVersion,
    templateContentRef,
    hydrateContentWithSignedUrls,
  })

  const {
    pendingTarget,
    selectNavigationTarget,
    handleInternalHashNavigate,
    clearBlockAnchorIfPresent,
  } = useNavigation({
    session,
    notebooks,
    // After a failed load we don't know what exists, so keep waiting rather than
    // treating your saved place as deleted.
    notebooksLoading: notebooksLoading || notebooksLoadFailed,
    sections,
    sectionPageCache,
    sectionsLoading: sectionsLoading || sectionsLoadFailed,
    loadSectionPagesMeta,
    // The page you came from stays up for a moment, so check whose text this is.
    editorReady: editorSession.status === 'ready' && editorSession.pageId === activePageId,
    flushSaveForPage,
    setDeepLinkFocusGuard: setDeepLinkFocusGuardValue,
  })

  const isSaving = hasPendingSaves || templateSaveStatus !== SAVE_STATUS.SAVED
  const saveEverythingNow = useCallback(() => {
    flushAllPendingSaves()
    void saveTemplateNow()
  }, [flushAllPendingSaves, saveTemplateNow])
  const { confirmLeaveWhileSaving } = useSaveLifecycle({ isSaving, saveEverythingNow })
  const activeSection = sections.find((section) => section.id === activeSectionId) ?? null

  // Record visits so post-delete navigation can return to where you were.
  useEffect(() => {
    if (activeNotebookId) recordNavVisit('notebooks', activeNotebookId)
  }, [activeNotebookId, recordNavVisit])
  useEffect(() => {
    if (activeSectionId) recordNavVisit('sections', activeSectionId)
  }, [activeSectionId, recordNavVisit])
  useEffect(() => {
    if (activePageId) recordNavVisit('pages', activePageId)
  }, [activePageId, recordNavVisit])

  // Load every section's page list once the sections are known.
  const sectionIdsRef = useRef([])
  useEffect(() => {
    sectionIdsRef.current = sections.map((section) => section.id)
  }, [sections])
  useEffect(() => {
    if (sectionsLoaded) void refreshPageLists(sectionIdsRef.current)
  }, [sectionsLoaded, refreshPageLists])

  const handleAppPointerDownCapture = useCallback(
    (event) => {
      const target = event.target
      if (!(target instanceof Element)) {
        pointerGestureRef.current = null
        return
      }
      const isInternalLink = Boolean(
        target.closest('a[href^="#pg="], a[href^="#sec="], a[href^="#nb="]'),
      )
      const isEditorContent = Boolean(target.closest('.ProseMirror'))
      pointerGestureRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        isInternalLink,
        isEditorContent,
      }
    },
    [],
  )
  const handleAppPointerUpCapture = useCallback(
    (event) => {
      // Tapping a toolbar button or a picker must not clear the armed deep-link selection —
      // a real mouse selection survives toolbar clicks too, so this lets you apply
      // Bold, then Strike, then Highlight to the same landed line.
      const eventTarget = event.target
      if (eventTarget instanceof Element && eventTarget.closest('.toolbar, .popover, .popover-backdrop')) {
        pointerGestureRef.current = null
        return
      }
      const gesture = pointerGestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      pointerGestureRef.current = null
      if (gesture.isInternalLink) return
      const moved =
        Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) >
        POINTER_TAP_DISTANCE_PX
      if (moved) {
        pendingEditTapRef.current = null
        return
      }
      if (deepLinkFocusGuardRef.current || touchNavigationGuardRef.current) {
        pendingEditTapRef.current = {
          left: event.clientX,
          top: event.clientY,
          inEditor: gesture.isEditorContent,
        }
      } else {
        pendingEditTapRef.current = null
      }
      if (gesture.isEditorContent) {
        suppressFocusRef.current = false
        if (touchNavigationGuardRef.current) {
          setTouchNavigationGuardValue(false)
        }
      }
      clearBlockAnchorIfPresent()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- suppressFocusRef is a stable ref deliberately omitted; including it is a no-op
    [clearBlockAnchorIfPresent, setTouchNavigationGuardValue],
  )
  const handleAppPointerCancelCapture = useCallback(() => {
    pointerGestureRef.current = null
    pendingEditTapRef.current = null
  }, [])
  const handleAppKeyDownCapture = useCallback(
    (event) => {
      if (event.isComposing) return
      if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return
      const target = event.target
      if (target instanceof Element && target.closest('a[href^="#pg="], a[href^="#sec="], a[href^="#nb="]')) return
      clearBlockAnchorIfPresent()
    },
    [clearBlockAnchorIfPresent],
  )
  const uploadImageRef = useRef(null)

  const { editor, editorMatchesSession, editorHasContent, suppressFocusRef } = useEditorSetup({
    editorSession,
    sessionKey,
    scheduleSave,
    onTemplateChange: handleTemplateChange,
    pendingEditTapRef,
    touchNavigationGuard,
    onNavigateHash: handleInternalHashNavigate,
    uploadImageRef,
    deepLinkFocusGuard,
    deepLinkFocusGuardRef,
    resumeSyncing,
  })

  // Lets edits from another device replace what's on screen (see usePages).
  useApplyRemoteContent({
    editor,
    editorSession,
    hydrate: hydrateContentWithSignedUrls,
    register: registerRemoteContentApplier,
  })

  const finalUploadImageAndInsert = useImageUpload(userId, editor)

  useEffect(() => {
    uploadImageRef.current = finalUploadImageAndInsert
  }, [finalUploadImageAndInsert])

  // Drive the deep-link text selection from navigationHelpers' DOM-pure landing
  // path. On touch we skip focus so the keyboard stays quiet; on desktop we focus
  // so native Ctrl+C / shortcuts work immediately, like a real mouse selection.
  useEffect(() => {
    if (!editor) return undefined
    registerDeepLinkSelectionApplier((blockId) => {
      applyDeepLinkSelection(editor, blockId, { focus: !isTouchOnlyDevice() })
    })
    return () => registerDeepLinkSelectionApplier(null)
  }, [editor])

  const primeTouchNavigationGuard = useCallback(() => {
    if (!isTouchOnlyDevice()) return
    setTouchNavigationGuardValue(true)
    suppressFocusRef.current = true
    const view = getMountedEditorView(editor)
    if (!view) return
    window.getSelection()?.removeAllRanges()
    view.dom.blur()
    requestAnimationFrame(() => {
      const nextView = getMountedEditorView(editor)
      if (nextView) {
        window.getSelection()?.removeAllRanges()
        nextView.dom.blur()
      }
    })
  }, [editor, suppressFocusRef, setTouchNavigationGuardValue])

  // Android's Back button steps out of Settings instead of changing the page
  // behind it. Following a link to a page closes Settings too.
  useCloseOnBack(settingsMode === 'hub', closeSettings)
  useCloseOnBack(settingsMode === 'daily-template', backToSettingsHub)
  useEffect(() => {
    if (!settingsMode) return undefined
    const close = () => setSettingsMode(null)
    window.addEventListener('hashchange', close)
    return () => window.removeEventListener('hashchange', close)
  }, [settingsMode, setSettingsMode])

  // Tear down the boot splash (baked into index.html) once auth resolves. The
  // error boundary and an inline failsafe timeout also remove it, so this is
  // just the primary, happy-path removal.
  useEffect(() => {
    if ((missingEnv || !bootLoading) && typeof window !== 'undefined' && window.__removeAppSplash) {
      window.__removeAppSplash()
    }
  }, [missingEnv, bootLoading, session, notebooksLoading])

  // On returning to the foreground / regaining network: resubscribe realtime
  // and refetch the active page so a change made on another device shows up.
  // Refresh the page lists too, so pages added somewhere else appear.
  const handleAppResume = useCallback(() => {
    void handleResume()
    void refreshPageLists(sectionIdsRef.current)
  }, [handleResume, refreshPageLists])
  useResumeRefresh(handleAppResume)

  const handleSignOut = async () => {
    if (!(await confirmLeaveWhileSaving())) return
    if (!(await signOut())) return
    clearNavHierarchyCache()
    hideNotice()
    clearSelection()
    setSettingsMode(null)
    setTouchNavigationGuardValue(false)
    setDeepLinkFocusGuardValue(false)
  }

  const goTo = (target) => {
    if (settingsMode) setSettingsMode(null)
    primeTouchNavigationGuard()
    selectNavigationTarget(target)
    if (isMobileViewport) setMobileSidebarOpen(false)
  }

  // Open a notebook or section at the page you last had open there.
  const openLastPageIn = (target) =>
    goTo(landingTarget(target, { sections, sectionPageCache, getRecentExisting }))

  // Put the cursor in the page's title as soon as the page is open.
  const goToTitle = (page, section) => {
    useEditorUIStore.getState().setTitleFocusPageId(page.id)
    goTo({ notebookId: section.notebook_id, sectionId: section.id, pageId: page.id })
  }

  const handleCreateNotebook = async () => {
    const created = await createNotebook(session)
    if (created) goTo({ notebookId: created.id })
  }

  const creatingPageRef = useRef(false)
  const handleCreatePage = async (section = activeSection) => {
    // Ignore a second tap while the first page is still being created.
    if (!section || creatingPageRef.current) return
    creatingPageRef.current = true
    const created = await createPage(session, section.id)
    creatingPageRef.current = false
    if (created) goToTitle(created, section)
  }

  const handleCreateSection = async (notebookId = activeNotebookId) => {
    const created = await createSection(session, notebookId)
    if (created) goTo({ notebookId, sectionId: created.id })
  }

  const handleRenamePage = (page) => {
    const section = sections.find((item) => item.id === page.section_id)
    if (section) goToTitle(page, section)
  }

  // Gives back true if it worked.
  const handleMoveSection = async (section, destNotebookId) => {
    const moved = await moveSection(section, destNotebookId)
    // Your open page moved with it, so follow it there.
    if (moved && section.id === activeSectionId) {
      selectNavigationTarget({
        notebookId: destNotebookId,
        sectionId: section.id,
        pageId: activePageId,
      })
    }
    return moved
  }

  const sidebarMenus = useSidebarMenus({
    notebooks,
    onNewPage: handleCreatePage,
    onNewSection: handleCreateSection,
    onRenameNotebook: renameNotebook,
    onRenameSection: renameSection,
    onRenamePage: handleRenamePage,
    onDeleteNotebook: deleteNotebook,
    onDeleteSection: deleteSection,
    onDeletePages: deletePages,
    onCopySection: (section, destNotebookId) => copySection(section, destNotebookId, session),
    onMoveSection: handleMoveSection,
  })

  // Enter or Down in the title moves on to the page's text.
  const handleTitleDone = () => {
    if (!editor || editorLocked || resumeSyncing) return
    suppressFocusRef.current = false
    setTouchNavigationGuardValue(false)
    editor.setEditable(true, false)
    editor.commands.focus('start')
  }

  const isSettingsHub = settingsMode === 'hub'
  const isTemplateEditing = settingsMode === 'daily-template'
  const isSamePageBlockAnchor =
    Boolean(pendingTarget?.blockId) &&
    pendingTarget.notebookId === activeNotebookId &&
    pendingTarget.sectionId === activeSectionId &&
    pendingTarget.pageId === activePageId
  const navigationRequiresEditorTransition = Boolean(
    pendingTarget &&
      !isSamePageBlockAnchor &&
      (pendingTarget.notebookId !== activeNotebookId ||
        pendingTarget.sectionId !== activeSectionId ||
        pendingTarget.pageId !== activePageId),
  )
  // editorTransitioning is true only while content is actually loading — the
  // activeSectionPending gate is gone because the content cache + session status
  // already covers that wait accurately.
  const editorTransitioning =
    (pendingTarget && navigationRequiresEditorTransition && editorSession.status !== 'ready') ||
    editorSession.status === 'loading'
  const hasEditorTarget =
    !activePage?.loadFailed &&
    (Boolean(activePage) ||
      Boolean(activePageId) ||
      navigationRequiresEditorTransition ||
      dataLoading)
  // True until the editor really holds the open page. The title box and toolbar
  // stay locked meanwhile, so an edit can't land on the page you just left.
  const editorLocked =
    editorSession.status !== 'ready' ||
    !editorMatchesSession ||
    editorSession.pageId !== activePageId ||
    editorTransitioning
  // A deep-link block jump owns scroll; scroll restoration must defer to it.
  const deepLinkActive = Boolean(pendingTarget?.blockId)
  // Contextual empty state: match the message to where the user actually is.
  const editorEmptyState = (() => {
    if (activePage?.loadFailed) return { kind: 'error', onRetry: retryActivePage }
    if (activeSectionId) {
      const entry = getSectionPageEntry(sectionPageCache, activeSectionId)
      if (entry.status === SECTION_PAGE_STATUS.LOADED && entry.pages.length === 0) {
        return { kind: 'section', onCreatePage: () => handleCreatePage() }
      }
    }
    if (
      activeNotebookId &&
      sections.filter((s) => s.notebook_id === activeNotebookId).length === 0
    ) {
      return {
        kind: 'notebook',
        onCreateSection: () => handleCreateSection(),
      }
    }
    return { kind: 'none' }
  })()
  const breadcrumb = (
    settingsMode
      ? ['Settings', isTemplateEditing && 'Daily Template']
      : [activeNotebook?.title, activeSection?.title, titleDraft || activePage?.title]
  ).filter(Boolean)

  // Name the browser tab after what's open.
  const tabTitle = [session && breadcrumb.at(-1), 'Life Tracker'].filter(Boolean).join(' \u00b7 ')
  useEffect(() => {
    document.title = tabTitle
  }, [tabTitle])

  if (missingEnv) {
    return (
      <div className="app-page">
        <h1>Life Tracker</h1>
        <div className="card">
          <p>Missing Supabase environment variables.</p>
          <p>
            Set these in a <code>.env.local</code> file, then restart the dev server:
          </p>
          <ul>
            <li>VITE_SUPABASE_URL</li>
            <li>VITE_SUPABASE_ANON_KEY</li>
          </ul>
        </div>
      </div>
    )
  }

  if (bootLoading) {
    // The branded splash baked into index.html is still covering the screen;
    // render nothing so there's one continuous loading state, not three. This
    // also waits on the initial notebooks fetch so returning users don't flash
    // the empty-account WelcomeScreen before their pages load.
    return null
  }

  if (!session) {
    return <AuthForm onSignIn={signIn} message={signInMessage} />
  }

  if (bootLoadFailed) {
    return <LoadErrorScreen />
  }

  if (notebooks.length === 0) {
    return <WelcomeScreen session={session} onCreateNotebook={handleCreateNotebook} onSignOut={handleSignOut} />
  }

  const interactionHandlers = {
    onPointerDownCapture: handleAppPointerDownCapture,
    onPointerUpCapture: handleAppPointerUpCapture,
    onPointerCancelCapture: handleAppPointerCancelCapture,
    onKeyDownCapture: handleAppKeyDownCapture,
  }
  const headerProps = {
    breadcrumb,
    settingsActive: Boolean(settingsMode),
    sidebarOpen: isSidebarOpen,
    onToggleSidebar: handleToggleSidebar,
    onOpenSettings: openSettings,
    onSignOut: handleSignOut,
  }
  const layout = {
    workspaceClassName,
    workspaceStyle,
    isMobileViewport,
    isSidebarOpen,
    sidebarCollapsed,
    closeMobileSidebar: () => setMobileSidebarOpen(false),
    onSidebarResizeStart: handleSidebarResizeStart,
    onSidebarResizeKeyDown: handleSidebarResizeKeyDown,
  }
  const navigationTreeProps = {
    className: `${isSidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`,
    notebooks,
    sections,
    sectionsLoaded,
    sectionPageCache,
    activeNotebookId,
    activeSectionId,
    activePageId,
    userId,
    loading: dataLoading,
    compactBadges,
    isMobileViewport,
    mobileSidebarOpen,
    contextMenuOpen: sidebarMenus.menuOpen,
    onSelectNotebook: openLastPageIn,
    onSelectSection: openLastPageIn,
    onSelectPage: goTo,
    onCreateNotebook: handleCreateNotebook,
    onCreateSection: handleCreateSection,
    onCreatePage: handleCreatePage,
    onDeletePages: deletePages,
    onReorderNotebooks: reorderNotebooks,
    onReorderSections: reorderSections,
    onReorderPages: reorderSectionPages,
    onOpenContextMenu: sidebarMenus.openMenu,
    onLoadSectionPages: loadSectionPagesMeta,
  }
  const settings = {
    isHub: isSettingsHub,
    isTemplateEditing,
    showPrimaryEditor: !settingsMode,
    hubProps: {
      onEditDailyTemplate: openDailyTemplate,
      onBackToPages: closeSettings,
      loading: settingsLoading && !settingsRow,
      loadFailed: !settingsRow,
      onRetry: reloadSettings,
      // Missing row or null column means enabled — matches the column default
      // and the edge function's own reading of it.
      sportsScoresEnabled: settingsRow?.sports_scores_enabled ?? true,
      onToggleSportsScores: setSportsScoresEnabled,
    },
  }
  const templateEditorProps = {
    editor,
    editorLocked: editorSession.status !== 'ready' || !editorMatchesSession,
    showSkeleton: !editorHasContent,
    title: 'Daily Template',
    onTitleChange: () => {},
    onDelete: () => {},
    saveStatus: templateSaveStatus,
    onImageUpload: finalUploadImageAndInsert,
    hasEditorTarget: true,
    notebookId: activeNotebookId,
    sectionId: activeSectionId,
    pageId: activePageId,
    allPages: pages,
    userId,
    titleReadOnly: true,
    showDelete: false,
    isMobileViewport,
    headerActions: (
      <button type="button" className="ghost" onClick={() => backToSettingsHub()}>
        Done
      </button>
    ),
    showAiDaily: false,
  }
  const primaryEditorProps = {
    editor,
    editorLocked,
    showSkeleton: !editorHasContent,
    title: titleDraft,
    onTitleChange: (value) => handleTitleChange(value, editor),
    onTitleDone: handleTitleDone,
    // Read-only while the resume check pulls in edits from other devices.
    titleReadOnly: resumeSyncing,
    onDelete: deleteActivePage,
    saveStatus,
    onImageUpload: finalUploadImageAndInsert,
    hasEditorTarget: hasEditorTarget,
    editorTransitioning,
    notebookId: activeNotebookId,
    sectionId: activeSectionId,
    pageId: activePageId,
    restorePageId: editorSession.pageId,
    allPages: pages,
    dailySourcePage: sectionDailySourcePage,
    loadPageContentById,
    onSetDailySourcePage: setDailySourcePage,
    dailySourceSaving,
    userId,
    deepLinkActive,
    isMobileViewport,
    emptyState: editorEmptyState,
    onAddCustomWord: addCustomWord,
  }
  const conflictModalProps = {
    conflict: draftConflict,
    onUseServer: () => {
      resolveConflictWithServer()
      bumpSessionNonce()
    },
    onUseDraft: () => {
      resolveConflictWithDraft()
      bumpSessionNonce()
    },
  }

  return (
    <Workspace
      interactionHandlers={interactionHandlers}
      headerProps={headerProps}
      workspaceRef={workspaceRef}
      layout={layout}
      navigationTreeProps={navigationTreeProps}
      settings={settings}
      templateEditorProps={templateEditorProps}
      primaryEditorProps={primaryEditorProps}
      treeContextMenuProps={sidebarMenus.menuProps}
      copyMoveModalProps={sidebarMenus.copyMoveProps}
      conflictModalProps={conflictModalProps}
    />
  )
}

export default App
