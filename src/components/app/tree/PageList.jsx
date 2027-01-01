import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { SECTION_PAGE_STATUS } from '../../../utils/sectionPages'
import SortableBranch from './SortableBranch'
import TreeNode from './TreeNode'

/** The pages listed under an open section. `pageList` is its page cache entry. */
function PageList({
  sectionId,
  pageList,
  loading,
  activePageId,
  compactBadges,
  isPageSelected,
  onOpenPage,
  onMenu,
  onPageKeyDown,
  onMoveByOne,
}) {
  const { pages, status } = pageList
  const loaded = status === SECTION_PAGE_STATUS.LOADED

  if (pages.length === 0 && !loaded && (loading || status === SECTION_PAGE_STATUS.LOADING)) {
    return (
      <div className="tree-page-skeleton" role="status" aria-label="Loading pages">
        <span />
        <span />
      </div>
    )
  }
  if (pages.length === 0 && loaded) return <p className="subtle tree-empty">No pages yet.</p>

  return (
    <SortableContext items={pages.map((page) => page.id)} strategy={verticalListSortingStrategy}>
      {pages.map((page) => (
        <SortableBranch
          key={page.id}
          item={{ type: 'page', parentId: sectionId, id: page.id, label: page.title }}
          onMoveByOne={onMoveByOne}
          row={
            <TreeNode
              type="page"
              label={page.title}
              active={page.id === activePageId}
              selected={isPageSelected(page.id)}
              onOpen={(event) => onOpenPage(event, page)}
              onMenu={(event) => onMenu(event, 'page', page)}
              onKeyDown={(event) => onPageKeyDown(event, page)}
              icon={<span className="tree-page-marker" aria-hidden="true" />}
              badge={page.isDailySource ? <TrackerBadge compact={compactBadges} /> : null}
            />
          }
        />
      ))}
    </SortableContext>
  )
}

function TrackerBadge({ compact }) {
  return (
    <span
      className={`tracker-page-badge ${compact ? 'compact' : ''}`}
      title="Tracker page for AI Daily"
      aria-label="Tracker page for AI Daily"
    >
      {compact ? 'T' : 'TRACKER'}
    </span>
  )
}

export default PageList
