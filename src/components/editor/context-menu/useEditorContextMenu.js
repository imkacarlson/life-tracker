import { useCallback, useEffect, useState } from 'react'
import { isTouchOnlyDevice } from '../../../utils/device'
import { getMountedEditorView } from '../../../utils/editorView'

const isTouchEvent = (event) =>
  isTouchOnlyDevice() ||
  event.pointerType === 'touch' ||
  Boolean(event.sourceCapabilities?.firesTouchEvents)

const isInsideSelection = (selection, pos) =>
  !selection.empty &&
  selection.ranges.some((range) => pos >= range.$from.pos && pos <= range.$to.pos)

// The misspelled word that was clicked on, as { word, from, to }, or null.
const findMisspelling = (editor, event, pos) => {
  const getMisspellingAt = editor.storage.spellcheck?.getMisspellingAt
  if (!getMisspellingAt) return null
  const markedWord = event.target.closest('.spellcheck-error')
  // The spot nearest to the click can be just outside the word, so prefer the
  // start of the word itself.
  const wordPos = markedWord ? editor.view.posAtDOM(markedWord, 0) : pos
  return getMisspellingAt(wordPos)
}

/**
 * Opens our own right-click menu in the page. Shift + right-click still gives
 * the browser's menu, and phones keep theirs.
 *
 * @returns {{ menu: { x: number, y: number, misspelling: object | null } | null, closeMenu: () => void }}
 */
export function useEditorContextMenu({ editor, editorLocked }) {
  const [menu, setMenu] = useState(null)
  const closeMenu = useCallback(() => setMenu(null), [])

  useEffect(() => {
    const view = getMountedEditorView(editor)
    if (!view || editorLocked) return undefined

    const handleContextMenu = (event) => {
      if (event.shiftKey || isTouchEvent(event)) return
      event.preventDefault()

      const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
      // Right-clicking what you selected keeps it selected, so you can copy it.
      if (pos !== undefined && !isInsideSelection(editor.state.selection, pos)) {
        editor.chain().focus().setTextSelection(pos).run()
      }
      setMenu({
        x: event.clientX,
        y: event.clientY,
        misspelling: pos === undefined ? null : findMisspelling(editor, event, pos),
      })
    }

    view.dom.addEventListener('contextmenu', handleContextMenu)
    return () => {
      view.dom.removeEventListener('contextmenu', handleContextMenu)
      closeMenu()
    }
  }, [editor, editorLocked, closeMenu])

  return { menu, closeMenu }
}
