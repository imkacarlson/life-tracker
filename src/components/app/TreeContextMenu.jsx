import Popover from '../ui/Popover'

/** The right-click (or long-press) menu for a notebook, section or page. */
function TreeContextMenu({
  menu,
  onClose,
  onNewPage,
  onNewSection,
  onRename,
  onDelete,
  onCopy,
  onMove,
}) {
  if (!menu.open || !menu.item) return null

  const itemsByType = {
    notebook: [
      { label: 'New section', onClick: onNewSection },
      { label: 'Rename', onClick: onRename },
      { label: 'Delete', onClick: onDelete, danger: true },
    ],
    section: [
      { label: 'New page', onClick: onNewPage },
      { label: 'Rename', onClick: onRename },
      { label: 'Copy to\u2026', onClick: onCopy },
      { label: 'Move to\u2026', onClick: onMove },
      { label: 'Delete', onClick: onDelete, danger: true },
    ],
    page: [
      { label: 'Rename', onClick: onRename },
      { label: 'Delete', onClick: onDelete, danger: true },
    ],
    // Several selected pages: menu.item is the array of pages.
    pages: [{ label: `Delete ${menu.item.length} pages`, onClick: onDelete, danger: true }],
  }

  return (
    // The menu state carries the x and y of the click, so it is the anchor too.
    <Popover anchor={menu} onClose={onClose} className="menu" role="menu" ariaLabel="Actions">
      {itemsByType[menu.type].map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={`menu-item ${item.danger ? 'danger' : ''}`}
          onClick={item.onClick}
        >
          {item.label}
        </button>
      ))}
    </Popover>
  )
}

export default TreeContextMenu
