import { useRef } from 'react'
import {
  LinkIcon, ImageIcon, TableIcon, ShadingIcon, ChevronDownIcon,
} from '../../ToolbarIcons'
import { editLink } from '../../../../extensions/keyboard/editLink'
import { useEditorUIStore } from '../../../../stores/editorUIStore'
import ShadingPicker from '../ShadingPicker'
import TablePicker from '../TablePicker'
import { useToolbarContext } from '../ToolbarContext'
import { isInTable } from '../toolbarEditorState'
import { cmd } from '../toolHelpers'
import { PopoverBtn } from './PopoverBtn'
import { Btn } from './ToolButton'

// --- Link -----------------------------------------------------------------

export function LinkTool({ editor }) {
  return (
    <Btn
      active={editor?.isActive('link')}
      onActivate={() => editor && editLink(editor)}
      title="Link"
      ariaLabel="Add or edit link"
    >
      <LinkIcon />
    </Btn>
  )
}

// --- Image (button + hidden file input) ----------------------------------

export function ImageTool() {
  const { onImageUpload } = useToolbarContext()
  const inputRef = useRef(null)
  const handleFileChange = (event) => {
    const file = event.target.files?.[0]
    if (file) onImageUpload?.(file)
    event.target.value = ''
  }
  return (
    <>
      <Btn
        onActivate={() => inputRef.current?.click()}
        title="Image"
        ariaLabel="Insert image"
      >
        <ImageIcon />
      </Btn>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="file-input"
      />
    </>
  )
}

// --- Table (insert picker + cell shading) --------------------------------
// Row, column and delete actions live in the More and right-click menus.

export function TableTool({ editor }) {
  return (
    <PopoverBtn
      title="Table"
      ariaLabel="Insert table"
      buttonContent={<TableIcon />}
      popoverLabel="Table size"
    >
      {(close) => (
        <TablePicker
          onInsert={(rows, cols) => {
            close()
            cmd(editor)?.insertTable({ rows, cols, withHeaderRow: false }).run()
          }}
        />
      )}
    </PopoverBtn>
  )
}

const getCellShading = (editor) =>
  editor?.getAttributes('tableHeader')?.backgroundColor ||
  editor?.getAttributes('tableCell')?.backgroundColor ||
  null

const setCellShading = (editor, color) =>
  cmd(editor)?.setCellAttribute('backgroundColor', color).run()

// The shading buttons only show while the cursor is inside a table. The color
// bar shows the color that will be applied; "active" is the cell's real color.
export function ShadingTool({ editor }) {
  const shadingColor = useEditorUIStore((s) => s.shadingColor)
  if (!isInTable(editor)) return null

  const isShaded = Boolean(getCellShading(editor))

  return (
    <Btn
      active={isShaded}
      onActivate={() => setCellShading(editor, isShaded ? null : shadingColor)}
      title="Cell shading"
    >
      <ShadingIcon />
      <span
        className="toolbar-color-bar"
        style={{ backgroundColor: shadingColor ?? 'transparent' }}
      />
    </Btn>
  )
}

export function ShadingColorTool({ editor }) {
  const { isPhoneLayout } = useToolbarContext()
  const setShadingColor = useEditorUIStore((s) => s.setShadingColor)
  if (!isInTable(editor)) return null

  return (
    <PopoverBtn
      title="Cell shading colors"
      className={isPhoneLayout ? '' : 'toolbar-btn-caret'}
      buttonContent={isPhoneLayout ? <ShadingIcon /> : <ChevronDownIcon />}
      popoverLabel="Cell shading colors"
    >
      {(close) => (
        <ShadingPicker
          currentColor={getCellShading(editor)}
          onPick={(color, { keepOpen = false } = {}) => {
            if (!keepOpen) close()
            setShadingColor(color)
            setCellShading(editor, color)
          }}
        />
      )}
    </PopoverBtn>
  )
}
