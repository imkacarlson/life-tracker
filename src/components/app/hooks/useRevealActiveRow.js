import { useEffect } from 'react'

const DRAWER_SLIDE_MS = 320

/**
 * Scroll the sidebar so the row you are on is in view, after a link, the Back
 * button or opening the phone's drawer takes you somewhere.
 *
 * @param {object} params
 * @param {React.RefObject<HTMLElement>} params.containerRef - what scrolls
 * @param {string} params.activeKey - changes whenever you go somewhere else
 * @param {boolean} params.paused - true while dragging or while the drawer is shut
 * @param {boolean} params.isDrawer - wait for the phone's drawer to slide in
 */
export function useRevealActiveRow({ containerRef, activeKey, paused, isDrawer }) {
  useEffect(() => {
    if (paused) return undefined
    const timer = setTimeout(
      () => {
        const activeRows = containerRef.current?.querySelectorAll('.tree-node.active') ?? []
        // The last one is the page, or the section when there is no page.
        const row = activeRows[activeRows.length - 1]
        // A freshly opened drawer shows what is around it too. Otherwise move
        // the list no more than needed.
        row?.scrollIntoView({ block: isDrawer ? 'center' : 'nearest' })
      },
      isDrawer ? DRAWER_SLIDE_MS : 0,
    )
    return () => clearTimeout(timer)
  }, [containerRef, activeKey, paused, isDrawer])
}
