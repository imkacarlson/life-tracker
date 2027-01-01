import { useEffect, useRef } from 'react'
import { useEditorUIStore } from '../../stores/editorUIStore'
import { needsAttention } from '../../utils/saveStatus'

function EditorHeader({
  pageId,
  title,
  onTitleChange,
  onTitleDone,
  onDelete,
  saveStatus,
  editorTransitioning,
  titleReadOnly,
  editorLocked,
  headerActions,
  showDelete,
}) {
  const titleInputRef = useRef(null)
  const titleFocusPageId = useEditorUIStore((state) => state.titleFocusPageId)
  const setTitleFocusPageId = useEditorUIStore((state) => state.setTitleFocusPageId)
  const locked = titleReadOnly || editorLocked

  // A new page starts with its title selected, so you can type over "Untitled".
  const shouldFocusTitle = Boolean(pageId) && titleFocusPageId === pageId && !locked
  useEffect(() => {
    if (!shouldFocusTitle) return
    titleInputRef.current?.focus()
    titleInputRef.current?.select()
    setTitleFocusPageId(null)
  }, [shouldFocusTitle, setTitleFocusPageId])

  const handleKeyDown = (event) => {
    if (event.nativeEvent.isComposing) return
    const movesOn = ['Enter', 'ArrowDown', 'Tab'].includes(event.key) && !event.shiftKey
    if (!movesOn || !onTitleDone) return
    event.preventDefault()
    onTitleDone()
  }

  return (
    <div className="editor-header">
      <div className="title-row">
        <input
          ref={titleInputRef}
          className="title-input"
          value={title}
          onChange={(event) => {
            if (!locked) onTitleChange(event.target.value)
          }}
          onFocus={(event) => {
            if (event.target.value === 'Untitled') event.target.select()
          }}
          onKeyDown={handleKeyDown}
          // Blank while loading, so a page never looks untitled for a moment.
          placeholder={locked ? '' : 'Untitled'}
          aria-label="Page title"
          enterKeyHint="next"
          readOnly={locked}
        />
        <div className="title-actions">
          {headerActions}
          {showDelete && (
            <button type="button" className="ghost" onClick={onDelete}>
              Delete
            </button>
          )}
        </div>
      </div>
      <div className="status-row">
        <span className={needsAttention(saveStatus) ? 'save-status-attention' : 'subtle'}>
          {editorTransitioning ? 'Loading\u2026' : saveStatus}
        </span>
      </div>
    </div>
  )
}

export default EditorHeader
