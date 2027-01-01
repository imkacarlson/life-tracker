import { useState } from 'react'
import { hideNotice, showDone, showNotice } from '../../../stores/noticeStore'
import { getDestinationNotebooks } from '../../../utils/copyMoveDestinations'

const CLOSED_MENU = { open: false, x: 0, y: 0, type: null, item: null }
const CLOSED_COPY_MOVE = { open: false, action: null, section: null, destId: '' }

/**
 * The sidebar's right-click menu, and the dialog it opens for copying or moving
 * a section. Gives back the props for both.
 */
export function useSidebarMenus({
  notebooks,
  onNewPage,
  onNewSection,
  onRenameNotebook,
  onRenameSection,
  onRenamePage,
  onDeleteNotebook,
  onDeleteSection,
  onDeletePages,
  onCopySection,
  onMoveSection,
}) {
  const [menu, setMenu] = useState(CLOSED_MENU)
  const [copyMove, setCopyMove] = useState(CLOSED_COPY_MOVE)

  const openMenu = (event, type, item) => {
    event.preventDefault()
    setMenu({ open: true, x: event.clientX, y: event.clientY, type, item })
  }

  const closeMenu = () => setMenu(CLOSED_MENU)

  const openCopyMove = (action, section) => {
    const destinations = getDestinationNotebooks(notebooks, action, section)
    setCopyMove({
      open: true,
      action,
      section,
      destId: destinations.length === 1 ? destinations[0].id : '',
    })
  }

  const confirmCopyMove = async () => {
    const { action, section, destId } = copyMove
    if (!destId) return
    setCopyMove(CLOSED_COPY_MOVE)
    const destTitle = notebooks.find((notebook) => notebook.id === destId)?.title

    if (action === 'move') {
      if (await onMoveSection(section, destId)) {
        showDone(`Moved \u201c${section.title}\u201d to ${destTitle}`)
      }
      return
    }
    // A big section takes a few seconds to copy.
    const progressNotice = showNotice(`Copying \u201c${section.title}\u201d\u2026`)
    if (await onCopySection(section, destId)) {
      hideNotice(progressNotice)
      showDone(`Copied \u201c${section.title}\u201d to ${destTitle}`)
    }
  }

  const renameByType = {
    notebook: onRenameNotebook,
    section: onRenameSection,
    page: onRenamePage,
  }
  const deleteByType = {
    notebook: onDeleteNotebook,
    section: onDeleteSection,
    page: (page) => onDeletePages([page]),
    pages: onDeletePages,
  }

  // Close the menu, then do what was picked with the item it was opened on.
  const pick = (action) => () => {
    closeMenu()
    action(menu.item)
  }

  return {
    openMenu,
    menuOpen: menu.open,
    menuProps: {
      menu,
      onClose: closeMenu,
      onNewPage: pick(onNewPage),
      onNewSection: pick((notebook) => onNewSection(notebook.id)),
      onRename: pick((item) => renameByType[menu.type](item)),
      onDelete: pick((item) => deleteByType[menu.type](item)),
      onCopy: pick((section) => openCopyMove('copy', section)),
      onMove: pick((section) => openCopyMove('move', section)),
    },
    copyMoveProps: {
      modal: copyMove,
      notebooks,
      onDestChange: (destId) => setCopyMove((previous) => ({ ...previous, destId })),
      onClose: () => setCopyMove(CLOSED_COPY_MOVE),
      onConfirm: confirmCopyMove,
    },
  }
}
