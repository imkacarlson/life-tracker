import { useEffect, useRef } from 'react'

const LONG_PRESS_MS = 500

/**
 * The clickable part of a sidebar row: an arrow for rows that open, a marker or
 * color, and the name.
 *
 * @param {object} props
 * @param {'notebook' | 'section' | 'page'} props.type
 * @param {string} props.label
 * @param {boolean} props.active - whether you are in it
 * @param {boolean} [props.selected] - part of a Shift+click selection
 * @param {boolean} [props.expanded] - leave out for rows that don't open
 * @param {(expanded: boolean) => void} [props.onToggle]
 * @param {(event: object) => void} props.onOpen - clicked
 * @param {(event: object) => void} props.onMenu - right-clicked or long-pressed
 * @param {(event: object) => void} [props.onKeyDown]
 * @param {React.ReactNode} [props.icon] - shown before the name
 * @param {React.ReactNode} [props.badge] - shown after the name
 */
function TreeNode({
  type,
  label,
  active,
  selected,
  expanded,
  onToggle,
  onOpen,
  onMenu,
  onKeyDown,
  icon = null,
  badge = null,
}) {
  const longPressTimerRef = useRef(null)
  const cancelLongPress = () => clearTimeout(longPressTimerRef.current)
  useEffect(() => () => clearTimeout(longPressTimerRef.current), [])

  const handleTouchStart = (event) => {
    const touch = event.touches[0]
    if (!touch) return
    const { clientX, clientY } = touch
    longPressTimerRef.current = setTimeout(
      () => onMenu({ preventDefault() {}, clientX, clientY }),
      LONG_PRESS_MS,
    )
  }

  const handleKeyDown = (event) => {
    // The side arrow keys open and close a row, as in a file list.
    if (onToggle && event.key === 'ArrowRight') onToggle(true)
    if (onToggle && event.key === 'ArrowLeft') onToggle(false)
    onKeyDown?.(event)
  }

  return (
    <button
      type="button"
      role="treeitem"
      aria-expanded={expanded}
      aria-selected={selected}
      aria-current={active ? 'page' : undefined}
      className={`tree-node tree-node-${type} ${active ? 'active' : ''} ${selected ? 'selected' : ''}`}
      title={label}
      onClick={onOpen}
      // Without this, Shift+click stretches the browser's text selection.
      onMouseDown={(event) => event.shiftKey && event.preventDefault()}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        cancelLongPress()
        onMenu(event)
      }}
      onTouchStart={handleTouchStart}
      onTouchEnd={cancelLongPress}
      onTouchMove={cancelLongPress}
    >
      {onToggle ? (
        <span
          className={`tree-chevron ${expanded ? 'expanded' : ''}`}
          onClick={(event) => {
            event.stopPropagation()
            onToggle(!expanded)
          }}
          aria-hidden="true"
        >
          <ChevronIcon />
        </span>
      ) : null}
      {icon}
      <span className="tree-label sidebar-title">{label}</span>
      {badge}
    </button>
  )
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 20 20">
      <path
        d="M7 5.75 11.75 10 7 14.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default TreeNode
