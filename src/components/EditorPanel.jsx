import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { isTouchOnlyDevice } from '../utils/device'
import { getMountedEditorView } from '../utils/editorView'
import { useContentZoom } from '../hooks/useContentZoom'
import { useKeepCaretAboveKeyboard } from '../hooks/useKeepCaretAboveKeyboard'
import { useScrollRestoration } from '../hooks/useScrollRestoration'
import { useEditorUIStore } from '../stores/editorUIStore'
import EditorHeader from './editor/EditorHeader'
import Toolbar from './editor/Toolbar'
import ToolbarDock from './editor/ToolbarDock'
import EditorShell from './editor/EditorShell'
import { useAiDaily } from './editor/ai/useAiDaily'
import EditorContextMenu from './editor/context-menu/EditorContextMenu'
import { useEditorContextMenu } from './editor/context-menu/useEditorContextMenu'
import { buildPageActions } from './editor/pageActions'
import { buildTableCommands } from './editor/table/tableCommands'

function EditorPanel({
  editor,
  editorLocked = false,
  showSkeleton = false,
  title,
  onTitleChange,
  onTitleDone,
  onDelete,
  saveStatus,
  onImageUpload,
  hasEditorTarget,
  editorTransitioning = false,
  notebookId,
  sectionId,
  pageId,
  restorePageId = null,
  allPages,
  dailySourcePage = null,
  loadPageContentById = null,
  onSetDailySourcePage = null,
  dailySourceSaving = false,
  userId,
  titleReadOnly = false,
  showDelete = true,
  headerActions = null,
  showAiDaily = true,
  deepLinkActive = false,
  isMobileViewport = false,
  emptyState = null,
  onAddCustomWord = null,
}) {
  const editorPanelRef = useRef(null)
  const editorShellRef = useRef(null)
  const toolbarRef = useRef(null)
  const zoomBadgeRef = useRef(null)
  const zoomHintRef = useRef(null)

  const highlightColor = useEditorUIStore((state) => state.highlightColor)
  const resetOnPageChange = useEditorUIStore((state) => state.resetOnPageChange)

  const isTouchOnly = useMemo(() => isTouchOnlyDevice(), [])
  const { zoomLevel, resetZoom, showHint, dismissHint, gestureRecent, isZoomSupported } =
    useContentZoom(editorShellRef, isTouchOnly, restorePageId)
  useKeepCaretAboveKeyboard({
    enabled: isTouchOnly,
    editor,
    toolbarRef,
    editorPanelRef,
    padding: 20,
  })
  useScrollRestoration({
    containerRef: editorPanelRef,
    editor,
    // Use the committed session id. The live page id changes before content swaps.
    pageId: restorePageId ?? pageId,
    ready: hasEditorTarget && !editorLocked,
    skip: deepLinkActive,
    zoomLevel,
    isTouchOnly,
  })

  // Touch commands avoid focusing a blurred editor, which would open the keyboard.
  const editorCmd = useCallback(() => {
    if (!editor) return null
    const view = getMountedEditorView(editor)
    return isTouchOnly && !view?.hasFocus() ? editor.chain() : editor.chain().focus()
  }, [editor, isTouchOnly])

  const { handleGenerateDaily } = useAiDaily({
    editor,
    ready: hasEditorTarget && !editorLocked,
    notebookId,
    sectionId,
    pageId,
    allPages,
    dailySourcePage,
    loadPageContentById,
    userId,
  })

  // The actions in the toolbar's "…" menu and in the right-click menu.
  const tableActions = useMemo(
    () => buildTableCommands({ editor, editorCmd }),
    [editor, editorCmd],
  )
  const isTracker = Boolean(pageId) && dailySourcePage?.id === pageId
  const pageActions = useMemo(
    () =>
      buildPageActions({
        editor,
        title,
        notebookId,
        sectionId,
        pageId,
        isTracker,
        isTrackerSaving: dailySourceSaving,
        onSetTracker: onSetDailySourcePage,
      }),
    [
      editor, title, notebookId, sectionId, pageId,
      isTracker, dailySourceSaving, onSetDailySourcePage,
    ],
  )
  const { menu, closeMenu } = useEditorContextMenu({ editor, editorLocked })

  useEffect(() => {
    if (!editor) return
    // eslint-disable-next-line react-hooks/immutability -- Tiptap extension storage is intentionally mutable runtime state.
    editor.storage.highlightColor = highlightColor ?? null
  }, [editor, highlightColor])

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined
    window.__lifeTrackerEditor = editor ?? null
    return () => {
      if (window.__lifeTrackerEditor === editor) {
        window.__lifeTrackerEditor = null
      }
    }
  }, [editor])

  // Reset page-local UI and pre-focus without Tiptap restoring an old selection.
  useLayoutEffect(() => {
    resetOnPageChange()
    if (!editor || editorLocked) return
    const view = getMountedEditorView(editor)
    if (!view) return
    if (isTouchOnly && !view.hasFocus()) return
    view.dom.focus({ preventScroll: true })
  }, [pageId, editor, editorLocked, resetOnPageChange, isTouchOnly])

  const committedPageId = restorePageId ?? pageId ?? ''

  return (
    <section
      className="editor-panel"
      ref={editorPanelRef}
      data-editor-page-id={committedPageId}
      data-editor-ready={hasEditorTarget && !editorLocked ? 'true' : 'false'}
    >
      {/* With no page open there is only the message in EditorShell. */}
      {hasEditorTarget && (
        <EditorHeader
          pageId={committedPageId}
          title={title}
          onTitleChange={onTitleChange}
          onTitleDone={onTitleDone}
          onDelete={onDelete}
          saveStatus={saveStatus}
          editorTransitioning={editorTransitioning}
          titleReadOnly={titleReadOnly}
          editorLocked={editorLocked}
          headerActions={headerActions}
          showDelete={showDelete}
        />
      )}

      {hasEditorTarget && (
        <ToolbarDock editorPanelRef={editorPanelRef} isTouchOnly={isTouchOnly}>
          <Toolbar
            editor={editor}
            controlsDisabled={editorLocked}
            isTouchOnly={isTouchOnly}
            isPhoneLayout={isTouchOnly || isMobileViewport}
            toolbarRef={toolbarRef}
            editorPanelRef={editorPanelRef}
            onImageUpload={onImageUpload}
            onAiDailyGenerate={handleGenerateDaily}
            showAiDaily={showAiDaily}
            title={title}
            pageActions={pageActions}
            tableActions={tableActions}
          />
        </ToolbarDock>
      )}

      <EditorShell
        ref={editorShellRef}
        hasEditorTarget={hasEditorTarget}
        showSkeleton={showSkeleton}
        editor={editor}
        emptyState={emptyState}
      />

      {isZoomSupported && zoomLevel !== 1.0 && (
        <button
          ref={zoomBadgeRef}
          type="button"
          className={`zoom-badge${gestureRecent ? ' zoom-badge--active' : ''}`}
          onMouseDown={(event) => event.preventDefault()}
          onTouchStart={(event) => event.preventDefault()}
          onClick={resetZoom}
          aria-label={`Zoom ${Math.round(zoomLevel * 100)}%. Tap to reset.`}
        >
          {Math.round(zoomLevel * 100)}%
        </button>
      )}

      {showHint && (
        <div ref={zoomHintRef} className="zoom-hint" onClick={dismissHint}>
          Pinch to zoom. Tap badge to reset.
        </div>
      )}

      {menu && (
        <EditorContextMenu
          editor={editor}
          menu={menu}
          onClose={closeMenu}
          pageActions={pageActions}
          tableActions={tableActions}
          onAddCustomWord={onAddCustomWord}
          onImageUpload={onImageUpload}
        />
      )}
    </section>
  )
}

export default EditorPanel
