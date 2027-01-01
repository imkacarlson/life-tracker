import { UndoIcon, RedoIcon, ExportIcon } from '../../ToolbarIcons'
import { serializeDocForExport } from '../../../../lib/serializeDocForExport'
import { useToolbarContext } from '../ToolbarContext'
import { canRedo, canUndo } from '../toolbarEditorState'
import { cmd } from '../toolHelpers'
import { Btn } from './ToolButton'

// --- History --------------------------------------------------------------

export function UndoTool({ editor }) {
  const { controlsDisabled } = useToolbarContext()
  return (
    <Btn
      disabled={controlsDisabled || !canUndo(editor)}
      onActivate={() => cmd(editor)?.undo().run()}
      title="Undo"
      testId="toolbar-undo"
    >
      <UndoIcon />
    </Btn>
  )
}

export function RedoTool({ editor }) {
  const { controlsDisabled } = useToolbarContext()
  return (
    <Btn
      disabled={controlsDisabled || !canRedo(editor)}
      onActivate={() => cmd(editor)?.redo().run()}
      title="Redo"
    >
      <RedoIcon />
    </Btn>
  )
}

// --- Export ---------------------------------------------------------------

export function ExportTool({ editor }) {
  const { title } = useToolbarContext()
  const handleExport = () => {
    if (!editor) return
    const rawTitle = title?.trim() || 'Untitled'
    const safeTitle = rawTitle.replace(/[\\/:*?"<>|]+/g, '').trim() || 'Untitled'
    const doc = editor.getJSON()
    const text = serializeDocForExport(doc, rawTitle)
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${safeTitle}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }
  return (
    <Btn onActivate={handleExport} title="Export">
      <ExportIcon />
    </Btn>
  )
}
