import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

const DIRECTION_BY_KEY = { ArrowUp: -1, ArrowDown: 1 }

/**
 * One notebook, section or page that can be rearranged, together with everything
 * inside it, so a whole notebook moves as one. Only the grip starts a drag. The
 * rest of the row stays free for tapping, long-pressing and scrolling.
 *
 * @param {object} props
 * @param {{ type: string, parentId: string | null, id: string, label: string }} props.item
 * @param {(item: object, direction: -1 | 1) => void} props.onMoveByOne
 * @param {React.ReactNode} props.row - the row itself
 * @param {React.ReactNode} [props.children] - what is listed under it
 */
function SortableBranch({ item, onMoveByOne, row, children = null }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: item,
  })

  const handleKeyDown = (event) => {
    const direction = DIRECTION_BY_KEY[event.key]
    if (!direction) return
    event.preventDefault()
    onMoveByOne(item, direction)
  }

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`tree-branch ${isDragging ? 'dragging' : ''}`}
    >
      <div className="tree-row">
        <button
          type="button"
          className="tree-drag-handle"
          {...attributes}
          {...listeners}
          aria-label={`Move ${item.label}`}
          onKeyDown={handleKeyDown}
        >
          <GripIcon />
        </button>
        {row}
      </div>
      {children}
    </div>
  )
}

function GripIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="7" cy="5" r="1.4" fill="currentColor" />
      <circle cx="13" cy="5" r="1.4" fill="currentColor" />
      <circle cx="7" cy="10" r="1.4" fill="currentColor" />
      <circle cx="13" cy="10" r="1.4" fill="currentColor" />
      <circle cx="7" cy="15" r="1.4" fill="currentColor" />
      <circle cx="13" cy="15" r="1.4" fill="currentColor" />
    </svg>
  )
}

export default SortableBranch
