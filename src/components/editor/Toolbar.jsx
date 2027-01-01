import { useEffect, useMemo, useRef } from 'react'
import { useEditorState } from '@tiptap/react'
import { useKeepCursorVisible } from '../../hooks/useKeepCursorVisible'
import { useEditorUIStore } from '../../stores/editorUIStore'
import { isKeyboardShown } from '../../utils/keyboardShown'
import FindBar from './FindBar'
import { ToolbarContext } from './toolbar/ToolbarContext'
import PhoneToolbar from './toolbar/PhoneToolbar'
import DesktopToolbar from './toolbar/DesktopToolbar'
import { selectToolbarEditorState } from './toolbar/toolbarEditorState'
import { useFindBar } from './toolbar/useFindBar'

function Toolbar({
  editor,
  controlsDisabled,
  isTouchOnly,
  isPhoneLayout,
  toolbarRef,
  editorPanelRef,
  onImageUpload,
  onAiDailyGenerate,
  showAiDaily,
  title,
  pageActions,
  tableActions,
}) {
  // Keep button affordances fresh without re-rendering every tool for ordinary
  // typing transactions that leave the visible toolbar state unchanged.
  useEditorState({
    editor,
    selector: selectToolbarEditorState,
  })

  const toolbarExpanded = useEditorUIStore((s) => s.toolbarExpanded)
  const findOpen = useEditorUIStore((s) => s.findOpen)
  const findQuery = useEditorUIStore((s) => s.findQuery)
  const findStatus = useEditorUIStore((s) => s.findStatus)

  const findInputRef = useRef(null)

  const { openFind, closeFind, handleFindQueryChange, handleFindNext, handleFindPrev } =
    useFindBar({ editor, controlsDisabled, findInputRef })

  useEffect(() => {
    if (controlsDisabled) return undefined
    const handleKeyDown = (event) => {
      if (event.key?.toLowerCase() !== 'f') return
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      openFind()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [controlsDisabled, openFind])

  // Keep the cursor in view when the phone tray opens over it.
  useKeepCursorVisible({ enabled: isPhoneLayout, editor, toolbarExpanded, toolbarRef, editorPanelRef })

  // Publish the phone toolbar's height so CSS can keep things clear of it.
  useEffect(() => {
    if (!isPhoneLayout || !toolbarRef?.current) return undefined
    const el = toolbarRef.current
    const publishHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      document.documentElement.style.setProperty('--toolbar-height', `${height}px`)
    }
    const ro = new ResizeObserver((entries) => {
      if (!entries[0]) return
      publishHeight()
    })
    publishHeight()
    ro.observe(el)
    return () => {
      ro.disconnect()
      document.documentElement.style.removeProperty('--toolbar-height')
    }
  }, [isPhoneLayout, toolbarRef])

  const ctxValue = useMemo(
    () => ({
      isTouchOnly,
      isPhoneLayout,
      controlsDisabled,
      editorPanelRef,
      title,
      onImageUpload,
      onAiDailyGenerate,
      showAiDaily,
      pageActions,
      tableActions,
      openFind,
    }),
    [
      isTouchOnly, isPhoneLayout, controlsDisabled, editorPanelRef, title,
      onImageUpload, onAiDailyGenerate, showAiDaily,
      pageActions, tableActions, openFind,
    ],
  )

  // Pressing a greyed-out button or a gap must not take the cursor out of the
  // page, which on a phone also hides the keyboard.
  const keepCursorInPage = (event) => {
    if (event.target.closest('input')) return
    if (!isTouchOnly || isKeyboardShown()) event.preventDefault()
  }

  const findBar = findOpen ? (
    <FindBar
      inputRef={findInputRef}
      findQuery={findQuery}
      findStatus={findStatus}
      onFindQueryChange={handleFindQueryChange}
      onFindPrev={handleFindPrev}
      onFindNext={handleFindNext}
      onClose={closeFind}
    />
  ) : null

  return (
    <ToolbarContext.Provider value={ctxValue}>
      <div
        ref={toolbarRef}
        className={`toolbar${isPhoneLayout ? ' toolbar-phone' : ''}${controlsDisabled ? ' disabled' : ''}`}
        onMouseDown={keepCursorInPage}
      >
        {isPhoneLayout ? (
          // There is no room for both, so Find takes the toolbar's place.
          findBar ?? <PhoneToolbar editor={editor} />
        ) : (
          <>
            <DesktopToolbar editor={editor} />
            {findBar}
          </>
        )}
      </div>
    </ToolbarContext.Provider>
  )
}

export default Toolbar
