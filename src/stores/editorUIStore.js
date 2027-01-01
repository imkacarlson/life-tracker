import { create } from 'zustand'
import { readStoredColor, saveStoredColor } from '../utils/storage'
import {
  HIGHLIGHT_COLOR_KEY,
  SHADING_COLOR_KEY,
} from '../utils/constants'

export const useEditorUIStore = create((set, get) => ({
  // Phone toolbar: is the tray with the extra tools open?
  toolbarExpanded: false,
  setToolbarExpanded: (v) => set((state) => ({
    toolbarExpanded: typeof v === 'function' ? v(state.toolbarExpanded) : v,
  })),

  // Put the cursor in this page's title once the page is open (see EditorHeader).
  titleFocusPageId: null,
  setTitleFocusPageId: (pageId) => set({ titleFocusPageId: pageId }),

  // Find bar
  findOpen: false,
  findQuery: '',
  findStatus: { query: '', matches: [], index: -1 },
  setFindOpen: (v) => set({ findOpen: v }),
  setFindQuery: (q) => set({ findQuery: q }),
  setFindStatus: (s) => set({ findStatus: s }),

  // AI Daily
  aiLoading: false,
  setAiLoading: (v) => set({ aiLoading: v }),
  // Where the AI Daily being written will go: { pageId, position, content }.
  // `content` is null until it arrives.
  dailyInsert: null,
  setDailyInsert: (dailyInsert) => set({ dailyInsert }),

  // Colors (synced from editor selection, persisted across sessions).
  // Each setter guards on change before persisting so the selection-sync
  // effects (which fire on every cursor move) don't churn localStorage.
  highlightColor: readStoredColor(HIGHLIGHT_COLOR_KEY, '#fef08a'),
  shadingColor: readStoredColor(SHADING_COLOR_KEY, null),
  setHighlightColor: (c) => {
    if (c === get().highlightColor) return
    set({ highlightColor: c })
    saveStoredColor(HIGHLIGHT_COLOR_KEY, c)
  },
  setShadingColor: (c) => {
    if (c === get().shadingColor) return
    set({ shadingColor: c })
    saveStoredColor(SHADING_COLOR_KEY, c)
  },

  // Reset when the active page changes.
  resetOnPageChange: () => set({
    findOpen: false,
    findQuery: '',
    findStatus: { query: '', matches: [], index: -1 },
  }),
}))
