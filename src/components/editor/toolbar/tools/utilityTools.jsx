import { SearchIcon, MoreIcon } from '../../ToolbarIcons'
import MenuItems from '../../../ui/MenuItems'
import { useToolbarContext } from '../ToolbarContext'
import { isInTable } from '../toolbarEditorState'
import { PopoverBtn } from './PopoverBtn'
import { Btn } from './ToolButton'

// --- Find -----------------------------------------------------------------

export function FindTool() {
  const { openFind } = useToolbarContext()
  return (
    <Btn
      onActivate={openFind}
      title="Find"
      ariaLabel="Find in page"
    >
      <SearchIcon />
    </Btn>
  )
}

// --- More menu ------------------------------------------------------------

export function MoreTool({ editor }) {
  const { pageActions, tableActions } = useToolbarContext()

  return (
    <PopoverBtn
      title="More"
      ariaLabel="More actions"
      buttonContent={<MoreIcon />}
      popoverClassName="menu"
      popoverLabel="More actions"
    >
      {(close) => (
        <MenuItems
          groups={[pageActions, isInTable(editor) ? tableActions : []]}
          onClose={close}
        />
      )}
    </PopoverBtn>
  )
}
