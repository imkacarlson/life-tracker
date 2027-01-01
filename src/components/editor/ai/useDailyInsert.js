import { useEffect } from 'react'
import { useEditorUIStore } from '../../../stores/editorUIStore'

/**
 * Puts a finished AI Daily where the cursor was when you asked for it, no matter
 * what you have done since:
 *  - typed somewhere else: the spot moves along with the text around it
 *  - opened another page: it is added when you come back to the first one
 */
export function useDailyInsert({ editor, pageId, ready }) {
  const dailyInsert = useEditorUIStore((state) => state.dailyInsert)
  const setDailyInsert = useEditorUIStore((state) => state.setDailyInsert)
  const isForThisPage = ready && Boolean(editor) && dailyInsert?.pageId === pageId
  const hasArrived = Boolean(dailyInsert?.content)

  useEffect(() => {
    if (!isForThisPage || hasArrived) return undefined
    const followEdits = ({ transaction }) => {
      const current = useEditorUIStore.getState().dailyInsert
      if (!current) return
      const position = transaction.mapping.map(current.position)
      if (position !== current.position) setDailyInsert({ ...current, position })
    }
    editor.on('transaction', followEdits)
    return () => editor.off('transaction', followEdits)
  }, [editor, isForThisPage, hasArrived, setDailyInsert])

  useEffect(() => {
    if (!isForThisPage || !hasArrived) return
    const { position, content } = useEditorUIStore.getState().dailyInsert
    setDailyInsert(null)
    const spot = Math.min(position, editor.state.doc.content.size)
    // Leave the cursor alone if you have moved on to something else.
    const cursorIsThere = editor.state.selection.to === spot
    editor.commands.insertContentAt(spot, content, { updateSelection: cursorIsThere })
  }, [editor, isForThisPage, hasArrived, setDailyInsert])
}
