import { useEffect, useRef } from 'react'
import {
  computeScrollAdjustment,
  getToolbarSafeBounds,
  pickScrollSurface,
} from '../utils/scrollIntoViewWithToolbar'
import { getMountedEditorView } from '../utils/editorView'

/**
 * Keep the cursor / current selection visible whenever the mobile toolbar
 * changes height (expand or collapse).
 *
 * Ported from Notesnook's keep-in-view pattern
 * (packages/editor/src/extensions/keep-in-view/keep-in-view.ts):
 *   - measure the current selection rect, from the browser's own selection when
 *     it has one and ProseMirror's coordsAtPos otherwise
 *   - use the toolbar's top edge as the bottom of the safe zone
 *   - scrollBy a bidirectional signed delta so the cursor lands inside the
 *     visible band
 *
 * Only runs while you are typing. When you are just reading, the cursor may be
 * far away, and opening the toolbar must not jump to it.
 *
 * @param {{ enabled: boolean, editor: object, toolbarExpanded: boolean, toolbarRef: React.RefObject, editorPanelRef?: React.RefObject, padding?: number }} opts
 */
export function useKeepCursorVisible({
  enabled,
  editor,
  toolbarExpanded,
  toolbarRef,
  editorPanelRef,
  padding = 16,
}) {
  const prevExpandedRef = useRef(toolbarExpanded)

  useEffect(() => {
    const changed = prevExpandedRef.current !== toolbarExpanded
    prevExpandedRef.current = toolbarExpanded
    if (!enabled) return
    if (!editor) return
    if (!toolbarRef?.current) return
    if (!changed) return

    let rafId = null

    const run = () => {
      rafId = null
      const toolbarEl = toolbarRef.current
      if (!toolbarEl) return

      let cursorTop = null
      let cursorBottom = null

      const view = getMountedEditorView(editor)
      if (!view?.hasFocus()) return

      const sel = window.getSelection()
      if (sel && sel.rangeCount > 0) {
        const rect = sel.getRangeAt(0).getBoundingClientRect()
        if (rect.height > 0) {
          cursorTop = rect.top
          cursorBottom = rect.bottom
        }
      }

      if (cursorBottom === null) {
        try {
          const { head } = editor.state.selection
          const coords = view.coordsAtPos(head)
          cursorTop = coords.top
          cursorBottom = coords.bottom
        } catch {
          return
        }
      }

      const surface = pickScrollSurface(editorPanelRef?.current ?? null)
      const surfaceRect = surface.getRect()
      const { safeTop, safeBottom } = getToolbarSafeBounds({
        surfaceTop: surfaceRect.top,
        surfaceBottom: surfaceRect.bottom,
        toolbarEl,
      })

      const delta = computeScrollAdjustment({
        cursorTop,
        cursorBottom,
        safeTop,
        safeBottom,
        padding,
      })

      if (delta !== 0) surface.scrollBy({ top: delta })
    }

    // Two rAFs: first lets the CSS expand/collapse animation start and the
    // ResizeObserver write the new --toolbar-height; second reads the
    // settled toolbar rect.
    rafId = requestAnimationFrame(() => {
      rafId = requestAnimationFrame(run)
    })

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [enabled, editor, toolbarExpanded, toolbarRef, editorPanelRef, padding])
}
