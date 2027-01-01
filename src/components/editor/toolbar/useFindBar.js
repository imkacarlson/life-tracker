import { useCallback, useEffect } from 'react'
import { findInDocPluginKey } from '../../../extensions/findInDoc'
import { useEditorUIStore } from '../../../stores/editorUIStore'
import { isTouchOnlyDevice } from '../../../utils/device'
import { isKeyboardShown } from '../../../utils/keyboardShown'

const MAX_QUERY_LENGTH = 100

// The selected words, if they would make a sensible search.
const getSelectedWords = (editor) => {
  const { $from, $to } = editor.state.selection
  if (!$from.sameParent($to)) return ''
  const text = editor.state.doc.textBetween($from.pos, $to.pos, ' ', ' ').trim()
  return text.length <= MAX_QUERY_LENGTH ? text : ''
}

/**
 * Owns the FindBar's wiring:
 *  1. Registers open/close callbacks on editor.storage.findInDoc so the custom
 *     extension can trigger the bar (e.g. from a keyboard shortcut).
 *  2. Copies what was found into the store on every transaction. Never the query:
 *     the plugin trims it, which would eat the space you just typed.
 *  3. Exposes the handlers the FindBar UI needs.
 *
 * Scrolling the current match into view is handled centrally by the editor's
 * handleScrollToSelection override (see useEditorSetup.js): the find commands
 * call setSelection().scrollIntoView(), which routes through that single
 * chrome-aware scroll. This hook no longer scrolls itself.
 *
 * The two ProseMirror reaches (editor.storage.findInDoc and
 * findInDocPluginKey.getState) are load-bearing; preserve their semantics.
 */
export function useFindBar({ editor, controlsDisabled, findInputRef }) {
  const setFindOpen = useEditorUIStore((s) => s.setFindOpen)
  const setFindQuery = useEditorUIStore((s) => s.setFindQuery)
  const setFindStatus = useEditorUIStore((s) => s.setFindStatus)

  const openFind = useCallback(() => {
    if (!editor) return
    const words = getSelectedWords(editor)
    if (words) {
      setFindQuery(words)
      editor.commands.setFindQuery(words)
    }
    setFindOpen(true)
    // Already open: jump back to the box. Otherwise it focuses itself as it appears.
    findInputRef.current?.focus()
    findInputRef.current?.select()
  }, [editor, setFindOpen, setFindQuery, findInputRef])

  const closeFind = useCallback(() => {
    setFindOpen(false)
    setFindQuery('')
    editor?.commands?.clearFind?.()
    if (!editor || controlsDisabled) return
    // On touch, only return focus to the editor if the keyboard is already up
    // (user is mid-edit). If the user dismissed the keyboard, re-focusing would
    // force it back open — see the same guard in useEditorFocusRecovery Effect 3.
    if (isTouchOnlyDevice() && !isKeyboardShown()) return
    requestAnimationFrame(() => {
      editor.chain().focus().run()
    })
  }, [editor, controlsDisabled, setFindOpen, setFindQuery])

  const handleFindQueryChange = useCallback((value) => {
    setFindQuery(value)
    editor?.commands?.setFindQuery?.(value)
  }, [editor, setFindQuery])

  const handleFindNext = useCallback(() => {
    editor?.commands?.findNext?.()
  }, [editor])

  const handleFindPrev = useCallback(() => {
    editor?.commands?.findPrev?.()
  }, [editor])

  // The findInDoc extension stores open/close callbacks on its storage so the
  // keyboard-shortcut binding can trigger them; preserved verbatim.
  useEffect(() => {
    if (!editor) return undefined
    const findStorage = editor.storage.findInDoc
    if (!findStorage) return undefined
    // eslint-disable-next-line react-hooks/immutability -- Tiptap's prescribed mutable editor.storage bridge (see comment above)
    findStorage.open = openFind
    findStorage.close = closeFind
    return () => {
      if (editor.storage?.findInDoc) {
        editor.storage.findInDoc.open = null
        editor.storage.findInDoc.close = null
      }
    }
  }, [editor, openFind, closeFind])

  // Mirror what was found into the store on every transaction.
  useEffect(() => {
    if (!editor) return undefined
    const syncFindState = () => {
      const pluginState = findInDocPluginKey.getState(editor.state)
      if (!pluginState) return
      setFindStatus(pluginState)
    }
    syncFindState()
    editor.on('transaction', syncFindState)
    return () => editor.off('transaction', syncFindState)
  }, [editor, setFindStatus])

  return { openFind, closeFind, handleFindQueryChange, handleFindNext, handleFindPrev }
}
