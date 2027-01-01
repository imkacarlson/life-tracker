import { useState } from 'react'
import { PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { getSectionPages } from '../utils/sectionPages'
import { canReorder, findRowAt, reorderById } from '../utils/sidebarReorder'

// Pick the place to drop among the rows that can trade places with the dragged
// one: notebooks with notebooks, and sections or pages with their own siblings.
const findDropTarget = ({ active, droppableContainers, droppableRects, pointerCoordinates }) => {
  if (!pointerCoordinates) return []
  const rows = droppableContainers
    .filter((container) => canReorder(active.data.current, container.data.current))
    .map((container) => ({ id: container.id, rect: droppableRects.get(container.id) }))
    .filter((row) => row.rect)
    .map(({ id, rect }) => ({ id, top: rect.top, bottom: rect.bottom }))
  const id = findRowAt(pointerCoordinates.y, rows)
  return id ? [{ id }] : []
}

// Scroll gently, and only when you are right at the top or bottom of the list.
const autoScroll = { threshold: { x: 0, y: 0.1 }, acceleration: 5 }

// What a screen reader says while you drag.
const labelOf = (item) => item?.data.current?.label ?? 'item'
const accessibility = {
  screenReaderInstructions: { draggable: 'Press the up or down arrow key to move this item.' },
  announcements: {
    onDragStart: ({ active }) => `Picked up ${labelOf(active)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${labelOf(active)} is at the place of ${labelOf(over)}.` : undefined,
    onDragEnd: ({ active }) => `Dropped ${labelOf(active)}.`,
    onDragCancel: ({ active }) => `${labelOf(active)} was put back.`,
  },
}

/**
 * Rearranging the sidebar, by dragging a row's handle or with the arrow keys
 * while the handle has focus. Nothing is saved until you let go, and Escape puts
 * the row back.
 *
 * `contextProps` go on DndContext. `draggedItem` is the row in your hand, and
 * `moveByOne(item, direction)` moves a row one place up (-1) or down (1).
 */
export function useSidebarDnd({
  notebooks,
  sections,
  sectionPageCache,
  onReorderNotebooks,
  onReorderSections,
  onReorderPages,
}) {
  const [draggedItem, setDraggedItem] = useState(null)
  // Moving a few pixels first keeps a plain click or tap from starting a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const getSiblings = ({ type, parentId }) => {
    if (type === 'notebook') return notebooks
    if (type === 'section') return sections.filter((section) => section.notebook_id === parentId)
    return getSectionPages(sectionPageCache, parentId)
  }

  const moveToPlaceOf = (item, overId) => {
    const siblings = getSiblings(item)
    const next = reorderById(siblings, item.id, overId)
    if (next === siblings) return
    if (item.type === 'notebook') onReorderNotebooks(next)
    if (item.type === 'section') onReorderSections(item.parentId, next)
    if (item.type === 'page') onReorderPages(item.parentId, next)
  }

  const moveByOne = (item, direction) => {
    const siblings = getSiblings(item)
    const index = siblings.findIndex((sibling) => sibling.id === item.id)
    const neighbor = siblings[index + direction]
    if (neighbor) moveToPlaceOf(item, neighbor.id)
  }

  return {
    draggedItem,
    moveByOne,
    contextProps: {
      sensors,
      accessibility,
      autoScroll,
      collisionDetection: findDropTarget,
      onDragStart: ({ active }) => setDraggedItem(active.data.current),
      onDragCancel: () => setDraggedItem(null),
      onDragEnd: ({ active, over }) => {
        setDraggedItem(null)
        if (over) moveToPlaceOf(active.data.current, over.id)
      },
    },
  }
}
