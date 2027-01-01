import { Extension } from '@tiptap/core'

/**
 * Tab indents a list and moves between table cells. Anywhere else it has nothing
 * to do, and without this the browser would jump to some button on the screen.
 */
export const KeepTabInEditor = Extension.create({
  name: 'keepTabInEditor',
  // After everything else that uses Tab.
  priority: 1,
  addKeyboardShortcuts() {
    return {
      Tab: () => true,
      'Shift-Tab': () => true,
    }
  },
})
