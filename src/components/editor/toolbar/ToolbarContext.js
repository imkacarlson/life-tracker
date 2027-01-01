import { createContext, useContext } from 'react'

/**
 * Parent-owned values that individual toolbar tools need. Tools read from
 * context instead of having ~10 single-use props threaded through Toolbar.
 *
 * Shape:
 *   isTouchOnly:                bool — mobile / touch device flag
 *   isPhoneLayout:              bool — one-row toolbar with a tray
 *   controlsDisabled:           bool — true while a page is loading
 *   editorPanelRef:             ref  — editor scroll container (for find scroll)
 *   title:                      str  — used for the export filename
 *   onImageUpload:              fn   — invoked by the image tool
 *   onAiDailyGenerate:          fn   — invoked by the AI Daily tool
 *   showAiDaily:                bool — gates AI group visibility
 *   pageActions:                arr  — what the More menu offers
 *   tableActions:               arr  — what it adds inside a table
 *   openFind:                   fn   — provided by useFindBar
 */
export const ToolbarContext = createContext(null)

export function useToolbarContext() {
  const ctx = useContext(ToolbarContext)
  if (!ctx) {
    throw new Error('useToolbarContext must be used inside <ToolbarContext.Provider>')
  }
  return ctx
}
