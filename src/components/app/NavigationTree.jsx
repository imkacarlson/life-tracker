import { useRef, useState } from 'react'
import { DndContext, DragOverlay } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { getSectionPageEntry } from '../../utils/sectionPages'
import { listVisiblePages } from '../../utils/pageRangeSelection'
import { useExpandedIds } from '../../hooks/useExpandedIds'
import { useSidebarDnd } from '../../hooks/useSidebarDnd'
import { usePageMultiSelect } from './hooks/usePageMultiSelect'
import { useRevealActiveRow } from './hooks/useRevealActiveRow'
import PageList from './tree/PageList'
import SortableBranch from './tree/SortableBranch'
import TreeNode from './tree/TreeNode'

const NOTHING_TAPPED = { notebookId: null, sectionId: null }
const DROP_ANIMATION = { duration: 150, easing: 'ease-out' }

function NavigationTree({
  className = '',
  notebooks,
  sections,
  sectionsLoaded = false,
  sectionPageCache = {},
  activeNotebookId,
  activeSectionId,
  activePageId,
  userId,
  loading,
  compactBadges = false,
  isMobileViewport = false,
  mobileSidebarOpen = false,
  contextMenuOpen = false,
  onSelectNotebook,
  onSelectSection,
  onSelectPage,
  onCreateNotebook,
  onCreateSection,
  onCreatePage,
  onDeletePages,
  onReorderNotebooks,
  onReorderSections,
  onReorderPages,
  onOpenContextMenu,
  onLoadSectionPages,
}) {
  const scrollRef = useRef(null)
  const { draggedItem, moveByOne, contextProps } = useSidebarDnd({
    notebooks,
    sections,
    sectionPageCache,
    onReorderNotebooks,
    onReorderSections,
    onReorderPages,
  })
  const openNotebooks = useExpandedIds(
    `nav-tree-expanded:notebooks:${userId ?? 'anon'}`,
    activeNotebookId,
    notebooks,
  )
  const openSections = useExpandedIds(
    `nav-tree-expanded:sections:${userId ?? 'anon'}`,
    activeSectionId,
    sectionsLoaded ? sections : null,
  )
  const visiblePages = listVisiblePages({
    notebooks,
    sections,
    expandedNotebooks: openNotebooks.expandedIds,
    expandedSections: openSections.expandedIds,
    sectionPageCache,
  })
  const { selectedPages, isPageSelected, selectRangeTo, clearPageSelection } = usePageMultiSelect({
    visiblePages,
    activePageId,
    escapeDisabled: contextMenuOpen,
  })
  useRevealActiveRow({
    containerRef: scrollRef,
    activeKey: `${activeNotebookId}/${activeSectionId}/${activePageId}`,
    paused: Boolean(draggedItem) || (isMobileViewport && !mobileSidebarOpen),
    isDrawer: isMobileViewport,
  })

  // On a phone, tapping a notebook or section only opens its list, so the "new"
  // buttons follow what you last tapped. Closing the drawer starts over.
  const [tapped, setTapped] = useState(NOTHING_TAPPED)
  const [wasDrawerOpen, setWasDrawerOpen] = useState(mobileSidebarOpen)
  if (wasDrawerOpen !== mobileSidebarOpen) {
    setWasDrawerOpen(mobileSidebarOpen)
    setTapped(NOTHING_TAPPED)
  }
  const findById = (items, id) => items.find((item) => item.id === id)
  const newSectionNotebook =
    findById(notebooks, tapped.notebookId) ?? findById(notebooks, activeNotebookId)
  const newPageSection = findById(sections, tapped.sectionId) ?? findById(sections, activeSectionId)

  const toggleNotebook = (notebookId, open) => {
    if (open) openNotebooks.expand(notebookId)
    else openNotebooks.collapse(notebookId)
  }

  const toggleSection = (sectionId, open) => {
    if (!open) {
      openSections.collapse(sectionId)
      return
    }
    openSections.expand(sectionId)
    onLoadSectionPages(sectionId)
  }

  // On a phone the drawer stays open and a notebook or section just opens or
  // closes its list. Only tapping a page goes anywhere.
  const handleOpenNotebook = (notebook) => {
    clearPageSelection()
    if (isMobileViewport) {
      setTapped({ notebookId: notebook.id, sectionId: null })
      toggleNotebook(notebook.id, !openNotebooks.expandedIds.has(notebook.id))
      return
    }
    toggleNotebook(notebook.id, true)
    onSelectNotebook({ notebookId: notebook.id })
  }

  const handleOpenSection = (section) => {
    clearPageSelection()
    if (isMobileViewport) {
      setTapped({ notebookId: section.notebook_id, sectionId: section.id })
      toggleSection(section.id, !openSections.expandedIds.has(section.id))
      return
    }
    toggleSection(section.id, true)
    onSelectSection({ notebookId: section.notebook_id, sectionId: section.id })
  }

  const handleOpenPage = (section) => (event, page) => {
    if (event.shiftKey) {
      // Take focus out of the editor so the next keystroke can't edit the note.
      event.currentTarget.focus({ preventScroll: true })
      selectRangeTo(page.id)
      return
    }
    clearPageSelection()
    onSelectPage({ notebookId: section.notebook_id, sectionId: section.id, pageId: page.id })
  }

  const isInSelection = (page) => selectedPages.length > 1 && isPageSelected(page.id)

  const handlePageKeyDown = (event, page) => {
    if (event.key !== 'Delete') return
    event.preventDefault()
    onDeletePages(isInSelection(page) ? selectedPages : [page])
  }

  const handleMenu = (event, type, item) => {
    if (type === 'page' && isInSelection(item)) {
      onOpenContextMenu(event, 'pages', selectedPages)
      return
    }
    // Right-clicking outside the selection acts on that one item, as in OneNote.
    clearPageSelection()
    onOpenContextMenu(event, type, item)
  }

  const renderSection = (section) => {
    const expanded = openSections.expandedIds.has(section.id)
    return (
      <SortableBranch
        key={section.id}
        item={{ type: 'section', parentId: section.notebook_id, id: section.id, label: section.title }}
        onMoveByOne={moveByOne}
        row={
          <TreeNode
            type="section"
            label={section.title}
            active={section.id === activeSectionId}
            expanded={expanded}
            onToggle={(open) => toggleSection(section.id, open)}
            onOpen={() => handleOpenSection(section)}
            onMenu={(event) => handleMenu(event, 'section', section)}
            icon={
              <span
                className="tree-section-color"
                style={{ backgroundColor: section.color || '#F5F5F4' }}
                aria-hidden="true"
              />
            }
          />
        }
      >
        {expanded ? (
          <div className="tree-children tree-children-pages" role="group">
            <PageList
              sectionId={section.id}
              pageList={getSectionPageEntry(sectionPageCache, section.id)}
              loading={loading && section.id === activeSectionId}
              activePageId={activePageId}
              compactBadges={compactBadges}
              isPageSelected={isPageSelected}
              onOpenPage={handleOpenPage(section)}
              onMenu={handleMenu}
              onPageKeyDown={handlePageKeyDown}
              onMoveByOne={moveByOne}
            />
          </div>
        ) : null}
      </SortableBranch>
    )
  }

  const renderNotebook = (notebook) => {
    const expanded = openNotebooks.expandedIds.has(notebook.id)
    const notebookSections = sections.filter((section) => section.notebook_id === notebook.id)
    return (
      <SortableBranch
        key={notebook.id}
        item={{ type: 'notebook', parentId: null, id: notebook.id, label: notebook.title }}
        onMoveByOne={moveByOne}
        row={
          <TreeNode
            type="notebook"
            label={notebook.title}
            active={notebook.id === activeNotebookId}
            expanded={expanded}
            onToggle={(open) => toggleNotebook(notebook.id, open)}
            onOpen={() => handleOpenNotebook(notebook)}
            onMenu={(event) => handleMenu(event, 'notebook', notebook)}
          />
        }
      >
        {expanded ? (
          <div className="tree-children tree-children-sections" role="group">
            {sectionsLoaded && notebookSections.length === 0 ? (
              <p className="subtle tree-empty">No sections yet.</p>
            ) : null}
            <SortableContext
              items={notebookSections.map((section) => section.id)}
              strategy={verticalListSortingStrategy}
            >
              {notebookSections.map(renderSection)}
            </SortableContext>
          </div>
        ) : null}
      </SortableBranch>
    )
  }

  return (
    <aside className={`nav-tree-container ${className}`}>
      <div className="nav-tree">
        <div className="nav-tree-header">
          <h2>Notebooks</h2>
          <button type="button" className="ghost tree-add-button" onClick={onCreateNotebook}>
            + Notebook
          </button>
        </div>

        <DndContext {...contextProps}>
          <div
            ref={scrollRef}
            className="nav-tree-scroll"
            role="tree"
            aria-multiselectable="true"
            aria-label="Notebook navigation"
          >
            <SortableContext
              items={notebooks.map((notebook) => notebook.id)}
              strategy={verticalListSortingStrategy}
            >
              {notebooks.map(renderNotebook)}
            </SortableContext>
          </div>

          <DragOverlay dropAnimation={DROP_ANIMATION}>
            {draggedItem ? (
              <div className="tree-drag-overlay">
                <span className="tree-label sidebar-title">{draggedItem.label}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>

        <div className="nav-tree-footer">
          {newSectionNotebook ? (
            <button
              type="button"
              className="ghost tree-footer-button"
              onClick={() => onCreateSection(newSectionNotebook.id)}
            >
              <span className="tree-label">+ New section in {newSectionNotebook.title}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="secondary tree-footer-button tree-footer-button-primary"
            onClick={() => onCreatePage(newPageSection)}
            disabled={!newPageSection}
          >
            <span className="tree-label">
              + New page{newPageSection ? ` in ${newPageSection.title}` : ''}
            </span>
          </button>
        </div>
      </div>
    </aside>
  )
}

export default NavigationTree
