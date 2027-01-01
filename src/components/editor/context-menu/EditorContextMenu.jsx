import MenuItems from '../../ui/MenuItems'
import Popover from '../../ui/Popover'
import { isInTable } from '../toolbar/toolbarEditorState'
import { copySelection, cutSelection, pasteClipboard } from './clipboardActions'
import SpellingItems from './SpellingItems'

/** The menu you get by right-clicking in a page on a laptop. */
function EditorContextMenu({
  editor,
  menu,
  onClose,
  pageActions,
  tableActions,
  onAddCustomWord,
  onImageUpload,
}) {
  const nothingSelected = editor.state.selection.empty
  const clipboardActions = [
    { label: 'Cut', action: () => cutSelection(editor), disabled: nothingSelected },
    { label: 'Copy', action: () => copySelection(editor), disabled: nothingSelected },
    { label: 'Paste', action: () => pasteClipboard(editor, onImageUpload) },
  ]

  return (
    // The menu state carries the x and y of the click, so it is the anchor too.
    <Popover anchor={menu} onClose={onClose} className="menu" role="menu" ariaLabel="Actions">
      {menu.misspelling ? (
        <SpellingItems
          editor={editor}
          misspelling={menu.misspelling}
          onClose={onClose}
          onAddCustomWord={onAddCustomWord}
        />
      ) : null}
      <MenuItems
        groups={[clipboardActions, pageActions, isInTable(editor) ? tableActions : []]}
        onClose={onClose}
      />
    </Popover>
  )
}

export default EditorContextMenu
